/**
 * The job search board (C7).
 *
 * Where the job search starts the day: the caseload with what each person is
 * looking for, what has gone out this week, what the last employer said, and
 * the one next step — the same engine the record's own strip reads.
 *
 * It is a tab on Clients rather than a screen of its own, which is the
 * mock-up's own wording: "the same board anyone can reach from Clients". A
 * new route would have meant a new navigation item, a new hub, and three
 * checks that assume every screen has one; a tab is a parameter on a screen
 * everybody can already reach.
 *
 * What a board *says* lives here, so `check-job-board` can run it over
 * made-up clients. What it counts is counted in the page, from the tables
 * that already hold it: `lead_matches` for applications and interviews,
 * `application_feedback` for the Friday answer, `weekly_updates` for the
 * Friday update itself.
 */

import { mondayOf } from "./report-weeks.ts";

/** The tab's own name in the address, beside "board" and "all". */
export const JOB_TAB = "job";

/**
 * The stages where somebody is looking for work or has just started it.
 */
export const JOB_STAGES = ["Job Development", "Job Search", "Job Placement", "Job Coaching"] as const;

/**
 * And the ones on their way to it (owner, 1 December 2026).
 *
 * These were left off at first, on the reasoning that a client who has not
 * been assessed is not yet the job search's. The owner's answer was that the
 * job search needs to see who is coming in — so they are on the board, first,
 * and kept out of the counting: nobody is applying for them yet, and a
 * "to apply for this week" tile that counted them would be large, true and
 * no use.
 *
 * First rather than mixed in, and with a dash rather than "0 applied", which
 * is how the mock-up draws its one such row. A nought is a number somebody
 * has to decide is not a problem; a dash is not a number at all.
 */
export const ARRIVING_STAGES = ["Intake", "Assessment"] as const;

export function inJobSearch(c: { stage?: string | null }): boolean {
  return (JOB_STAGES as readonly string[]).includes((c.stage ?? "").trim());
}

export function isArriving(c: { stage?: string | null }): boolean {
  return (ARRIVING_STAGES as readonly string[]).includes((c.stage ?? "").trim());
}

/** Everybody the board draws: those arriving, and those in the search. */
export function onJobBoard(c: { stage?: string | null }): boolean {
  return isArriving(c) || inJobSearch(c);
}

/**
 * Those arriving first, each group keeping the order it came in.
 *
 * A stable partition rather than a sort: the rows arrive from the board's own
 * query already ordered, and re-sorting them here would be this screen
 * inventing an order of its own for the second time in two days.
 */
export function arrivingFirst<T extends { stage?: string | null }>(rows: readonly T[]): T[] {
  return [...rows.filter(isArriving), ...rows.filter((r) => !isArriving(r))];
}

export type JobCounts = {
  /** Active clients in the job search with nothing applied for since Monday. */
  toApply: number;
  /** Interviews booked between today and a week today. */
  interviews: number;
  /** Friday updates drafted for this week. */
  drafted: number;
  /** Clients in the job search with no update drafted for this week. */
  missing: number;
};

export type JobTile = {
  key: string;
  label: string;
  value: string;
  note: string;
  href: string;
  bad?: boolean;
};

/**
 * Three tiles, and only one of them ever draws the eye.
 *
 * Interviews are good news and a count of them is not a problem to solve, so
 * that tile is never marked. The other two are work that has not happened:
 * somebody with nothing applied for this week, and a Friday update nobody has
 * drafted.
 */
export function jobTiles(c: JobCounts, weekOf: string): JobTile[] {
  return [
    {
      key: "to-apply",
      label: "To apply for this week",
      value: String(c.toApply),
      note: `nothing out since ${said(weekOf)}`,
      href: `/clients?tab=${JOB_TAB}`,
      bad: c.toApply > 0,
    },
    {
      key: "interviews",
      label: "Interviews next 7 days",
      value: String(c.interviews),
      note: "booked, not yet held",
      href: "/calendar",
    },
    {
      key: "updates",
      label: "Friday updates",
      value: String(c.drafted),
      note: c.missing > 0 ? `${c.missing} with none drafted` : "everybody has one",
      href: "/client-reports",
      bad: c.missing > 0,
    },
  ];
}

/** Monday, said as a word: the week the board is counting. */
function said(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  });
}

/** The Monday the board counts from, for a given day. */
export function boardWeek(day: string): string {
  return mondayOf(day);
}

/**
 * What this client is looking for, from their own job-search preferences.
 *
 * The same two fields the client's Job search section shows — one place, two
 * views, which is the mock-up's phrase for it. Said as a sentence rather than
 * a row of empty labels: a preference nobody has filled in is left out, and a
 * client with none says so, because "Not set" is a thing somebody can act on
 * at the next intake and an empty cell is not.
 */
export function lookingFor(c: { schedule?: string | null; preferred_locations?: string | null }): string {
  const parts = [c.schedule, c.preferred_locations].map((p) => (p ?? "").trim()).filter(Boolean);
  return parts.length ? parts.join(" · ") : "Not set";
}

/** Whether this client's preferences still need asking about. */
export function preferencesMissing(c: { schedule?: string | null; preferred_locations?: string | null }): boolean {
  return lookingFor(c) === "Not set";
}

/**
 * The last thing an employer's answer said, as the board says it.
 *
 * `application_feedback` holds a Yes or a No against an application, from the
 * Friday text. The board shows the employer and the answer in lower case —
 * "FedEx — yes" — because the employer is the fact and the answer is the
 * adjective, and a capitalised YES reads as shouting on a row of twelve.
 */
export function ratingSaid(r: { employer?: string | null; answer?: string | null } | null | undefined): string {
  if (!r || !r.answer) return "—";
  const employer = (r.employer ?? "").trim();
  const answer = r.answer.trim().toLowerCase();
  return employer ? `${employer} — ${answer}` : answer;
}

/**
 * How many the first tile counts: in the search, with nothing out since
 * Monday.
 *
 * In lib rather than worked out on the screen, because the interesting half
 * is the exclusion — a client at intake has not failed to apply, nobody has
 * started applying for them — and an exclusion that lives in a page is one no
 * check can run. The first version of this did live in the page, and the
 * fault that removed the exclusion passed the check cleanly.
 */
export function toApplyCount(
  rows: readonly { arriving: boolean; appliedThisWeek: number }[],
): number {
  return rows.filter((r) => !r.arriving && r.appliedThisWeek === 0).length;
}

/** What the "This week" column says: applications out since Monday. */
export function appliedSaid(n: number, arriving = false): string {
  // A client still at intake has nothing applied for because nobody has
  // started: that is a dash, not a nought. A nought is a number somebody has
  // to look at and decide is not a problem.
  if (arriving) return "—";
  return n === 0 ? "0 applied" : `${n} applied`;
}
