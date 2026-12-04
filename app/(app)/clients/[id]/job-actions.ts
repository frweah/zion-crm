"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentStaff } from "@/lib/session";
import { CAN_EDIT_CLIENTS, JOB_STATUSES, APPLICATION_STATUSES, today, INTERVIEW_KINDS, INTERVIEW_CONFIRMED, INTERVIEW_RESULTS } from "@/lib/constants";
import { parseJobPaste, SCHEDULES } from "@/lib/job-paste";
import { ownAccess } from "@/lib/sync-callers";
import { pushPendingEvents } from "@/lib/calendar-push";

export type JobState = { error: string | null; ok: string | null };

async function editor() {
  const me = await getCurrentStaff();
  if (!me) return { me: null, error: "You are not signed in." };
  if (!CAN_EDIT_CLIENTS.includes(me.role)) {
    return { me: null, error: "Your role does not change client records." };
  }
  return { me, error: null };
}


/**
 * Sends whatever the reminder trigger just queued for this person.
 *
 * Best effort and deliberately silent about its own failures: the job and its
 * reminders are saved either way, and the nightly sweep retries. Refusing the
 * save because Outlook was slow would be the wrong trade.
 */
async function pushForMe(
  supabase: Awaited<ReturnType<typeof createClient>>,
  staffId: string,
): Promise<void> {
  try {
    const { tokens } = ownAccess(supabase, staffId);
    await pushPendingEvents(supabase, staffId, tokens);
  } catch {
    // Left queued, and picked up by the sweep.
  }
}

const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

/**
 * Adds a job this client has tried.
 *
 * A job here is a lead plus this client against it, which is what the leads
 * board already stores — so a job added from the client's profile shows up on
 * the board, and one added on the board shows up here. There is one pipeline,
 * seen from two ends.
 *
 * The employer comes from the directory or is created alongside. Making
 * somebody leave the client, add an employer, and come back is how a job ends
 * up recorded as "Some Diner (?)" in a note instead.
 */
/** A value from its own list, or nothing. */
function oneOf(v: FormDataEntryValue | null, list: readonly string[]): string {
  const s = String(v ?? "").trim();
  return list.includes(s) ? s : "";
}

/** A web address, or nothing: a link field is not for notes. */
function url(v: FormDataEntryValue | null): string {
  const s = String(v ?? "").trim();
  return /^https?:\/\/\S+$/i.test(s) ? s : "";
}

/**
 * The employer this form means: the one chosen, or the one typed.
 *
 * Shared by adding a job and editing one, because the editor has to offer the
 * same two ways in. Making somebody leave the client, add an employer, and
 * come back is how a job ends up recorded as "Some Diner (?)" in a note
 * instead.
 *
 * An empty id and no error means the form did not carry an employer at all,
 * which is the editor's way of saying "leave it as it is". Adding a job
 * refuses that case itself, because a job with no employer is not a job.
 */
async function employerFor(
  supabase: Awaited<ReturnType<typeof createClient>>,
  formData: FormData,
  staffId: string,
): Promise<{ id: string; error: string | null }> {
  const chosen = String(formData.get("employer_id") ?? "").trim();
  const typed = String(formData.get("new_employer") ?? "").trim();

  if (chosen) return { id: chosen, error: null };
  if (!typed) return { id: "", error: null };

  // Matched on name first. Typing an employer that already exists should join
  // it, not make a second one — a directory with "Smith's Diner" twice is
  // worse than no directory.
  const { data: existing } = await supabase
    .from("employers")
    .select("id")
    .ilike("name", typed)
    .maybeSingle();

  if (existing) return { id: existing.id, error: null };

  const { data: created, error } = await supabase
    .from("employers")
    .insert({
      name: typed,
      contact_name: String(formData.get("contact_name") ?? "").trim(),
      contact_phone: String(formData.get("contact_phone") ?? "").trim(),
      contact_email: String(formData.get("contact_email") ?? "").trim(),
      created_by: staffId,
    })
    .select("id")
    .single();

  if (error) return { id: "", error: error.message };
  return { id: created.id, error: null };
}

export async function addClientJob(_prev: JobState, formData: FormData): Promise<JobState> {
  const { me, error: denied } = await editor();
  if (!me) return { error: denied, ok: null };

  const clientId = String(formData.get("client_id") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const status = String(formData.get("status") ?? "Saved");
  const employerId = String(formData.get("employer_id") ?? "");
  const newEmployer = String(formData.get("new_employer") ?? "").trim();

  if (!clientId) return { error: "No client given.", ok: null };
  if (!title) return { error: "What is the position?", ok: null };
  if (!JOB_STATUSES.includes(status as never)) return { error: "Unknown status.", ok: null };
  if (!employerId && !newEmployer) {
    return { error: "Choose an employer, or type a new one.", ok: null };
  }

  const supabase = await createClient();

  // ── the employer ───────────────────────────────────────────
  const { id: employer, error: employerError } = await employerFor(supabase, formData, me.id);
  if (employerError) return { error: employerError, ok: null };
  if (!employer) return { error: "Choose an employer, or type a new one.", ok: null };

  // ── the job ────────────────────────────────────────────────
  const { data: lead, error: leadError } = await supabase
    .from("job_leads")
    .insert({
      employer_id: employer,
      title,
      wage_range: String(formData.get("wage_range") ?? "").trim(),
      location: String(formData.get("location") ?? "").trim(),
      requisition: String(formData.get("requisition") ?? "").trim(),
      posting_url: url(formData.get("posting_url")),
      apply_url: url(formData.get("apply_url")),
      source: "Client profile",
      owner_staff_id: me.id,
      created_by: me.id,
    })
    .select("id")
    .single();

  if (leadError) return { error: leadError.message, ok: null };

  // ── this client against it ─────────────────────────────────
  const appliedOn = String(formData.get("applied_on") ?? "");
  const interviewOn = String(formData.get("interview_on") ?? "");
  const followUpOn = String(formData.get("follow_up_on") ?? "");

  const { error: matchError } = await supabase.from("lead_matches").insert({
    lead_id: lead.id,
    client_id: clientId,
    status,
    applied_on: isDate(appliedOn) ? appliedOn : status === "Applied" ? today() : null,
    interview_on: isDate(interviewOn) ? interviewOn : null,
    follow_up_on: isDate(followUpOn) ? followUpOn : null,
    notes: String(formData.get("notes") ?? "").trim(),
    created_by: me.id,
  });

  if (matchError) return { error: matchError.message, ok: null };

  await pushForMe(supabase, me.id);

  revalidatePath(`/clients/${clientId}`);
  revalidatePath("/leads");
  revalidatePath("/tasks");
  return { error: null, ok: `${title} added, and noted on the record.` };
}

/**
 * Adds the openings from a pasted block, one to a line (0422).
 *
 * The text is parsed here rather than taken from the screen. The screen runs
 * the same parser so that what she confirms is what this makes, but what it
 * sends is the lines she typed: an action that trusted a parsed list would be
 * an action that creates whatever was posted at it.
 *
 * A line with a Job ID joins the posting that already has that number at that
 * employer, rather than making a second one. That is what a requisition is
 * for, and it is how two clients end up on one posting instead of on two
 * copies of it — which is what the shared-posting warning in the editor is
 * about.
 */
export async function addJobsFromPaste(_prev: JobState, formData: FormData): Promise<JobState> {
  const { me, error: denied } = await editor();
  if (!me) return { error: denied, ok: null };

  const clientId = String(formData.get("client_id") ?? "");
  if (!clientId) return { error: "No client given.", ok: null };

  const lines = parseJobPaste(String(formData.get("lines") ?? ""));
  const jobs = lines.filter((j) => !j.problem);
  if (jobs.length === 0) {
    return { error: "No line in that box has both a job title and an employer.", ok: null };
  }

  const supabase = await createClient();

  // ── the employers, one read for all of them ────────────────
  const names = [...new Set(jobs.map((j) => j.employer.toLowerCase()))];
  const { data: known } = await supabase.from("employers").select("id, name");
  const byName = new Map(
    ((known ?? []) as { id: string; name: string }[]).map((e) => [e.name.trim().toLowerCase(), e.id]),
  );

  for (const name of names) {
    if (byName.has(name)) continue;
    const typed = jobs.find((j) => j.employer.toLowerCase() === name)?.employer ?? "";
    const { data: made, error } = await supabase
      .from("employers")
      .insert({ name: typed, created_by: me.id })
      .select("id")
      .single();
    if (error) return { error: error.message, ok: null };
    byName.set(name, made.id);
  }

  // ── the postings and this client against each ──────────────
  let added = 0;
  let already = 0;
  const refused: string[] = [];

  for (const job of jobs) {
    const employer = byName.get(job.employer.toLowerCase()) as string;

    let leadId = "";
    if (job.requisition) {
      const { data: same } = await supabase
        .from("job_leads")
        .select("id")
        .eq("employer_id", employer)
        .eq("requisition", job.requisition)
        .limit(1);
      leadId = (same ?? [])[0]?.id ?? "";
    }

    if (!leadId) {
      const { data: lead, error } = await supabase
        .from("job_leads")
        .insert({
          employer_id: employer,
          title: job.title,
          wage_range: job.wage_range,
          location: job.location,
          requisition: job.requisition,
          schedule: job.schedule,
          source: "Pasted list",
          owner_staff_id: me.id,
          created_by: me.id,
        })
        .select("id")
        .single();
      if (error) return { error: error.message, ok: null };
      leadId = lead.id;
    }

    const { error: matchError } = await supabase.from("lead_matches").insert({
      lead_id: leadId,
      client_id: clientId,
      status: "Saved",
      created_by: me.id,
    });

    // Already on this client's board, which is one posting and one client
    // twice. Counted and said at the end rather than refusing the whole
    // paste: the other nineteen lines are not wrong.
    if (matchError?.code === "23505") already += 1;
    else if (matchError) refused.push(`${job.employer} — ${matchError.message}`);
    else added += 1;
  }

  revalidatePath(`/clients/${clientId}`);
  revalidatePath("/leads");

  if (refused.length) return { error: refused[0], ok: null };

  const skipped = lines.length - jobs.length;
  return {
    error: null,
    ok: [
      `${added} ${added === 1 ? "job" : "jobs"} added`,
      already > 0 && `${already} already on the board`,
      skipped > 0 && `${skipped} ${skipped === 1 ? "line" : "lines"} left alone`,
    ]
      .filter(Boolean)
      .join(", "),
  };
}

/**
 * Changes the posting, the dates, and the interview's own details.
 *
 * Not the status. A status moves through `job_status_history` and nowhere
 * else, which is the whole of what makes the history a history: the column
 * has one writer, the trigger that lands the latest entry on it. Until 4
 * December 2026 this function wrote the column directly, so a status typed
 * here left no record of what it had been — and the chip above it reads the
 * history in preference, so on any job that had a history the change showed
 * in the editor and nowhere else on the screen.
 *
 * The posting's own four fields — position, employer, job ID and pay — live
 * on `job_leads`, which is why they were editable nowhere until now: this
 * function only ever wrote `lead_matches`, and fixing a typo in a title meant
 * removing the job and adding it again.
 *
 * Every field is written only where the form carried it. Three screens call
 * this with three different halves of it, and an update that blanked an
 * interview's time because quick-add's form has no field for it is the kind
 * of fault nobody reports, because the person who typed the time is not the
 * person who booked the interview.
 */
export async function updateClientJob(_prev: JobState, formData: FormData): Promise<JobState> {
  const { me, error: denied } = await editor();
  if (!me) return { error: denied, ok: null };

  const matchId = String(formData.get("match_id") ?? "");
  const clientId = String(formData.get("client_id") ?? "");
  const leadId = String(formData.get("lead_id") ?? "");

  if (!matchId) return { error: "No application given.", ok: null };

  const supabase = await createClient();

  // ── the posting ────────────────────────────────────────────
  //
  // One posting can be on more than one client's board, which is what a job
  // lead and a client against it being two records buys. So this changes what
  // the posting says for everybody on it, and the screen says so before it is
  // saved rather than afterwards: a title that is wrong is wrong for all of
  // them, and a quiet change to somebody else's board is not.
  if (leadId) {
    const title = String(formData.get("title") ?? "").trim();
    if (!title) return { error: "What is the position?", ok: null };

    const { id: employer, error: employerError } = await employerFor(supabase, formData, me.id);
    if (employerError) return { error: employerError, ok: null };

    const { error } = await supabase
      .from("job_leads")
      .update({
        title,
        wage_range: String(formData.get("wage_range") ?? "").trim(),
        requisition: String(formData.get("requisition") ?? "").trim(),
        // Only where the form carried it (0422). Quick-add has no Hours field,
        // and an update that blanked the posting's hours because the form it
        // came from has no box for them is the same fault as the interview
        // time above.
        ...(formData.has("schedule") ? { schedule: oneOf(formData.get("schedule"), SCHEDULES) } : {}),
        ...(employer ? { employer_id: employer } : {}),
      })
      .eq("id", leadId);

    if (error) return { error: error.message, ok: null };
  }

  // ── this client against it ─────────────────────────────────
  const patch: Record<string, unknown> = {};
  const date = (k: string) => {
    if (!formData.has(k)) return;
    const v = String(formData.get(k) ?? "");
    patch[k] = isDate(v) ? v : null;
  };
  const text = (k: string) => {
    if (formData.has(k)) patch[k] = String(formData.get(k) ?? "").trim();
  };
  const from = (k: string, list: readonly string[]) => {
    if (formData.has(k)) patch[k] = oneOf(formData.get(k), list);
  };

  date("applied_on");
  date("interview_on");
  date("follow_up_on");
  text("outcome");
  text("notes");
  // The interview's own details (0117): the time puts it on the calendar at
  // that hour, and a cancelled one stops the reminders.
  if (formData.has("interview_time")) {
    const t = String(formData.get("interview_time") ?? "");
    patch.interview_time = /^\d{2}:\d{2}$/.test(t) ? t : null;
  }
  from("interview_kind", INTERVIEW_KINDS);
  text("interview_location");
  from("interview_confirmed", INTERVIEW_CONFIRMED);
  from("interview_result", INTERVIEW_RESULTS);

  if (Object.keys(patch).length > 0) {
    // Not one that was entered in error (0421). The editor is never drawn for
    // one, so this is about a form posted at the action rather than at the
    // screen — and it is asked for in the statement rather than in a read
    // before it, so there is no moment between the two.
    const { data: saved, error } = await supabase
      .from("lead_matches")
      .update(patch as never)
      .eq("id", matchId)
      .is("in_error_at", null)
      .select("id");

    if (error) return { error: error.message, ok: null };
    if (!saved || saved.length === 0) {
      return { error: "That job is not there to change — it was removed as entered in error.", ok: null };
    }
  }

  await pushForMe(supabase, me.id);

  revalidatePath(`/clients/${clientId}`);
  revalidatePath("/leads");
  revalidatePath("/tasks");
  return { error: null, ok: "Saved." };
}

/**
 * Records where an application got to (0270).
 *
 * One of the nine, the day it happened, and who found out. It is added rather
 * than overwritten, so an application can say when it was applied for as well
 * as what came of it — which is the whole point and is not something a column
 * can do.
 *
 * Who may do it is the database's question, not this one: the policy asks
 * `can_record_application_status`, which is whoever may record a job search
 * update plus the staff member the client is assigned to. So the error a
 * person sees comes back from the rule that refused them.
 */
export async function recordApplicationStatus(
  _prev: JobState,
  formData: FormData,
): Promise<JobState> {
  const me = await getCurrentStaff();
  if (!me) return { error: "You are not signed in.", ok: null };

  const matchId = String(formData.get("match_id") ?? "");
  const clientId = String(formData.get("client_id") ?? "");
  const status = String(formData.get("status") ?? "");
  const at = String(formData.get("at") ?? "");

  if (!matchId) return { error: "No application given.", ok: null };
  if (!APPLICATION_STATUSES.includes(status as never)) {
    return { error: "Choose where the application got to.", ok: null };
  }
  if (at && !isDate(at)) return { error: "That date is not a date.", ok: null };

  const supabase = await createClient();

  // Not onto one that was entered in error (0421). The history is append-only,
  // so an entry recorded against a mistake could not be taken off again — and
  // it would sit in the client's own records request with nothing around it to
  // say the application never happened.
  const { data: match } = await supabase
    .from("lead_matches")
    .select("in_error_at")
    .eq("id", matchId)
    .maybeSingle();
  if (match?.in_error_at) {
    return { error: "That job was removed as entered in error — record this on the one that replaced it.", ok: null };
  }

  const { error } = await supabase.from("job_status_history").insert({
    match_id: matchId,
    status,
    at: at || today(),
    note: String(formData.get("note") ?? "").trim(),
    reported_by: me.id,
    reported_by_name: me.name,
  });

  if (error) return { error: error.message, ok: null };

  await pushForMe(supabase, me.id);

  revalidatePath(`/clients/${clientId}`);
  revalidatePath("/leads");
  revalidatePath("/tasks");
  return { error: null, ok: "Recorded." };
}

/**
 * Marks a job as entered in error (0421).
 *
 * It looks like Delete to the person doing it and it is not one. A mistaken
 * application has three things hanging off it on delete cascade: the client's
 * own answer to the Friday text, its status history, and its weekly update
 * items. Deleting the line would take the client's words with it, so the row
 * stays, says it should never have been there, and drops out of every board
 * and count.
 *
 * Who did it and when are the database's answer, stamped by a trigger that
 * also refuses a second go — so the date sent from here is only what the row
 * would have said if nothing were watching, and a double click comes back
 * with the rule's own sentence rather than moving the date.
 *
 * It used to be a delete, and a delete on this table is Admin's alone. For
 * everybody else it affected no rows, raised nothing, and said "Removed."
 */
export async function removeClientJob(_prev: JobState, formData: FormData): Promise<JobState> {
  const { me, error: denied } = await editor();
  if (!me) return { error: denied, ok: null };

  const clientId = String(formData.get("client_id") ?? "");
  const matchId = String(formData.get("match_id") ?? "");
  if (!matchId) return { error: "No job given.", ok: null };

  const supabase = await createClient();
  const { data: marked, error } = await supabase
    .from("lead_matches")
    .update({ in_error_at: new Date().toISOString(), in_error_by: me.id })
    .eq("id", matchId)
    .select("id");

  if (error) return { error: error.message, ok: null };
  // No error and no row is the row not being there to mark. The rule that
  // could refuse this is the same five roles `editor` has already asked about,
  // so this is the only thing left that it can be.
  if (!marked || marked.length === 0) {
    return { error: "Nothing was removed — open the record again and see whether the job is still there.", ok: null };
  }

  revalidatePath(`/clients/${clientId}`);
  revalidatePath("/leads");
  revalidatePath("/tasks");
  return { error: null, ok: "Removed. It stays on the record as entered in error." };
}

/**
 * Puts an application that was marked as entered in error back on the board.
 *
 * Admin's alone (owner, 4 December 2026), and asked here only so the button
 * nobody else is shown cannot be posted at anyway. The rule itself is in the
 * database: the trigger refuses a put-back from any other role, so a role
 * added to CAN_EDIT_CLIENTS later does not quietly inherit this.
 *
 * Who put it back and when are not sent from here either. They are stamped
 * into application_error_changes alongside the mark that preceded them
 * (0423), which is where the history lives now that clearing the two columns
 * is what puts the row back on all nineteen readers.
 *
 * The interview it had booked comes back onto the calendar with it, by the
 * reminder trigger being told about the column (0421). That is the same
 * reminder the mark took away, and it still sends no text.
 */
export async function putClientJobBack(_prev: JobState, formData: FormData): Promise<JobState> {
  const { me, error: denied } = await editor();
  if (!me) return { error: denied, ok: null };
  if (me.role !== "Admin") {
    return { error: "Only Admin can put a removed job back on the board.", ok: null };
  }

  const clientId = String(formData.get("client_id") ?? "");
  const matchId = String(formData.get("match_id") ?? "");
  if (!matchId) return { error: "No job given.", ok: null };

  const supabase = await createClient();
  const { data: back, error } = await supabase
    .from("lead_matches")
    .update({ in_error_at: null })
    .eq("id", matchId)
    .select("id");

  if (error) return { error: error.message, ok: null };
  if (!back || back.length === 0) {
    return { error: "Nothing was put back — open the record again and see whether the job is still listed as removed.", ok: null };
  }

  revalidatePath(`/clients/${clientId}`);
  revalidatePath("/leads");
  revalidatePath("/tasks");
  return { error: null, ok: "Back on the board." };
}
