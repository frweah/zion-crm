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
 * Whose board this is: the stages where somebody is looking for work or has
 * just started it.
 *
 * Intake and Assessment are not here. A client who has not been assessed is
 * not yet the job search's, and putting them on the board would have made
 * "to apply for this week" count people nobody is applying for — a tile that
 * is large, true, and no use.
 */
export const JOB_STAGES = ["Job Development", "Job Search", "Job Placement", "Job Coaching"] as const;

export function inJobSearch(c: { stage?: string | null }): boolean {
  return (JOB_STAGES as readonly string[]).includes((c.stage ?? "").trim());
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

/** What the "This week" column says: applications out since Monday. */
export function appliedSaid(n: number): string {
  return n === 0 ? "0 applied" : `${n} applied`;
}
