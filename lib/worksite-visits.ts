/**
 * A worksite visit is six numbers and a note.
 *
 * Step 6 of the forms brief, ruling 4. `Worksite visit` is a note type, and
 * one visit is one observation: six ratings from 1 to 10, on the six rows
 * USOR 93 asks about, dated by the note itself.
 *
 * **One visit is one observation, not two.** USOR 93 prints two
 * (`obs1`/`o1_*` and `obs2`/`o2_*`) over the same six rows, which is where
 * step 1's count of twelve and ruling 4's six both come from: six per visit,
 * two visits per form. A month with three visits fills the form from the
 * first two and the third is still on the record; a month with one fills half
 * the form, and a month with none fills none of it, which is the case that
 * must not produce a form that looks filled.
 *
 * The six rows are `WORKSITE_ROWS`, which already served USOR 93 and the WSA
 * form before this file existed. Nothing here restates them: the column names
 * are those keys with `r_` in front, worked out by `columnFor` rather than
 * typed out, so a seventh row added to the form cannot quietly go missing
 * here - it fails `check-worksite-visits` and the verify script, which ask the
 * table and the list about each other.
 *
 * `r_time` rather than `time`, because a column called `time` is a type name
 * in disguise.
 */
import { WORKSITE_ROWS } from "./form-templates.ts";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

/** The type a visit is filed under, spelled here and read everywhere else. */
export const VISIT_NOTE_TYPE = "Worksite visit";

/** The type a barrier is filed under. */
export const BARRIER_NOTE_TYPE = "Barrier";

/** The six rows, as the form asks them. */
export const VISIT_ROWS = WORKSITE_ROWS;

/** A rating is one of these, and the screen says so rather than hinting. */
export const LOWEST = 1;
export const HIGHEST = 10;

/** `attendance` → `r_attendance`. The whole of the mapping. */
export const columnFor = (key: string): string => `r_${key}`;

/** The six column names, in the order the form asks them. */
export const VISIT_COLUMNS: readonly string[] = VISIT_ROWS.map(([k]) => columnFor(k));

export type VisitRatings = Record<string, number | null>;

export type WorksiteVisit = {
  /** The note that is the visit. */
  noteId: string;
  /** The day it happened, which is the note's own date and not a second copy. */
  on: string;
  ratings: VisitRatings;
};

/**
 * One rating off a form, or the reason it is not one.
 *
 * Blank is a rating not given, which is allowed - a coach who did not see
 * somebody take a break should leave that row empty rather than invent a 5.
 * Anything else that is not a whole number in range is refused, because a
 * rating is the one thing on this note that a form prints as a number.
 */
export function readRating(raw: unknown): { value: number | null; error: string | null } {
  const text = String(raw ?? "").trim();
  if (text === "") return { value: null, error: null };
  if (!/^\d{1,2}$/.test(text)) {
    return { value: null, error: `A rating is a whole number from ${LOWEST} to ${HIGHEST}.` };
  }
  const n = Number(text);
  if (n < LOWEST || n > HIGHEST) {
    return { value: null, error: `A rating is a whole number from ${LOWEST} to ${HIGHEST}.` };
  }
  return { value: n, error: null };
}

/**
 * Every rating on a submitted form, or the first thing wrong with one.
 *
 * `given` is how many were answered. The table refuses a row where none was
 * (`worksite_observations_says_something`), and the action says so in a
 * sentence rather than letting that come back as a row-level error.
 */
export function readRatings(formData: {
  get(name: string): unknown;
}): { ratings: VisitRatings; given: number; error: string | null } {
  const ratings: VisitRatings = {};
  let given = 0;
  for (const [key] of VISIT_ROWS) {
    const column = columnFor(key);
    const { value, error } = readRating(formData.get(column));
    if (error) return { ratings: {}, given: 0, error };
    ratings[column] = value;
    if (value !== null) given += 1;
  }
  return { ratings, given, error: null };
}

type Client = SupabaseClient<Database>;

/**
 * The visits on a client's record in a month, oldest first.
 *
 * A failed read is not the answer "none": a month that could not be read must
 * not fill a form with blanks and look complete, so the error comes back and
 * the caller decides what to say about it.
 */
export async function readVisits(
  supabase: Client,
  clientId: string,
  month: string,
): Promise<{ visits: WorksiteVisit[]; error: string | null }> {
  const from = `${month}-01`;
  const next = new Date(`${from}T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const to = next.toISOString().slice(0, 10);

  /*
   * Two reads rather than an embed, on purpose.
   *
   * `notes` to `worksite_observations` is one foreign key and the embed
   * resolves - but a column list built from VISIT_ROWS is a string the typed
   * select parser cannot read, and the house answer to a PostgREST embed that
   * cannot resolve is an empty panel with no error in it. Two plain reads
   * cost one more round trip on a form fill and cannot fail that way.
   */
  const { data: noteRows, error: noteError } = await supabase
    .from("notes")
    .select("id, at")
    .eq("client_id", clientId)
    .eq("type", VISIT_NOTE_TYPE)
    .is("in_error_at", null)
    .gte("at", from)
    .lt("at", to)
    .order("at");

  if (noteError) return { visits: [], error: noteError.message };
  const notes = noteRows ?? [];
  if (notes.length === 0) return { visits: [], error: null };

  const { data: rated, error: ratedError } = await supabase
    .from("worksite_observations")
    .select("*")
    .in(
      "note_id",
      notes.map((n) => n.id),
    );

  if (ratedError) return { visits: [], error: ratedError.message };

  const byNote = new Map<string, Record<string, unknown>>();
  for (const row of rated ?? []) byNote.set(String(row.note_id), row);

  /*
   * A visit note with no ratings is left out. The table refuses a row with
   * nothing in it, so this is a note somebody filed as a visit and did not
   * rate - it stays on the record and USOR 93 does not print an observation
   * date with six blanks under it.
   */
  const visits: WorksiteVisit[] = [];
  for (const note of notes) {
    const held = byNote.get(String(note.id));
    if (!held) continue;
    const ratings: VisitRatings = {};
    for (const column of VISIT_COLUMNS) {
      const v = held[column];
      ratings[column] = typeof v === "number" ? v : null;
    }
    visits.push({ noteId: String(note.id), on: String(note.at), ratings });
  }

  return { visits, error: null };
}

/**
 * The ratings for a note that already exists.
 *
 * Here rather than in the action so the table is named in one file - the
 * check asks for that, and it is the same reason the read is here: a second
 * writer is a second place to remember the column names and the one-row-per-
 * note rule.
 *
 * The error comes back rather than being thrown. An RLS refusal on this table
 * writes no row and raises nothing, so a caller that ignored the answer would
 * report a visit it had not saved.
 */
export async function writeVisit(
  supabase: Client,
  noteId: string,
  ratings: VisitRatings,
): Promise<{ error: string | null }> {
  const { error } = await supabase
    .from("worksite_observations")
    .insert({ note_id: noteId, ...ratings });
  return { error: error ? error.message : null };
}

/**
 * USOR 93's two observations, filled from a month's visits.
 *
 * Prefixed `o1_` and `o2_` because that is what the form's own fields are
 * called. A month with one visit fills the first and leaves the second empty,
 * which is the truth about that month.
 */
export function usor93Fields(visits: WorksiteVisit[]): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  visits.slice(0, 2).forEach((visit, i) => {
    const prefix = `o${i + 1}_`;
    out[`obs${i + 1}`] = visit.on;
    for (const [key] of VISIT_ROWS) {
      const value = visit.ratings[columnFor(key)];
      if (value !== null && value !== undefined) out[prefix + key] = value;
    }
  });
  return out;
}
