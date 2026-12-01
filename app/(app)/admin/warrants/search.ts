import "server-only";

import { createClient } from "@/lib/supabase/server";

/**
 * Finding a warrant line by its voucher number (owner, 1 December 2026).
 *
 * It lives here, under Admin → Warrants, because that is the rule: a warrant
 * column may be named in `app/(app)/admin/warrants/` and nowhere else under
 * `app/`, and `check-warrants-stay` holds it. The search box calls this and
 * never names a warrant column itself, so the one place warrants are read
 * from is still the one place.
 *
 * **The gate is the database's and nothing here repeats it.** The policy on
 * `warrant_lines` is `warrant_hands()`, which is
 * `current_staff_role() = 'Admin'`; `authenticated` holds SELECT on every
 * column, so RLS is the whole of it. This query runs as the person, which
 * means a Billing seat asking it gets no rows rather than an error — and
 * there is no second copy of the rule here to drift from the first.
 *
 * That was worth establishing rather than assuming. The first version of the
 * search left warrants out because migration 0092's policy admits Billing;
 * 0092 is superseded, and the file was believed over the database.
 */
/**
 * What the search box gets back.
 *
 * The column is named here and the field is not, because a warrant column
 * may be named in this folder and nowhere else under app/ - so the caller
 * handles a number it cannot name, which is the rule working rather than
 * being worked around.
 */
export type WarrantHit = {
  id: string;
  number: string;
  who: string;
  amount: number | null;
};

export async function findWarrants(query: string, limit = 4): Promise<WarrantHit[]> {
  const q = query.trim();
  if (!q) return [];

  const supabase = await createClient();
  const { data } = await supabase
    .from("warrant_lines")
    .select("id, voucher, client_name, amount")
    .ilike("voucher", `%${q}%`)
    .order("service_date", { ascending: false })
    .limit(limit);

  return ((data ?? []) as { id: string; voucher: string; client_name: string; amount: number | null }[])
    .filter((r) => r.voucher)
    .map((r) => ({ id: r.id, number: r.voucher, who: r.client_name, amount: r.amount }));
}
