import { NextResponse, type NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { sweepAccess } from "@/lib/sync-callers";
import { ensureFreshToken } from "@/lib/graph";
import { sendEmail, emailConfigured } from "@/lib/email";
import { readDocument } from "@/lib/read-document";
import { classifyDocument } from "@/lib/classify-document";
import { parseAuthorizationText } from "@/lib/authorization-parse";
import { parseReferralText } from "@/lib/referral-parse";
import { INBOX_BUCKET, STORAGE_MAX_BYTES, inboxStoragePath } from "@/lib/inbox-storage";
import { INTAKE_MAILBOX, dayFromSubject } from "@/lib/intake-source";
import { type StoppedBecause } from "@/lib/needs-a-person";
import { whatItIs } from "@/lib/what-it-is";
import {
  readIntakeMailbox,
  replyToCounselor,
  type IntakeHandler,
  type IntakeMessage,
  type IntakePdf,
} from "@/lib/intake-mail";

/**
 * Intake: what arrived at service@, filed.
 *
 * Email → client → authorization → notifications, with nobody in the loop
 * except to confirm (Intake Automation Brief, 10 Oct 2026).
 *
 * Three things happen and each is the other side of a boundary from the other
 * two, which is the only reason this is readable at all:
 *
 *   lib/intake-mail.ts holds the mail token. It reads service@, hands over
 *   each PDF, and thanks the counselor when told to. It never sees the
 *   database - the separation lib/sync.ts keeps for the nightly sweep, and the
 *   one scripts/check-mail.mjs holds every file that touches mail to.
 *
 *   This route holds the database client. For each PDF it reads the document
 *   with the one reader, stores it the way the agent stores one, and asks the
 *   rules what it is.
 *
 *   The rules are in the database (0182). They create the client, attach the
 *   document, raise the task and write the notification in one transaction,
 *   and hand back the words to email. They are the part that can be wrong in a
 *   way nobody notices, so they are the part tested without a mailbox
 *   (verify_the_intake.sql).
 *
 * Only service@ is read, and only utah.gov senders are acted on. Everything
 * else is left alone, with the skip logged so somebody can answer "did the
 * counselor's email arrive" without guessing. Left alone is not the same as
 * unrecorded: a stranger who attached a PDF, and a PDF inside a forward the
 * reader cannot open, are both put on the needs-a-person list rather than
 * answered "no pdf" and forgotten (0426).
 *
 *   curl -H "Authorization: Bearer $CRON_SECRET" https://APP/api/cron/intake
 */
export const dynamic = "force-dynamic";
export const maxDuration = 300;



type Supabase = ReturnType<typeof createAdminClient>;

/** The decision for one PDF, taken by the rules in the database. */
type Filed = {
  action: string;
  client_id: string | null;
  authorization_id?: string | null;
  notify: { name: string; email: string | null; message: string }[];
  reply: boolean;
  candidates?: string;
};

/**
 * The token that reaches service@.
 *
 * Two ways it can be connected and both are read, because which one is true is
 * an administrative fact that may change without anybody telling this code: as
 * somebody's own mailbox (it is Francis's Microsoft connection today), or as a
 * shared mailbox somebody has been given access to. Either way the token
 * belongs to a person and reaches exactly as far as Exchange lets them.
 */
async function serviceMailbox(admin: Supabase) {
  const { data: shared } = await admin
    .from("shared_mailboxes")
    .select("address, connected_by")
    .ilike("address", INTAKE_MAILBOX)
    .eq("active", true)
    .maybeSingle();
  if (shared?.connected_by) {
    return { staffId: shared.connected_by, mailbox: shared.address as string | null };
  }

  const { data: own } = await admin
    .from("microsoft_connections")
    .select("staff_id, microsoft_email")
    .ilike("microsoft_email", INTAKE_MAILBOX)
    .maybeSingle();
  // Its own connection: Graph calls go to /me, which *is* service@.
  if (own?.staff_id) return { staffId: own.staff_id, mailbox: null };

  return null;
}

export async function POST(request: NextRequest) {
  return handle(request);
}

export async function GET(request: NextRequest) {
  return handle(request);
}

async function handle(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const provided =
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    request.nextUrl.searchParams.get("secret");
  if (!secret || provided !== secret) {
    return NextResponse.json({ error: "Not authorised." }, { status: 401 });
  }

  const admin = createAdminClient();
  const where = await serviceMailbox(admin);
  if (!where) {
    return NextResponse.json(
      { error: `Nobody is connected to read ${INTAKE_MAILBOX}, so nothing was read.` },
      { status: 503 },
    );
  }

  const { tokens } = sweepAccess(admin, where.staffId);
  const bundle = await tokens.read();
  if (!bundle) {
    return NextResponse.json(
      { error: `The connection that reads ${INTAKE_MAILBOX} is no longer there.` },
      { status: 503 },
    );
  }
  const token = await ensureFreshToken(bundle, tokens.write);

  const looked: Record<string, unknown>[] = [];
  const emailed: string[] = [];

  const handler: IntakeHandler = {
    /**
     * A day that came in as an email.
     *
     * The transition arrangement (owner, 18 Oct 2026, review 1 Nov): it is
     * filed on the person's day record so nothing is lost, and they are
     * reminded to put it in the CRM, which is where it belongs.
     *
     * Only for a member of staff. An outsider writing "EOD" in a subject
     * line gets nothing from this — the answer is false and the message
     * carries on to the ordinary gate as though this were not here.
     */
    async endOfDay(message, pdfs) {
      const sender = (message.from ?? "").trim().toLowerCase();
      if (!sender) return { filed: false };

      const { data: person } = await admin
        .from("staff")
        .select("id, name")
        .ilike("email", sender)
        .eq("active", true)
        .eq("is_system", false)
        .maybeSingle();
      if (!person) return { filed: false };

      // The day it covers: the date in the subject if there is one, else the
      // day it was sent. People write "EOD 5/13" far more often than they
      // write the year.
      const day = dayFromSubject(message.subject) ?? message.receivedAt.slice(0, 10);

      let fileId: string | null = null;
      const first = pdfs[0];
      if (first && first.bytes.length > 0 && first.bytes.length <= STORAGE_MAX_BYTES) {
        const safe = first.name.replace(/[^A-Za-z0-9._-]/g, "_").slice(-80);
        const path = `${person.id}/${Date.now()}-${safe}`;
        const { error: putError } = await admin.storage
          .from("staff-files")
          .upload(path, first.bytes, { contentType: "application/pdf", upsert: false });
        if (!putError) {
          const { data: row } = await admin
            .from("staff_files")
            .insert({
              staff_id: person.id,
              storage_path: path,
              filename: first.name,
              mime_type: "application/pdf",
              size_bytes: first.size,
              category: "End of day report",
              note: `Emailed to ${INTAKE_MAILBOX} on ${message.receivedAt.slice(0, 10)}`,
              uploaded_by: person.id,
            })
            .select("id")
            .maybeSingle();
          fileId = row?.id ?? null;
        }
      }

      await admin.rpc("file_emailed_day", {
        p_staff: person.id,
        p_day: day,
        p_file_id: fileId,
      });

      looked.push({ from: message.from, decision: "end of day", who: person.name, day });
      return { filed: true };
    },

    async skipped(message, decision, detail) {
      await admin.rpc("intake_record_mail", {
        p_message: message.id,
        p_from: message.from,
        p_subject: message.subject,
        p_received: message.receivedAt,
        p_decision: decision,
        p_detail: detail,
      });
      looked.push({ from: message.from, decision });
    },

    async pdf(message, pdf) {
      const filed = await onePdf(admin, message, pdf);
      looked.push({ from: message.from, filename: pdf.name, ...filed.summary });

      // The email half of each notification. The words come from the database
      // with the notification, so the bell, My day and the mail all carry the
      // same sentence.
      for (const who of filed.notify) {
        if (!who.email || !emailConfigured()) continue;
        await sendEmail({
          to: who.email,
          subject: "Zion CRM — intake",
          text: `${who.message}\n\nFiled automatically from ${INTAKE_MAILBOX}.`,
        });
        emailed.push(who.email);
      }
      return { reply: filed.reply };
    },

    async failed(message, pdf, detail) {
      await admin.rpc("intake_record_mail", {
        p_message: message.id,
        p_from: message.from,
        p_subject: message.subject,
        p_received: message.receivedAt,
        p_decision: "unreadable",
        p_detail: detail.slice(0, 400),
      });
      looked.push({ from: message.from, filename: pdf.name, decision: "unreadable", detail });
    },
  };

  const run = await readIntakeMailbox(token, where.mailbox, handler);

  // ── scans the agent has since read ───────────────────────
  // The brief's Timing section: "queue for OCR, run the rules when text is
  // available." The queueing needed nothing - a scan is stored with no text,
  // which is what /api/agent/ocr-wanted looks for - but nothing used to look
  // at the document again once the text came back, so a referral that arrived
  // as a scan was read and then left sitting.
  const late: Record<string, unknown>[] = [];
  const { data: readable } = await admin.rpc("intake_scans_now_readable", {});
  for (const scan of (readable ?? []) as {
    document_id: string;
    message_id: string;
    sha256: string;
    ocr_text: string;
  }[]) {
    try {
      const filed = await askTheRules(admin, scan.document_id, scan.ocr_text, "Unreadable", true);
      // The scan has text now, so "Scan unreadable" is no longer what is in
      // the way. Whatever is, the row says so.
      await admin
        .from("inbox_documents")
        .update({ stopped_because: null })
        .eq("id", scan.document_id)
        .eq("state", "Pending");
      await stillWaiting(admin, scan.document_id, "Other", filed.client_id);
      const { data: owed } = await admin.rpc("intake_rules_ran_late", {
        p_message: scan.message_id,
        p_sha256: scan.sha256,
        p_decision: filed.action,
        p_detail: filed.candidates ?? "read from the scan",
        p_client: filed.client_id,
        p_reply: filed.reply,
      });
      if (owed) {
        await replyToCounselor(token, scan.message_id);
        run.replied += 1;
      }
      for (const who of filed.notify) {
        if (!who.email || !emailConfigured()) continue;
        await sendEmail({
          to: who.email,
          subject: "Zion CRM — intake",
          text: `${who.message}\n\nFiled automatically from ${INTAKE_MAILBOX} (read from scan — check it).`,
        });
        emailed.push(who.email);
      }
      late.push({ document: scan.document_id, decision: filed.action, replied: Boolean(owed) });
    } catch (err) {
      late.push({
        document: scan.document_id,
        decision: "still not filed",
        why: err instanceof Error ? err.message : "failed",
      });
    }
  }

  return NextResponse.json({ mailbox: INTAKE_MAILBOX, ...run, emailed, looked, late });
}

/** One PDF: read it, keep it, and let the rules decide what it is. */
async function onePdf(
  admin: Supabase,
  message: IntakeMessage,
  pdf: IntakePdf,
): Promise<{ reply: boolean; notify: Filed["notify"]; summary: Record<string, unknown> }> {
  if (pdf.bytes.byteLength > STORAGE_MAX_BYTES) {
    throw new Error(`${pdf.name} is larger than the ${STORAGE_MAX_BYTES} byte limit`);
  }

  const sha256 = createHash("sha256").update(pdf.bytes).digest("hex");

  // ── read it, with the one reader ───────────────────────────
  const reading = await readDocument(pdf.bytes, admin, null);
  const classification = classifyDocument(reading.text);

  // ── keep it, the way the agent keeps one ───────────────────
  const storagePath = inboxStoragePath(sha256);
  const { error: uploadError } = await admin.storage
    .from(INBOX_BUCKET)
    .upload(storagePath, pdf.bytes, { contentType: "application/pdf", upsert: true });
  if (uploadError) throw new Error(`not stored: ${uploadError.message}`);

  // The fingerprint is unique, so a document that arrives twice is one
  // document - which is what makes a re-sent referral a re-send rather than a
  // second record.
  const { data: existing } = await admin
    .from("inbox_documents")
    .select("id")
    .eq("sha256", sha256)
    .maybeSingle();

  let docId = existing?.id ?? null;
  if (!docId) {
    const { data: row, error } = await admin
      .from("inbox_documents")
      .insert({
        sha256,
        folder_name: "service@ mail",
        relative_path: `mail/${message.id}/${pdf.name}`,
        filename: pdf.name,
        size_bytes: pdf.bytes.byteLength,
        kind: reading.kind,
        parsed: reading.parsed,
        proposal: reading.proposal,
        storage_path: storagePath,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    docId = row.id;
  }

  // ── and let the rules decide ───────────────────────────────
  const scanned = reading.kind === "Unreadable" || Boolean(reading.ocr);
  const filed = await askTheRules(admin, docId, reading.text, reading.kind, scanned);

  // ── and if they could not, say what is in the way ──────────
  //
  // Rule 3 ends "left in the queue if not, and nobody is told either way",
  // and that was true of every rule here: a referral whose client name would
  // not read, an authorization for a name not on file, a scan with no text in
  // it. Each one left a row in a queue 202 documents deep with nothing on it
  // to say why, which is the same fault as the 42 and the same fix: the reason
  // goes on the row, so the queue can be grouped and worked oldest first.
  await stillWaiting(admin, docId, reading.kind, filed.client_id, {
    filename: pdf.name,
    subject: message.subject,
  });

  // Whether the counselor is thanked is the database's to say: one reply per
  // document, a re-send getting the same reply, so two overlapping polls
  // cannot both send it.
  const { data: reply } = await admin.rpc("intake_record_mail", {
    p_message: message.id,
    p_from: message.from,
    p_subject: message.subject,
    p_received: message.receivedAt,
    p_decision: filed.action,
    p_detail: filed.candidates ?? "",
    p_sha256: sha256,
    p_doc: docId,
    p_client: filed.client_id,
    p_reply: filed.reply,
  });

  return {
    reply: Boolean(reply),
    notify: filed.notify ?? [],
    summary: {
      decision: filed.action,
      kind: reading.kind,
      referral: Boolean(classification.referral),
      client_id: filed.client_id,
      notified: filed.notify?.length ?? 0,
    },
  };
}

/**
 * A document the rules left in the queue says what it is waiting for.
 *
 * Only ever written while the row is still Pending, and never over a reason
 * already there: a scan that could not be read keeps that answer when a later
 * pass finds no client either, because reading it is the thing somebody has to
 * do first. Leaving the queue clears the column (0426), so this cannot mark a
 * document that is already finished.
 *
 * Before it writes a reason, it asks what the document is (0427). "No client
 * match" was 193 rows of the 244-row queue, and 180 of those were an offer
 * from USOR or a circular to every provider — neither of which has a client
 * to match, ever. Only what is left of that is a reason worth anybody's
 * morning.
 */
async function stillWaiting(
  admin: Supabase,
  docId: string,
  kind: string,
  clientId: string | null,
  about: { filename?: string | null; subject?: string | null } = {},
): Promise<void> {
  if (!clientId) {
    const sorted = whatItIs(about);
    if (sorted === "An offer") {
      // Left waiting, with no reason: an offer is not stuck, it is unanswered,
      // and it waits on its own list until somebody says yes or no.
      await admin
        .from("inbox_documents")
        .update({ what_it_is: "An offer" })
        .eq("id", docId)
        .eq("state", "Pending")
        .is("what_it_is", null);
      return;
    }
    if (sorted === "Not ours") {
      // Nothing to file and nobody to tell, so it is finished where it stands.
      await admin
        .from("inbox_documents")
        .update({
          what_it_is: "Not ours",
          state: "Filed",
          outcome: "Not ours — a circular to every provider",
          decided_at: new Date().toISOString(),
        })
        .eq("id", docId)
        .eq("state", "Pending")
        .is("what_it_is", null);
      return;
    }
  }

  const inTheWay: StoppedBecause | null =
    kind === "Unreadable" ? "Scan unreadable" : clientId ? null : "No client match";
  if (!inTheWay) return;
  await admin
    .from("inbox_documents")
    .update({ stopped_because: inTheWay })
    .eq("id", docId)
    .eq("state", "Pending")
    .is("stopped_because", null)
    // An offer or a circular is not a client's document, so no reason of the
    // queue's belongs on it. The scan read later comes back through here
    // without the subject line that sorted it, and this is what keeps that
    // pass from writing "No client match" onto an offer.
    .is("what_it_is", null);
}

/**
 * What the rules make of a document, whatever brought it here.
 *
 * Lifted out of onePdf when the brief's Timing section turned out to have a
 * second half - "run the rules when text is available" - because a scan read
 * later has to be decided by exactly the same rules as one read on arrival.
 * Two copies of this would be two answers to "is this a referral", which is
 * the question the whole intake rests on.
 */
async function askTheRules(
  admin: Supabase,
  docId: string,
  text: string,
  kind: string,
  scanned: boolean,
): Promise<Filed> {
  const classification = classifyDocument(text);

  if (classification.referral) {
    const read = parseReferralText(text);
    const name = read.fields.clientName?.value ?? "";
    // The one document that may create a client, so a name read off the wrong
    // line would create one - and on 23 October one did, called "The
    // assessment is due". The reader now refuses rather than guesses, which
    // means this branch is reached by real forms and not only by broken ones:
    // the document stays in the queue and the intake owner is told, instead of
    // the poll throwing where nobody could see it.
    if (!name) {
      const { data, error } = await admin.rpc("intake_referral_unreadable", { p_doc: docId });
      if (error) throw new Error(error.message);
      return data as unknown as Filed;
    }
    const { data, error } = await admin.rpc("intake_referral", {
      p_doc: docId,
      p_name: name,
      p_counselor: read.fields.counselor?.value ?? "",
      p_office: read.fields.office?.value ?? "",
      p_date: read.fields.referralDate?.value ?? null,
      p_phone: read.fields.phone?.value ?? "",
    });
    if (error) throw new Error(error.message);
    return data as unknown as Filed;
  }

  if (kind === "Authorization" || classification.kind === "Authorization") {
    const read = parseAuthorizationText(text, { pages: 0, scanned });
    const { data, error } = await admin.rpc("intake_authorization", {
      p_doc: docId,
      p_number: read.fields.authNumber?.value ?? "",
      p_name: read.fields.clientName?.value ?? "",
      p_service: read.fields.serviceType?.value ?? "",
      p_start: read.fields.startDate?.value ?? null,
      p_end: read.fields.endDate?.value ?? null,
      p_from_scan: scanned,
    });
    if (error) throw new Error(error.message);
    return data as unknown as Filed;
  }

  // Rule 3: everything else. Filed against the client if the client is clear,
  // left in the queue if not, and nobody is told either way.
  const read = parseAuthorizationText(text, { pages: 0, scanned });
  const { data, error } = await admin.rpc("intake_other", {
    p_doc: docId,
    p_name: read.fields.clientName?.value ?? "",
  });
  if (error) throw new Error(error.message);
  return data as unknown as Filed;
}
