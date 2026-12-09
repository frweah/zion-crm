"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentStaff } from "@/lib/session";
import { COLUMNS_KEY, columnsToStore } from "@/lib/list-columns";
import { GROUPING_KEY, groupingToStore } from "@/lib/board-grouping";
import type { Json } from "@/lib/database.types";

/**
 * Which columns this person keeps on the Clients list (C2).
 *
 * staff_prefs is the per-person store the saved views, the hints and the
 * caseload toggle already use, and its policy is the whole of the security
 * here: a row is readable and writable by the staff member it belongs to and
 * nobody else, so there is no sharing to get wrong.
 *
 * What to keep is `columnsToStore`, in lib, where `check-list-columns` can run
 * it over made-up input. Nothing is decided in this file: it writes what the
 * rule returns, and removes the row when the rule returns nothing.
 */
export async function setColumns(formData: FormData): Promise<void> {
  const me = await getCurrentStaff();
  if (!me) return;

  const keep = columnsToStore(me.role, formData.getAll("col"), formData.get("reset") === "1");

  const supabase = await createClient();

  if (keep === null) {
    await supabase.from("staff_prefs").delete().eq("staff_id", me.id).eq("key", COLUMNS_KEY);
  } else {
    await supabase
      .from("staff_prefs")
      .upsert(
        { staff_id: me.id, key: COLUMNS_KEY, value: keep as unknown as Json },
        { onConflict: "staff_id,key" },
      );
  }

  revalidatePath("/clients");
}

/**
 * Whether this person's board is grouped by stage (item 5).
 *
 * The same store as the columns above, the same policy, and the same rule
 * about a default: `groupingToStore` returns nothing where the choice is the
 * role's own, and nothing means remove the row rather than keep a copy of a
 * default that can change.
 */
export async function setGrouping(formData: FormData): Promise<void> {
  const me = await getCurrentStaff();
  if (!me) return;

  const keep = groupingToStore(me.role, formData.get("group"));

  const supabase = await createClient();

  if (keep === null) {
    await supabase.from("staff_prefs").delete().eq("staff_id", me.id).eq("key", GROUPING_KEY);
  } else {
    await supabase
      .from("staff_prefs")
      .upsert(
        { staff_id: me.id, key: GROUPING_KEY, value: keep as unknown as Json },
        { onConflict: "staff_id,key" },
      );
  }

  revalidatePath("/clients");
}
