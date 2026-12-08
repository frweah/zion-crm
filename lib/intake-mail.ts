import "server-only";
import { listMessages, listAttachments, fetchAttachment } from "@/lib/mail";
import { replyOwn, sendNew } from "@/lib/mail-send";
import { isFromUtahGov, looksLikeEndOfDay } from "@/lib/intake-source";

/**
 * Reading service@ for the intake, and thanking the counselor.
 *
 * Here rather than in the route for the reason lib/sync.ts exists: a module
 * that holds a mail token does not also hold a database client. It reads, it
 * hands each PDF to a handler, and it does what the handler says about the
 * reply - so the deciding and the recording happen on the other side of a
 * callback, where a mistake cannot be a mail bug writing to a client's record.
 *
 * It is the one place in the system that sends mail without somebody pressing
 * Send, and it can say two things and no others: THANKS, in reply to a
 * document that arrived (Rule 4), and a nudge whose words it is handed
 * (Rule 6). It composes neither - THANKS is a constant and the nudge is built
 * in the database beside the rule that decides a nudge is owed, for the same
 * reason the notifications are. The check in scripts/check-mail.mjs holds this
 * file to exactly that, rather than trusting it with mail in general.
 */
export const THANKS = "Received, thank you.";

/**
 * Thank the counselor for a document, which is the whole of Rule 4.
 *
 * The one reply call in the system, so there is one place that can be read to
 * see what an automated reply says. Called from the sweep below when a
 * document is filed on arrival, and from the intake route when a scan is filed
 * later - the counselor who sent a scan is owed the same thanks, just not
 * until it could be read.
 */
export async function replyToCounselor(token: string, messageId: string): Promise<void> {
  await replyOwn(token, messageId, THANKS, false);
}

export type IntakeMessage = {
  id: string;
  from: string;
  subject: string;
  receivedAt: string;
};

export type IntakePdf = { name: string; size: number; bytes: Uint8Array };

/**
 * What the caller does with what arrives.
 *
 * `pdf` returns whether the counselor should be thanked for this document. It
 * returns rather than sends, because whether a reply is owed is a fact about
 * the record - one per document, a re-send getting the same reply - and the
 * database is what knows it.
 */
export type IntakeHandler = {
  /**
   * An end-of-day report, sent by email instead of filled in on the CRM.
   *
   * Answers whether it was filed, which is only true when the sender is a
   * member of staff. A false answer means it was not one of ours and the
   * message goes on to the ordinary gate below, untouched — so this branch
   * can only ever add, and the utah.gov rule is exactly what it was.
   */
  endOfDay(message: IntakeMessage, pdfs: IntakePdf[]): Promise<{ filed: boolean }>;
  skipped(
    message: IntakeMessage,
    decision: "not utah.gov" | "not utah.gov, with a pdf" | "no pdf" | "pdf inside a forward",
    detail: string,
  ): Promise<void>;
  pdf(message: IntakeMessage, pdf: IntakePdf): Promise<{ reply: boolean }>;
  failed(message: IntakeMessage, pdf: IntakePdf, detail: string): Promise<void>;
};

const isPdf = (a: { name: string; contentType: string }) =>
  /pdf/i.test(a.contentType) || /\.pdf$/i.test(a.name);

/**
 * A forwarded message, which may have a PDF inside it.
 *
 * Not opened. Graph will hand over an embedded message, but what is inside
 * somebody's forward - which of three attachments is the authorization, whose
 * client it is about, whether the forward is even about a client - is a
 * person's judgement, and a reader that guessed at it would be the referral
 * reader creating a client called "The assessment is due" all over again.
 * Recorded, handed over, left alone.
 */
const isAForward = (a: { kind: string }) => a.kind === "item";

export async function readIntakeMailbox(
  token: string,
  mailbox: string | null,
  handler: IntakeHandler,
  limit = 40,
): Promise<{ lookedAt: number; replied: number; pdfs: number }> {
  const messages = await listMessages(token, { mailbox, folder: "inbox", top: limit });
  let replied = 0;
  let pdfs = 0;

  for (const m of messages) {
    const message: IntakeMessage = {
      id: m.id,
      from: m.from?.address ?? "",
      subject: m.subject,
      receivedAt: m.receivedAt,
    };

    /**
     * A day somebody emailed in, before the ordinary gate.
     *
     * Deliberately first, and deliberately unable to loosen anything: it
     * files only when the sender is on the staff list, and when it does not
     * file, the message falls straight through to the gate below as though
     * this branch were not here.
     */
    if (looksLikeEndOfDay(message.subject)) {
      const theirs = m.hasAttachments ? await listAttachments(token, mailbox, m.id) : [];
      const files: IntakePdf[] = [];
      for (const a of theirs.filter(isPdf)) {
        try {
          const response = await fetchAttachment(token, mailbox, m.id, a.id);
          if (!response.ok) continue;
          files.push({ name: a.name, size: a.size, bytes: new Uint8Array(await response.arrayBuffer()) });
        } catch {
          // A day whose attachment will not come down is still a day: it is
          // filed without it, and the reminder is what matters.
        }
      }
      const { filed } = await handler.endOfDay(message, files);
      if (filed) continue;
    }

    // What is attached is now read before the sender is judged, which is the
    // one change of order in this file and the reason for it: "not utah.gov"
    // used to be answered without ever asking whether a PDF had arrived. 365
    // messages got that answer in ninety days and nobody could say whether
    // one of them carried an authorization. The rule itself has not moved —
    // nothing from outside Utah is read, parsed or filed — but a stranger who
    // attached a PDF is now on a list instead of being a fact nobody has.
    const attachments = m.hasAttachments ? await listAttachments(token, mailbox, m.id) : [];
    const wanted = attachments.filter(isPdf);
    const forwards = attachments.filter(isAForward);

    if (!isFromUtahGov(message.from)) {
      const carried = wanted.length + forwards.length;
      await handler.skipped(
        message,
        carried > 0 ? "not utah.gov, with a pdf" : "not utah.gov",
        carried > 0 ? `left alone, and it has ${carried} attachment(s) a person should look at` : "left alone",
      );
      continue;
    }

    if (wanted.length === 0) {
      // A forward gets its own answer rather than being counted as nothing. A
      // counselor who forwards an authorization has sent it; the reader simply
      // cannot reach it.
      if (forwards.length > 0) {
        await handler.skipped(
          message,
          "pdf inside a forward",
          `${forwards.length} forwarded message(s) attached — open it and file what is inside`,
        );
        continue;
      }
      await handler.skipped(message, "no pdf", `${attachments.length} attachment(s), none a PDF`);
      continue;
    }

    for (const a of wanted) {
      let bytes: Uint8Array;
      try {
        const response = await fetchAttachment(token, mailbox, m.id, a.id);
        if (!response.ok) throw new Error(`the attachment could not be fetched (${response.status})`);
        bytes = new Uint8Array(await response.arrayBuffer());
      } catch (err) {
        await handler.failed(
          message,
          { name: a.name, size: a.size, bytes: new Uint8Array() },
          err instanceof Error ? err.message : "the attachment could not be fetched",
        );
        continue;
      }

      const pdf: IntakePdf = { name: a.name, size: a.size, bytes };
      pdfs += 1;
      try {
        const { reply } = await handler.pdf(message, pdf);
        if (reply) {
          await replyToCounselor(token, m.id);
          replied += 1;
        }
      } catch (err) {
        await handler.failed(message, pdf, err instanceof Error ? err.message : "failed");
      }
    }

    // A message can carry both: two authorizations attached and a third
    // forwarded on underneath. The attached ones are filed above; the forward
    // is still something only a person can open, and the message's own row
    // already belongs to the PDFs, so this says so separately.
    if (forwards.length > 0) {
      await handler.skipped(
        message,
        "pdf inside a forward",
        `${forwards.length} forwarded message(s) attached as well — open it and file what is inside`,
      );
    }
  }

  return { lookedAt: messages.length, replied, pdfs };
}

/**
 * The nudge to a counselor about a referral with no authorization (Rule 6).
 *
 * The words arrive already written - `referrals_without_authorization` builds
 * them beside the rule that decides a nudge is owed - so there is one place
 * that says what the practice says. Margaret is copied in, which is the
 * brief's instruction and also what makes an automated email answerable: the
 * reply comes back to a person who knows the case.
 */
export async function sendReferralNudge(
  token: string,
  to: string,
  cc: string[],
  subject: string,
  body: string,
): Promise<void> {
  if (!to.trim()) throw new Error("a nudge with nobody to send it to");
  if (!body.trim()) throw new Error("a nudge with no words in it");
  await sendNew(token, { to: [to], cc, subject, text: body });
}
