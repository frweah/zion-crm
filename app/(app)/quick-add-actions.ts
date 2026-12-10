"use server";

import { createClient } from "@/lib/supabase/server";
import { getCurrentStaff } from "@/lib/session";
import { LIVE_STATUSES, authorizationNumberLabel } from "@/lib/billing";
import { readRateSchedule, type ServiceRate } from "@/lib/rate-schedule";
import { today } from "@/lib/constants";
import { kindsForRole, type QuickKind } from "@/lib/quick-add";
import { categoryForStage } from "@/lib/report-shape";
import { addNote, addTask, addPlacement } from "./clients/[id]/actions";
import { addClientJob, updateClientJob, recordApplicationStatus } from "./clients/[id]/job-actions";
import { logSession } from "./hours/actions";
import { onlyHoursAuthorizations } from "@/lib/hours-door";
import { logServiceEntry } from "./billing/actions";

export type QuickAddState = { error: string | null; ok: string | null };

/**
 * The "+" in the header.
 *
 * Everything here already exists on a screen somewhere; the point is the
 * distance to it. Recording a phone call meant Clients, find the person, open
 * them, Notes, type, save — six steps for one sentence, which is how a note
 * ends up not written at all.
 *
 * Each kind hands straight to the action the full screen uses, rather than
 * writing its own insert. The rules about who may do what, what a task needs,
 * and what happens to an employer that already exists are worth having in one
 * place — a second, quicker way in should not also be a second set of rules.
 */

export async function quickAddOptions(): Promise<{
  clients: { id: string; name: string }[];
  employers: { id: string; name: string }[];
  categories: { key: string; label: string }[];
  /** The document types, and which start restricted (0203). */
  fileCategories: { key: string; label: string; restricted_by_default: boolean }[];
  /**
   * The clients this person may put a restricted document on.
   *
   * Asked for here because the "+" has to know before it draws the switch: an
   * ID defaults to restricted, and offering that where the database would
   * refuse it would put the scan up unrestricted instead - which is the one
   * outcome the default exists to prevent.
   */
  canRestrictFor: string[];
  /**
   * The authorizations billable hours can go against (§13.14).
   *
   * Hourly, still being worked, and the parent rather than a month - the hours
   * land on the month they were worked on their own (0171), so asking somebody
   * to pick a month would be asking them to do what the database does.
   */
  auths: { id: string; label: string; service: string }[];
  /**
   * The rate schedule, for the authorization form (§13.13).
   *
   * The form is the same one Billing and the client’s record show, and it
   * prices a service from the schedule Admin can change. Read here so the
   * modal does not keep a third copy of what Job Development costs.
   */
  rates: Record<string, ServiceRate>;
  kinds: QuickKind[];
  today: string;
}> {
  const me = await getCurrentStaff();
  if (!me) {
    return {
      clients: [], employers: [], categories: [], fileCategories: [],
      canRestrictFor: [], auths: [], rates: {}, kinds: [], today: today(),
    };
  }

  const supabase = await createClient();
  const [
    { data: clients },
    { data: employers },
    { data: categories },
    { data: fileCategories },
    { data: canRestrict },
    { data: auths },
    rates,
  ] = await Promise.all([
      supabase.from("clients").select("id, name").eq("status", "Active").order("name"),
      supabase.from("employers").select("id, name").order("name"),
      supabase.rpc("work_categories_for", { p_role: me.role }),
      supabase
        .from("client_file_categories")
        .select("key, label, restricted_by_default")
        .eq("active", true)
        .order("sort_order"),
      supabase.rpc("clients_i_can_restrict"),
      // The rule is `lib/hours-door.ts`, applied to the query rather than
              // written out again: these three conditions were `takesHours` in SQL.
              onlyHoursAuthorizations(
                supabase
                  .from("authorizations")
                  .select("id, number, service_type, client_id, rate_type, status, parent_id"),
              ).order("number"),
      readRateSchedule(supabase),
    ]);

  const nameOf = new Map((clients ?? []).map((c) => [c.id, c.name]));

  return {
    clients: clients ?? [],
    employers: employers ?? [],
    categories: (categories ?? []).map((c) => ({ key: c.key!, label: c.label! })),
    fileCategories: fileCategories ?? [],
    canRestrictFor: (canRestrict ?? []) as unknown as string[],
    auths: (auths ?? [])
      .filter((a) => nameOf.has(a.client_id))
      .map((a) => ({
        id: a.id,
        label: `${authorizationNumberLabel(a)} · ${nameOf.get(a.client_id)} · ${a.service_type}`,
        service: a.service_type,
      })),
    rates,
    kinds: kindsForRole(me.role),
    today: today(),
  };
}

/**
 * The jobs already on a client, for the interview picker.
 *
 * An interview belongs to a job. Offering a free-text employer here would
 * make a second, parallel record of the same application — so if there is no
 * job yet, the answer is to add the job first, and the modal says so.
 */
export async function jobsForClient(
  clientId: string,
): Promise<{ id: string; label: string; interview_on: string | null }[]> {
  if (!clientId) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("client_job_history")
    .select("match_id, employer_name, title, status, interview_on")
    .eq("client_id", clientId)
    // Not the ones entered in error (0421): booking an interview against one
    // would put it back on the calendar the mark took it off.
    .is("in_error_at", null)
    .order("status_rank", { ascending: false });

  return (data ?? [])
    .filter((j) => j.status !== "Hired" && j.status !== "Not selected" && j.status !== "Withdrawn")
    .map((j) => ({
      id: j.match_id as string,
      label: `${j.employer_name}${j.title ? " — " + j.title : ""} (${j.status})`,
      interview_on: j.interview_on,
    }));
}

export async function quickAdd(
  _prev: QuickAddState,
  formData: FormData,
): Promise<QuickAddState> {
  const me = await getCurrentStaff();
  if (!me) return { error: "You are not signed in.", ok: null };

  const what = String(formData.get("what") ?? "");
  if (!kindsForRole(me.role).includes(what as QuickKind)) {
    return { error: "Your role cannot add that.", ok: null };
  }

  const clientId = String(formData.get("client_id") ?? "").trim();
  const needsClient = what !== "session";
  if (needsClient && !clientId) return { error: "Which client?", ok: null };

  const pass = (pairs: Record<string, string | null | undefined>) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(pairs)) if (v != null) fd.set(k, v);
    return fd;
  };

  const str = (k: string) => String(formData.get(k) ?? "").trim();

  if (what === "note") {
    /**
     * The service the note is about, from the client's stage.
     *
     * Notes & documents guesses it the same way and lets somebody change it;
     * there is no room for a third dropdown in a box that exists to catch a
     * sentence between the car and the desk. It is not optional: `addNote`
     * has refused a note without one since the reports brief, and this is why
     * every note added from the "+" came back with "Say which service this
     * note is about" and nothing was written.
     */
    const supabase = await createClient();
    const { data: client } = await supabase
      .from("clients")
      .select("stage")
      .eq("id", clientId)
      .maybeSingle();

    const fd = pass({
      id: clientId,
      text: str("text"),
      type: str("type") || "General",
      category: categoryForStage(client?.stage ?? null),
      // How the contact happened, where the form asked (Part 3). A phone
      // call needs no answer: the type is the method.
      method: str("method") || null,
    });
    // The same default Notes & documents offers. Widening it is a decision, and
    // decisions belong on the screen that shows what is already there.
    fd.append("visible_roles", "Job Search");
    return addNote(_prev, fd);
  }

  if (what === "task") {
    return addTask(
      _prev,
      pass({ id: clientId, title: str("title"), due: str("due") || null }),
    );
  }

  if (what === "job") {
    const employerId = str("employer_id");
    return addClientJob(
      _prev,
      pass({
        client_id: clientId,
        title: str("title"),
        status: str("status") || "Applied",
        employer_id: employerId === "new" ? "" : employerId,
        new_employer: employerId === "new" ? str("new_employer") : "",
      }),
    );
  }

  if (what === "interview") {
    const matchId = str("match_id");
    const on = str("interview_on");
    if (!matchId) return { error: "Which job is the interview for?", ok: null };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(on)) return { error: "What date?", ok: null };

    // The date only. The read-back that used to be here existed because
    // `updateClientJob` wrote the whole row and would have blanked whatever
    // this form had no field for; it now writes only the fields it is sent,
    // so there is nothing to read back and nothing left to blank. It never
    // covered the interview's own time, kind or location anyway, so those
    // four were being cleared by every booking made from the "+".
    const result = await updateClientJob(
      _prev,
      pass({
        match_id: matchId,
        client_id: clientId,
        interview_on: on,
      }),
    );

    if (result.error) return result;

    /**
     * And booking it is where the application got to, so it goes in the
     * history like every other move.
     *
     * This used to send 'Interview' as a status, which has not been one of
     * the ten words since 0322 — so `updateClientJob` refused it as "Unknown
     * status" and every interview booked from the "+" failed. The date on the
     * entry is the interview's own, which is what
     * `application_status_lands_on_the_job` reads it as for this status.
     */
    const recorded = await recordApplicationStatus(
      _prev,
      pass({
        match_id: matchId,
        client_id: clientId,
        status: "Interview scheduled",
        at: on,
      }),
    );

    return recorded.error
      ? recorded
      : { error: null, ok: `Interview set for ${on}, with prep and the appointment.` };
  }

  if (what === "placement") {
    return addPlacement(
      _prev,
      pass({
        id: clientId,
        employer: str("employer"),
        title: str("title"),
        start_date: str("start_date") || null,
      }),
    );
  }

  /**
   * Billable hours against an authorization (§13.14).
   *
   * Handed to the same action the Hours tab uses, so the rules - no future
   * dates, never past the authorized hours - are enforced in one place and the
   * hours land on the month they were worked.
   */
  if (what === "hours") {
    const result = await logServiceEntry(
      { error: null, ok: null },
      pass({
        auth_id: str("auth_id"),
        date: str("worked_on"),
        hours: str("hours"),
        notes: str("description"),
        // USOR 95 asks which service the hour was, and this door had no field
        // for it: a coaching hour logged here would be refused by the action
        // that logs it everywhere else.
        primary_code: str("primary_code"),
        secondary_code: str("secondary_code"),
      }),
    );
    return { error: result.error, ok: result.ok };
  }

  // A work session is the one thing here that is about the person adding it
  // rather than a client, so the client is optional.
  return logSession(
    _prev,
    pass({
      worked_on: str("worked_on"),
      hours: str("hours"),
      description: str("description"),
      category: str("category") || null,
      client_id: clientId || null,
    }),
  );
}
