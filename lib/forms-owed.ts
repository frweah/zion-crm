import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

/**
 * Who owes a form this month.
 *
 * The rule is `forms_owed_board` in the database (0440), and this is the only
 * place that calls it. One module rather than two queries, for the reason the
 * threads board is one function: the numbers near this question are all
 * plausible and all different. Not-closed authorizations are 190. Live by
 * status are 40. The ones that can owe a form in a given month are 34, because
 * six of the forty are coaching parents whose monthly children are what get
 * billed. A screen that wrote its own query would pick one of those and
 * nothing would say which it picked.
 *
 * The three states are the database's words, spelled once here. A verify
 * script asks the live function that it answers with nothing else, and
 * `check-forms-owed` holds these constants to the migration that defines them
 * - neither of which can be done by reading this file, which is why both
 * exist.
 */

type Supabase = SupabaseClient<Database>;

export const OWES = "Owes a form";
export const NO_SERVICE = "No service this month";
export const NOTHING_OWED = "Nothing owed";

/** Every answer the rule gives, in the order a person reads them. */
export const OWED_STATES = [OWES, NO_SERVICE, NOTHING_OWED] as const;

export type OwedState = (typeof OWED_STATES)[number];

export type FormsOwedRow = {
  authId: string;
  clientId: string;
  clientName: string;
  serviceType: string;
  status: string;
  /** The month a monthly child answers for, or null where it stands alone. */
  period: string | null;
  /** The forms still wanted, as `authorization_missing_forms` words them. */
  owed: string;
  /**
   * The same set as template ids, which is what produces one.
   *
   * Carried beside the sentence rather than read back out of it. The sentence
   * is USOR labels joined with a plus, for somebody to read; parsing it back
   * into ids would make the screen depend on the wording.
   */
  owedIds: readonly string[];
  /** Billable hours logged on this authorization in the month. */
  hours: number;
  /** Lines in a confirmed week, under this service, dated inside the month. */
  weekLines: number;
  state: OwedState;
};

/** The first of the month a day falls in, which is how the rule is asked. */
export function monthOf(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

/**
 * A failed read is not the answer "nobody owes anything".
 *
 * Returned beside the rows rather than swallowed, so a screen shows the
 * sentence the database gave instead of an empty table that reads as good
 * news.
 */
export async function readFormsOwed(
  supabase: Supabase,
  month: string,
): Promise<{ rows: FormsOwedRow[]; error: string }> {
  const { data, error } = await supabase.rpc("forms_owed_board", { p_month: monthOf(month) });
  if (error) return { rows: [], error: error.message };
  const rows = (data ?? []).map((r) => ({
    authId: r.auth_id as string,
    clientId: r.client_id as string,
    clientName: (r.client_name ?? "") as string,
    serviceType: (r.service_type ?? "") as string,
    status: (r.status ?? "") as string,
    period: (r.period ?? null) as string | null,
    owed: (r.owed ?? "") as string,
    owedIds: (r.owed_ids ?? []) as string[],
    hours: Number(r.hours ?? 0),
    weekLines: Number(r.week_lines ?? 0),
    state: (r.state ?? NO_SERVICE) as OwedState,
  }));
  return { rows, error: "" };
}

/** The rows somebody has to do something about. */
export function owesAForm(rows: readonly FormsOwedRow[]): FormsOwedRow[] {
  return rows.filter((r) => r.state === OWES);
}

/**
 * The rows that are the point of ruling 1.
 *
 * An open authorization with nothing delivered owes nothing. Counted and said
 * out loud rather than left out, because an empty "forms owed" table with no
 * explanation reads as a broken query.
 */
export function noServiceThisMonth(rows: readonly FormsOwedRow[]): FormsOwedRow[] {
  return rows.filter((r) => r.state === NO_SERVICE);
}

/** One client's rows, for the month screen. */
export function forClient(rows: readonly FormsOwedRow[], clientId: string): FormsOwedRow[] {
  return rows.filter((r) => r.clientId === clientId);
}
