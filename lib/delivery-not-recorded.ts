import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

/**
 * What has been authorized and has no delivery recorded against it.
 *
 * The rule is `delivery_not_recorded` in the database (0472), and this is the
 * only place that reads it. One module rather than a query on a screen, for
 * the reason the threads board is one function: the numbers near this question
 * are all plausible and all different. Authorizations are 212. Not closed is
 * 190. Live by status is 40. The ones with nothing recorded against them are
 * 34, because a monthly child is not a row of its own and a parent carries the
 * money for its months. A screen writing its own query would pick one of those
 * four and nothing would say which.
 *
 * The view answers with the record and not with a job title, so the two cases
 * are its own words and they are spelled once, here. `check-delivery-list`
 * holds these constants to the migration that defines them, and
 * `verify_the_absence_list` asks the live view that it answers with nothing
 * else — neither of which can be done by reading this file, which is why both
 * exist.
 */

type Supabase = SupabaseClient<Database>;

/** Live, and nothing delivered has been written down against it. */
export const NO_DELIVERY = "No delivery recorded";

/** The money arrived and no invoice was ever filed for it. */
export const NO_INVOICE = "Paid, no invoice recorded";

/** Every answer the view gives, in the order a person reads them. */
export const DELIVERY_CASES = [NO_DELIVERY, NO_INVOICE] as const;

export type DeliveryCase = (typeof DELIVERY_CASES)[number];

export type DeliveryGapRow = {
  authId: string;
  clientId: string | null;
  authNumber: string | null;
  serviceType: string;
  rateType: string;
  status: string;
  theCase: DeliveryCase;
  /** What the records say this is worth, from `authorization_amount_for`. */
  amount: number;
  /** The day it reached the practice, which is the day it could first be acted on. */
  since: string | null;
  daysWaiting: number;
  /** Monthly children, and how many of them have nothing recorded. */
  months: number;
  monthsUnrecorded: number;
  /**
   * The completion row a flat fee's delivery is recorded on.
   *
   * Carried so the list can take the completion date in place rather than send
   * somebody to another screen. Every flat fee on the list has one already;
   * null means it does not, and the row offers the record instead of a date
   * field it cannot save.
   */
  completionId: string | null;
  /**
   * The start date already on that completion row.
   *
   * Carried because `updateCompletion` writes both dates at once: a form that
   * sent the completion alone would write null over a start date that was
   * already there. The row sends it back unchanged.
   */
  completionStart: string | null;
};

/**
 * A failed read is not the answer "nothing is missing".
 *
 * Returned beside the rows rather than swallowed, so the screen shows the
 * sentence the database gave instead of an empty table that reads as all
 * clear. This is the fault that cost four days in December: the middleware
 * read an auth error as "revoked" and `getCurrentStaff` read a failed query as
 * "no access".
 */
export async function readDeliveryGaps(
  supabase: Supabase,
): Promise<{ rows: DeliveryGapRow[]; error: string }> {
  const { data, error } = await supabase
    .from("delivery_not_recorded")
    .select(
      "auth_id, client_id, auth_number, service_type, rate_type, status, the_case, amount, since, days_waiting, months, months_unrecorded",
    )
    .order("days_waiting", { ascending: false });
  if (error) return { rows: [], error: error.message };

  const gaps = data ?? [];
  /*
   * The completion rows, asked for by the ids on the list rather than by
   * reading the whole table. A flat fee's delivery is a completion date and
   * the row has to be able to take it, so the id travels with the row.
   */
  const flatFee = gaps.filter((g) => (g.rate_type ?? "") === "Flat Fee").map((g) => g.auth_id as string);
  const completionFor = new Map<string, { id: string; startDate: string | null }>();
  if (flatFee.length > 0) {
    const { data: completions } = await supabase
      .from("completions")
      .select("id, auth_id, start_date")
      .in("auth_id", flatFee);
    for (const c of completions ?? []) {
      if (c.auth_id && !completionFor.has(c.auth_id)) {
        completionFor.set(c.auth_id, { id: c.id, startDate: c.start_date ?? null });
      }
    }
  }

  const rows = gaps.map((r) => ({
    authId: r.auth_id as string,
    clientId: (r.client_id ?? null) as string | null,
    authNumber: (r.auth_number ?? null) as string | null,
    serviceType: (r.service_type ?? "") as string,
    rateType: (r.rate_type ?? "") as string,
    status: (r.status ?? "") as string,
    theCase: (r.the_case ?? NO_DELIVERY) as DeliveryCase,
    amount: Number(r.amount ?? 0),
    since: (r.since ?? null) as string | null,
    daysWaiting: Number(r.days_waiting ?? 0),
    months: Number(r.months ?? 0),
    monthsUnrecorded: Number(r.months_unrecorded ?? 0),
    completionId: completionFor.get(r.auth_id as string)?.id ?? null,
    completionStart: completionFor.get(r.auth_id as string)?.startDate ?? null,
  }));
  return { rows, error: "" };
}

/**
 * How old a row has to be before it is the point of the list.
 *
 * Most of the list is a fortnight old, which is ordinary working stock. The
 * handful that are months old are the whole product, and a list marking all of
 * them as equally wrong would be ignored inside a week.
 */
export const AGED_DAYS = 30;

/** The rows that are the point of the list: old enough that nobody is on them. */
export function aged(rows: readonly DeliveryGapRow[]): DeliveryGapRow[] {
  return rows.filter((r) => r.daysWaiting >= AGED_DAYS);
}

/** What the practice is carrying with nothing recorded against it. */
export function amountWaiting(rows: readonly DeliveryGapRow[]): number {
  return rows.reduce((sum, r) => sum + r.amount, 0);
}
