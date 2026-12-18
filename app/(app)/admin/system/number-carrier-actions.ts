"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

/**
 * Sending one number by a carrier the rest of the practice is not on (0450).
 *
 * Admin's, and the row rule on `sms_number_carrier` says so rather than this
 * file. What this file does is turn a number somebody typed into the number
 * the table is keyed by, and turn the database's refusals into sentences.
 *
 * Routing only. Nothing here decides whether a text may be sent - consent,
 * suppression, the quiet hours and the client's status all answer before any
 * of this is reached, and an override is not permission to text anybody.
 */
export type OverrideState = { error: string | null; ok: string | null };

const KNOWN = ["ghl", "twilio"] as const;
type Known = (typeof KNOWN)[number];

const named = (provider: string) => (provider === "twilio" ? "Twilio" : "GoHighLevel");

export async function addOverride(
  _prev: OverrideState,
  formData: FormData,
): Promise<OverrideState> {
  const typed = String(formData.get("phone") ?? "").trim();
  const provider = String(formData.get("provider") ?? "");
  const note = String(formData.get("note") ?? "").trim();

  if (!KNOWN.includes(provider as Known)) {
    return { error: "Choose GoHighLevel or Twilio.", ok: null };
  }
  if (note.length < 10) {
    return { error: "Say why this number is not going the usual way.", ok: null };
  }

  const supabase = await createClient();

  /**
   * Normalized by the database, not here.
   *
   * The table is keyed by the number in its normal form and holds itself to
   * it with a constraint, so a number typed any other way would be stored as
   * a row that never matches anything - an override that silently does
   * nothing, which reads as the carrier failing rather than as a typing
   * mistake. Asking the same function the key is checked against is the only
   * way the two cannot disagree.
   */
  const { data: phone, error: unreadable } = await supabase.rpc("normalize_phone", {
    p_raw: typed,
  });

  if (unreadable) return { error: unreadable.message, ok: null };
  if (!phone) {
    return { error: "That is not a number a text can reach — write it as 801-555-0123.", ok: null };
  }

  const { error } = await supabase
    .from("sms_number_carrier")
    .insert({ phone, provider, note });

  if (error) {
    // A number already on the list is the one refusal worth rewording: the
    // database says "duplicate key", and what the person needs to know is
    // that the row they are looking at is the one in their way.
    if (error.code === "23505") {
      return { error: "That number is already on the list — remove it first to change it.", ok: null };
    }
    return { error: error.message, ok: null };
  }

  revalidatePath("/admin/system");
  return { error: null, ok: `${typed} goes by ${named(provider)} from now on.` };
}

export async function removeOverride(
  _prev: OverrideState,
  formData: FormData,
): Promise<OverrideState> {
  const phone = String(formData.get("phone") ?? "").trim();
  if (!phone) return { error: "No number was named.", ok: null };

  const supabase = await createClient();
  const { error } = await supabase.from("sms_number_carrier").delete().eq("phone", phone);

  if (error) return { error: error.message, ok: null };

  revalidatePath("/admin/system");
  return { error: null, ok: "That number goes by the switch above again." };
}
