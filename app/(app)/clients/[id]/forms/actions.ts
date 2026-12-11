"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentStaff } from "@/lib/session";
import { autofillForm } from "@/lib/form-autofill";
import { formToText, type FormContext } from "@/lib/form-text";
import { templateById, validateForm } from "@/lib/form-templates";
import { parseCc, sendEmail, type Attachment } from "@/lib/email";
import { signedFormPdf } from "@/lib/form-pdf";
import { createAdminClient } from "@/lib/supabase/admin";
import { signatureFor } from "@/lib/staff-signature";
import { today } from "@/lib/constants";
import type { Json } from "@/lib/database.types";

export type FormState = { error: string | null; ok: string | null };

/** Start a form, pre-filled from the record. */
export async function createForm(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await getCurrentStaff();
  if (!me) return { error: "You are not signed in.", ok: null };

  const clientId = String(formData.get("client_id") ?? "");
  const templateId = String(formData.get("template_id") ?? "");
  const authId = String(formData.get("auth_id") ?? "").trim() || null;
  const month = String(formData.get("month") ?? "").trim() || today().slice(0, 7);

  const tpl = templateById(templateId);
  if (!tpl) return { error: "Unknown form.", ok: null };

  // The autofill refuses rather than filling a form with nothing: USOR 96's
  // activity rows are the services form_templates says the form is for, and a
  // failed read of that table would produce a form that looks filled and is
  // empty. The database's own sentence is what the person reads.
  let data: Record<string, unknown>;
  try {
    data = await autofillForm(templateId, clientId, authId, month);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "The form could not be started.", ok: null };
  }

  const supabase = await createClient();

  /*
   * A form already open for this authorization and month is the one to carry
   * on with. Starting a second would split the month's hours across two.
   *
   * This was in `startBilling` on the client record and not here, which made
   * two makers of a form: the same insert, the same message, the same
   * redirect, and only one of them idempotent. `check-forms-owed` found it on
   * 11 December 2026 while asking whether anything but this made a form, and
   * the half that was missing from here is the half worth keeping - pressing
   * "Produce USOR 93" twice should land on the draft it made the first time.
   */
  let open = supabase
    .from("forms")
    .select("id")
    .eq("client_id", clientId)
    .eq("template_id", templateId)
    .eq("status", "Draft");
  open = authId ? open.eq("auth_id", authId) : open.is("auth_id", null);
  open = tpl.monthly ? open.eq("month", month) : open.is("month", null);
  const { data: held } = await open.limit(1).maybeSingle();
  if (held) redirect(`/clients/${clientId}/forms/${held.id}`);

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

/** Save a draft. Completed forms are locked by the database, not by this code. */
export async function saveForm(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await getCurrentStaff();
  if (!me) return { error: "You are not signed in.", ok: null };

  const formId = String(formData.get("form_id") ?? "");
  const clientId = String(formData.get("client_id") ?? "");
  const payload = String(formData.get("payload") ?? "{}");

  let data: Record<string, unknown>;
  try {
    data = JSON.parse(payload) as Record<string, unknown>;
  } catch {
    return { error: "The form could not be read. Nothing was saved.", ok: null };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("forms").update({ data: data as Json }).eq("id", formId);

  if (error) return { error: error.message, ok: null };

  revalidatePath(`/clients/${clientId}/forms/${formId}`);
  return { error: null, ok: "Saved." };
}

/**
 * Which authorization a draft is for (punch list #3). A form with none can
 * never count towards an invoice: the billing gate looks for the form on the
 * authorization being billed. Only a draft, and only one of this client's
 * own authorizations - the database locks it once the form is signed.
 */
export async function setFormAuthorization(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await getCurrentStaff();
  if (!me) return { error: "You are not signed in.", ok: null };

  const formId = String(formData.get("form_id") ?? "");
  const clientId = String(formData.get("client_id") ?? "");
  const authId = String(formData.get("auth_id") ?? "").trim();
  if (!authId) return { error: "Choose the authorization this form is for.", ok: null };

  const supabase = await createClient();
  const { data: auth } = await supabase
    .from("authorizations")
    .select("id, number")
    .eq("id", authId)
    .eq("client_id", clientId)
    .maybeSingle();
  if (!auth) return { error: "That is not one of this client's authorizations.", ok: null };

  const { data, error } = await supabase
    .from("forms")
    .update({ auth_id: auth.id })
    .eq("id", formId)
    .eq("client_id", clientId)
    .eq("status", "Draft")
    .select("id");
  if (error) return { error: error.message, ok: null };
  if (!data?.length) return { error: "Only a draft can change which authorization it is for.", ok: null };

  revalidatePath(`/clients/${clientId}/forms/${formId}`);
  revalidatePath(`/clients/${clientId}`);
  return { error: null, ok: `This form is now for ${auth.number}.` };
}

/**
 * Fill a draft again from the record: the hours, the daily log, the
 * placement - whatever the form takes from the CRM. What the CRM does not
 * know (the client's own hours, the observations) is kept.
 *
 * For a draft started before the work was logged, and for the USOR 95s
 * started while the prefill read no log at all in 30-day months (fixed
 * 20 Sept 2026).
 */
export async function refillForm(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await getCurrentStaff();
  if (!me) return { error: "You are not signed in.", ok: null };

  const formId = String(formData.get("form_id") ?? "");
  const clientId = String(formData.get("client_id") ?? "");

  const supabase = await createClient();
  const { data: form } = await supabase
    .from("forms")
    .select("id, template_id, auth_id, month, status, data")
    .eq("id", formId)
    .eq("client_id", clientId)
    .maybeSingle();
  if (!form) return { error: "Form not found.", ok: null };
  if (form.status !== "Draft") return { error: "A signed form is locked; start a new one instead.", ok: null };

  const fresh = await autofillForm(form.template_id, clientId, form.auth_id, form.month ?? today().slice(0, 7));
  const data = { ...((form.data ?? {}) as Record<string, unknown>), ...fresh };
  const { error } = await supabase.from("forms").update({ data: data as Json }).eq("id", formId).eq("status", "Draft");
  if (error) return { error: error.message, ok: null };

  revalidatePath(`/clients/${clientId}/forms/${formId}`);
  return { error: null, ok: "Filled again from the record." };
}

/**
 * Sign and lock a form.
 *
 * The database records who signed and when, and refuses every later edit. The
 * USOR 60 CIE rule is checked first: a placement failing any CIE test cannot
 * be certified as competitive integrated employment.
 */
export async function completeForm(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await getCurrentStaff();
  if (!me) return { error: "You are not signed in.", ok: null };

  const formId = String(formData.get("form_id") ?? "");
  const clientId = String(formData.get("client_id") ?? "");
  const payload = String(formData.get("payload") ?? "{}");

  let data: Record<string, unknown>;
  try {
    data = JSON.parse(payload) as Record<string, unknown>;
  } catch {
    return { error: "The form could not be read. Nothing was signed.", ok: null };
  }

  const supabase = await createClient();
  const { data: form } = await supabase
    .from("forms")
    .select("template_id, status")
    .eq("id", formId)
    .maybeSingle();

  if (!form) return { error: "Form not found.", ok: null };
  if (form.status !== "Draft") return { error: "This form is already signed.", ok: null };

  const problem = validateForm(form.template_id, data);
  if (problem) return { error: problem, ok: null };

  // Content and signature in one write, so a form can never be signed with
  // different content than the person signing it saw.
  const { error } = await supabase
    .from("forms")
    .update({
      data: data as Json,
      status: "Completed",
      completed_by: me.id,
      completed_by_name: me.name,
    })
    .eq("id", formId);

  if (error) return { error: error.message, ok: null };

  revalidatePath(`/clients/${clientId}/forms/${formId}`);
  revalidatePath(`/clients/${clientId}`);
  return { error: null, ok: "Signed and locked." };
}

/**
 * Email a completed form and log the send. By default it goes to the client's
 * billing office, copying the counselor (owner, 18 Sept 2026); the page fills
 * those in and the person sending can change either.
 *
 * The form is marked Sent only if the mail service actually accepted it —
 * "Sent" has to mean the counselor has it, or the billing gate that depends on
 * it is worthless.
 */
export async function sendForm(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await getCurrentStaff();
  if (!me) return { error: "You are not signed in.", ok: null };

  const formId = String(formData.get("form_id") ?? "");
  const clientId = String(formData.get("client_id") ?? "");
  const to = String(formData.get("to") ?? "").trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
    return { error: "Enter the address to send the form to.", ok: null };
  }
  const { cc, bad } = parseCc(String(formData.get("cc") ?? ""), to);
  if (bad.length) {
    return { error: `These do not look like email addresses: ${bad.join(", ")}.`, ok: null };
  }

  const supabase = await createClient();

  const { data: form } = await supabase
    .from("forms")
    .select("id, template_id, data, status, auth_id, month, completed_by, completed_by_name, completed_at")
    .eq("id", formId)
    .maybeSingle();

  if (!form) return { error: "Form not found.", ok: null };
  if (form.status === "Draft") {
    return { error: "Sign the form before sending it.", ok: null };
  }

  const { data: client } = await supabase
    .from("clients")
    .select("name, client_no, agency_id, counselor_id")
    .eq("id", clientId)
    .maybeSingle();

  const [{ data: counselor }, { data: auth }] = await Promise.all([
    client?.counselor_id
      ? supabase.from("counselors").select("id, name").eq("id", client.counselor_id).maybeSingle()
      : Promise.resolve({ data: null }),
    form.auth_id
      ? supabase
          .from("authorizations")
          .select("number, service_type, has_usor_number")
          .eq("id", form.auth_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  // An authorization USOR has not numbered is not something a form can be
  // sent on: it would reach the billing office with no number USOR can match
  // (punch list #3). Asked of the row rather than of the "(workbook)" prefix,
  // which stopped matching anything months ago and let a form on an
  // unnumbered authorization straight through (0251).
  if (auth && auth.has_usor_number === false) {
    return {
      error:
        "This form is on a workbook placeholder, not a USOR authorization, so it has no authorization number to send. Put the USOR number on it (Billing -> Authorizations), or start the form on the right authorization.",
      ok: null,
    };
  }

  const tpl = templateById(form.template_id);
  const ctx: FormContext = {
    clientName: client?.name ?? "",
    clientNo: client?.client_no ?? null,
    agencyId: client?.agency_id ?? "",
    counselorName: counselor?.name ?? "",
    authNumber: auth?.number ?? "",
    authServiceType: auth?.service_type ?? "",
    completedBy: form.completed_by_name,
    completedAt: form.completed_at,
  };

  const text = formToText(form.template_id, form.data as Record<string, unknown>, ctx);
  const subject = `${tpl?.usor ?? "USOR form"} — ${client?.name ?? "client"}${
    auth?.number ? ` — ${auth.number}` : ""
  }`;

  // ── what goes with it ──────────────────────────────────────
  // The form as a PDF, signed, and the authorization's own PDF where the
  // record holds one: a billing office asked for a claim should not have to
  // go and find the authorization it is against.
  const admin = createAdminClient();
  const attachments: Attachment[] = [];
  let pdfSha = "";

  // The signer's own signature, beside the signer's name - not the image of
  // whoever happens to press Send (punch list #7). A form signed by one
  // person and sent by another carried the sender's picture over the
  // signer's name.
  const signature = await signatureFor(form.completed_by ?? me.id, admin);
  const pdf = await signedFormPdf({
    templateId: form.template_id,
    data: form.data as Record<string, unknown>,
    ctx,
    signature: {
      name: form.completed_by_name || me.name,
      at: form.completed_at ? new Date(form.completed_at) : null,
      image: signature,
    },
  });
  pdfSha = pdf.sha256;
  const pdfName = `${tpl?.usor ?? "USOR form"} ${client?.name ?? "client"}${auth?.number ? ` ${auth.number}` : ""}.pdf`
    .replace(/[\/:*?"<>|]/g, "-");
  attachments.push({ filename: pdfName, bytes: pdf.bytes });

  if (form.auth_id) {
    const { data: authFile } = await supabase
      .from("attachments")
      .select("storage_path, filename")
      .eq("auth_id", form.auth_id)
      .eq("restricted", false)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (authFile) {
      const { data: file } = await admin.storage.from("client-files").download(authFile.storage_path);
      if (file) {
        attachments.push({ filename: authFile.filename, bytes: new Uint8Array(await file.arrayBuffer()) });
      }
    }
  }

  const result = await sendEmail({ to, cc, subject, text, attachments });
  if (!result.ok) {
    return { error: `Not sent. ${result.error}`, ok: null };
  }

  const sentTo = cc.length ? `${to} (copy to ${cc.join(", ")})` : to;
  await supabase.from("forms").update({ status: "Sent", sent_to: sentTo }).eq("id", formId);

  const { data: billingRow } = await supabase
    .from("client_billing_office")
    .select("billing_office_id")
    .eq("client_id", clientId)
    .maybeSingle();

  // Every report sent to a counselor belongs in the contact log — the SOP says
  // so, and this is one send that should never depend on someone remembering.
  await supabase.from("contact_log").insert({
    counselor_id: counselor?.id ?? null,
    client_id: clientId,
    date: today(),
    method: "Report sent",
    topic: tpl?.name ?? "USOR form",
    outcome: `Emailed to ${sentTo}`,
    billing_office_id: billingRow?.billing_office_id ?? null,
    staff_id: me.id,
  });

  // The copy that went out, kept on the record. Written with the service role
  // because the person sending may not be allowed to attach a restricted
  // document by hand - this one is not restricted, and it is theirs anyway.
  const storagePath = `clients/${clientId}/forms/${formId}-${pdfSha.slice(0, 12)}.pdf`;
  const stored = await admin.storage
    .from("client-files")
    .upload(storagePath, attachments[0].bytes, { contentType: "application/pdf", upsert: true });
  if (!stored.error) {
    await admin.from("attachments").upsert(
      {
        client_id: clientId,
        storage_path: storagePath,
        filename: attachments[0].filename,
        mime_type: "application/pdf",
        size_bytes: attachments[0].bytes.byteLength,
        category: "Signed USOR form",
        restricted: false,
        note: `Sent to ${sentTo}`,
        form_id: formId,
        auth_id: form.auth_id,
        uploaded_by: me.id,
        uploaded_by_name: me.name,
      },
      { onConflict: "storage_path" },
    );
  }

  // The packet has gone, so the authorization it was for is Submitted
  // (§§10, 12.4). Nothing is created: no draft invoice, no billing item - the
  // authorization is the bill, and this is a status on one that already
  // exists. A coaching month is opened only if the calendar has not got to it.
  //
  // A failure here is never a failed send - the email has gone - so it is
  // reported to the server's log and the person is told what did happen.
  let billed = "";
  if (form.auth_id) {
    const { data: authId, error: authError } = await supabase.rpc("submit_authorization_on_send", {
      p_auth: form.auth_id,
      p_month: form.month ?? "",
      p_recipient: sentTo,
      p_staff: me.id,
    });
    if (authError) {
      console.error("[billing] the packet was sent but the authorization did not move", authError.message);
      billed = " The packet has gone, but the authorization did not move to Submitted — open it in Billing and submit it there.";
    } else if (authId) {
      billed = " The authorization is marked submitted, and payment will be chased after 14 days.";
      revalidatePath(`/billing/authorizations/${authId}`);
    }
  }

  revalidatePath(`/clients/${clientId}/forms/${formId}`);
  revalidatePath(`/clients/${clientId}`);
  revalidatePath("/counselors");
  revalidatePath("/billing");

  return {
    error: null,
    ok: `Sent to ${sentTo} with the signed PDF attached, and logged in the contact log.${billed}`,
  };
}

