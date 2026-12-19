"use server";
import { authorizationNumberLabel } from "@/lib/billing";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/session";
import { EMPTY_BATCH, type BatchState } from "@/lib/billing";
import { can } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { writeOne } from "@/lib/authorization-writes";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail, type Attachment } from "@/lib/email";
import { today , PRACTICE_TZ } from "@/lib/constants";
import { createForm } from "../../clients/[id]/forms/actions";

/**
 * What can be done to an authorization (Billing Simplification Brief §§4,
 * 12.4, and the owner's billing unlock of 14 Oct 2026).
 *
 * The first half of this file is the flow: submit is what sending the packet
 * does, and each move is a decision somebody made and had to give a reason
 * for. That was once the whole file, on the principle that a status which can
 * be typed is a status that stops meaning anything.
 *
 * The owner has overruled that, and was right to. The principle described an
 * authorization being worked now; the practice also has 139 already paid and
 * a queue of work settled months ago that the flow gave no way to say was
 * settled. So the second half of this file records payments, edits every
 * field, and clears rows in batches.
 *
 * What replaces the principle is not nothing. A status is still never a free
 * text field: Paid goes through record_payment, so there is no authorization
 * saying Paid with no payment behind it, and Closed still needs its reason.
 * A correction to the number, the hours, the rate or the amount paid is
 * refused without a reason, and written to the correction log by the database
 * rather than by this file - so it is written however the change arrives.
 *
 * Every refusal in here is the database's. The checklist on the record says in
 * advance what the trigger would say after - they read the same tests - so a
 * person should never meet one of these errors by surprise. When they do, the
 * message is the database's own, because it knows which of the dates is wrong
 * and this file does not.
 */

export type ActionState = { error: string | null; ok: string | null };

async function billingHands() {
  const me = await requireStaff();
  if (!can(me, "billing", "edit")) throw new Error("Billing edits are Billing's, or an Admin's.");
  return { me, supabase: await createClient() };
}

const done = (authId: string, clientId?: string) => {
  revalidatePath(`/billing/authorizations/${authId}`);
  revalidatePath("/billing");
  // Money reads the payments, so a payment recorded, corrected or undone
  // here changes what Income by month says. It was not revalidated,
  // which meant a payment recorded today and Money opened afterwards
  // disagreed until something else happened to clear the cache.
  revalidatePath("/insights/money");
  if (clientId) revalidatePath(`/clients/${clientId}`);
};

/** The database's message, which names the field, rather than ours, which cannot. */
const refusal = (message: string) => ({ error: message.replace(/^.*?:\s*/, "").trim() || message, ok: null });

/** Ready to bill. The bill-by date and the checklist decide when, not this. */
export async function markDue(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await billingHands();
  const id = String(formData.get("auth_id") ?? "");
  const stopped = await writeOne(supabase, id, { status: "Due" }, "marked ready to bill");
  if (stopped) return { error: stopped, ok: null };
  done(id);
  return { error: null, ok: "Ready to bill." };
}

/**
 * Submit sends (§12.4).
 *
 * One action: the packet goes to the billing office, the counselor is copied,
 * the status becomes Submitted, the follow-up clock starts and the contact log
 * gets a line. There is no separate "mark submitted", because the two drifting
 * apart is how an authorization comes to say it was sent on a day nothing left
 * the building.
 *
 * The order matters. The email goes first and the status moves only if Resend
 * accepted it: an authorization that says Submitted when nothing was sent is
 * worse than one that says Due when something was. If the status change is
 * then refused, the person is told the packet went but the record did not
 * move - which is recoverable, and silence would not be.
 *
 * The addresses come from the record, never from the form. The packet is
 * whatever is attached to this authorization, by reference (§11) - the signed
 * authorization and the signed USOR forms. No copy is made anywhere.
 */
export async function submitAuthorization(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const { me, supabase } = await billingHands();
  const id = String(formData.get("auth_id") ?? "");

  const { data: rec } = await supabase
    .from("authorization_record")
    // One literal, not a concatenation: the generated types read the column
    // list out of the string itself, and a `+` turns the whole row into a
    // guess.
    .select(
      "id, client_id, client_name, number, service_type, period, status, amount, rate_type, hours_logged, service_start, service_end, billing_office_email, billing_office_name, counselor_name, counselor_email, can_submit, missing_forms",
    )
    .eq("id", id)
    .maybeSingle();

  if (!rec) return { error: "That authorization is not there any more.", ok: null };
  if (rec.status === "Submitted") return { error: null, ok: "It had already been submitted." };
  if (!rec.can_submit) {
    return {
      error: "The checklist on this record says it cannot be submitted yet. The lines marked “stops this” say why.",
      ok: null,
    };
  }
  if (!rec.billing_office_email) {
    return {
      error: `There is no billing office address for ${rec.client_name}. It comes from the counselor's office, on the client's record.`,
      ok: null,
    };
  }

  // The packet: what is attached to this authorization, sent as bytes so
  // nobody at USOR has to sign in to anything to read it.
  const { data: files } = await supabase
    .from("attachments")
    .select("filename, storage_path, category")
    .eq("auth_id", id)
    .in("category", ["Authorization", "Signed USOR form"]);

  const admin = createAdminClient();
  const attachments: Attachment[] = [];
  for (const f of files ?? []) {
    const { data: blob } = await admin.storage.from("client-files").download(f.storage_path);
    if (blob) attachments.push({ filename: f.filename, bytes: new Uint8Array(await blob.arrayBuffer()) });
  }

  /**
   * The latest signed monthly report, if the person asked for it (owner,
   * 30 Oct 2026: "Billing Submit may attach the latest signed monthly
   * report").
   *
   * May, not must: a packet is the authorization and the signed forms, and a
   * progress report is a different document for a different purpose. So it is
   * a tick on the Submit panel and off unless somebody ticks it.
   *
   * Signed or Sent, never a draft, which is the same rule the counselor's own
   * copy follows: a report that has not been signed is not a report yet. The
   * PDF is the one the practice signed - read from the report row, never
   * chosen by whoever is submitting.
   */
  if (String(formData.get("with_report") ?? "") === "1" && rec.client_id) {
    const { data: report } = await supabase
      .from("client_reports")
      .select("month:period, pdf_attachment_id")
      .eq("client_id", rec.client_id)
      .eq("template", "Monthly client report")
      .in("status", ["Signed", "Sent"])
      .not("pdf_attachment_id", "is", null)
      .order("period", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!report?.pdf_attachment_id) {
      return {
        error: `${rec.client_name} has no signed monthly report to send. Sign one first, or submit without it.`,
        ok: null,
      };
    }
    const { data: pdf } = await admin
      .from("attachments")
      .select("filename, storage_path")
      .eq("id", report.pdf_attachment_id)
      .maybeSingle();
    const { data: blob } = pdf
      ? await admin.storage.from("client-files").download(pdf.storage_path)
      : { data: null };
    if (!blob || !pdf) {
      return { error: "The signed report's PDF is not where the record says it is.", ok: null };
    }
    attachments.push({ filename: pdf.filename, bytes: new Uint8Array(await blob.arrayBuffer()) });
  }
  if (attachments.length === 0) {
    return {
      error: "There is nothing attached to send. Attach the signed authorization and the signed forms first.",
      ok: null,
    };
  }

  const period = rec.period
    ? new Date(`${rec.period}T00:00:00`).toLocaleDateString("en-US", { timeZone: PRACTICE_TZ, month: "long", year: "numeric" })
    : [rec.service_start, rec.service_end].filter(Boolean).join(" to ");
  const amount = Number(rec.amount ?? 0).toLocaleString("en-US", { style: "currency", currency: "USD" });

  const subject = `${rec.client_name} — ${rec.service_type}${period ? ` — ${period}` : ""} — authorization ${authorizationNumberLabel(rec)}`;
  const text = [
    `Billing for ${rec.client_name}.`,
    "",
    `Authorization: ${authorizationNumberLabel(rec)}`,
    `Service: ${rec.service_type}`,
    period ? `Period: ${period}` : null,
    rec.rate_type === "Hourly" ? `Hours: ${Number(rec.hours_logged ?? 0)}` : null,
    `Amount: ${amount}`,
    "",
    `Attached: ${(files ?? []).map((f) => f.filename).join(", ")}`,
    "",
    "Zion Vocational Rehabilitation",
  ]
    .filter((l) => l !== null)
    .join("\n");

  // The counselor is copied, unless they are the billing office - the
  // same-person rule, so nobody gets the same packet twice.
  const to = rec.billing_office_email;
  const cc =
    rec.counselor_email && rec.counselor_email.toLowerCase() !== to.toLowerCase()
      ? [rec.counselor_email]
      : [];

  const sent = await sendEmail({ to, cc, subject, text, attachments });
  if (!sent.ok) return { error: `Nothing was sent, so nothing was marked submitted. ${sent.error}`, ok: null };

  const stopped = await writeOne(supabase, id, { status: "Submitted" }, "marked submitted");

  await supabase.from("contact_log").insert({
    client_id: rec.client_id,
    date: today(),
    method: "Billing submitted",
    topic: `${rec.service_type}${period ? ` (${period})` : ""} — authorization ${authorizationNumberLabel(rec)}`,
    outcome: `Packet emailed to ${to}${cc.length ? `, copy to ${cc[0]}` : ""} — ${amount}`,
    staff_id: me.id,
  });

  done(id, rec.client_id ?? undefined);

  // The packet has gone by now, so the refusal says so first: the sentence a
  // person needs is "it was sent and the record did not move", which is
  // recoverable, and not "something went wrong", which is not.
  if (stopped) {
    return { error: `The packet went to ${to}, but the record did not move. ${stopped}`, ok: null };
  }
  return {
    error: null,
    ok: `Sent to ${to}${cc.length ? `, copied to ${cc[0]}` : ""}. Payment is expected within 14 days; it will be chased after that.`,
  };
}

/** A month with nothing in it, or work that was never done: closed, with a reason. */
export async function closeAuthorization(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const { supabase } = await billingHands();
  const id = String(formData.get("auth_id") ?? "");
  const reason = String(formData.get("closed_reason") ?? "").trim();
  if (!reason) return { error: "Say why it is being closed. Somebody will ask.", ok: null };

  const stopped = await writeOne(supabase, id, { status: "Closed", closed_reason: reason }, "closed");
  if (stopped) return { error: stopped, ok: null };
  done(id);
  return { error: null, ok: "Closed, with the reason on the record." };
}

/**
 * A close undone (owner, 3 November 2026, part 3b).
 *
 * Closing one in error is an ordinary mistake - the wrong row in a list of
 * four, a month closed as empty whose hours had not been logged yet - and
 * until now it needed an Admin and there was nothing on any screen to do it
 * with. reopen_authorization puts it back to Authorized, which is where it
 * would have been had nobody closed it, and writes the reason into the
 * correction log against the status it changed.
 */
export async function reopenAuthorization(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const { supabase } = await billingHands();
  const id = String(formData.get("auth_id") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!reason) return { error: "Say why it is being reopened.", ok: null };

  const { error } = await supabase.rpc("reopen_authorization", { p_auth: id, p_reason: reason });
  if (error) return refusal(error.message);
  done(id);
  return { error: null, ok: "Open again, at Authorized, with the reason on the record." };
}

/**
 * Moving the date an authorization goes stale (§2).
 *
 * The reason is required by the database at the moment the date moves, not
 * asked for afterwards. This only passes it along.
 */
export async function moveStaleDate(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await billingHands();
  const id = String(formData.get("auth_id") ?? "");
  const date = String(formData.get("stale_date") ?? "").trim();
  const reason = String(formData.get("stale_reason") ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "That date does not look right.", ok: null };
  if (!reason) return { error: "Say why the date is moving.", ok: null };

  const stopped = await writeOne(supabase, id, { stale_date: date, stale_reason: reason }, "moved");
  if (stopped) return { error: stopped, ok: null };
  done(id);
  return { error: null, ok: "Moved, and the reason is on the record." };
}

/** When the work happened, which is not the same as when it was authorized (§4). */
export async function recordServiceDates(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const { supabase } = await billingHands();
  const id = String(formData.get("auth_id") ?? "");
  const start = String(formData.get("service_start") ?? "").trim();
  const end = String(formData.get("service_end") ?? "").trim();
  if (!start) return { error: "When did the work start?", ok: null };

  const stopped = await writeOne(
    supabase,
    id,
    { service_start: start, service_end: end || null },
    "recorded",
  );
  if (stopped) return { error: stopped, ok: null };
  done(id);
  return { error: null, ok: "Recorded." };
}

/**
 * A coaching month with no hours logged (§13.8).
 *
 * Far more often this is a month whose hours were never logged than a month
 * with no service, which is why it asks rather than closing quietly. The
 * nightly sweep closes the ones nobody answers.
 */
export async function resolveZeroHours(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const { me, supabase } = await billingHands();
  const id = String(formData.get("auth_id") ?? "");
  const answer = String(formData.get("answer") ?? "");

  if (answer === "no service") {
    const stopped = await writeOne(
      supabase,
      id,
      { status: "Closed", closed_reason: "No service provided this month" },
      "closed",
    );
    if (stopped) return { error: stopped, ok: null };
    done(id);
    return { error: null, ok: "Closed: no service this month." };
  }

  const stopped = await writeOne(
    supabase,
    id,
    { zero_hours_confirmed_by: me.id, zero_hours_confirmed_at: new Date().toISOString() },
    "noted",
  );
  if (stopped) return { error: stopped, ok: null };
  done(id);
  return { error: null, ok: "Noted. Log the hours and it will price itself." };
}

/**
 * Produce a USOR form from the record (§13.10).
 *
 * "Forms are generated, not filled." The CRM recorded the hours as they
 * happened, it knows the client, the counselor, the authorization and the
 * month - so nobody should retype a month of coaching onto USOR 95. The form
 * comes up filled in, and what staff do is read it against what they remember
 * and sign it.
 *
 * This is the same createForm the client's record uses, reached from the
 * authorization the form is for, so the two cannot produce different forms.
 * The month is the authorization's own period where it has one; a monthly form
 * on a one-off service takes this month.
 */
export async function generateForm(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await billingHands();
  const id = String(formData.get("auth_id") ?? "");
  const templateId = String(formData.get("template_id") ?? "");

  const { data: rec } = await supabase
    .from("authorization_record")
    .select("id, client_id, period, service_type")
    .eq("id", id)
    .maybeSingle();
  if (!rec) return { error: "That authorization is not there any more.", ok: null };

  /*
   * The month the form is for.
   *
   * A monthly child answers for its own period and that is the end of it. An
   * authorization that stands alone has no period, and the caller may say
   * which month it is producing for - which is what the monthly report screen
   * does, because somebody standing on November must not be handed a form
   * dated this month. Nothing else may say it: an `asked_month` that is not a
   * month is ignored rather than argued with.
   */
  const asked = String(formData.get("asked_month") ?? "").trim();
  const month = rec.period
    ? String(rec.period).slice(0, 7)
    : /^\d{4}-\d{2}$/.test(asked)
      ? asked
      : new Date().toISOString().slice(0, 7);

  const body = new FormData();
  body.set("client_id", String(rec.client_id));
  body.set("template_id", templateId);
  body.set("auth_id", id);
  body.set("month", month);

  // createForm redirects to the form it made, which is where somebody reads and
  // signs it. A redirect from a server action throws, so there is nothing after
  // this line on the happy path.
  return createForm({ error: null, ok: null }, body);
}

/* ════════════════════════════════════════════════════════════
 * The unlock (owner, 14 Oct 2026)
 * ══════════════════════════════════════════════════════════ */

/**
 * Money that arrived, recorded against one authorization.
 *
 * The date defaults to today and the amount to what the authorization comes
 * to, both in the database rather than here, so the working list's bulk clear
 * and this form cannot disagree about what a default is.
 *
 * No warrant number. The common case - clearing something settled months ago -
 * is a remittance that says what arrived and when with the stub still to come,
 * and since the owner moved warrants to Admin (14 November 2026) that is the
 * only case: the warrant goes on when the stub is read, and the reader claims
 * this payment rather than paying the authorization twice (0191).
 */
export async function recordPayment(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await billingHands();
  const id = String(formData.get("auth_id") ?? "");
  const received = String(formData.get("received") ?? "").trim();
  const amount = String(formData.get("amount") ?? "").trim();

  if (received && !/^\d{4}-\d{2}-\d{2}$/.test(received)) {
    return { error: "That date does not look right.", ok: null };
  }
  if (amount && !/^\d+(\.\d{1,2})?$/.test(amount)) {
    return { error: "That amount does not look like money.", ok: null };
  }

  /*
   * The billing letter and the invoice, which 0448 made possible to send.
   *
   * Until that migration a payment recorded here could carry neither: 31 of
   * 166 payments have a letter and every one of them arrived through the
   * workbook import, so the person holding the remittance had no way to say
   * which claim it was. Both are optional, and both are left out of the call
   * rather than sent as null when they are blank - `record_payment` refuses a
   * letter that is not a single letter, and a blank one is not an answer to
   * that question, it is no question asked.
   */
  const claim = String(formData.get("claim") ?? "").trim().toUpperCase();
  const invoice = String(formData.get("invoice") ?? "").trim();

  if (claim && !/^[A-Z]$/.test(claim)) {
    return { error: "A billing letter is one letter, A to Z.", ok: null };
  }

  const { error } = await supabase.rpc("record_payment", {
    p_auth: id,
    p_received: received || null,
    p_amount: amount ? Number(amount) : null,
    p_warrant: null,
    p_voucher: null,
    p_claim: claim || null,
    p_invoice: invoice || null,
  });
  if (error) return refusal(error.message);

  done(id);
  return {
    error: null,
    ok: claim
      ? `Recorded as claim ${claim}, and this authorization is Paid. Nothing else moved.`
      : "Recorded, and this authorization is Paid. Nothing else moved.",
  };
}

/**
 * Every field on the record.
 *
 * The form sends what it shows and the database touches only the keys it is
 * given, so a screen that grows a field needs no change here. The reason is
 * always offered and only sometimes required - the database decides which,
 * because it is the one that knows whether the old value was empty, and
 * filling in a blank is not a correction.
 */
const EDITABLE = [
  "number",
  "service_type",
  "funding_source",
  "total_hours",
  "rate_type",
  "rate",
  "start_date",
  "end_date",
  "received_on",
  "bill_by",
  "service_start",
  "service_end",
  "recipient",
  // `paid_on` and `paid_amount` were here until 0375. The money has one door:
  // recordPayment above, correctPaymentDate below, and remove_payment for a
  // payment taken back. edit_authorization refuses them now, so sending them
  // would be a refusal rather than a quiet second write - but a list that
  // still named them would be a screen still asking for them.
  "note",
] as const;

export async function editAuthorization(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const { supabase } = await billingHands();
  const id = String(formData.get("auth_id") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();

  const fields: Record<string, string> = {};
  for (const key of EDITABLE) {
    // Absent is not the same as empty: a field the form did not show is left
    // alone, and one it showed blank is being cleared on purpose.
    if (formData.has(key)) fields[key] = String(formData.get(key) ?? "").trim();
  }
  if (Object.keys(fields).length === 0) return { error: "Nothing was sent to change.", ok: null };

  const { data, error } = await supabase.rpc("edit_authorization", {
    p_auth: id,
    p_fields: fields,
    p_reason: reason || null,
  });
  if (error) return refusal(error.message);

  done(id);
  const changed = (data ?? []) as { field: string | null }[];
  if (changed.length === 0) return { error: null, ok: "Nothing had changed." };
  return {
    error: null,
    ok: "Saved: " + changed.map((c) => c.field).filter(Boolean).join(", ") + ".",
  };
}

/** Straight to Paid or Closed, from the record or from a row on the list. */
export async function setStatus(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await billingHands();
  const id = String(formData.get("auth_id") ?? "");
  const status = String(formData.get("status") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim();
  const received = String(formData.get("received") ?? "").trim();

  if (status === "Closed" && !reason) {
    return { error: "Say why it is being closed. Somebody will ask.", ok: null };
  }

  const { data, error } = await supabase.rpc("set_authorization_status", {
    p_auth: id,
    p_status: status,
    p_reason: reason || null,
    p_received: received || null,
  });
  if (error) return refusal(error.message);

  done(id);
  return { error: null, ok: data ?? "Saved." };
}

/* ── clearing a batch ────────────────────────────────────────
 *
 * The rows that did not go through come back with the result, because a batch
 * where some rows were left alone is the normal case rather than the
 * exception: six of the practice's twenty-one open authorizations come to
 * nothing, and a person told "10 of 13 cleared" and nothing else has to go
 * looking for the three.
 */

type BatchRow = {
  auth_id: string | null;
  auth_number: string | null;
  client_name: string | null;
  outcome: string | null;
  detail: string | null;
};

function batchResult(rows: BatchRow[], did: string): BatchState {
  const shown = rows.map((r) => ({
    auth_number: r.auth_number ?? "",
    client_name: r.client_name ?? "",
    outcome: r.outcome ?? "",
    detail: r.detail ?? "",
  }));
  const went = shown.filter((r) => r.outcome === did).length;
  const held = shown.filter((r) => r.outcome !== did);
  const one = held.length === 1;
  return {
    error: null,
    ok:
      held.length === 0
        ? `${went} ${went === 1 ? "row" : "rows"} ${did}.`
        : `${went} of ${shown.length} ${did}. The ${one ? "other is" : "others are"} below, with what stopped ${one ? "it" : "them"}.`,
    rows: held,
  };
}

/** Mark several paid, with one received date. */
export async function bulkMarkPaid(_prev: BatchState, formData: FormData): Promise<BatchState> {
  const { supabase } = await billingHands();
  const ids = formData.getAll("auth_ids").map(String).filter(Boolean);
  const received = String(formData.get("received") ?? "").trim();

  if (ids.length === 0) return { ...EMPTY_BATCH, error: "Choose the rows to mark paid." };
  if (received && !/^\d{4}-\d{2}-\d{2}$/.test(received)) {
    return { ...EMPTY_BATCH, error: "That date does not look right." };
  }

  const { data, error } = await supabase.rpc("bulk_mark_paid", {
    p_auths: ids,
    p_received: received || null,
  });
  if (error) return { ...EMPTY_BATCH, error: refusal(error.message).error };

  revalidatePath("/billing");
  for (const id of ids) revalidatePath(`/billing/authorizations/${id}`);
  return batchResult((data ?? []) as BatchRow[], "paid");
}

/** Close several, with one reason. */
export async function bulkCloseAuthorizations(
  _prev: BatchState,
  formData: FormData,
): Promise<BatchState> {
  const { supabase } = await billingHands();
  const ids = formData.getAll("auth_ids").map(String).filter(Boolean);
  const reason = String(formData.get("reason") ?? "").trim();

  if (ids.length === 0) return { ...EMPTY_BATCH, error: "Choose the rows to close." };
  if (!reason) return { ...EMPTY_BATCH, error: "Say why they are being closed. Somebody will ask." };

  const { data, error } = await supabase.rpc("bulk_close", { p_auths: ids, p_reason: reason });
  if (error) return { ...EMPTY_BATCH, error: refusal(error.message).error };

  revalidatePath("/billing");
  for (const id of ids) revalidatePath(`/billing/authorizations/${id}`);
  return batchResult((data ?? []) as BatchRow[], "closed");
}

/**
 * Correcting the month a payment landed in (owner, 26 Oct 2026).
 *
 * Income by month counts on `paid_on` through `billed_work`, so a payment
 * entered with the wrong
 * date is income reported in the wrong month - and the one thing an accountant
 * cannot work around. This moves it, and the move needs a reason because
 * somebody will ask which of the two dates was right.
 *
 * It is a front door onto the same update the record’s own edit form makes:
 * the reason is required and logged by the trigger on the table (0255), not by
 * this file, so the correction is recorded however it arrives.
 */
export async function correctPaymentDate(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const { supabase } = await billingHands();
  const id = String(formData.get("auth_id") ?? "");
  const date = String(formData.get("paid_on") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { error: "That date does not look right.", ok: null };
  }
  if (!reason) return { error: "Say why the date is moving. Somebody will ask.", ok: null };

  const { data, error } = await supabase.rpc("correct_payment_date", {
    p_auth: id,
    p_on: date,
    p_reason: reason,
  });
  if (error) return refusal(error.message);

  done(id);
  const moved = new Date(`${String(data ?? date)}T00:00:00`).toLocaleDateString("en-US", { timeZone: PRACTICE_TZ,
    month: "long",
    year: "numeric",
  });
  return { error: null, ok: `Moved to ${moved}, with the reason on the record.` };
}

/**
 * Correct one payment: the amount, or the day the money arrived.
 *
 * `correctPaymentDate` above moves `authorizations.paid_on` and never touches
 * the payment row, so a payment dated wrong keeps its wrong date - which is
 * the live case this is for: payments recorded with a December date against
 * work delivered months earlier. This one is keyed on the **payment**, which
 * is the row that is wrong.
 *
 * Four of the six fields since 0455, which returned the claim letter and the
 * received date to Billing - gated on `billing_hands()` inside the reader, so
 * no other seat gained sight of them. A form cannot offer to correct a value
 * it cannot show, which is why these two waited for that reader rather than
 * for a decision about the form.
 *
 * The warrant number and the voucher are the remaining two and stay out.
 * They are Admin's by the ruling of 14 November, and Admin's own sight of them
 * is its own migration with its own gate.
 *
 * The day comes back from `payments_for_billing` as `paid_on` and is
 * `warrant_date` underneath, which is the column the correction names;
 * `received_on` is the separate column saying when the money came, and the
 * two only differ once somebody corrects one of them.
 */
export async function correctPayment(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const { supabase } = await billingHands();
  const id = String(formData.get("auth_id") ?? "");
  const payment = String(formData.get("payment_id") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim();

  if (!payment) return { error: "Choose which payment is wrong.", ok: null };
  if (!reason) return { error: "Say why it is being corrected. Somebody will ask.", ok: null };

  /*
   * Only what moved. Each field arrives beside the value it had, and a field
   * that matches is left out of the call entirely - the database touches only
   * the keys it is given, so an untouched field writes nothing and logs
   * nothing. Sending all of them would put a row in the correction log saying
   * a value changed from itself.
   */
  const fields: Record<string, string> = {};
  for (const key of ["amount", "warrant_date", "received_on"] as const) {
    if (!formData.has(key)) continue;
    const now = String(formData.get(key) ?? "").trim();
    const was = String(formData.get(`was_${key}`) ?? "").trim();
    if (now !== was) fields[key] = now;
  }

  /*
   * The letter is compared in capitals. The box takes a lower-case one because
   * people type in lower case, the column's own check says a single capital,
   * and "b" sent against a stored "B" is not a change anybody made - it would
   * put a row in the correction log saying a value changed from itself.
   */
  if (formData.has("claim")) {
    const now = String(formData.get("claim") ?? "").trim().toUpperCase();
    const was = String(formData.get("was_claim") ?? "").trim().toUpperCase();
    if (now !== was) fields.claim = now;
  }

  if (fields.amount !== undefined && !/^\d+(\.\d{1,2})?$/.test(fields.amount)) {
    return { error: "That amount does not look like money.", ok: null };
  }
  if (fields.warrant_date !== undefined && fields.warrant_date !== "" &&
      !/^\d{4}-\d{2}-\d{2}$/.test(fields.warrant_date)) {
    return { error: "That date does not look right.", ok: null };
  }
  if (fields.received_on !== undefined && fields.received_on !== "" &&
      !/^\d{4}-\d{2}-\d{2}$/.test(fields.received_on)) {
    return { error: "That date does not look right.", ok: null };
  }
  /*
   * A letter is changed, not cleared. `correct_payment` writes a blank text
   * field as an empty string, and `payments_claim_is_a_letter` admits null or
   * a single capital and not that - so clearing the box comes back as the
   * constraint's own words, which say nothing anybody can act on. Refused here
   * in a sentence instead. Nobody has asked to take a letter off a payment;
   * if they do, the database is where that belongs, not this box.
   */
  if (fields.claim !== undefined) {
    if (fields.claim === "") {
      return { error: "A billing letter is changed rather than cleared, so put the right one in.", ok: null };
    }
    if (!/^[A-Z]$/.test(fields.claim)) {
      return { error: "A billing letter is one letter, A to Z.", ok: null };
    }
  }
  /*
   * The day can be moved and not cleared.
   *
   * `payment_settles_the_invoice` copies it onto the invoice, and a Paid
   * invoice has to have one, so clearing it on a payment that settles one
   * comes back as "new row for relation invoices violates check constraint
   * invoices_paid_says_so" - which this screen would pass through as-is,
   * because that is what it does with a database refusal. A payment with no
   * invoice behind it can be cleared, and the screen does not offer that
   * either: one box cannot tell the person which of the two they are holding,
   * and nobody has asked for an undated payment.
   */
  if (fields.warrant_date === "") {
    return {
      error: "A payment keeps the day the money arrived. Correct the day rather than clearing it, or take the payment back.",
      ok: null,
    };
  }
  if (Object.keys(fields).length === 0) return { error: "Nothing had changed.", ok: null };

  const { data, error } = await supabase.rpc("correct_payment", {
    p_payment: payment,
    p_fields: fields,
    p_reason: reason,
  });
  if (error) return refusal(error.message);

  done(id);
  const moved = ((data ?? []) as { field: string | null }[])
    .map((c) => c.field)
    .filter(Boolean);
  if (moved.length === 0) return { error: null, ok: "Nothing had changed." };
  return { error: null, ok: `Corrected: ${moved.join(", ")}, with the reason on the record.` };
}

/**
 * The day the service was delivered (0325).
 *
 * Set by the person who did the work, which is why this is the one action on
 * an authorization that does not go through billingHands(): a WSA report is
 * finished by whoever wrote it, a placement is a hire date the job coach
 * knows, and a coaching month closes for the person who ran it. The database
 * decides who may - any member of staff signed in - and refuses a day that
 * has not happened, a day before the authorization began, and a coaching
 * authorization whose months are the thing delivered.
 *
 * Nothing is billed by it. It moves the row from "Waiting for service" to
 * "Delivered, not invoiced", which is the Needs billing list, and after
 * fourteen days of that it is the one thing the practice chases.
 */
export async function markServiceDelivered(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  await requireStaff();
  const supabase = await createClient();
  const id = String(formData.get("auth_id") ?? "");
  const on = String(formData.get("delivered_on") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim();
  if (!id) return { error: "Which authorization?", ok: null };
  if (on && !/^\d{4}-\d{2}-\d{2}$/.test(on)) return { error: "That date does not look right.", ok: null };

  const { error } = await supabase.rpc("set_service_delivered", {
    p_auth: id,
    p_on: on || null,
    p_reason: reason,
  });
  if (error) return refusal(error.message);
  done(id);
  return {
    error: null,
    ok: on ? "Recorded. It is ready to bill." : "Cleared. It is waiting for service again.",
  };
}
