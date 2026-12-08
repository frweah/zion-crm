"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentStaff } from "@/lib/session";

/**
 * What came of a packet that went out by hand (0429).
 *
 * Both answers are the database's: `that_packet_went_out` goes through the
 * same send door the record's own form uses, so there is still one place an
 * authorization becomes Submitted and one place the invoice is raised. This
 * passes the refusal through and nothing else.
 */

export type PacketState = { error: string | null; ok: string | null };

const done = () => {
  revalidatePath("/billing");
  revalidatePath("/dashboard");
};

/** The database's sentence, without the prefix Postgres puts on it. */
const refusal = (message: string): PacketState => ({
  error: message.replace(/^.*?:\s*/, "").trim() || message,
  ok: null,
});

export async function answerPacket(_prev: PacketState, formData: FormData): Promise<PacketState> {
  const me = await getCurrentStaff();
  if (!me) return { error: "You are not signed in.", ok: null };

  const documentId = String(formData.get("document_id") ?? "");
  if (!documentId) return { error: "Which document?", ok: null };

  const answer = String(formData.get("answer") ?? "");
  const supabase = await createClient();

  if (answer === "Not a submission") {
    const { data, error } = await supabase.rpc("that_was_not_a_submission", { p_doc: documentId });
    if (error) return refusal(error.message);
    done();
    return { error: null, ok: data ?? "Recorded." };
  }

  if (answer !== "Submitted") {
    return { error: "Say whether the packet went out, or that this is not a submission.", ok: null };
  }

  const authId = String(formData.get("auth_id") ?? "");
  if (!authId) return { error: "Say which authorization the packet was for.", ok: null };

  const { data, error } = await supabase.rpc("that_packet_went_out", {
    p_doc: documentId,
    p_auth: authId,
    p_month: String(formData.get("month") ?? ""),
  });
  if (error) return refusal(error.message);

  done();
  return { error: null, ok: data ?? "Submitted." };
}
