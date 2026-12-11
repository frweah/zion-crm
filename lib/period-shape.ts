/**
 * What a period of the record is made of, and who each piece of it is for.
 *
 * No imports and no database, for the same reason `lib/report-shape.ts` has
 * none: `scripts/check-client-period.mjs` has to be able to run these rules
 * over made-up rows before every build. The rules are the valuable part of
 * the reporting rebuild - three surfaces read one classifier so that what may
 * be said to a client cannot drift from what may be said to a counselor - and
 * a rule that only `lib/client-period.ts` can run is a rule nothing checks.
 *
 * Everything here is measured rather than guessed. The spec of 7 December
 * 2026 counted the practice's own columns before naming a single key, and
 * found the obvious design wrong twice:
 *
 *   `contact_log.category` is null on 545 of 557 rows, so it cannot carry the
 *   administrative/service distinction. `contact_log.method` can: 449 of
 *   those rows say "End of day report".
 *
 *   `contact_log` is not a conversation record. It is four fifths one staff
 *   member's end-of-day report, written one row per client per task. That is
 *   the whole reason November's monthly reports told counselors that Zion had
 *   uploaded some documents and submitted an invoice.
 *
 * So the admin marker is the method, the service grouping and the audience
 * come off `notes.category`, and a task the system wrote is not evidence of
 * anything being done for anybody.
 */

// ── who a piece of the record is for ──────────────────────────

/**
 * Three audiences, decided 7 December 2026, and every item gets exactly one.
 *
 *   client     may appear in the Friday text
 *   counselor  may appear in a weekly or monthly report
 *   internal   never leaves the CRM
 *
 * `client` is a subset of what a counselor may see rather than a separate
 * list, so a renderer for the counselor takes `client` and `counselor`
 * together and the Friday text takes `client` alone. An item is never
 * promoted: the narrowest audience its source and kind allow is the one it
 * keeps.
 */
export const AUDIENCES = ["client", "counselor", "internal"] as const;
export type Audience = (typeof AUDIENCES)[number];

/** Whether this audience may read something classified for that one. */
export function audienceAdmits(reader: Audience, item: Audience): boolean {
  if (item === "internal") return false;
  if (reader === "internal") return true;
  if (reader === "counselor") return true;
  return item === "client";
}

// ── the administrative marker on a contact ────────────────────

/**
 * The contact-log methods that are the practice writing about its own
 * paperwork, and are never a narrative source.
 *
 * Measured 7 December 2026: 449 of 557 rows, 272 of them in November, are
 * "End of day report" - one row per client per task mentioned, by one staff
 * member, covering fifteen clients. The other five are the system writing
 * about itself: a report went out, a bill went in, a stage moved, an
 * authorization arrived, a client left the board.
 *
 * Excluded as a *narrative* source and not deleted. The end-of-day rows with
 * nothing behind them on the client record are surfaced to staff instead -
 * see the view `end_of_day_without_note` (0432), which is the one place that
 * rule lives - because discarding them quietly is how real work disappears
 * from the record.
 */
export const ADMIN_CONTACT_METHODS = [
  "End of day report",
  "Report sent",
  "Billing submitted",
  "Stage change",
  "Authorization received",
  "Off the board",
] as const;

/**
 * The methods that do say something about the service.
 *
 * Six, and between them and the list above every one of the twelve methods
 * on file today is accounted for. A method in neither list is new since this
 * was written, and `audienceForContact` sends it to the approver to read
 * rather than guessing - a new system-written method would otherwise walk
 * straight into a client's text message.
 */
export const NARRATIVE_CONTACT_METHODS = [
  "Appointment",
  "Voicemail",
  "Email sent",
  "Email",
  "Closed",
  "Reactivated",
] as const;

const trim = (v: string | null | undefined): string => (v ?? "").trim();

export function contactMethodIsAdmin(method: string | null | undefined): boolean {
  return (ADMIN_CONTACT_METHODS as readonly string[]).includes(trim(method));
}

/**
 * A client's own appointment is the one contact method they hear about.
 *
 * Everything else on the keep-list is either about the practice's dealings on
 * their behalf or about their case moving, which is the counselor's business
 * and not a line in a text message. "We emailed somebody about you" tells a
 * client nothing they can act on, and "your case was closed" is not news to
 * break by text.
 */
const CONTACT_AUDIENCE: Record<string, Audience> = {
  Appointment: "client",
  Voicemail: "counselor",
  "Email sent": "counselor",
  Email: "counselor",
  Closed: "counselor",
  Reactivated: "counselor",
};

/**
 * Who a contact-log row is for, or nothing where it is not a narrative source
 * at all.
 *
 * The second return value is whether a person has to read it before it counts
 * - an unknown method - which is the same answer `audienceForNote` gives a
 * General note and for the same reason.
 */
export function audienceForContact(method: string | null | undefined): {
  audience: Audience | null;
  needsReading: boolean;
} {
  const m = trim(method);
  if (contactMethodIsAdmin(m)) return { audience: null, needsReading: false };
  const known = CONTACT_AUDIENCE[m];
  if (known) return { audience: known, needsReading: false };
  return { audience: "counselor", needsReading: true };
}

// ── what a note says, and who it is for ───────────────────────

/**
 * Who an ordinary note is visible to - and why that is not the reporting
 * gate, measured 7 December 2026.
 *
 * `lib/report-period.ts` counted a note narrowed below these four as
 * `withheld`: it printed the note's type and date with "note held back, on
 * the client record" in place of its words, and a count at the end of the
 * report. §2 of the spec removes both, and the measurement says why it has
 * to.
 *
 * 440 of the practice's 1,082 notes are narrowed below these four, and almost
 * none of them was narrowed on purpose. `visible_roles` records which screen
 * wrote the note:
 *
 *   Admin+Job Search  272 - the job board's own notes, 167 of them
 *                           applications
 *   Admin+Reports     131 - notes written from the Reports screen, mostly
 *                           meetings
 *   Admin+Case Manager  4 - of which 3 are the Personal notes, narrowed by
 *                           the database whatever the screen asked for
 *
 * So the old gate called two fifths of the record "held back", and the four
 * notes it suppressed in a November report were ordinary notes written from
 * the wrong screen. That is the fault §2 names: a report that announces its
 * own redactions tells the counselor there is something they are not seeing.
 *
 * What replaces it is narrower and stronger. No sentence anywhere is built
 * from a note body, so a note's words cannot reach a report by any route, and
 * the question "may these words be copied" no longer arises. What is left is
 * the bare fact - a meeting, on a date - which is what a counselor is owed.
 * `Personal` is the marker for a note that is not part of the account of a
 * service at all, and `audienceForNote` asks it first.
 *
 * Kept as a constant and exported because `check-client-period` asserts that
 * the roles are *not* used as the audience gate, which is a rule worth
 * holding: putting the old conditional back is a one-line change that would
 * quietly empty two fifths of every report again.
 */
export const NOTE_IS_FOR = ["Admin", "Job Search", "Reports", "Billing"] as const;

/**
 * The category that means "on the record because we need it, and nobody
 * else's business".
 *
 * Three rows today. The rule holds at three the same as at three hundred: it
 * is the implementation of "service notes in, personal notes out" and it is
 * checked before anything else, so no later rule can promote one.
 */
export const PERSONAL_CATEGORY = "Personal";

/**
 * The note categories that speak to a counselor, which is all of them bar
 * one. Fully populated - 1,082 rows, no nulls, measured 7 December 2026 - and
 * it maps onto `authorizations.service_type`, so the same column carries the
 * audience and the service grouping.
 */
export const COUNSELOR_CATEGORIES = [
  "Job coaching",
  "Job placement",
  "Job development",
  "Job search",
  "Assessment",
  "Life skills",
  "General progress",
] as const;

/**
 * The note types that are a thing that happened to the client, in their own
 * week, which they can be told about.
 *
 * An application and an interview are the client's own business. A meeting or
 * a coaching session is an appointment they attended. None of these carries
 * an opinion: the sentence a renderer builds from one says what happened and
 * on what date, and never what the staff member thought of it, which is the
 * line §2 of the spec draws - "not staff observations about the client,
 * however positive".
 */
export const CLIENT_NOTE_TYPES = [
  "Application submitted",
  "Interview",
  "Coaching session",
  "Meeting",
] as const;

/**
 * The types that are service delivery, and the counselor's business alone.
 *
 * Employer contact is here rather than above on purpose. Job development is
 * named in §2 as the counselor's, and a text saying "we spoke to an employer
 * about you" with no employer named gives a client nothing to act on, while
 * naming one turns a weekly check-in into a report on a negotiation they are
 * not part of.
 */
export const COUNSELOR_NOTE_TYPES = [
  "Employer contact",
  "Counselor contact",
  "Job search",
  "Phone call",
  "No-show / not responding",
] as const;

/**
 * The catch-all. 255 rows, and the spec says it plainly: it "needs reading -
 * it is the catch-all and holds both substance and admin".
 *
 * So it is never classified by this file and never auto-included by a
 * renderer. It goes to the person approving the draft as something to add,
 * which is the owner's amendment of 7 December 2026: a General note may reach
 * a counselor because somebody chose to put it there, and never because a
 * classifier guessed.
 */
export const NEEDS_READING_NOTE_TYPE = "General";

/**
 * The types that reach a counselor because somebody put them there.
 *
 * General, and the two types ruling 4 added. The owner's choice of 11
 * December 2026 on the barrier was the one the brief said was worth arguing
 * about: a barrier is the counselor's business either way, and the question
 * was whether a renderer includes it on its own. It does not. It is treated
 * the way a General note is treated under the amendment of 7 December - it
 * reaches a counselor because a person chose to put it there, and never
 * because a classifier guessed.
 *
 * A worksite visit is here for a plainer reason. Its body is six ratings of
 * somebody's attendance, grooming and work beside a staff member's account of
 * watching them do it, which is exactly what section 2 keeps out of anything
 * rendered automatically. USOR 93 reads those ratings as numbers, which is a
 * different path and a form a person signs.
 *
 * This is a list rather than the fallback below doing the same thing by
 * accident. An unlisted type already lands on counselor and needs-reading, so
 * both of these would have behaved correctly while nothing said they should -
 * and the first time somebody moved one into COUNSELOR_NOTE_TYPES thinking it
 * had been forgotten, a month's barriers would have started rendering
 * themselves.
 */
export const NEEDS_READING_NOTE_TYPES = [
  NEEDS_READING_NOTE_TYPE,
  "Barrier",
  "Worksite visit",
] as const;

export function audienceForNote(note: {
  category?: string | null;
  type?: string | null;
}): { audience: Audience; needsReading: boolean } {
  // First, and before anything else can have an opinion.
  if (trim(note.category) === PERSONAL_CATEGORY) {
    return { audience: "internal", needsReading: false };
  }
  const type = trim(note.type) || NEEDS_READING_NOTE_TYPE;
  if ((NEEDS_READING_NOTE_TYPES as readonly string[]).includes(type)) {
    return { audience: "counselor", needsReading: true };
  }
  if ((CLIENT_NOTE_TYPES as readonly string[]).includes(type)) {
    return { audience: "client", needsReading: false };
  }
  if ((COUNSELOR_NOTE_TYPES as readonly string[]).includes(type)) {
    return { audience: "counselor", needsReading: false };
  }
  // A type this file has not heard of. Same answer as an unknown contact
  // method: somebody reads it, nothing assumes it.
  return { audience: "counselor", needsReading: true };
}

// ── the tasks that are not evidence of anything ───────────────

/**
 * A task the system wrote about itself.
 *
 * `source_kind` non-null means the system generated it, and nearly all of
 * those are administrative: 179 "text_unanswered", 61
 * "service_not_delivered", then invoices, clocks, authorizations and stage
 * requests. Only the 316 manually created tasks are candidates for a report
 * at all, and those still have to pass the audience test.
 *
 * A completed `text_unanswered` task in a client's Friday text would read as
 * "we noticed you did not reply to us", which is the single worst sentence
 * this rebuild could produce. Both columns are asked because either one being
 * set is enough: `system_generated` is the older flag and `source_kind` the
 * one that says which system wrote it.
 */
export function taskIsTheSystemTalking(task: {
  source_kind?: string | null;
  system_generated?: boolean | null;
}): boolean {
  return Boolean(trim(task.source_kind) || task.system_generated);
}

/**
 * The work-session categories that are not service delivery.
 *
 * Hours are internal in every case - §4 keeps them in the weekly report for
 * billing reconciliation and §5 keeps them out of the counselor's report
 * entirely - but a staff member's admin and documentation time is not even
 * that, so it is not added up here. A null category is counted: 73 rows have
 * none, and guessing they are admin would quietly shrink the practice's own
 * figure.
 */
export const HOURS_NOT_SERVICE = ["admin", "documentation"] as const;

export function hoursAreService(category: string | null | undefined): boolean {
  return !(HOURS_NOT_SERVICE as readonly string[]).includes(trim(category).toLowerCase());
}

// ── an item of the record ─────────────────────────────────────

/** Where an item was read from. Kept on the item so a renderer can group by it. */
export const ITEM_SOURCES = [
  "contact_log",
  "notes",
  "sms_messages",
  "mail_log",
  "lead_matches",
  "job_status_history",
  "tasks",
  "placements",
  "work_sessions",
  "recordings",
  "clients",
  // The calendar, read for its days only: an Outlook title is written by
  // whoever made the invitation, so it is prose and is not selected.
  "calendar_events",
] as const;
export type ItemSource = (typeof ITEM_SOURCES)[number];

export const ITEM_KINDS = [
  "application",
  "interview",
  "job_outcome",
  "placement",
  "retention",
  "appointment",
  "coaching",
  "meeting",
  "employer",
  "contact",
  "text",
  "mail",
  "call",
  "task",
  "assessment",
  "service",
  "closure",
] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export type PeriodItem = {
  source: ItemSource;
  /** The date the record gives it, as YYYY-MM-DD. */
  date: string;
  kind: ItemKind;
  /**
   * The sentence a renderer may print, built by `sentenceFor` from structured
   * fields alone.
   *
   * Never a note body, a contact topic, a task title, a text message or a
   * transcript. The owner's amendment of 7 December 2026: "summarize means
   * fixed sentences from structured fields. No free-text note body is
   * auto-included and no AI call is made over client data."
   */
  text: string;
  /** The authorized service this belongs under, where one can be named. */
  service: string | null;
  audience: Audience;
  /** True where the fact was already true when the period began. */
  standing: boolean;
  /**
   * Something a person has to read before it says anything - a General note,
   * an unknown method, a hand-written task.
   *
   * An offered item is in the assembly so that the screen can put it in front
   * of the approver as one line to add. **No renderer may print one.**
   * `check-client-period` asserts that, because the whole fault this rebuild
   * is fixing was content reaching a counselor that nobody chose to send.
   */
  offered: boolean;
  /** The employer, where the item is about one. Named in a client's own text. */
  employer?: string | null;
  /**
   * The job title, on an application.
   *
   * Kept beside the employer rather than only folded into the sentence: the
   * Friday text's numbered list labels an application with the employer
   * alone, and with the title as well where the same employer appears twice
   * in one week - which it cannot do from a finished sentence. It is a job
   * title off `job_leads`, which the practice already prints to clients, not
   * anything written about a client.
   */
  title?: string | null;
  /** The application this is about, so a numbered reply can resolve to it. */
  match_id?: string | null;
  /** Hours, on a work-session item and nowhere else. */
  hours?: number;
};

// ── the fixed sentences ───────────────────────────────────────

/**
 * A date as a sentence wants it. Noon UTC so a date-only string is not
 * dragged back a day by the machine's offset, the same trap
 * `lib/report-period.ts` sidesteps the same way.
 */
export function sayDate(iso: string): string {
  return new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "America/Denver",
    day: "numeric",
    month: "long",
  });
}

/**
 * What an item says, from its kind and its structured fields.
 *
 * One function, so that the Friday text, the weekly report and the monthly
 * report cannot describe the same row two ways. Every branch is a template
 * with values dropped into it: there is no path here that copies staff
 * writing, which is what makes it safe to render the result to a client
 * without a person reading every word first.
 *
 * A recording is the clearest case of the rule. The owner's amendment: "at
 * most 'call on <date>'. Transcripts and audio never leave the record."
 */
export function sentenceFor(item: {
  kind: ItemKind;
  date: string;
  employer?: string | null;
  title?: string | null;
  status?: string | null;
  service?: string | null;
  direction?: string | null;
}): string {
  const on = sayDate(item.date);
  const where = trim(item.employer) || "an employer";
  const role = trim(item.title);
  const place = role ? `${where} - ${role}` : where;

  switch (item.kind) {
    case "application":
      // An application with no employer is not rendered at all - see
      // `applicationNeedsAnEmployer`. This branch is reached only where one
      // is named, and the name is the point of the line.
      return `Applied to ${place} on ${on}`;
    case "interview":
      return trim(item.employer) ? `Interview with ${where} on ${on}` : `Interview on ${on}`;
    case "job_outcome": {
      // The typed status is read for its meaning and then dropped (§2). What
      // it could not read is "Update", never the words somebody typed.
      const said = outcomeOf(item.status);
      return `${said ? OUTCOME_SAID[said] : "Update"} - ${place}, ${on}`;
    }
    case "placement":
      return `Started at ${place} on ${on}`;
    case "retention": {
      // A retention status comes from the structured check, not from a note,
      // but it is read the same way: a sentence a report prints is one of
      // the five words or none of them.
      const said = outcomeOf(item.status);
      return `${said && said !== "waiting" ? OUTCOME_SAID[said] : "Retention check"} - ${where}, ${on}`;
    }
    case "appointment":
      return `Appointment on ${on}`;
    case "coaching":
      return `Coaching session on ${on}`;
    case "meeting":
      return `Meeting on ${on}`;
    case "employer":
      return trim(item.employer) ? `Employer contact - ${where}, ${on}` : `Employer contact on ${on}`;
    case "call":
      return `Call on ${on}`;
    case "text":
      return item.direction === "in" ? `Text received on ${on}` : `Text sent on ${on}`;
    case "mail":
      return item.direction === "in" ? `Email received on ${on}` : `Email sent on ${on}`;
    case "contact":
      return `Contact on ${on}`;
    case "task":
      return `Task completed on ${on}`;
    case "assessment":
      return `${trim(item.status) || "Assessment"} on ${on}`;
    case "service":
      return `${trim(item.service) || "Service"} delivered on ${on}`;
    case "closure":
      return `Case closed on ${on}`;
  }
}

// ── standing facts, and saying one twice ──────────────────────

/**
 * Whether a fact was already true when the period began.
 *
 * A placement that started in October is standing in November and belongs in
 * the status line once, not in each of five weeks. November's reports stated
 * the same placement six times - 1, 8, 15, 22, 29 and 30 November - because
 * the weekly assembly re-stated it per week and nothing collapsed them.
 */
export function isStanding(startedOn: string | null | undefined, from: string): boolean {
  const start = trim(startedOn).slice(0, 10);
  return Boolean(start) && start < from.slice(0, 10);
}

/**
 * The key two rows of the same fact share.
 *
 * The same fact arrives through two tables often enough to be the rule rather
 * than the exception: an appointment filed from To file is a contact-log row
 * and a calendar event, an application is a `lead_matches` row and a note of
 * type "Application submitted". Collapsed on the date and the sentence,
 * which is what the spec asks for - (date, client, normalized text) - with
 * the client implied because an assembly is one client's.
 *
 * The sentence rather than the source text, which is what makes this work at
 * all: two tables describing one appointment in two staff members' words do
 * not collapse, and two fixed sentences about it are the same string.
 */
export function dedupeKey(item: Pick<PeriodItem, "date" | "text">): string {
  return `${item.date.slice(0, 10)}|${item.text.trim().toLowerCase().replace(/\s+/g, " ")}`;
}

/**
 * One line per fact, keeping the first and the narrowest.
 *
 * Where two rows collapse, the kept one takes the narrower audience of the
 * two - so an appointment that is a client's business through one table does
 * not become counselor-only through another - and keeps `standing` if either
 * said so. Keeping the wider audience would be a quiet promotion, which is
 * the one direction this classifier must never move in.
 */
export function collapse(items: PeriodItem[]): PeriodItem[] {
  const held = new Map<string, PeriodItem>();
  for (const item of items) {
    const key = dedupeKey(item);
    const seen = held.get(key);
    if (!seen) {
      held.set(key, { ...item });
      continue;
    }
    /*
     * The narrower of the two, said once.
     *
     * It was said twice until the fault injection of 7 December 2026 could
     * not make it fail: one of the two branches set `client` where the held
     * item was already `client`, so it did nothing, and the branch that did
     * the work was the one after it. Two conditionals where one of them is
     * dead is a rule nothing can be proven about - the harness swapped the
     * live branch for the dead one and the check stayed green.
     */
    if (item.audience === "internal" || seen.audience === "internal") {
      seen.audience = "internal";
    } else if (item.audience === "client" || seen.audience === "client") {
      seen.audience = "client";
    }
    seen.standing = seen.standing || item.standing;
    seen.offered = seen.offered && item.offered;
    seen.employer = seen.employer ?? item.employer;
    seen.match_id = seen.match_id ?? item.match_id;
  }
  return [...held.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/**
 * An application is its employer, and an application with no employer is not
 * a line anybody can read.
 *
 * Measured 7 December 2026, and it is the largest thing the first run of the
 * acceptance tests found: since 1 November the practice has recorded **91
 * applications as notes and 3 on the job board**. 69 of the 70 note-days have
 * no board row within two days of them. The employer, the job title, the
 * salary and the outcome are all in the note's text, in a template somebody
 * types by hand, and `lead_matches` - the one source the Friday text has ever
 * read - holds three rows for five weeks of work.
 *
 * So "Applied to an employer on 4 December" is what a strict reading of the
 * structured fields can say about most of the practice's job search, and it
 * is worse than saying nothing: it tells a client their week was spent on
 * somebody unnamed. Those items are offered to the approver instead, who can
 * see the note. What they are not is printed, and what they are not is
 * dropped.
 */
export function applicationNeedsAnEmployer(item: {
  kind: ItemKind;
  employer?: string | null;
}): boolean {
  return item.kind === "application" && !trim(item.employer);
}

/**
 * The items a given reader may be shown, in date order, offers left out.
 *
 * The one gate every renderer goes through. A renderer that filtered by
 * audience itself would be a fourth copy of the rule, and the three surfaces
 * disagreeing about what a client may read is the fault this file exists to
 * prevent.
 */
export function forAudience(items: PeriodItem[], reader: Audience): PeriodItem[] {
  return items.filter(
    (i) => !i.offered && !applicationNeedsAnEmployer(i) && audienceAdmits(reader, i.audience),
  );
}

/** The items a person is asked about before they go in, by `kind` and date. */
export function offers(items: PeriodItem[]): PeriodItem[] {
  return items.filter((i) => i.offered && i.audience !== "internal");
}

// ── the logging gap ───────────────────────────────────────────
//
// There is deliberately no rule here.
//
// An end-of-day entry with nothing on the client record behind it is a flag
// on Home -> Today and an item on `ClientPeriod.gaps`, and both of them read
// one implementation: the view `end_of_day_without_note`, as 0432 left it.
//
// This file used to hold a second copy, `endOfDayNeedsANote`, back when the
// rule was a number of days and `check-client-period` could hold the two to
// the same number. The rule is now about words - a note answers an entry when
// it shares one with it - and prebuild has no database to ask, so a copy here
// would be a second answer nobody could compare. `verify_the_end_of_day_gaps`
// proves the one that exists.

// ── applications that were typed into a note ──────────────────

/**
 * How far either side of the period the application notes are read.
 *
 * The parser in `lib/application-notes.ts` takes the application's date from
 * the template's own date line, not from when the note was typed, which means
 * a block inside the period can sit in a note typed outside it. Five of the
 * practice's application notes were typed on 7 December 2026 and carry
 * applications from 8 October to 3 December.
 *
 * So the read is widened and the *block* date decides what belongs to the
 * period. Forward by more than back, because typing up a fortnight of job
 * search at the end of the month is the habit that produced this, and nobody
 * has ever logged an application before making it.
 *
 * The numbers are measured rather than guessed. Of the 150 applications on
 * file at 7 December 2026, 116 carry a date other than their note's: the
 * median is one day later, 18 are more than a week later, and the furthest is
 * **60 days**. So 90 days forward, which is the furthest seen with half again
 * on top; 14 back, which is slack for a note dated a day or two before the
 * paste it holds. The cost of the forward window is one indexed read on one
 * client, and the cost of it being too short is an application that quietly
 * never appears in any report.
 */
export const NOTE_TYPED_EARLIER_DAYS = 14;
export const NOTE_TYPED_LATER_DAYS = 90;

/** A date, moved by whole days, as YYYY-MM-DD. */
export function shiftDay(iso: string, days: number): string {
  const at = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(at)) return iso.slice(0, 10);
  return new Date(at + days * 86400000).toISOString().slice(0, 10);
}

/**
 * How close two records of an application have to be to be one application.
 *
 * The job board and a note are both records of the same act, and the two
 * dates are rarely the same day: the board is dated when the application went
 * in and the note when somebody wrote it up. Two days, which is the same
 * window the end-of-day rule uses and for the same reason - Friday's writing
 * up of Thursday's work is the ordinary case.
 */
export const SAME_APPLICATION_DAYS = 2;

export function sameApplicationDay(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  // A missing date is not the same application. Both callers guard this
  // already; a classifier that throws on a null column takes a client's whole
  // period down with it, which is a worse failure than a duplicated line.
  const one = Date.parse(`${trim(a).slice(0, 10)}T00:00:00Z`);
  const two = Date.parse(`${trim(b).slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(one) || !Number.isFinite(two)) return false;
  return Math.abs(one - two) <= SAME_APPLICATION_DAYS * 86400000;
}

/**
 * The words that mean nothing has happened yet.
 *
 * The template's status line is the only record of how a note-logged
 * application went - there is no `job_status_history` row behind it - so it is
 * worth a line of its own. But four in five of them say "Waiting", and a
 * weekly report that says "Waiting - Bright Horizons" under "Applied to
 * Bright Horizons" has said one thing twice.
 */
export const STATUS_NOTHING_HAPPENED_YET = [
  "waiting",
  "applied",
  "submitted",
  "pending",
  "in review",
  "under review",
  "no response",
  "none",
  "follow up",
  "following up",
  "no update",
] as const;

/**
 * What a typed application status amounts to.
 *
 * The status on a note-logged application is **typed**, not chosen. The board
 * has seven values and all 548 rows of `client_application_status` hold one
 * of them; the status inside a note is whatever the person wrote, and the
 * practice writes things like "For Interview (Hiring Event: 11 December)" and
 * "Declined Application/Cancelled" and "Waiting for an employer's reply".
 *
 * That is staff writing, and §2 says staff writing is not pasted into
 * anything a counselor reads - which is exactly what the weekly report was
 * doing with it, through this file's own sentence. So the typed words are
 * read for what they mean and then dropped, and what the report prints is
 * one of five plain outcomes.
 *
 * Read in order, because the phrases overlap: "declined after interview" is a
 * decline, and a client who withdrew from an interview withdrew. A status
 * with no word this recognises is `null` - something was typed and it is not
 * a waiting word, so something happened, and the line says "Update" rather
 * than quoting what it could not read.
 */
export type Outcome = "withdrawn" | "declined" | "hired" | "interview" | "waiting";

export function outcomeOf(status: string | null | undefined): Outcome | null {
  const said = trim(status).toLowerCase();
  if (!said) return "waiting";
  const has = (...words: string[]) => words.some((w) => said.includes(w));

  if (has("withdrew", "withdraw", "withdrawn", "client declined", "client cancel")) {
    return "withdrawn";
  }
  if (has("declin", "cancel", "reject", "not select", "no longer", "filled", "turned down")) {
    return "declined";
  }
  if (has("hired", "offer", "start date", "starts ", "accepted", "got the job")) return "hired";
  if (has("interview", "hiring event", "second round", "phone screen")) return "interview";
  if (
    STATUS_NOTHING_HAPPENED_YET.some(
      (s) => said === s || said === `${s} application` || said.startsWith(`${s} `),
    )
  ) {
    return "waiting";
  }
  return null;
}

/** The outcome, as the one sentence a report may print of it. */
export const OUTCOME_SAID: Record<Outcome, string> = {
  withdrawn: "Withdrawn",
  declined: "Declined",
  hired: "Hired",
  interview: "Interview",
  waiting: "Waiting",
};

export function statusSaysSomethingHappened(status: string | null | undefined): boolean {
  if (!trim(status)) return false;
  return outcomeOf(status) !== "waiting";
}
