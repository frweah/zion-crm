/**
 * The Monday weekly report's content (reporting spec §4).
 *
 * The weekly has been drafted every Monday for months and the rows are there
 * - 21 for the week of 30 November, 20 the week before, not one of them ever
 * confirmed. What was in them is the problem. `buildPeriodContent` read the
 * record itself and pasted what it found: a note's body behind its type, a
 * contact's topic and outcome, the free-text note on a service entry, a staff
 * member's end-of-day description, an email's subject, an Outlook
 * appointment's title. §2 says the opposite - "`notes` and `contact_log` are
 * internal staff writing and must not be pasted raw into anything a client or
 * counselor reads" - and the owner's amendment of 7 December 2026 says no
 * free-text body is auto-included at all.
 *
 * So the lines come from the assembly layer now, which builds its sentences
 * out of structured fields and never selects a prose column. The audience
 * gate is `forAudience(items, "counselor")`, which is the house rule rather
 * than a filter of this file's own: `counselor` admits `client` because §2
 * makes one a subset of the other, and `internal` reaches no report.
 *
 * Two things this file does not do, both on purpose:
 *
 * **It does not announce what it left out.** §2: "Remove the `withheld`
 * counter and the 'note held back, on the client record' line entirely. A
 * report that announces its own redactions tells the counselor there is
 * something they are not seeing, which is worse than a shorter report."
 *
 * **It does not write the barriers section §4 asks for.** A barrier is not a
 * field anywhere in this database - it is a sentence inside a note, which is
 * the one thing the build may not read. Inventing one from a note's category
 * would be guessing at what a staff member meant, and a report that guesses
 * is worse than a report that is short. It is in the brief as the owner's to
 * decide, beside the closure recommendation from §3.
 */

import type { ClientPeriod, PeriodService } from "./client-period.ts";
import { SERVICE_CODE } from "./constants.ts";
import { forAudience, type ItemKind, type PeriodItem } from "./period-shape.ts";
import {
  GENERAL,
  type LineKind,
  type PeriodContent,
  type ReportLine,
  type ReportSection,
} from "./report-shape.ts";

/**
 * An item's kind, as the kind of line the renderers already know how to draw.
 *
 * Exhaustive over `ItemKind` rather than a lookup with a fallback: a kind
 * with no mapping would be drawn as whatever the default is, which is how the
 * Friday text came to say nothing about a week holding three job outcomes.
 * `check-weekly-report` asks this of every kind in `ITEM_KINDS`.
 */
export const LINE_KIND_FOR: Record<ItemKind, LineKind> = {
  application: "job",
  interview: "job",
  job_outcome: "job",
  employer: "job",
  placement: "placement",
  retention: "placement",
  appointment: "appointment",
  meeting: "appointment",
  coaching: "appointment",
  service: "appointment",
  assessment: "assessment",
  contact: "contact",
  call: "contact",
  text: "contact",
  mail: "mail",
  task: "note",
  closure: "note",
};

/** The order the work happens in, which is the order the sections read in. */
const FAMILY_ORDER = ["assessment", "development", "placement", "coaching", "life"] as const;

/** Hours in the week, by the service they were worked against. */
export type HoursEntry = {
  on: string;
  /** The authorized service, where the entry names one. */
  service: string | null;
  hours: number;
  /** Recorded, not billable. Counted in the lines and not in the total. */
  nonBillable: boolean;
};

/**
 * What the coming week already holds, from structured fields only.
 *
 * §4's last bullet, "what is planned for the coming week". Not a plan
 * somebody typed - the practice has no field for one - but what the record
 * says is already arranged: an appointment, an interview, an authorization
 * about to run out, and how many tasks fall due. A task's own title is free
 * text and is counted rather than quoted, which is why that one is a number.
 */
export type ComingWeek = {
  appointments: string[];
  interviews: { on: string; employer: string | null }[];
  tasksDue: number;
  authsEnding: { on: string; service: string }[];
};

/** "15 Dec", for a date sitting inside a sentence. */
const shortDay = (iso: string): string =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  });

/**
 * The sentences the plan carries.
 *
 * Exported so the check can ask them of made-up input, and so the one place
 * that decides what "planned" means is not buried in a loop.
 */
export function planLines(coming: ComingWeek): string[] {
  const out: string[] = [];
  for (const on of coming.appointments) out.push(`Appointment on ${shortDay(on)}`);
  for (const iv of coming.interviews) {
    out.push(
      iv.employer
        ? `Interview with ${iv.employer} on ${shortDay(iv.on)}`
        : `Interview on ${shortDay(iv.on)}`,
    );
  }
  for (const a of coming.authsEnding) out.push(`${a.service} authorization ends ${shortDay(a.on)}`);
  if (coming.tasksDue > 0) {
    out.push(`${coming.tasksDue} task${coming.tasksDue === 1 ? "" : "s"} due`);
  }
  return out;
}

/**
 * The services the week is grouped under, in the order the work happens.
 *
 * Every authorized service held in the window gets a section whether or not
 * anything landed in it - an authorized service with no activity is a fact
 * about the week, and a missing section looks like a week nobody read.
 */
function sectionsFor(services: PeriodService[]): Map<string, ReportSection> {
  const held: string[] = [];
  for (const family of FAMILY_ORDER) {
    for (const s of services) {
      if (s.family === family && !held.includes(s.service)) held.push(s.service);
    }
  }
  for (const s of services) if (!s.family && !held.includes(s.service)) held.push(s.service);

  const sections = new Map<string, ReportSection>();
  for (const service of held) {
    sections.set(service, { service, code: SERVICE_CODE[service] ?? "—", lines: [] });
  }
  sections.set(GENERAL, { service: GENERAL, code: "—", lines: [] });
  return sections;
}

/** One item, as a line. */
function lineFor(item: PeriodItem): ReportLine {
  const line: ReportLine = {
    on: item.date,
    kind: LINE_KIND_FOR[item.kind],
    text: item.text,
  };
  /*
   * Where something stands rather than something that happened, kept marked.
   *
   * A placement that began in September is dated at the end of the window
   * because that is where the window ends, and a renderer that printed that
   * date would say somebody was hired on the Sunday. §1's standing-facts
   * rule, carried through to the line.
   */
  if (item.standing) line.standing = true;
  return line;
}

/**
 * One week, as the content a weekly report row holds.
 *
 * Pure: the period, the hours and what the coming week holds all arrive as
 * arguments, so `check-weekly-report` can ask it about a week it made up and
 * the fault that started this - a pasted note body - can be put back and
 * watched to fail.
 */
export function weekContent(
  period: ClientPeriod,
  hours: HoursEntry[],
  coming: ComingWeek,
): PeriodContent {
  const sections = sectionsFor(period.services);
  const general = sections.get(GENERAL)!;
  const into = (service: string | null): ReportSection =>
    (service && sections.get(service)) || general;

  // Hours first, so a service section opens with what was delivered under it.
  let billable = 0;
  for (const h of hours) {
    if (!h.nonBillable) billable += h.hours;
    /*
     * The number in the field, the sentence in the text.
     *
     * The line used to say "2 hr", which made the hours part of the sentence
     * - and §5 keeps hours out of the monthly report, which renders the same
     * line's text. So the text says what happened and `hours` carries the
     * figure: the week card prints both because it is a staff screen, and
     * the monthly prints the sentence alone.
     */
    into(h.service).lines.push({
      on: h.on,
      kind: "hours",
      hours: h.nonBillable ? 0 : h.hours,
      text: h.nonBillable ? "Service visit (non-billable)" : "Service visit",
    });
  }

  /*
   * And the week's activity, through the one audience gate.
   *
   * `forAudience` leaves out `internal` items, the offers nobody has read
   * yet, and an application with no employer to name. The text is the
   * sentence the assembler built from structured fields - never a column
   * somebody typed into.
   */
  for (const item of forAudience(period.items, "counselor")) {
    into(item.service ?? null).lines.push(lineFor(item));
  }

  const out: ReportSection[] = [];
  for (const section of sections.values()) {
    section.lines.sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0));
    // A service held is a section whether or not anything happened under it.
    // General is only there when something is in it.
    if (section.service === GENERAL && !section.lines.length) continue;
    out.push(section);
  }

  return {
    from: period.from,
    to: period.to,
    sections: out,
    hours: Math.round(billable * 100) / 100,
    /*
     * §4: "Hours from `work_sessions` are recorded here for internal use and
     * for billing reconciliation." Beside the billable figure rather than
     * instead of it: the two being different is the thing worth seeing, and
     * one number called "hours" cannot say which of the two questions it
     * answers.
     */
    worked: period.hours,
    plan: planLines(coming),
    /*
     * §1: "Do not silently drop the end-of-day rows." The weekly is a staff
     * surface - nothing is sent from it - so a day somebody logged work on
     * with nothing on the client record behind it belongs here, where the
     * person confirming the week can go and write the note.
     */
    gaps: period.gaps,
  };
}
