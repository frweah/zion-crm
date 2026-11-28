"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

/**
 * Whether this CRM may hold a client paid for by Medicaid (owner, 28 Nov 2026).
 *
 * The gate itself is `medicaid_payers_allowed()` in the database (0411) and
 * every refusal reads it, so this file sets one boolean and decides nothing.
 * It is a setting rather than a migration because the day it changes is a
 * decision about what this database is: the practice is a hybrid entity, the
 * waiver work is the covered component, and this CRM is outside it only while
 * no waiver client's record is kept here.
 *
 * Admin's to set, and the row rule on `org_settings` says so rather than this
 * file.
 */
export type MedicaidState = { error: string | null; ok: string | null };

export async function saveMedicaidPayers(
  _prev: MedicaidState,
  formData: FormData,
): Promise<MedicaidState> {
  const chosen = String(formData.get("medicaid") ?? "");
  if (chosen !== "on" && chosen !== "off") {
    return { error: "Choose off or on.", ok: null };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("org_settings")
    .update({ medicaid_payers: chosen === "on" })
    .eq("id", true);

  if (error) return { error: error.message, ok: null };

  revalidatePath("/admin/system");

  /**
   * Said as what it now permits or refuses, not as "saved".
   *
   * Turning this on is the moment this database stops being outside the
   * covered component, and a screen that answered "Saved" would be hiding the
   * only thing worth reading.
   */
  return {
    error: null,
    ok:
      chosen === "on"
        ? "Medicaid work may now be recorded here — this database is inside the covered component from now on."
        : "Medicaid work is refused here, and this database is the USOR side.",
  };
}
