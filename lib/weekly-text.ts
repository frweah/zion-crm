/**
 * The Friday text, written from the assembly layer (reporting spec §3).
 *
 * It was written in the database - `weekly_update_body` and
 * `weekly_update_facts` - and the words it chose were right. What was wrong
 * was where it looked: `weekly_update_facts` reads `lead_matches` and nothing
 * else, so a client whose week held a meeting, a coaching session, an
 * interview being arranged and a start date was told "We have nothing to
 * report from our side" because they had not applied for a job.
 *
 * The classifier that knows what may be said to a client is
 * `lib/period-shape.ts`, in TypeScript, and the whole value of having one is
 * that the Friday text and the counselor report cannot disagree about what is
 * sayable. Writing a second copy of it in SQL would have thrown that away. So
 * the text is written here, from `assembleClientPeriod`'s output, and the
 * drafting moves to the route that already runs on Friday afternoon.
 *
 * Every ruling the SQL body carried is carried here, in the same words:
 *
 *   The client's own copy names the places, numbered; a contact's copy does
 *   not (owner, 24 November 2026). Listing where somebody else's client
 *   applied is the half of the count-not-a-list ruling worth keeping.
 *
 *   The counting sentence counts the list rather than the facts, so the
 *   number and the places under it can never disagree.
 *
 *   With a list, the invitation to reply by number replaces "If anything has
 *   changed, reply to this text": two instructions to reply, one of them
 *   vaguer, is how a person ends up answering neither.
 *
 * Nothing here reads a note body, a contact topic, a task title or a message.
 * It reads the items the assembler built from structured fields, which is the
 * owner's amendment of 7 December 2026 held one layer further out.
 */

import type { ClientPeriod } from "./client-period.ts";
import { forAudience, type PeriodItem } from "./period-shape.ts";
import { PRACTICE_TZ } from "./constants.ts";

/** What a draft needs that is not in the period. */
export type WeeklyTextFor = {
  /** The client's first name, for the greeting and for a contact's copy. */
  clientFirst: string;
  /**
   * The contact's first name where this copy is for a contact who receives
   * updates, and null for the client's own copy. The two differ in more than
   * the greeting: see the numbered list below.
   */
  contactFirst?: string | null;
  /** The next appointment after the week, as a timestamp, where there is one. */
  nextAppointment?: string | null;
  /**
   * An interview that has not happened yet, as a date.
   *
   * Outside the window, so the assembly layer cannot carry it: the period is
   * the week that has gone, and this is the fortnight ahead. It is kept
   * because the old text was right about it - of everything a Friday text
   * says, the interview on Tuesday is the one somebody most wants reminding
   * of.
   */
  nextInterview?: string | null;
};

export type WeeklyItem = { item_no: number; match_id: string | null; label: string };

export type WeeklyText = {
  body: string;
  /** The list as sent, so a reply of "3 NO" is answerable next week. */
  items: WeeklyItem[];
  /**
   * Whether this is the week with nothing in it. Recorded rather than worked
   * out from the body: "did the fallback fire" is the number the spec asks to
   * be counted (test 2), and counting it by matching words in a text message
   * is how a reworded sentence changes a measurement.
   */
  fallback: boolean;
};

/**
 * GSM-safe, the same eight replacements and the same final sweep as
 * `public.sms_plain`. Carried rather than called: the text is built in one
 * place now, and a renderer that has to reach into the database to spell a
 * quotation mark is a renderer that cannot be tested without one.
 */
export function smsPlain(text: string): string {
  return (text ?? "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/ /g, " ")
    .replace(/[^ -~\n]/g, "");
}

/** `public.cut_to`: trimmed, or cut with an ellipsis that fits inside the limit. */
export function cutTo(text: string | null | undefined, max: number): string {
  const t = (text ?? "").trim();
  if (t.length <= max) return t;
  return t.slice(0, Math.max(max - 3, 1)).replace(/\s+$/, "") + "...";
}

const first = (name: string | null | undefined): string => (name ?? "").trim().split(/\s+/)[0] ?? "";

/** "Monday 1 December", the format the texts have always used. */
function sayDay(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  return d.toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

/** "Monday 1 December at 2:30pm", read in the practice's own time zone. */
function sayWhen(stamp: string): string {
  const d = new Date(stamp);
  const day = d.toLocaleDateString("en-US", {
    timeZone: PRACTICE_TZ,
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const time = d
    .toLocaleTimeString("en-US", { timeZone: PRACTICE_TZ, hour: "numeric", minute: "2-digit" })
    .replace(" AM", "am")
    .replace(" PM", "pm");
  return `${day} at ${time}`;
}

/**
 * The most lines a text carries, which is the spec's "2-5 short lines".
 *
 * A cap rather than a selection of five: a client who applied for ten jobs,
 * had two meetings and started a job gets the first five things in the order
 * below, and the rest is what the person approving the draft adds. A text
 * message that runs to fifteen lines is a text nobody reads to the end, and
 * the practice is paying by the segment.
 */
export const MOST_LINES = 5;

/**
 * Which kinds become a line, in the order they are offered.
 *
 * Every kind but `application` is here, and the application is here too - as
 * the numbered list, counted by its own sentence. **The list is exhaustive on
 * purpose.** The fallback fires when a week holds nothing that may be said to
 * a client, and the spec means nothing *in the assembly* - so a kind the
 * renderer has no sentence for would be a week the record holds three things
 * in and the text asks how it went. That is how this was found: a client's
 * week held three job outcomes, the renderer had no line for the kind, and
 * the text read as a quiet week.
 *
 * `check-weekly-text` asks it of every kind in `ITEM_KINDS` rather than of a
 * list written beside this one, because a list written twice is a list that
 * goes stale the week a kind is added.
 *
 * Five kinds - `text`, `task`, `employer`, `assessment`, `service` - are not
 * client-audience anywhere in the assembler today. They have a sentence all
 * the same: a renderer that silently drops a kind is the fault above, and the
 * day one of them is classified for a client is not the day to find out.
 */
const LINE_KINDS = [
  "interview",
  "job_outcome",
  "placement",
  "retention",
  "appointment",
  "meeting",
  "coaching",
  "assessment",
  "service",
  "employer",
  "call",
  "mail",
  "contact",
  "text",
  "task",
  "closure",
] as const;

/**
 * Whether this item is news.
 *
 * A standing fact is not. Three clients' only client item in the week of 30
 * November was their own job, named as standing and dated at the end of the
 * window because that is when the window ends rather than because anything
 * happened - and a text that tells somebody every Friday where they already
 * work is a text that teaches them to ignore the next one. The assembler
 * marks them; this is what the mark is for.
 *
 * An offered item is not news either, and for a harder reason: it is a line
 * nobody has read yet - a General note, an unknown contact method - and the
 * assembly carries it so a person can choose to add it. No renderer may
 * print one.
 */
export const isNews = (i: PeriodItem): boolean => !i.standing && !i.offered;

/**
 * The items this text may say something about.
 *
 * `forAudience` is the gate every renderer goes through, and this one was not
 * going through it: it filtered on `audience === "client"` itself, which is
 * the same answer for two of the three things the gate does and a different
 * answer for the third. An application with no employer to name is left out
 * by `applicationNeedsAnEmployer` - "what they are not is printed" (§3) - and
 * a renderer with its own filter counted four of them into "You applied for 4
 * jobs this week", which is printing them.
 */
const sayable = (period: ClientPeriod): PeriodItem[] =>
  forAudience(period.items, "client").filter((i) => !i.standing);

/**
 * The numbered list: where they applied this week, in the order the SQL
 * function listed them.
 *
 * Ordered by the day and then the employer, capped at twenty, and labelled
 * with the employer alone unless the same employer appears more than once -
 * in which case the title is what tells the two apart, and both are cut so a
 * label cannot run away with the message. `item_no` is the position in this
 * list and nothing else: the reply that arrives next week is resolved against
 * the rows written here, never recomputed, because one more application
 * logged on the Saturday would renumber everything and the client's answer
 * would land on an employer they never rated.
 */
export function numberedList(period: ClientPeriod): WeeklyItem[] {
  const applied = sayable(period)
    .filter((i) => i.kind === "application")
    // An employer to name, and a match to resolve a reply against:
    // `weekly_update_items.match_id` is not null, and a numbered line nobody
    // can answer is worse than a line that is not there.
    .filter((i) => (i.employer ?? "").trim() && i.match_id)
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        (a.employer ?? "").localeCompare(b.employer ?? "") ||
        (a.match_id ?? "").localeCompare(b.match_id ?? ""),
    )
    .slice(0, 20);

  const seen = new Map<string, number>();
  for (const i of applied) {
    const key = (i.employer ?? "").trim().toLowerCase();
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }

  return applied.map((i, n) => {
    const employer = (i.employer ?? "").trim();
    const title = (i.title ?? "").trim();
    const twice = (seen.get(employer.toLowerCase()) ?? 0) > 1;
    return {
      item_no: n + 1,
      match_id: i.match_id ?? null,
      label: smsPlain(
        twice && title ? `${cutTo(employer, 20)} - ${cutTo(title, 14)}` : cutTo(employer, 30),
      ),
    };
  });
}

/**
 * "Harmons, Winco Foods and 2 more places", for the sentence that names where
 * somebody applied without numbering it.
 *
 * Three names at most. A text message that lists ten employers in prose is a
 * text nobody reads to the end, and the count after the names keeps the
 * sentence true.
 */
function placeList(applications: PeriodItem[]): string {
  const names = [...new Set(applications.map((i) => (i.employer ?? "").trim()).filter(Boolean))];
  const shown = names.slice(0, 3).map((n) => cutTo(n, 30));
  const rest = names.length - shown.length;
  if (rest > 0) return `${shown.join(", ")} and ${rest} more place${rest === 1 ? "" : "s"}`;
  if (shown.length === 1) return shown[0];
  return `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
}

/**
 * The text itself.
 *
 * Returns the body, the list as sent, and whether this was a week with
 * nothing in it. Pure: it takes the period and two names and reads no
 * database, so `check-weekly-text` can ask it about a week it made up.
 */
export function weeklyText(period: ClientPeriod, who: WeeklyTextFor): WeeklyText {
  const clientFirst = first(who.clientFirst) || "there";
  const forContact = Boolean(who.contactFirst);
  const greeted = forContact ? first(who.contactFirst) || "there" : clientFirst;

  // "You" to the client, their name to somebody hearing about them.
  const subject = forContact ? clientFirst : "You";
  const has = forContact ? "has" : "have";
  const theirs = forContact ? `${clientFirst}'s` : "Your";

  const mine = sayable(period);
  const applications = mine.filter((i) => i.kind === "application");
  /*
   * The list is written only where it can cover every application this week,
   * and `items` is what gets stored - so a list the body did not print must
   * not be one either. The check found this the hard way: with one of two
   * applications carrying a lead-match row, the body named both places in a
   * sentence and the row written beside it still said item 1 was the matched
   * one. A reply of "1 YES" would have landed on an employer the client was
   * never shown as number one.
   */
  const listable = forContact ? [] : numberedList(period);
  const items = listable.length === applications.length ? listable : [];

  const lines: string[] = [];

  // ── what happened ──────────────────────────────────────────
  if (items.length) {
    // Numbered, and answerable by number, because every application this week
    // has a row the reply can resolve against.
    lines.push(
      items.length === 1
        ? "You applied for one job this week:"
        : `You applied for ${items.length} jobs this week:`,
    );
    lines.push(items.map((i) => `${i.item_no}. ${i.label}`).join("\n"));
  } else if (!forContact && applications.length) {
    /*
     * Named, but not numbered.
     *
     * Most of the practice's applications arrive through the two forms and
     * the notes rather than through a job lead, so they have an employer and
     * no `lead_matches` row - and `weekly_update_items.match_id` is not null,
     * which means a reply of "3 NO" would have nothing to resolve to. The
     * owner's ruling of 24 November is that the client's own copy names the
     * places, so the places are named in a sentence and no number is offered
     * that nobody could answer. Mixing the two would be worse than either:
     * the numbers would not line up with the places under them.
     */
    lines.push(`${subject} applied to ${placeList(applications)} this week.`);
  } else if (applications.length) {
    // A contact's copy counts rather than naming where somebody applied.
    lines.push(
      applications.length === 1
        ? `${subject} applied for one job this week.`
        : `${subject} applied for ${applications.length} jobs this week.`,
    );
  }

  for (const kind of LINE_KINDS) {
    const of = mine.filter((i) => i.kind === kind);
    if (!of.length) continue;
    const day = sayDay(of[0].date);
    const where = (of[0].employer ?? "").trim();
    const them = forContact ? clientFirst : "you";
    switch (kind) {
      case "interview":
        lines.push(
          of.length === 1 ? `${subject} had an interview.` : `${subject} had ${of.length} interviews.`,
        );
        break;
      case "job_outcome":
        /*
         * What came back, without what a staff member wrote about it.
         *
         * The item's own sentence is the counselor report's language - a
         * status, an employer, a job title and sometimes a note typed inside
         * the status - and texting that to a client is the fault this rebuild
         * is for. The employer is theirs to know and the rest is a
         * conversation, so the line says the one and invites the other.
         */
        lines.push(
          of.length === 1 && where
            ? `We heard back from ${where} about ${forContact ? "an" : "your"} application.`
            : `We heard back from ${of.length === 1 ? "one" : of.length} of the places ${them} applied.`,
        );
        break;
      case "placement":
        // A start inside the week. The standing ones are filtered out above,
        // so anything left really began in these seven days.
        lines.push(`${subject} started at ${where || "a new job"} on ${day}.`);
        break;
      case "retention":
        lines.push(`We checked in about ${forContact ? `${clientFirst}'s` : "your"} job on ${day}.`);
        break;
      case "appointment":
        lines.push(
          of.length === 1
            ? `${subject} had an appointment with us on ${day}.`
            : `${subject} had ${of.length} appointments with us this week.`,
        );
        break;
      case "meeting":
        lines.push(
          of.length === 1
            ? `We met ${them} on ${day}.`
            : `We met ${them} ${of.length} times this week.`,
        );
        break;
      case "coaching":
        lines.push(
          of.length === 1
            ? `${subject} had a coaching session on ${day}.`
            : `${subject} had ${of.length} coaching sessions this week.`,
        );
        break;
      case "assessment":
        lines.push(`${subject} had an assessment on ${day}.`);
        break;
      case "service":
        lines.push(`${subject} had a session with us on ${day}.`);
        break;
      case "employer":
        lines.push(
          where
            ? `We talked to ${where} about work for ${them}.`
            : `We talked to an employer about work for ${them}.`,
        );
        break;
      case "call":
        lines.push(`We spoke on ${day}.`);
        break;
      case "mail":
        lines.push(`We emailed ${them} on ${day}.`);
        break;
      case "contact":
        lines.push(`We were in touch on ${day}.`);
        break;
      case "text":
        lines.push(`We texted ${them} on ${day}.`);
        break;
      case "task":
        lines.push(`We finished something on ${forContact ? `${clientFirst}'s` : "your"} case on ${day}.`);
        break;
      case "closure":
        lines.push(`We closed ${forContact ? `${clientFirst}'s` : "your"} case on ${day}.`);
        break;
    }
  }

  // ── and what is next ───────────────────────────────────────
  if (who.nextInterview) {
    lines.push(`${subject} ${has} an interview on ${sayDay(who.nextInterview)}.`);
  }
  if (who.nextAppointment) {
    lines.push(`${theirs} next appointment with us is ${sayWhen(who.nextAppointment)}.`);
  }

  /*
   * The week with nothing in it asks about it rather than announcing it
   * (spec §3: "ask about the previous week rather than claiming silence").
   *
   * The old text said "We have nothing to report from our side" and then
   * asked, which is both - and the half that claims silence is the half that
   * reads as the practice explaining itself. The question is the honest thing
   * on its own: the record is empty, and the person at the other end knows
   * what happened.
   *
   * No numbered list here and so no invitation to answer one: a text asking
   * somebody to reply with a number nobody sent them is worse than a text
   * that asks how they got on.
   */
  if (!lines.length) {
    const asked = forContact
      ? `Hi ${greeted}. How did this week go for ${clientFirst}?`
      : `Hi ${greeted}. How did this week go?`;
    return {
      body: smsPlain(
        `${asked} If anything has changed or you want us to pick something up, text it back.`,
      ),
      items: [],
      fallback: true,
    };
  }

  const opening = forContact
    ? `Hi ${greeted}. Here is this week about ${clientFirst}, from Zion.`
    : `Hi ${greeted}. Here is your week from Zion.`;

  const kept = lines.slice(0, MOST_LINES);
  const closing = items.length
    ? "Reply with the number and YES or NO to tell us if you'd want to work there, or text us a place you'd like us to try."
    : "If anything has changed, reply to this text.";

  return {
    body: smsPlain([opening, ...kept, closing].join("\n")),
    items,
    fallback: false,
  };
}

/**
 * Whether a client gets a Friday text at all (spec §3, the gate added
 * 2026-12-07).
 *
 * A client was drafted an update in the same week their case closure summary
 * went to their counselor. The spec names three conditions: the status is not
 * Active, the record carries a closure recommendation, or a contact-log row
 * in the period says the case was closed.
 *
 * Two of the three are answerable from the record. **A closure recommendation
 * is not**: it was typed into a note, and a note body is the one thing this
 * build may not read (owner, 7 December 2026). So the gate closes what it can
 * see and the practice closes the rest - a closure is recorded by setting the
 * status or logging a Closed contact, and until it is recorded the only thing
 * between that client and a text is the person approving the draft. Nothing
 * sends itself, which is why that is a gap rather than an accident waiting to
 * happen.
 *
 * `closed` is read over the whole history rather than the period: a case
 * closed in October is not reopened by the week rolling over. A later
 * Reactivated line is what puts them back, which is the method the practice
 * already uses.
 */
export function mayDraft(client: {
  status: string;
  /** Whether the record's last closure-or-reactivation line says Closed. */
  closed: boolean;
}): boolean {
  return client.status === "Active" && !client.closed;
}
