"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentStaff } from "@/lib/session";
import type { InboxState } from "../inbox/actions";

/**
 * Yes or no to an offer from USOR (0427).
 *
 * The answer is a decision about taking work, not a filing step, so it does
 * not go through the inbox's filing doors. It is Admin's and Reports' — the
 * database says the same in `answer_the_offer`, which is the rule, and this
 * only passes the refusal through.
 */

const done = () => {
  revalidatePath("/admin/offers");
  revalidatePath("/admin/documents");
};

const refusal = (message: string): InboxState => ({
  error: message.replace(/^.*?:\s*/, "").trim() || message,
  ok: null,
});

export async function answerOffer(_prev: InboxState, formData: FormData): Promise<InboxState> {
  const me = await getCurrentStaff();
  if (!me) return { error: "You are not signed in.", ok: null };

  const answer = String(formData.get("answer") ?? "");
  if (answer !== "Responded" && answer !== "Declined") {
    return { error: "Say whether it was responded to or declined.", ok: null };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("answer_the_offer", {
    p_doc: String(formData.get("document_id") ?? ""),
    p_answer: answer,
  });
  if (error) return refusal(error.message);

  done();
  return { error: null, ok: answer };
}
