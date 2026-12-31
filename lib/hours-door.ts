/**
 * What service hours may be logged against, and what a logged hour says it
 * was.
 *
 * Step 3 of the forms brief. Hours reach `service_entries` through two
 * actions - `logVisit` on the client record and `logServiceEntry` in
 * Billing - and on 9 December 2026 they disagreed about all three of the
 * questions below. Not in a way anybody would notice from a screen, and in a
 * way USOR 95 would print:
 *
 *   **Which authorizations may be logged against.** Billing offered the 38
 *   that are marked hourly. The record offered all 190 that are open, so a
 *   flat-fee Job Placement could be given hours that nothing would ever bill.
 *
 *   **Which codes a visit may carry.** Billing offered USOR 95's fifteen for
 *   a coaching authorization and none for anything else, which is what the
 *   form asks. The record offered the fifteen against every authorization
 *   with "Not stated" as the default, so a WSA visit could be filed as
 *   "Develop work conditioning and hardening" and a coaching visit as
 *   nothing.
 *
 *   **What a code is written as.** Billing wrote the number. The record wrote
 *   the whole sentence. The form's own cell is a pick-list whose values are
 *   the numbers, so every entry the record door made would have shown USOR 95
 *   a blank where the service should be.
 *
 * So the three rules live here and both doors read them. No database and no
 * imports but the vocabulary, so `check-hours-door` can ask them.
 */
import { COACHING_CODES } from "./constants.ts";

/**
 * Statuses hours may still be logged against.
 *
 * Paid is here because a payment does not finish an authorization that still
 * has hours or money left to bill (0478). Closed stays out: that is ended
 * without being billed, and reopening it is a separate act.
 */
const LOGGABLE = ["Authorized", "Due", "Submitted", "Paid"];

export type LoggableAuthorization = {
  rate_type: string | null;
  parent_id: string | null;
  status: string | null;
  service_type: string | null;
};

/**
 * Whether hours may be logged against this authorization.
 *
 * Three things, and the first is the one the report of step 3 corrected. The
 * rule is the **authorization's own** `rate_type` and not its service's
 * default in `billing_service_rules`, because the two disagree on 55 of the
 * 190 open authorizations and the row is the one that is true: every WSA
 * Tier 1 and Tier 2 is marked flat fee on the row though the service rule
 * calls the service hourly, and four Life Skills and one Job Readiness are
 * marked hourly though their service rule calls them flat fee. The counselor
 * authorizes a tier at a price and a life-skills course by the hour, and the
 * row is where that was written down.
 *
 * It also settles a question the report had left for the owner. USOR 148 is a
 * billable-hours form for four services the service rules call flat fee, so a
 * rule read from the service would have closed the door on the only
 * authorizations that need it - and reading the row admits exactly those
 * five, because that is how they are marked.
 *
 * A monthly child is excluded because `route_entry_to_month` puts the entry
 * on the right month itself: offering the months as well would be asking
 * somebody to choose what the database is about to decide.
 */
export function takesHours(a: LoggableAuthorization): boolean {
  return (
    (a.rate_type ?? "").trim() === "Hourly" &&
    a.parent_id === null &&
    LOGGABLE.includes((a.status ?? "").trim())
  );
}

/**
 * The same rule, applied to a query rather than to a row.
 *
 * The "+" door cannot filter in TypeScript - it asks the database for the
 * authorizations it may offer - so it had the three conditions written out in
 * SQL, which is a fourth copy of `takesHours` and the one hardest to notice
 * going stale. This is the rule; the predicate above is the rule; nothing else
 * is.
 *
 * Typed loosely on purpose: it is handed a PostgREST builder, and naming that
 * type here would mean importing the database client into a file that must
 * stay readable by a check.
 */
export function onlyHoursAuthorizations<T>(q: {
  eq(column: string, value: string): T;
}): T {
  const chained = q.eq("rate_type", "Hourly") as unknown as {
    is(column: string, value: null): { in(column: string, values: string[]): T };
  };
  return chained.is("parent_id", null).in("status", LOGGABLE);
}

/**
 * The service codes this authorization's service asks for, in the form's own
 * words.
 *
 * Fifteen for Job Coaching, because they are USOR 95's and USOR 95 is Job
 * Coaching's form. None for anything else - not an empty pick-list, nothing
 * at all. USOR 148, the only other form with an hours log, has no code column
 * on it: it asks what the activity was in words, which is why nothing here
 * invents a code for a life-skills hour.
 */
export function codesForService(service: string | null | undefined): readonly string[] {
  return (service ?? "").startsWith("Job Coaching") ? COACHING_CODES : [];
}

/** Whether a service's hours carry a code at all. */
export function needsCode(service: string | null | undefined): boolean {
  return codesForService(service).length > 0;
}

/**
 * What goes in the column: the number the code is listed as.
 *
 * "3. Review, train, teach essential job duties with client" is stored as
 * "3", because the form's cell is a pick-list of the numbers and anything
 * else shows USOR a blank.
 */
export function codeValue(code: string): string {
  return code.split(".")[0].trim();
}

/** The sentence a stored code stands for, for a screen reading one back. */
export function codeSaid(value: string): string {
  const said = COACHING_CODES.find((c) => codeValue(c) === (value ?? "").trim());
  return said ?? "";
}
