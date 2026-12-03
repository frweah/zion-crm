"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentStaff } from "@/lib/session";

export type TeamFileState = {
  error: string | null;
  ok: string | null;
  url?: string;
};

/**
 * Records a report the browser has already put in storage.
 *
 * The same shape as a client document (clients/[id]/files/actions.ts): the
 * bytes never pass through a server action, and the storage policies check
 * the uploader just as well. Only the row is recorded here, once the file is
 * safely up.
 *
 * Nothing in this file checks the type, the month or who may file: the
 * category is a foreign key, the month has a constraint, and the insert
 * policy decides the rest. A copy of those rules kept here is a copy that
 * drifts — which is what happened to the list of document kinds before it
 * became a table.
 */
export async function recordTeamFile(
  _prev: TeamFileState,
  formData: FormData,
): Promise<TeamFileState> {
  const me = await getCurrentStaff();
  if (!me) return { error: "You are not signed in.", ok: null };

  const storagePath = String(formData.get("storage_path") ?? "");
  const filename = String(formData.get("filename") ?? "").trim();
  const month = String(formData.get("month") ?? "").trim();
  const clientId = String(formData.get("client_id") ?? "").trim();

  if (!storagePath || !filename) {
    return { error: "The upload did not complete. Nothing was recorded.", ok: null };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("team_files").insert({
    filename,
    storage_path: storagePath,
    mime_type: String(formData.get("mime_type") ?? ""),
    size_bytes: Number(formData.get("size_bytes") ?? 0),
    category: String(formData.get("category") ?? "Other"),
    month,
    client_id: clientId || null,
    note: String(formData.get("note") ?? "").trim(),
    uploaded_by: me.id,
    uploaded_by_name: me.name,
  });

  if (error) {
    // The file is up but unrecorded, so it is invisible to everybody and
    // nobody can take it down. Remove it rather than leave that behind.
    await supabase.storage.from("team-files").remove([storagePath]);
    // The database's own sentence, unchanged. A warrant number in the name or
    // the note comes back this way, and it already says what to do about it.
    return { error: error.message, ok: null };
  }

  revalidatePath("/team-files");
  return { error: null, ok: `${filename} is in Team files.` };
}

/**
 * A short-lived link to one report.
 *
 * The bucket is private, so this is the only way to open one, and the storage
 * policy decides whether the link can be minted at all.
 */
export async function getTeamFileUrl(
  _prev: TeamFileState,
  formData: FormData,
): Promise<TeamFileState> {
  const me = await getCurrentStaff();
  if (!me) return { error: "You are not signed in.", ok: null };

  const path = String(formData.get("storage_path") ?? "");
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from("team-files").createSignedUrl(path, 120);

  if (error || !data?.signedUrl) {
    return { error: "That file is not available to you.", ok: null };
  }
  return { error: null, ok: null, url: data.signedUrl };
}

/**
 * Takes a report down. Admin's (owner, 2 December 2026).
 *
 * The row delete goes first and through the RLS-bound client, so the database
 * decides — a shared drawer anybody can empty is a drawer nobody can rely on.
 * Only once that has passed does the object go, with the service role,
 * because the storage delete policy cannot ask about a row that is gone.
 */
export async function deleteTeamFile(
  _prev: TeamFileState,
  formData: FormData,
): Promise<TeamFileState> {
  const me = await getCurrentStaff();
  if (!me) return { error: "You are not signed in.", ok: null };

  const id = String(formData.get("file_id") ?? "");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("team_files")
    .delete()
    .eq("id", id)
    .select("filename, storage_path")
    .maybeSingle();

  if (error) return { error: error.message, ok: null };
  if (!data) return { error: "Only Admin can take a team file down.", ok: null };

  const { error: objectError } = await createAdminClient()
    .storage.from("team-files")
    .remove([data.storage_path]);

  revalidatePath("/team-files");

  if (objectError) {
    // The record is gone, so nobody can reach the file through the app, but
    // it is still in the bucket. Say so rather than report a clean removal.
    console.error("team file object not removed", data.storage_path, objectError);
    return {
      error: `${data.filename} is off the list, but the stored copy could not be deleted (${objectError.message}). Tell the administrator.`,
      ok: null,
    };
  }

  return { error: null, ok: `${data.filename} taken down.` };
}
