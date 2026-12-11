"use server";

import { can } from "@/lib/roles";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isOnlyTemplate } from "@/lib/note-template";
import { CONTACT_METHODS, NEEDS_METHOD } from "@/lib/contact-methods";
import { readRatings, writeVisit, VISIT_NOTE_TYPE } from "@/lib/worksite-visits";
import { noteCategoryFromForm } from "@/lib/report-shape";
import { createClient } from "@/lib/supabase/server";
import { getCurrentStaff } from "@/lib/session";
import { STAGES, CAN_EDIT_CLIENTS as CAN_EDIT, today, PRACTICE_TZ } from "@/lib/constants";
import type { Update } from "@/lib/database.types";

export type DetailState = { error: string | null; ok: string | null };

/** Move a client along the pipeline. The history row is written by a trigger. */
/**
 * Move a client to a stage, from the record screen.
 *
 * This used to update the column. It goes through move_client now, for the
 * same reason the board does: a stage change writes a history row, a line in
 * the client's contact log, and a note saying why - and the database refuses
 * it without the note (0223). The refusal comes back in its own words.
 */
export async function setStage(_prev: DetailState, formData: FormData): Promise<DetailState> {
  const me = await getCurrentStaff();
  if (!me || !CAN_EDIT.includes(me.role)) {
    return { error: "Your role cannot change the pipeline stage.", ok: null };
  }

  const id = String(formData.get("id") ?? "");
  const stage = String(formData.get("stage") ?? "");
  const note = String(formData.get("note") ?? "").trim();
  if (!(STAGES as readonly string[]).includes(stage)) {
    return { error: "Unknown stage.", ok: null };
  }
  if (!note) return { error: "Say why they are moving.", ok: null };

  const supabase = await createClient();
  // The two things Job Placement means, asked for by the form when that is
  // the stage picked and refused by `move_client` when they are missing
  // (0374). They are sent on every move because an empty string is not an
  // employer and the database is the one deciding which stage needs them.
  const { data, error } = await supabase.rpc("move_client", {
    p_client: id,
    p_stage: stage,
    p_note: note,
    p_document: null,
    p_employer: String(formData.get("employer") ?? "").trim() || null,
    p_start: String(formData.get("hire_date") ?? "").trim() || null,
  });
  if (error) return { error: error.message, ok: null };

  revalidatePath(`/clients/${id}`);
  revalidatePath("/clients");
  // What the move had to say about the placement, where there was anything to
  // say. Record a job start is on this page too, and the two meet at the same
  // row: the same employer is the same placement, not a second one (0373).
  const said = Array.isArray(data) ? (data[0]?.said ?? null) : null;
  return { error: null, ok: `Moved to ${stage}${said ? ` — ${said}` : ""}.` };
}

/**
 * Edit the client's own fields. Date of birth and address are handled apart.
 *
 * Billing edits these too, on any client (0121): who a client is assigned to
 * decides nothing about what Billing may change, and no Billing seat is ever
 * the assigned one. The database says the same (clients_update).
 *
 * Every change is written to the directory log by the database as of 0192 -
 * which field, from what to what, by whom - the same way a counselor's has
 * been since 0099. It is a trigger rather than a line in here on purpose: the
 * sweeps, the imports and the agent write this table too, and a log that only
 * covers the one screen that remembered to call it is not a log.
 *
 * The fields below are the ones a person owns. Left out, deliberately:
 * client_no is the practice's own numbering and assigned in order; legacy_id,
 * ghl_id, merged_into and import_review are plumbing, written by the import,
 * the texting service and the merge. Stage has its own action above, and
 * status is the owner's call.
 *
 * **A form says which of them it carries, and this writes those and no
 * others** (client record brief, B3). Until the record was split into
 * sections there was one form with every field on it, so writing the lot was
 * the same thing as writing what was sent. It is not any more: the identity
 * sheet carries the name and the phone, Billing will carry the seats and the
 * WSA dates, Job search the target jobs - and a form that sent nine fields
 * through a writer that writes twenty would blank the other eleven on every
 * save. The `fields` the form declares are the only ones written, and
 * `scripts/check-one-place.mjs` asks that no two forms declare the same one.
 */

/**
 * Each field a form may declare, and how it is read off the form.
 *
 * A checkbox is why this is a map rather than a loop over the form's own
 * keys: an unchecked box sends nothing, so "absent" cannot mean "not mine"
 * and "false" at the same time. The form says what it carries; this says how
 * to read it.
 */
const CLIENT_FIELD_READERS: Record<string, (f: FormData) => string | number | boolean | null> = (() => {
  const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
  const orNull = (f: FormData, k: string) => (str(f, k) === "" ? null : str(f, k));
  const num = (f: FormData, k: string) => (str(f, k) ? Number(str(f, k)) : null);
  return {
    name: (f) => str(f, "name"),
    agency_id: (f) => str(f, "agency_id"),
    phone: (f) => str(f, "phone"),
    // A client with no number has to say why (0314), and until B3 there was
    // nowhere on the record to answer it: the box the database asks for was
    // only on the form that takes a new client on.
    no_phone_reason: (f) => str(f, "no_phone_reason"),
    email: (f) => str(f, "email"),
    gender: (f) => str(f, "gender"),
    unit: (f) => str(f, "unit"),
    preferred_locations: (f) => str(f, "preferred_locations"),
    job_search_email: (f) => str(f, "job_search_email"),
    counselor_id: (f) => orNull(f, "counselor_id"),
    referring_office: (f) => str(f, "referring_office"),
    caseload: (f) => str(f, "caseload"),
    schedule: (f) => str(f, "schedule"),
    target_jobs: (f) => str(f, "target_jobs"),
    assigned_staff_id: (f) => orNull(f, "assigned_staff_id"),
    billing_staff_id: (f) => orNull(f, "billing_staff_id"),
    wsa_tier: (f) => num(f, "wsa_tier"),
    wsa_completed: (f) => orNull(f, "wsa_completed"),
    wsa_submitted: (f) => orNull(f, "wsa_submitted"),
    wsa_paid: (f) => orNull(f, "wsa_paid"),
    funding_source: (f) => str(f, "funding_source"),
    ce: (f) => f.get("ce") !== null,
    status: (f) => str(f, "status"),
  };
})();
export async function updateClient(_prev: DetailState, formData: FormData): Promise<DetailState> {
  const me = await getCurrentStaff();
  if (!me || !(CAN_EDIT.includes(me.role) || can(me, "billing", "edit"))) {
    return { error: "Your role cannot edit client details.", ok: null };
  }

  const id = String(formData.get("id") ?? "");

  const claimed = String(formData.get("fields") ?? "")
    .split(/\s+/)
    .filter(Boolean);
  if (claimed.length === 0) {
    return { error: "That form did not say which fields it changes, so nothing was saved.", ok: null };
  }
  const unknown = claimed.filter((f) => !(f in CLIENT_FIELD_READERS));
  if (unknown.length > 0) {
    return { error: `Nothing was saved: this form asked to change ${unknown.join(", ")}.`, ok: null };
  }

  const supabase = await createClient();

  const patch: Record<string, string | number | boolean | null> = {};
  for (const field of claimed) {
    // Closing or holding a case is the owner's call — the prototype disables
    // the status control for everyone but Admin, and this is the same rule
    // where it cannot be got round by sending the field anyway.
    if (field === "status" && (me.role !== "Admin" || !CLIENT_FIELD_READERS.status(formData))) continue;
    patch[field] = CLIENT_FIELD_READERS[field](formData);
  }

  const { error } = await supabase
    .from("clients")
    .update(patch as Update<"clients">)
    .eq("id", id);

  if (error) return { error: error.message, ok: null };

  revalidatePath(`/clients/${id}`);
  revalidatePath("/clients");
  return { error: null, ok: "Saved." };
}

/**
 * Save the restricted fields. Whether this is allowed is decided by the
 * database — can_see_restricted() on client_private — not by this code.
 */
export async function updateRestricted(
  _prev: DetailState,
  formData: FormData,
): Promise<DetailState> {
  const me = await getCurrentStaff();
  if (!me || !CAN_EDIT.includes(me.role)) {
    return { error: "Your role cannot edit client details.", ok: null };
  }

  const id = String(formData.get("id") ?? "");
  const dob = String(formData.get("dob") ?? "").trim() || null;
  const address = String(formData.get("address") ?? "").trim();

  const supabase = await createClient();
  const { error } = await supabase
    .from("client_private")
    .upsert({ client_id: id, dob, address }, { onConflict: "client_id" });

  if (error) {
    return {
      error:
        "Those fields are restricted to Admin, Intake & Client Reports, or this client's assigned staff member.",
      ok: null,
    };
  }

  revalidatePath(`/clients/${id}`);
  return { error: null, ok: "Saved." };
}

/**
 * Add a note.
 *
 * Notes carry per-role visibility and are attributed and timestamped. Admin is
 * always included — the owner can see everything — and the author is taken
 * from the session, never from the form.
 */
export async function addNote(_prev: DetailState, formData: FormData): Promise<DetailState> {
  const me = await getCurrentStaff();
  if (!me) return { error: "You are not signed in.", ok: null };

  const clientId = String(formData.get("id") ?? "");
  const text = String(formData.get("text") ?? "").trim();
  if (!text) return { error: "Write something first.", ok: null };

  const type = String(formData.get("type") ?? "General");

  // Which service the note is about, which is how a monthly report sorts it.
  // Refused rather than guessed at here: the screen opens the picker on the
  // client's stage, so a note arriving with nothing means the box was emptied
  // on purpose and the right answer is to ask rather than to pick one.
  const category = noteCategoryFromForm(formData.get("category"));
  if (!category) return { error: "Say which service this note is about.", ok: null };

  /**
   * How the contact happened, where the note is one (Part 3, 23 November
   * 2026).
   *
   * Refused rather than guessed at, for the same reason the category is: the
   * form asks, and a note arriving without it means the box was emptied on
   * purpose. A phone call is not asked - the type is the method, and the
   * database fills that one in.
   *
   * The database refuses it too (`notes_say_how`). This is here so the answer
   * comes back in a sentence about the note rather than as a row-level error.
   */
  const method = String(formData.get("method") ?? "").trim();
  if (method && !(CONTACT_METHODS as readonly string[]).includes(method)) {
    return { error: "Say how it happened: in person, phone, video or text.", ok: null };
  }
  if (!method && NEEDS_METHOD.includes(type)) {
    return { error: "Say how it happened: in person, phone, video or text.", ok: null };
  }

  /*
   * A worksite visit's six ratings, read before anything is written.
   *
   * Refused here rather than left to the table, for the reason the category
   * and the method are: the answer should be a sentence about the visit, not
   * a row-level error. A rating left blank is a row the coach did not see and
   * is allowed; a visit with no rating at all is a note, and belongs in the
   * box above under a type that is not this one.
   */
  const visit = type === VISIT_NOTE_TYPE ? readRatings(formData) : null;
  if (visit?.error) return { error: visit.error, ok: null };
  if (visit && visit.given === 0) {
    return { error: "Rate at least one of the six, or file this under another type.", ok: null };
  }

  const roles = new Set<string>(["Admin"]);
  for (const r of formData.getAll("visible_roles")) roles.add(String(r));

  const supabase = await createClient();

  // A note that is nothing but the headings it was handed. The screen stops
  // this too, but it is checked here as well: the difference between a note
  // and an empty box with a shape is the whole point of the templates, and a
  // record that looks like documentation while saying nothing is worse on a
  // client's file than an honest gap.
  const { data: template } = await supabase.rpc("note_template_for", { p_type: type });
  if (template && isOnlyTemplate(text, template)) {
    return { error: "That is still just the headings — say what happened.", ok: null };
  }

  /**
   * A note written on the phone with no signal (0342).
   *
   * The phone makes the note's id when the note is written and sends it with
   * every attempt, so a second arrival is refused by the primary key and
   * answered as already added - the phone can retry as often as the signal
   * makes it, and the record gets one note. It also says when the note was
   * written, which is not when it arrived: a note typed in a car park at
   * 10:05 and sent at 11:40 happened at 10:05. Up to three days back, and
   * never in the future; anything else is the time it arrived.
   */
  const key = String(formData.get("key") ?? "").trim();
  const keyed = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key);
  const writtenRaw = String(formData.get("written_at") ?? "").trim();
  const written = writtenRaw ? new Date(writtenRaw) : null;
  const writtenOk =
    written &&
    !Number.isNaN(written.getTime()) &&
    written.getTime() <= Date.now() + 2 * 60_000 &&
    written.getTime() >= Date.now() - 3 * 86_400_000;

  /*
   * The id is settled here rather than read back.
   *
   * A visit's ratings go in a second row keyed by the note, so the id has to
   * be known - and `.select()` on the insert would not reliably give it:
   * `notes_read` asks that the reader's own role be in `visible_roles`, so a
   * coach filing a note for Admin alone can write it and cannot read it back.
   * That is the house trap of a RETURNING against a narrower read policy.
   *
   * A random id never collides, so the duplicate-key answer below stays what
   * it was - the phone's own key is the only case where a second arrival means
   * the note is already on the record.
   */
  const noteId = keyed ? key : crypto.randomUUID();

  const { error } = await supabase.from("notes").insert({
    id: noteId,
    ...(writtenOk && written
      ? {
          ts: written.toISOString(),
          at: written.toLocaleDateString("en-CA", { timeZone: PRACTICE_TZ }),
        }
      : {}),
    client_id: clientId,
    staff_id: me.id,
    staff_name: me.name,
    text,
    type,
    method: method || null,
    category,
    visible_roles: [...roles],
  });

  if (error) {
    if (keyed && error.code === "23505" && /notes_pkey/.test(error.message)) {
      return { error: null, ok: "Already added." };
    }
    return { error: error.message, ok: null };
  }

  /*
   * The ratings, once the note they belong to exists.
   *
   * The note is kept if this fails. An unrated visit note is still a record of
   * a visit, `readVisits` leaves it out rather than printing an observation
   * date with six blanks under it, and the person can add the numbers by
   * editing - which is a better outcome than deleting a note somebody wrote
   * because a second write did not land.
   */
  if (visit) {
    const { error: ratingError } = await writeVisit(supabase, noteId, visit.ratings);
    if (ratingError) {
      revalidatePath(`/clients/${clientId}`);
      return { error: `The note is saved. The ratings are not: ${ratingError}`, ok: null };
    }
  }

  revalidatePath(`/clients/${clientId}`);
  return { error: null, ok: visit ? "Visit added." : "Note added." };
}

/**
 * Corrects a note, into a history that says who changed what.
 *
 * Nothing here decides who may do it. `notes_update` admits the author and
 * Admin and has since it was written; the UPDATE grant names the six fields
 * an edit is about and no others, so `client_id`, `staff_name` and the
 * timestamps are out of reach whatever this sends; and `note_log` records
 * every one of those six, before and after. A copy of any of those rules kept
 * here is a copy that drifts.
 *
 * `.select()` on the way out is how a refusal is noticed at all: an update
 * that RLS declines raises nothing and reports no rows, so without reading
 * the row back this would report a correction that never happened.
 */
export async function correctNote(_prev: DetailState, formData: FormData): Promise<DetailState> {
  const me = await getCurrentStaff();
  if (!me) return { error: "You are not signed in.", ok: null };

  const clientId = String(formData.get("client_id") ?? "");
  const noteId = String(formData.get("note_id") ?? "");
  const text = String(formData.get("text") ?? "").trim();
  const at = String(formData.get("at") ?? "").trim();
  const method = String(formData.get("method") ?? "").trim();
  // Through the same rule the insert uses, for the same reason: the category
  // decides which service a note counts towards, so one the list does not
  // hold is refused rather than written.
  const category = noteCategoryFromForm(formData.get("category"));

  if (!noteId) return { error: "Say which note is being corrected.", ok: null };
  if (!text) return { error: "A note that says nothing is not a correction — write what happened.", ok: null };
  if (!category) return { error: "Say which service this note is about.", ok: null };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("notes")
    .update({
      text,
      ...(at ? { at } : {}),
      category,
      method: method || null,
    })
    .eq("id", noteId)
    .select("id")
    .maybeSingle();

  // The database's own sentence, unchanged. A warrant number typed into the
  // correction comes back this way, and so does a category it will not take.
  if (error) return { error: error.message, ok: null };
  if (!data) {
    return { error: "Only the person who wrote this note, or an Admin, can correct it.", ok: null };
  }

  revalidatePath(`/clients/${clientId}`);
  return { error: null, ok: "Corrected, and the change is on the note." };
}

/**
 * Marks a note as entered in error, or puts one back.
 *
 * Hidden, kept, logged (owner, 8 December 2026). The note stays on file and
 * leaves the timeline and every report. Nothing deletes it, because nothing
 * can: 0435 took DELETE off `notes` entirely, policy and grant both.
 *
 * Which way it goes is read from the row rather than sent by the button, so a
 * stale page cannot withdraw something twice or put back a note nobody
 * withdrew. After a withdrawal the note is invisible to everybody but Admin,
 * so Admin is in practice the seat that puts one back - which is the right way
 * round, since putting a note back ought to be done by somebody who can see
 * what they are putting back.
 */
export async function withdrawNote(_prev: DetailState, formData: FormData): Promise<DetailState> {
  const me = await getCurrentStaff();
  if (!me) return { error: "You are not signed in.", ok: null };

  const clientId = String(formData.get("client_id") ?? "");
  const noteId = String(formData.get("note_id") ?? "");
  if (!noteId) return { error: "Say which note this is about.", ok: null };

  const supabase = await createClient();
  const { data: row, error: readError } = await supabase
    .from("notes")
    .select("in_error_at")
    .eq("id", noteId)
    .maybeSingle();

  if (readError) return { error: readError.message, ok: null };
  if (!row) return { error: "That note is not there.", ok: null };

  const putting = row.in_error_at !== null;

  const { data, error } = await supabase
    .from("notes")
    .update(
      putting
        ? { in_error_at: null, in_error_by: null }
        : { in_error_at: new Date().toISOString(), in_error_by: me.id },
    )
    .eq("id", noteId)
    .select("id")
    .maybeSingle();

  if (error) return { error: error.message, ok: null };
  if (!data) {
    return { error: "Only the person who wrote this note, or an Admin, can mark it.", ok: null };
  }

  revalidatePath(`/clients/${clientId}`);
  return {
    error: null,
    ok: putting ? "Back on the timeline." : "Marked entered in error, and off the timeline.",
  };
}

/** Raise a task against this client. */
export async function addTask(_prev: DetailState, formData: FormData): Promise<DetailState> {
  const me = await getCurrentStaff();
  if (!me) return { error: "You are not signed in.", ok: null };

  const clientId = String(formData.get("id") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  if (!title) return { error: "A task needs a title.", ok: null };

  const due = String(formData.get("due") ?? "").trim() || null;
  const assigned = String(formData.get("assigned_staff_id") ?? "").trim() || me.id;

  const supabase = await createClient();
  const { error } = await supabase.from("tasks").insert({
    client_id: clientId,
    assigned_staff_id: assigned,
    title,
    due,
    status: "Open",
    created_by: me.id,
  });

  if (error) return { error: error.message, ok: null };

  revalidatePath(`/clients/${clientId}`);
  revalidatePath("/tasks");
  return { error: null, ok: "Task added." };
}


/**
 * Save the intake.
 *
 * The whole intake record is restricted tier — it carries accommodations,
 * emergency contacts and address — so whether this succeeds is decided by RLS,
 * not here. Submitting the first one moves the client to Intake and raises the
 * assessment task, as the prototype does.
 */
export async function saveIntake(_prev: DetailState, formData: FormData): Promise<DetailState> {
  const me = await getCurrentStaff();
  if (!me || !CAN_EDIT.includes(me.role)) {
    return { error: "Your role cannot complete intakes.", ok: null };
  }

  const clientId = String(formData.get("id") ?? "");
  const str = (k: string) => String(formData.get(k) ?? "").trim();

  if (formData.get("consent_signed") !== "on") {
    return { error: "The consent box must be checked before an intake can be saved.", ok: null };
  }

  const supabase = await createClient();

  // No existence check: intakes cannot be read without writing an access-log
  // entry, and looking one up in order to save it would put "read the intake"
  // in the log every time somebody typed into it. The database does the
  // conflict handling, which is where it was happening anyway.
  const payload = {
    phone: str("phone"),
    email: str("email"),
    address: str("address"),
    emergency_name: str("emergency_name"),
    emergency_phone: str("emergency_phone"),
    goals: str("goals"),
    availability: str("availability"),
    transportation: str("transportation") || "Own vehicle",
    accommodations: str("accommodations"),
  };

  const { data: wasFirst, error } = await supabase.rpc("save_intake", {
    p_client_id: clientId,
    p_data: payload,
  });

  if (error) {
    return {
      error:
        "The intake was not saved. This record is limited to Admin, Intake & Client Reports, or this client's assigned staff member.",
      ok: null,
    };
  }

  if (!wasFirst) {
    revalidatePath(`/clients/${clientId}`);
    return { error: null, ok: "Intake updated." };
  }

  // First submission: move Referral → Intake and raise the assessment task.
  const { data: client } = await supabase
    .from("clients")
    .select("stage, assigned_staff_id, name")
    .eq("id", clientId)
    .maybeSingle();

  // Saving the intake used to move them out of Referral. Referral is Intake
  // now (0223), so the move that follows an intake is to Assessment - and it
  // goes through move_client, which writes the history and the contact log
  // and refuses without a note. The note is this one, because the person did
  // not type it: the system did the moving and says so.
  let moved = "";
  if (client?.stage === "Intake") {
    const { error: stageError } = await supabase.rpc("move_client", {
      p_client: clientId,
      p_stage: "Assessment",
      p_note: "Intake saved, so the assessment is what comes next.",
      p_document: null,
    });
    if (!stageError) moved = " Moved to Assessment.";
  }

  await supabase.from("tasks").insert({
    client_id: clientId,
    assigned_staff_id: client?.assigned_staff_id ?? me.id,
    title: "Complete assessment",
    due: today(),
    status: "Open",
    created_by: me.id,
    system_generated: true,
  });

  revalidatePath(`/clients/${clientId}`);
  revalidatePath("/clients");
  revalidatePath("/tasks");
  return { error: null, ok: `Intake submitted.${moved} Assessment task raised.` };
}

/** Record a job start. */
export async function addPlacement(_prev: DetailState, formData: FormData): Promise<DetailState> {
  const me = await getCurrentStaff();
  if (!me || !CAN_EDIT.includes(me.role)) {
    return { error: "Your role cannot record placements.", ok: null };
  }

  const clientId = String(formData.get("id") ?? "");
  const employer = String(formData.get("employer") ?? "").trim();
  if (!employer) return { error: "An employer is required.", ok: null };

  const num = (k: string) => {
    const v = String(formData.get(k) ?? "").trim();
    return v === "" ? null : Number(v);
  };

  const supabase = await createClient();
  const { error } = await supabase.from("placements").insert({
    client_id: clientId,
    employer,
    title: String(formData.get("title") ?? "").trim(),
    start_date: String(formData.get("start_date") ?? "").trim() || null,
    wage: num("wage"),
    hours_week: num("hours_week"),
  });

  if (error) return { error: error.message, ok: null };

  revalidatePath(`/clients/${clientId}`);
  return { error: null, ok: `Placement at ${employer} recorded.` };
}

/**
 * Update a placement.
 *
 * The retention checks belong to whoever works the case; the two placement-fee
 * dates are Billing's. Both are on the same row, so the split is enforced here
 * by which fields each role is allowed to submit.
 */
export async function updatePlacement(
  _prev: DetailState,
  formData: FormData,
): Promise<DetailState> {
  const me = await getCurrentStaff();
  if (!me) return { error: "You are not signed in.", ok: null };

  const canEdit = CAN_EDIT.includes(me.role);
  const canBill = can(me, "billing", "edit");
  if (!canEdit && !canBill) return { error: "Your role cannot edit placements.", ok: null };

  const clientId = String(formData.get("id") ?? "");
  const placementId = String(formData.get("placement_id") ?? "");
  const str = (k: string) => String(formData.get(k) ?? "").trim();
  const date = (k: string) => str(k) || null;
  const num = (k: string) => (str(k) === "" ? null : Number(str(k)));
  const tri = (k: string) => (str(k) === "" ? null : str(k) === "yes");

  const patch: Update<"placements"> = {};

  if (canEdit) {
    patch.employer = str("employer");
    patch.title = str("title");
    patch.start_date = date("start_date");
    patch.wage = num("wage");
    patch.hours_week = num("hours_week");
    patch.check30 = date("check30");
    patch.check60 = date("check60");
    patch.check90 = date("check90");
    // The two the CRP billing pathway turns on (0111).
    patch.shifts_worked = num("shifts_worked") ?? 0;
    patch.fifth_shift_on = date("fifth_shift_on");
    patch.stability_on = date("stability_on");
    patch.stability_basis = str("stability_basis");
    // Three-valued: not answered stays null rather than becoming false (0112).
    patch.employer_benefits = tri("employer_benefits");
    patch.stem_occupation = tri("stem_occupation");
    patch.rural_client = tri("rural_client");
  }
  if (canBill) {
    patch.jp_submitted = date("jp_submitted");
    patch.jp_paid = date("jp_paid");
  }

  const supabase = await createClient();
  const { error } = await supabase.from("placements").update(patch).eq("id", placementId);
  if (error) return { error: error.message, ok: null };

  revalidatePath(`/clients/${clientId}`);
  return { error: null, ok: "Saved." };
}

/**
 * Record where texting consent stands.
 *
 * Granting needs a note saying how it was given, because that note is the
 * whole evidence if anybody ever asks. Withdrawing needs nothing — it is
 * always allowed, from anybody, at any time, and putting a hurdle in front of
 * it would be the wrong instinct in the wrong place.
 *
 * The database refuses both if the role is wrong or the client has no usable
 * number, so this is the shape of the form rather than the rule itself.
 */
export async function setSmsConsent(
  _prev: DetailState,
  formData: FormData,
): Promise<DetailState> {
  const me = await getCurrentStaff();
  if (!me) return { error: "You are not signed in.", ok: null };

  const clientId = String(formData.get("id") ?? "");
  const state = String(formData.get("state") ?? "");
  const method = String(formData.get("method") ?? "Verbal");
  const note = String(formData.get("note") ?? "").trim();
  // Which number, because a client may have three and their contacts have
  // their own (0331). The form carries it; where it does not, the number
  // texts go to is the one being answered about.
  const phone = String(formData.get("phone") ?? "").trim();

  const supabase = await createClient();
  let number = phone;
  if (!number) {
    const { data: client } = await supabase
      .from("clients")
      .select("phone")
      .eq("id", clientId)
      .maybeSingle();
    number = client?.phone ?? "";
  }
  if (!number) {
    return { error: "There is no number on this client, so there is nothing to consent to.", ok: null };
  }

  const { error } = await supabase.rpc("set_sms_consent", {
    p_client_id: clientId,
    p_phone: number,
    p_state: state,
    p_method: state === "Granted" ? method : "Staff",
    p_note: note,
  });

  if (error) return { error: error.message, ok: null };

  revalidatePath(`/clients/${clientId}`);
  return {
    error: null,
    ok:
      state === "Granted"
        ? "Consent recorded. Appointment reminders will go out the day before."
        : "Consent withdrawn. Nothing further will be sent to this client.",
  };
}

/**
 * Delete a client, with a reason.
 *
 * Almost nobody should be deleted - closing is the right answer for a client
 * whose work is finished, and it keeps the record. This is for somebody who
 * should never have been a record at all: a duplicate typed twice, a referral
 * entered against the wrong person.
 *
 * Every rule lives in delete_client, which refuses what should be refused and
 * writes what was removed before removing it. Nothing is checked twice here -
 * the message the database gives is the message the person reads, because it
 * is the one that knows which authorization to close.
 */
export async function deleteClient(_prev: DetailState, formData: FormData): Promise<DetailState> {
  const me = await getCurrentStaff();
  if (!me || me.role !== "Admin") {
    return { error: "Only an Admin deletes a client.", ok: null };
  }

  const id = String(formData.get("id") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  const typed = String(formData.get("confirm_name") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();

  if (!reason) return { error: "Say why this client is being deleted.", ok: null };
  if (typed.toLowerCase() !== name.toLowerCase()) {
    return { error: `Type the client's name exactly - "${name}" - to confirm.`, ok: null };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_client", { p_client: id, p_reason: reason });
  if (error) return { error: [error.message, error.hint].filter(Boolean).join(" "), ok: null };

  revalidatePath("/clients");
  revalidatePath("/billing");
  redirect(`/clients?deleted=${encodeURIComponent(name)}`);
}

