import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { FORM_TEMPLATES, type FormTemplate } from "./form-templates.ts";
import { SERVICE_TYPES } from "./constants.ts";

type Supabase = SupabaseClient<Database>;

/**
 * Which services ask for which USOR form — one answer, from one table.
 *
 * The mapping used to be written twice. `form_templates.services` is a column
 * Admin alone may write, and `FORM_TEMPLATES[].services` was an array in
 * `lib/form-templates.ts`, and the screens split between them: Billing's
 * authorization detail read the table, the client record and USOR 96's
 * autofill read the array. They agreed on all eight forms when this was
 * measured on 10 December 2026, and the only thing holding them to each other
 * was `check-form-templates`, which needs database credentials and so cannot
 * run in `prebuild` — a check outside `prebuild` is a check that drifts.
 *
 * Nothing about that was visible from a screen. Admin would have opened the
 * new Settings -> Forms, ticked a service, watched the authorization screen
 * change and the client record not change, and had no way to tell which of
 * the two was lying. So the ruling of 9 December — what a service requires
 * comes from one Admin-editable table — is taken literally here: the table is
 * the authority, the array is gone, and the three readers that used it read
 * this instead.
 *
 * What a form *looks like* stays in `lib/form-templates.ts`: the fields, the
 * ratings, the order, the sentence about when it is due. That is the form USOR
 * publishes and not a thing the practice decides. Which services ask for it is
 * the practice's own policy, changes without a deploy, and is a row.
 *
 * `loadServiceForms` takes the client rather than making one, and the two
 * runtime imports below are relative rather than `@/`, so this file has no
 * server-only import and `check-form-services` can load it and run the rule
 * instead of reading it. A path alias is the thing that stops bare node
 * loading a module, which is how two of this repo's checks came to read
 * source text where they could have called the function.
 */

/** A form's id, against the services that ask for it. */
export type ServiceForms = ReadonlyMap<string, readonly string[]>;

/**
 * The mapping, read from `form_templates`.
 *
 * A failed read is not an empty mapping. `getCurrentStaff` read a failed query
 * as "no access" and signed the whole practice out, and the same mistake here
 * would quietly tell a client record that no authorization needs any form —
 * which reads exactly like a month with its paperwork done. So the error is
 * returned and the caller says so.
 */
export async function loadServiceForms(
  supabase: Supabase,
): Promise<{ forms: ServiceForms; error: string }> {
  const { data, error } = await supabase.from("form_templates").select("id, services");
  if (error) return { forms: new Map(), error: error.message };
  const forms = new Map<string, readonly string[]>();
  for (const row of data ?? []) forms.set(row.id, (row.services ?? []) as string[]);
  return { forms, error: "" };
}

/** The forms a service asks for, in the order the forms are listed. */
export function templatesForService(
  serviceType: string | null | undefined,
  forms: ServiceForms,
): FormTemplate[] {
  if (!serviceType) return [];
  return FORM_TEMPLATES.filter((t) => (forms.get(t.id) ?? []).includes(serviceType));
}

/** The services one form asks for. */
export function servicesForTemplate(templateId: string, forms: ServiceForms): readonly string[] {
  return forms.get(templateId) ?? [];
}

/**
 * The services to write, out of the ones ticked on Settings -> Forms.
 *
 * Here rather than in the action so that a check can run it instead of
 * reading it. The first version of `check-form-services` asked whether the
 * action mentioned SERVICE_TYPES within a hundred characters of an
 * `includes(`, which was true of the line that sorts them as well as the line
 * that refuses a stranger - so deleting the refusal outright did not fail the
 * check. A rule a check can call has no such gap.
 *
 * Two things it does. It names the first service the practice cannot
 * authorize rather than dropping it: a stranger written to this column would
 * make a form that no authorization can ever owe, and nothing downstream
 * would say so. And it returns them in the vocabulary's own order, so two
 * Admins ticking the same services leave the same row.
 */
export function pickServices(ticked: readonly string[]): { services: string[]; stranger: string } {
  const stranger = ticked.find((s) => !(SERVICE_TYPES as readonly string[]).includes(s)) ?? "";
  if (stranger !== "") return { services: [], stranger };
  return { services: SERVICE_TYPES.filter((s) => ticked.includes(s)), stranger: "" };
}
