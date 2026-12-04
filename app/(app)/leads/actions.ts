"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentStaff } from "@/lib/session";
import { today, APPLICATION_STATUSES } from "@/lib/constants";

export type LeadState = { error: string | null; ok: string | null };

const CAN_EDIT = ["Admin", "Job Search"];

async function editor() {
  const me = await getCurrentStaff();
  if (!me) return { me: null, error: "You are not signed in." };
  if (!CAN_EDIT.includes(me.role)) {
    return { me: null, error: "Job leads are worked by Job Search and Admin." };
  }
  return { me, error: null };
}

export async function createEmployer(_prev: LeadState, formData: FormData): Promise<LeadState> {
  const { me, error: denied } = await editor();
  if (!me) return { error: denied, ok: null };

  const name = String(formData.get("name") ?? "").trim();
  if (!name) return { error: "An employer needs a name.", ok: null };

  const str = (k: string) => String(formData.get(k) ?? "").trim();

  const supabase = await createClient();
  const { error } = await supabase.from("employers").insert({
    name,
    industry: str("industry"),
    address: str("address"),
    contact_name: str("contact_name"),
    contact_phone: str("contact_phone"),
    contact_email: str("contact_email"),
    hiring_pattern: str("hiring_pattern"),
    notes: str("notes"),
    relationship_status: str("relationship_status") || "Prospect",
    created_by: me.id,
  });

  if (error) {
    return {
      error: error.code === "23505" ? `${name} is already in the directory.` : error.message,
      ok: null,
    };
  }

  revalidatePath("/leads");
  return { error: null, ok: `${name} added.` };
}

export async function setEmployerStatus(_prev: LeadState, formData: FormData): Promise<LeadState> {
  const { me, error: denied } = await editor();
  if (!me) return { error: denied, ok: null };

  const supabase = await createClient();
  const { error } = await supabase
    .from("employers")
    .update({ relationship_status: String(formData.get("relationship_status") ?? "Prospect") })
    .eq("id", String(formData.get("employer_id") ?? ""));

  if (error) return { error: error.message, ok: null };
  revalidatePath("/leads");
  return { error: null, ok: "Saved." };
}

export async function createLead(_prev: LeadState, formData: FormData): Promise<LeadState> {
  const { me, error: denied } = await editor();
  if (!me) return { error: denied, ok: null };

  const employerId = String(formData.get("employer_id") ?? "").trim();
  const title = String(formData.get("title") ?? "").trim();
  if (!employerId) return { error: "Choose the employer.", ok: null };
  if (!title) return { error: "What is the job title?", ok: null };

  const str = (k: string) => String(formData.get(k) ?? "").trim();

  const supabase = await createClient();
  const { error } = await supabase.from("job_leads").insert({
    employer_id: employerId,
    title,
    wage_range: str("wage_range"),
    hours_week: str("hours_week"),
    shift: str("shift"),
    requirements: str("requirements"),
    source: str("source"),
    posted_date: str("posted_date") || null,
    status: "Open",
    owner_staff_id: str("owner_staff_id") || me.id,
    created_by: me.id,
  });

  if (error) return { error: error.message, ok: null };

  revalidatePath("/leads");
  return { error: null, ok: `${title} added.` };
}

export async function setLeadStatus(_prev: LeadState, formData: FormData): Promise<LeadState> {
  const { me, error: denied } = await editor();
  if (!me) return { error: denied, ok: null };

  const id = String(formData.get("lead_id") ?? "");
  const supabase = await createClient();
  const { error } = await supabase
    .from("job_leads")
    .update({ status: String(formData.get("status") ?? "Open") })
    .eq("id", id);

  if (error) return { error: error.message, ok: null };
  revalidatePath("/leads");
  revalidatePath(`/leads/${id}`);
  return { error: null, ok: "Saved." };
}

/**
 * Put a client forward for an opening.
 *
 * The typed note on the client is written by a database trigger, not here, so
 * it happens however the row is created — and so the same work never has to be
 * typed twice into the client record.
 */
export async function createMatch(_prev: LeadState, formData: FormData): Promise<LeadState> {
  const { me, error: denied } = await editor();
  if (!me) return { error: denied, ok: null };

  const leadId = String(formData.get("lead_id") ?? "");
  const clientId = String(formData.get("client_id") ?? "").trim();
  if (!clientId) return { error: "Choose a client.", ok: null };

  const status = String(formData.get("status") ?? "Saved");
  const supabase = await createClient();
  const { error } = await supabase.from("lead_matches").insert({
    lead_id: leadId,
    client_id: clientId,
    status,
    notes: String(formData.get("notes") ?? "").trim(),
    applied_on: status === "Applied" ? today() : null,
    created_by: me.id,
  });

  if (error) {
    return {
      error:
        error.code === "23505"
          ? "That client is already on this opening."
          : error.message,
      ok: null,
    };
  }

  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/leads");
  return { error: null, ok: "Added, and noted on the client record." };
}

/**
 * Moves an application along, from the leads board.
 *
 * Through `job_status_history`, which is how the client's own board does it:
 * the status column has one writer, the trigger that lands the latest entry
 * on it. Until 4 December 2026 this wrote the column directly, so a status
 * changed here left no history at all — and the client's record reads the
 * history in preference to the column, so the change showed on this board
 * and not on the person's own.
 *
 * The four date branches that used to be here have gone with it. They named
 * 'Interview', 'Follow-up', 'Not selected' and 'Withdrawn', none of which has
 * been one of the ten words since 0322 — so they were dead, and the
 * constraint on the column would have refused anything that reached them.
 * `application_status_lands_on_the_job` fills the dates now, and fills only
 * the blank ones: a date somebody typed is not ours to move.
 */
export async function setMatchStatus(_prev: LeadState, formData: FormData): Promise<LeadState> {
  const { me, error: denied } = await editor();
  if (!me) return { error: denied, ok: null };

  const matchId = String(formData.get("match_id") ?? "");
  const leadId = String(formData.get("lead_id") ?? "");
  const status = String(formData.get("status") ?? "");

  if (!matchId) return { error: "No application given.", ok: null };
  if (!APPLICATION_STATUSES.includes(status as never)) {
    return { error: "Choose where the application got to.", ok: null };
  }

  const supabase = await createClient();

  // Whose record this lands on, so the record is redrawn with it. The board
  // used to write a note onto a client page it never revalidated, so the
  // person reading that page saw the change on the next load and not this one.
  const { data: match } = await supabase
    .from("lead_matches")
    .select("client_id, in_error_at")
    .eq("id", matchId)
    .maybeSingle();

  // Not onto one that was entered in error (0421). The history is append-only,
  // so this could not be taken off again.
  if (match?.in_error_at) {
    return { error: "That application was removed as entered in error — record this on the one that replaced it.", ok: null };
  }

  const { error } = await supabase.from("job_status_history").insert({
    match_id: matchId,
    status,
    at: today(),
    reported_by: me.id,
    reported_by_name: me.name,
  });

  if (error) return { error: error.message, ok: null };

  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/leads");
  if (match?.client_id) revalidatePath(`/clients/${match.client_id}`);
  return {
    error: null,
    ok:
      status === "Hired"
        ? "Marked as hired and noted on the client. Create the placement when you are ready."
        : "Saved, and noted on the client record.",
  };
}

/**
 * Create the Placement record for a hired match.
 *
 * Deliberately a separate, explicit step rather than something that happens
 * when a card is dragged to Hired. A placement carries the 30/60/90 retention
 * checks USOR measures and the placement fee — it should exist because someone
 * decided it does.
 */
export async function createPlacementFromMatch(
  _prev: LeadState,
  formData: FormData,
): Promise<LeadState> {
  const { me, error: denied } = await editor();
  if (!me) return { error: denied, ok: null };

  const matchId = String(formData.get("match_id") ?? "");
  const leadId = String(formData.get("lead_id") ?? "");
  const startDate = String(formData.get("start_date") ?? "").trim() || null;

  const supabase = await createClient();

  const { data: match } = await supabase
    .from("lead_matches")
    .select("id, client_id, status, placement_id, lead_id, in_error_at")
    .eq("id", matchId)
    .maybeSingle();

  if (!match) return { error: "That match no longer exists.", ok: null };
  // A placement carries the retention checks and the placement fee, so it is
  // the last thing that should be built on an application entered in error.
  if (match.in_error_at) {
    return { error: "That application was removed as entered in error — a placement cannot be made from it.", ok: null };
  }
  if (match.status !== "Hired") {
    return { error: "Mark the match as Hired first.", ok: null };
  }
  if (match.placement_id) {
    return { error: "A placement has already been created for this match.", ok: null };
  }

  const { data: lead } = await supabase
    .from("job_leads")
    .select("title, employer_id")
    .eq("id", match.lead_id)
    .maybeSingle();

  const { data: employer } = lead
    ? await supabase.from("employers").select("name").eq("id", lead.employer_id).maybeSingle()
    : { data: null };

  const { data: placement, error } = await supabase
    .from("placements")
    .insert({
      client_id: match.client_id,
      employer: employer?.name ?? "",
      title: lead?.title ?? "",
      start_date: startDate,
    })
    .select("id")
    .single();

  if (error) return { error: error.message, ok: null };

  await supabase.from("lead_matches").update({ placement_id: placement.id }).eq("id", matchId);

  revalidatePath(`/leads/${leadId}`);
  revalidatePath(`/clients/${match.client_id}`);
  redirect(`/clients/${match.client_id}?tab=jobs`);
}
