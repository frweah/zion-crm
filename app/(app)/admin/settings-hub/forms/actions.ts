"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentStaff } from "@/lib/session";
import { templateById } from "@/lib/form-templates";
import { pickServices } from "@/lib/form-services";

export type FormServicesState = { error: string | null; ok: string | null };

/**
 * Change which services ask for a form.
 *
 * Admin's alone, and `form_templates_admin_write` says the same in the
 * database. Both are needed: the policy is the rule, and the check here is
 * what lets the screen answer in a sentence instead of appearing to save.
 * An update RLS refuses raises nothing and returns no rows, so a screen that
 * trusted the absence of an error would say "Saved" to somebody whose change
 * never happened. The row is read back and compared.
 *
 * What this decides is which invoices are gated: a form marked required for
 * billing and not completed is what the database tests before an invoice can
 * be sent. So a service removed here is a service that stops owing that form,
 * and the sentence says so.
 */
export async function saveFormServices(
  _prev: FormServicesState,
  formData: FormData,
): Promise<FormServicesState> {
  const me = await getCurrentStaff();
  if (!me || me.role !== "Admin") {
    return { error: "Only Admin changes which services ask for a form.", ok: null };
  }

  const id = String(formData.get("template_id") ?? "");
  const tpl = templateById(id);
  if (!tpl) return { error: "Unknown form.", ok: null };

  const { services, stranger } = pickServices(
    formData.getAll("services").map((s) => String(s)),
  );
  if (stranger !== "") {
    return { error: `${stranger} is not a service the practice authorizes.`, ok: null };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("form_templates").update({ services }).eq("id", id);
  if (error) return { error: error.message, ok: null };

  const { data: after } = await supabase
    .from("form_templates")
    .select("services")
    .eq("id", id)
    .maybeSingle();
  const landed = (after?.services ?? []) as string[];
  if (landed.join("\u0000") !== services.join("\u0000")) {
    return { error: "The database did not take that change. Check the Admin seat.", ok: null };
  }

  revalidatePath("/admin/settings-hub/forms");
  revalidatePath("/billing", "layout");
  revalidatePath("/clients", "layout");

  return {
    error: null,
    ok:
      services.length === 0
        ? `${tpl.usor} is no longer asked for by any service.`
        : `${tpl.usor} is asked for by ${services.join(", ")}.`,
  };
}
