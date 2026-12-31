import "server-only";
import {
  addDays,
  mondayOf,
  monthEndOf,
  monthStartOf,
  previousMonthOf,
  weeksAcross,
} from "@/lib/report-weeks";
import type { Database } from "@/lib/database.types";
import type { SupabaseClient } from "@supabase/supabase-js";
import { assembleClientPeriod } from "@/lib/client-period";
import { weekContent, type ComingWeek, type HoursEntry } from "@/lib/weekly-report";
import {
  FAMILY_OF,
  GENERAL,
  type LineKind,
  type PeriodContent,
  type ReportLine,
  type ReportSection,
  type ServiceFamily,
} from "./report-shape.ts";

// The shape of a report moved to lib/report-shape.ts, which has no imports,
// so the renderer can be run by a check. Re-exported from here because this
// is where the rest of the codebase already asks for it.
//
// `FAMILY_OF` went the same way on 20 November 2026 and for the same reason:
// `report_board_rows` has to know which family a service belongs to, so there
// is now a copy of this map in SQL, and `check-reports-board.mjs` compares the
// two before every build. A check cannot import this file - it is
// `server-only` - so the map has to live where a check can run it.
export { FAMILY_OF, GENERAL };
export type { LineKind, PeriodContent, ReportLine, ReportSection, ServiceFamily };

/**
 * A stretch of the record, read as sections.
 *
 * Both the weekly report and the monthly one are this: a period, a section
 * for each service the client was authorized for in it, and inside each
 * section the dated lines of what the record says happened. The weekly report
 * is a week of it, generated on the Monday after. The monthly report is the
 * weeks of it put end to end, which is the owner's amendment of 28 Oct 2026
 * and the reason this builder takes a range rather than a week: a month has
 * gaps where no weekly report was made, and those days are read here too
 * rather than left out.
 *
 * **Nothing is invented.** Every line names a row somebody wrote: an hour
 * logged, an appointment kept, a note made, a letter filed, an application
 * sent, a day closed, a placement dated. A service with an authorization and
 * nothing against it says so, which is the whole point of generating the
 * thing — an empty section is a question for the person who owns the week,
 * and a missing section is a question nobody is asked.
 */

/**
 * Who a report is written for, and the gate on what goes into it.
 *
 * `notes.visible_roles` defaults to these four. A note narrowed below them is
 * narrowed on purpose - the practice decided it is not for everybody - and
 * copying its words into a document that is going to be signed and posted to
 * a counselor would undo that decision quietly. So a narrowed note still
 * appears nowhere in the report at all. It used to appear as a line with its
 * words left out and a counter under the report saying how many had been held
 * back; §2 struck that out on 7 December 2026, because a report that
 * announces its own redactions tells the counselor there is something they
 * are not seeing. What governs the report now is the audience on each item,
 * and the roles on the row still govern who may read the report itself.
 *
 * 34 CFR 361.38 is the rule underneath: what reaches a counselor is what the
 * service needed, not everything the practice happens to know.
 */
export const REPORT_ROLES = ["Admin", "Job Search", "Reports", "Billing"] as const;

/*
 * Three things stood here: `coversReportRoles`, and the two maps that worked
 * out which service a note's type or category spoke to.
 *
 * They went with the reads. This file no longer looks at `notes` - the
 * assembly layer does, and `FAMILY_OF_CATEGORY` lives there now, beside the
 * select list that `check-client-period` holds to the no-prose rule.
 */

/**
 * A note nobody outside the practice sees.
 *
 * Checked by category rather than by roles, because the two guards answer
 * different questions. The roles say who may read the note on the screen; this
 * says the note is not part of the account of a service, which is a different
 * claim and the one a report is making. A Personal note is not withheld from a
 * report - it is not in one, and nothing says it was left out, because
 * telling a counselor "two notes are not included here" about somebody's
 * housing is still telling them something.
 */
export const isPersonal = (category: string | null | undefined): boolean =>
  category === "Personal";


// Re-exported so a caller needs one import for "a period of the record" and
// not two. The arithmetic lives apart because check-reports.mjs runs it.
export { addDays, mondayOf, monthEndOf, monthStartOf, previousMonthOf, weeksAcross };

type Supabase = SupabaseClient<Database>;

/**
 * The record between two dates, as sections.
 *
 * Takes the Supabase client rather than making one, because this runs two
 * ways: as the scheduler, which sees everything and is why `REPORT_ROLES`
 * above exists, and as a person asking to rebuild a week, where row-level
 * security has already taken out what they may not read.
 */
export async function buildPeriodContent(
  supabase: Supabase,
  clientId: string,
  from: string,
  to: string,
): Promise<PeriodContent> {
  const period = await assembleClientPeriod(supabase, clientId, from, to);

  /*
   * The hours, by the service they were worked against.
   *
   * Read here rather than in the assembler because they are not narrative:
   * `assembleClientPeriod` totals the week's service hours and does not say
   * which authorization each one sat under, and a weekly report groups by
   * service. Numbers and a service type only - the entry's own `notes` column
   * was pasted into the old report and is not read at all now.
   */
  const { data: authRows } = await supabase
    .from("authorizations")
    .select("id, service_type, start_date, end_date")
    .eq("client_id", clientId)
    .neq("status", "Closed");
  // A date the record does not have is an end the service does not have: a
  // quarter of the practice's authorizations have no start date, and asking
  // for the ones starting before the period quietly dropped them.
  // An authorization whose end date has passed can still have hours in this
  // week. Dropping it because the period ended hid the work the report is for.
  const auths = (authRows ?? []).filter((a) => !a.start_date || a.start_date <= to);
  const serviceOf = new Map(auths.map((a) => [a.id, a.service_type]));

  const { data: entries } = auths.length
    ? await supabase
        .from("service_entries")
        .select("auth_id, date, hours, non_billable")
        .in("auth_id", [...serviceOf.keys()])
        .gte("date", from)
        .lte("date", to)
        .order("date")
    : { data: [] as { auth_id: string; date: string; hours: number; non_billable: boolean }[] };

  const hours: HoursEntry[] = (entries ?? []).map((e) => ({
    on: e.date,
    service: serviceOf.get(e.auth_id) ?? null,
    hours: Number(e.hours ?? 0),
    nonBillable: Boolean(e.non_billable),
  }));

  return weekContent(period, hours, await comingWeek(supabase, clientId, to, auths));
}

/**
 * What the week after this one already holds (§4's last bullet).
 *
 * Seven days from the end of the period. Everything here is a structured
 * field: a calendar event's day without its title, an interview's day and
 * employer, an authorization's end date, and a count of the tasks due - a
 * task's title is free text, so it is counted rather than quoted.
 */
async function comingWeek(
  supabase: Supabase,
  clientId: string,
  to: string,
  auths: { service_type: string; end_date: string | null }[],
): Promise<ComingWeek> {
  const next = addDays(to, 1);
  const until = addDays(to, 7);

  const [events, interviews, tasks] = await Promise.all([
    supabase
      .from("calendar_events")
      .select("starts_at")
      .eq("client_id", clientId)
      .gte("starts_at", `${next}T00:00:00Z`)
      .lte("starts_at", `${until}T23:59:59Z`)
      .order("starts_at"),
    supabase
      .from("client_job_history")
      .select("interview_on, employer_name")
      .eq("client_id", clientId)
      .is("in_error_at", null)
      .gte("interview_on", next)
      .lte("interview_on", until)
      .order("interview_on"),
    supabase
      .from("tasks")
      .select("id")
      .eq("client_id", clientId)
      .eq("status", "Open")
      .gte("due", next)
      .lte("due", until),
  ]);

  return {
    appointments: (events.data ?? []).map((e) => (e.starts_at ?? "").slice(0, 10)),
    interviews: (interviews.data ?? []).map((i) => ({
      on: String(i.interview_on),
      employer: i.employer_name ?? null,
    })),
    tasksDue: (tasks.data ?? []).length,
    authsEnding: auths
      .filter((a) => a.end_date && a.end_date >= next && a.end_date <= until)
      .map((a) => ({ on: a.end_date as string, service: a.service_type })),
  };
}
