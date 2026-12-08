/**
 * Where a PDF is allowed to stop.
 *
 * A document that arrives has exactly two honest endings: it is in the confirm
 * queue with its fields read, or it is in the confirm queue with one sentence
 * saying what a person has to do before it can be confirmed. There is no third
 * ending, and the third ending is what this file exists to make impossible to
 * write by accident.
 *
 * The practice lost 42 authorizations to the third ending. The reader read
 * each one, pulled the V-number out, wrote "V1011567 is not on file: confirm
 * it to create the authorization" into the document's own outcome - and then
 * marked it `Filed`. The queue reads `state = 'Pending'`. So the one document
 * that said out loud it needed confirming was the one document that could
 * never be confirmed, and 22 clients waited, the oldest 86 days.
 *
 * Filing the paper on the client was right and stays: the attachment is there
 * and a person can read it. What was wrong was that filing the paper and being
 * done with it were the same column. They are two facts now - the attachment
 * says the paper is on the client, `state` says whether the queue is finished
 * with it - and only a person sets the second.
 *
 * This supersedes the 10 October 2026 decision to clear the queue in bulk,
 * because the owner has asked for the opposite: a queue that announces itself,
 * oldest first, with an engine item when anything waits past one working day.
 * A queue nobody works is cleared; a queue that is worked is not.
 *
 * No imports, so `scripts/check-no-silent-path.mjs` can run these rules rather
 * than a copy of them that drifts into being right about a rule the reader no
 * longer has.
 */

/**
 * What a person has to do before this document can be confirmed.
 *
 * Null is the ordinary case and means nothing is in the way: the fields were
 * read and somebody confirms them. A reason is not a category - each one names
 * a different next move, and usually a different person:
 *
 *   Scan unreadable           — type it in, or scan it again
 *   No V-number               — find the number, or say there is not one
 *   No client match           — say whose folder this is
 *   Authorization not on file — decide whether an authorization is owed
 *   No file stored            — it arrived empty or would not upload; save it again
 *   Filing failed             — the database refused the write; it is tried again each pass
 *
 * The vocabulary is closed - a check constraint in the database, a type here -
 * because an open one becomes a sentence somebody typed, and then the queue
 * cannot be grouped or counted or sorted oldest-first within a reason, which
 * is the whole of what makes 42 documents findable among 200.
 */
export const STOPPED_BECAUSE = [
  "Scan unreadable",
  "No V-number",
  "No client match",
  "Authorization not on file",
  "No file stored",
  "Too large to keep",
  "Filing failed",
] as const;

export type StoppedBecause = (typeof STOPPED_BECAUSE)[number];

export const isStoppedBecause = (v: unknown): v is StoppedBecause =>
  typeof v === "string" && (STOPPED_BECAUSE as readonly string[]).includes(v);

/**
 * Mail that never became a document at all.
 *
 * A PDF the reader cannot even reach is still a PDF that arrived. Two of these
 * are new and both were silent: a message from somebody who is not a Utah
 * counselor but who attached a PDF anyway (365 such messages in 90 days, and
 * nobody could say whether one of them carried an authorization), and a PDF
 * inside a forwarded message, which Graph hands over as an `itemAttachment`
 * and the old reader counted as "no pdf".
 *
 * Deliberately *not* opened: a forward is not cracked open and read, and a
 * stranger's attachment is not read either. The rule that only utah.gov is
 * acted on is exactly what it was (lib/intake-source.ts), and a forward is a
 * person's job because what is inside one is anybody's guess. What changes is
 * that leaving it alone is now visible instead of silent.
 *
 * `no client on file` and `unreadable` already existed and already meant a
 * person was needed. They were simply on no list.
 */
export const MAIL_NEEDS_A_PERSON = {
  "pdf inside a forward": "Inside a forward",
  "not utah.gov, with a pdf": "Not a Utah sender",
  "no client on file": "No client match",
  unreadable: "Scan unreadable",
} as const;

export type MailDecisionNeedingAPerson = keyof typeof MAIL_NEEDS_A_PERSON;

/**
 * Every decision a message can be recorded under.
 *
 * Here as well as in the database because the reader hands one of these to the
 * route as a string, and a string the route accepts but the constraint refuses
 * fails at the far end of a cron run where nobody reads it. The check holds the
 * two lists to each other.
 */
export const MAIL_DECISIONS = [
  "not utah.gov",
  "not utah.gov, with a pdf",
  "no pdf",
  "pdf inside a forward",
  "referral",
  "referral re-sent",
  "authorization",
  "authorization attached",
  "no client on file",
  "ambiguous name",
  "other",
  "unreadable",
] as const;

export type MailDecision = (typeof MAIL_DECISIONS)[number];

export const mailNeedsAPerson = (decision: string): boolean =>
  Object.prototype.hasOwnProperty.call(MAIL_NEEDS_A_PERSON, decision);

/** What the queue calls a row with nothing in its way. */
export const READY_TO_CONFIRM = "Ready to confirm";

/**
 * The sentence a row shows. One line, naming the thing and the next move,
 * which is the house rule for anything that reports a problem.
 */
export const WHAT_TO_DO: Record<StoppedBecause, string> = {
  "Scan unreadable": "Type it in, or scan it again",
  "No V-number": "Find the number on the paper, or say there is not one",
  "No client match": "Say whose folder this is",
  "Authorization not on file": "Confirm it to create the authorization",
  "No file stored": "It arrived empty or would not upload — save it again on the machine",
  "Too large to keep": "Scan it again at a lower resolution",
  "Filing failed": "It is tried again on every pass — tell the administrator if it stays here",
};
