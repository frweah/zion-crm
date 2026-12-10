"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentStaff } from "@/lib/session";
import { autofillForm } from "@/lib/form-autofill";
import { templateById } from "@/lib/form-templates";
import { can } from "@/lib/roles";
import { today, CAN_LOG_HOURS } from "@/lib/constants";
import { needsCode, takesHours } from "@/lib/hours-door";
import type { Json } from "@/lib/database.types";

/**
 * The two things staff do to a client record most often, done on the record.
 *
 * Logging a visit and billing for it were both journeys: out to Billing, find
 * the client again, find the authorization, come back. The rules are
 * unchanged - the hours trigger still refuses a future date or an overrun,
 * and the forms gate still decides what may be invoiced. Only the walk is
 * gone.
 */
export type VisitState = { error: string | null; ok: string | null };

function friendly(message: string): string {
  if (/authorized hours|additional hours/i.test(message)) {
    return "That would take the authorization past its authorized hours. Ask the counselor for more before logging it.";
  }
  if (/future/i.test(message)) return "That date has not happened yet.";
  // The database refuses a Job Coach any authorization that is not coaching
  // (0180). Its own wording is about row-level security, which tells the
  // person nothing about what they did.
  if (/row-level security/i.test(message)) {
    return "A Job Coach logs hours against a coaching authorization. That one is not coaching.";
  }
  return message;
}


/**
 * What the two doors ask of an entry before writing it.
 *
 * The screens narrow what is offered and this narrows what is accepted, which
 * are not the same job: a form post carries whatever it carries. The rules
 * are `lib/hours-door.ts`, read here and by both screens, so there is one
 * answer to each of the three questions rather than the three the doors had
 * between them on 9 December 2026.
 */
async function hoursMayGoThere(
  supabase: Awaited<ReturnType<typeof createClient>>,
  authId: string,
  primary: string,
  secondary: string,
): Promise<{ error: string } | { primary: string; secondary: string }> {
  const { data: auth } = await supabase
    .from("authorizations")
    .select("rate_type, parent_id, status, service_type")
    .eq("id", authId)
    .maybeSingle();
  if (!auth) return { error: "That authorization is not on the record any more." };
  if (!takesHours(auth)) {
    return {
      error:
        auth.parent_id !== null
          ? "Log the hours against the authorization itself — the month they belong to is worked out from the date."
          : `${auth.service_type} is not billed by the hour on that authorization, so hours do not go against it.`,
    };
  }
  // A service with no codes is written with none. USOR 95's fifteen are Job
  // Coaching's, and a WSA hour filed as "Develop work conditioning" told USOR
  // something that was not true of it.
  if (!needsCode(auth.service_type)) return { primary: "", secondary: "" };
  if (!primary) return { error: "Say which USOR 95 service the hours were." };
  return { primary, secondary };
}

/** Hours, against the authorization they are billable to. */
export async function logVisit(_prev: VisitState, formData: FormData): Promise<VisitState> {
  const me = await getCurrentStaff();
  if (!me || !(CAN_LOG_HOURS.includes(me.role) || can(me, "billing", "edit"))) {
    return { error: "Your role cannot log service hours.", ok: null };
  }

  const str = (k: string) => String(formData.get(k) ?? "").trim();
  const clientId = str("client_id");
  const authId = str("auth_id");
  const hours = Number(str("hours"));

  if (!authId) return { error: "Choose the authorization these hours are against.", ok: null };
  if (!hours || hours <= 0) return { error: "How many hours?", ok: null };

  const supabase = await createClient();
  const codes = await hoursMayGoThere(supabase, authId, str("primary_code"), str("secondary_code"));
  if ("error" in codes) return { error: codes.error, ok: null };

  const { error } = await supabase.from("service_entries").insert({
    auth_id: authId,
    date: str("date") || today(),
    hours,
    notes: str("notes"),
    non_billable: formData.get("non_billable") === "on",
    primary_code: codes.primary,
    secondary_code: codes.secondary,
    staff_id: me.id,
  });
  if (error) return { error: friendly(error.message), ok: null };

  revalidatePath(`/clients/${clientId}`);
  revalidatePath("/billing");
  return { error: null, ok: `${hours} hours logged against the authorization.` };
}

/**
 * Report & bill: open the USOR form this authorization needs, pre-filled.
 *
 * The form itself, the pre-fill and the signing are the forms engine's, all
 * of it already built. What this adds is arriving at the right one without
 * choosing a template from a list of eight.
 */
export async function startBilling(_prev: VisitState, formData: FormData): Promise<VisitState> {
  const me = await getCurrentStaff();
  if (!me) return { error: "You are not signed in.", ok: null };

  const clientId = String(formData.get("client_id") ?? "");
  const authId = String(formData.get("auth_id") ?? "").trim();
  const templateId = String(formData.get("template_id") ?? "").trim();
  const month = String(formData.get("month") ?? "").trim() || today().slice(0, 7);
  if (!authId || !templateId) return { error: "Choose the authorization and the form.", ok: null };

  const tpl = templateById(templateId);
  if (!tpl) return { error: "Unknown form.", ok: null };

  const supabase = await createClient();

  // A form already open for this authorization and month is the one to carry
  // on with - starting a second would split the month's hours across two.
  let draft = supabase
    .from("forms")
    .select("id")
    .eq("client_id", clientId)
    .eq("auth_id", authId)
    .eq("template_id", templateId)
    .eq("status", "Draft");
  // A monthly form is one per month; anything else is one per authorization.
  draft = tpl.monthly ? draft.eq("month", month) : draft.is("month", null);
  const { data: open } = await draft.limit(1).maybeSingle();

  if (open) redirect(`/clients/${clientId}/forms/${open.id}`);

  const data = await autofillForm(templateId, clientId, authId, month);
  const { data: row, error } = await supabase
    .from("forms")
    .insert({
      template_id: templateId,
      client_id: clientId,
      auth_id: authId,
      month: tpl.monthly ? month : null,
      status: "Draft",
      data: data as Json,
      created_by: me.id,
      created_by_name: me.name,
    })
    .select("id")
    .single();

  if (error) {
    return {
      error: tpl.sensitive
        ? "This form holds restricted content, so it is limited to Admin, Intake & Client Reports, or this client's assigned staff member."
        : error.message,
      ok: null,
    };
  }

  revalidatePath(`/clients/${clientId}`);
  redirect(`/clients/${clientId}/forms/${row.id}`);
}
