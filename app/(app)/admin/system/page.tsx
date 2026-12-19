import Link from "next/link";
import { requireAdmin } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { fmtDay, today } from "@/lib/constants";
import { PageHead } from "../../page-head";
import SettingsSection from "../settings/section";
import NoteTemplatesSection from "../note-templates/section";
import AccessLogSection from "../access/section";
import ProblemsSection from "../problems/section";
import SecuritySection from "../security/section";
import { TaxYearEditor, type TaxYearRow } from "../contractors/contractor-forms";
import { MileageRateForm } from "../../hours/expenses";
import { SharedMailboxCard, type SharedMailboxRow } from "../../dashboard/shared-mailbox-card";
import { WebChatSettingsForm, type WebChatSettings } from "./web-chat";
import MailboxWatchSection from "./mailbox-watch";
import { TelephonyForm, type TelephonyChoice } from "./telephony";
import { NumberOverrides, type Override } from "./number-carrier";
import { MedicaidForm } from "./medicaid";
import { ORG } from "@/lib/roles";

/**
 * Admin → System.
 *
 * Everything configured rather than worked: who the practice is, the tax
 * years a 1099 run depends on, the mileage rate, the headings a note starts
 * with and the shared mailboxes - and the access log. Admin's alone (owner,
 * 19 Sept 2026): the rate schedule and the monthly export are Billing → Export
 * now, and the documents agent's status is on Billing → Documents.
 */
export default async function SystemPage({
  searchParams,
}: {
  searchParams: Promise<{ client?: string; who?: string; subject?: string; days?: string }>;
}) {
  await requireAdmin();
  const isAdmin = true;

  const supabase = await createClient();
  const [{ data: mileageRates }, { data: mailboxes }, { data: years }, { data: staff }, { data: webChat, error: webChatFailure }, { data: webLive }, { data: overrides }] = await Promise.all([
    isAdmin
      ? supabase.from("mileage_rates").select("effective_from, cents_per_mile, note").order("effective_from", { ascending: false })
      : Promise.resolve({ data: [] }),
    isAdmin
      ? supabase
          .from("shared_mailboxes")
          .select("address, label, last_run_at, last_mail_sync_at, mail_logged, last_error")
          .order("address")
      : Promise.resolve({ data: [] }),
    isAdmin ? supabase.from("tax_years").select("*").order("year", { ascending: false }) : Promise.resolve({ data: [] }),
    isAdmin ? supabase.from("staff").select("id, name").eq("active", true).eq("is_system", false).order("name") : Promise.resolve({ data: [] }),
    supabase
      .from("org_settings")
      .select("web_chat_enabled, web_chat_takers, web_chat_open, web_chat_close, web_chat_days, web_chat_greeting, web_chat_promise, sms_provider, voice_mode, medicaid_payers")
      .maybeSingle(),
    // Live is not a setting: it is whether anybody who takes chats has a
    // window open right now, inside the hours below.
    supabase.rpc("web_chat_live"),
    // Numbers carried by somebody other than the practice-wide switch
    // (0450). Admin's to read as well as to write, so a seat that is not
    // Admin gets no rows rather than an error - and never reaches this
    // page anyway.
    supabase
      .from("sms_number_carrier")
      .select("phone, provider, note, since, staff_id")
      .order("since", { ascending: false }),
  ]);

  const staffName = new Map(((staff ?? []) as { id: string; name: string }[]).map((s) => [s.id, s.name]));
  const yearRows: TaxYearRow[] = ((years ?? []) as {
    year: number;
    federal_threshold: number | null;
    utah_state_copy: boolean;
    confirmed_on: string | null;
    confirmed_by: string | null;
    notes: string;
  }[]).map((y) => ({
    year: y.year,
    federal_threshold: y.federal_threshold,
    utah_state_copy: y.utah_state_copy,
    confirmed_on: y.confirmed_on,
    confirmed_by_name: y.confirmed_by ? (staffName.get(y.confirmed_by) ?? null) : null,
    notes: y.notes,
  }));

  const overrideRows: Override[] = ((overrides ?? []) as {
    phone: string;
    provider: string;
    note: string;
    since: string;
    staff_id: string | null;
  }[]).map((o) => ({
    phone: o.phone,
    provider: o.provider === "twilio" ? "twilio" : "ghl",
    note: o.note,
    since: fmtDay(o.since),
    staff_name: o.staff_id ? (staffName.get(o.staff_id) ?? null) : null,
  }));

  // A refused read of this table arrives as an empty row rather than as
  // nothing, so it has to be said out loud: defaults shown as if they were
  // the practice's settings would be a screen quietly lying.
  const chat = (webChat ?? {
    web_chat_enabled: false,
    web_chat_takers: [],
    web_chat_open: "09:00",
    web_chat_close: "17:00",
    web_chat_days: [1, 2, 3, 4, 5],
    web_chat_greeting: "",
    web_chat_promise: "",
  }) as WebChatSettings;

  const webChatError = webChatFailure?.message ?? null;

  /**
   * Which carrier the client line runs on, and whether either could send.
   *
   * The readiness of each is read here, on the server, because the keys are
   * only ever in the environment - nothing about them reaches the browser,
   * and the screen says "ready" or "keys not set" rather than naming a value.
   *
   * A refused read of org_settings arrives as an empty row rather than as
   * nothing, which is why the fallback is 'ghl': the carrier the practice has
   * been sending through for a year is the safer thing to show when the row
   * cannot be read, and `sms_provider()` falls back the same way.
   */
  const telephony: TelephonyChoice = {
    provider:
      (webChat as { sms_provider?: string } | null)?.sms_provider === "twilio" ? "twilio" : "ghl",
    // Off is the fallback as well as the default, for the reason 0401 gives:
    // a desk ringing when it should not is worse than a voicemail.
    voice:
      (webChat as { voice_mode?: string } | null)?.voice_mode === "all"
        ? "all"
        : (webChat as { voice_mode?: string } | null)?.voice_mode === "admin"
          ? "admin"
          : "off",
    ghlReady: Boolean(process.env.GHL_API_KEY && process.env.GHL_LOCATION_ID),
    twilioReady: Boolean(
      process.env.TWILIO_ACCOUNT_SID &&
        process.env.TWILIO_API_KEY_SID &&
        process.env.TWILIO_API_KEY_SECRET &&
        process.env.TWILIO_MESSAGING_SERVICE_SID &&
        process.env.TWILIO_AUTH_TOKEN,
    ),
    number: ORG.clientPhone,
  };

  /**
   * Whether this CRM may hold a client paid for by Medicaid (owner, 28 Nov
   * 2026). A refused read of org_settings arrives as an empty row, so the
   * fallback is false for the same reason the gate in the database answers
   * false when it cannot read the row: a read that fails is not an answer of
   * yes, and the safe answer is the one that keeps Medicaid out.
   */
  const medicaidAllowed =
    (webChat as { medicaid_payers?: boolean } | null)?.medicaid_payers === true;

  const toc: [string, string][] = [
    ["client-line", "Client line"],
    ["medicaid", "Medicaid payers"],
    ["mailbox-watch", "Mailbox watch"],
    ["access-log", "Access log"],
  ];

  return (
    <>
      <PageHead
        title="System"
        context="The records the system keeps about itself"
        toc={toc}
      />

      {/* Each feature's settings are their own page now (Design language,
          §3). What is left here is the practice's record of itself. */}
      <section className="page-section">
        <p className="sub">
          Settings moved to <Link href="/admin/settings-hub">Settings</Link>, a page per feature: the practice, the
          website chat, work and hours, note headings, shared mailboxes and tax years.
        </p>
      </section>

      {/* Which carrier the client line runs on (owner, 27 Nov 2026). Here
          rather than on a settings page because it is not a preference: it is
          the switch somebody reaches for during a cutover, and the minute
          after one goes wrong is not the minute to be looking for it. */}
      {isAdmin && (
        <section id="client-line" className="page-section">
          <h2>Client line</h2>
          <TelephonyForm choice={telephony} />
          <NumberOverrides rows={overrideRows} provider={telephony.provider} />
        </section>
      )}

      {/* The one gate on Medicaid work (owner, 28 Nov 2026). Here beside the
          client line rather than on a settings page for the same reason: it
          is not a preference, it is what this database is. */}
      {isAdmin && (
        <section id="medicaid" className="page-section">
          <h2>Medicaid payers</h2>
          <MedicaidForm allowed={medicaidAllowed} />
        </section>
      )}

      {/* Who has a second factor, and the switch (0217). */}
      {isAdmin && (
        <section id="two-step" className="page-section">
          <SecuritySection />
        </section>
      )}

      {/* What staff say is wrong with the CRM (0216). Above the access log
          because one is a list of jobs and the other is a record. */}
      {isAdmin && (
        <section id="problems" className="page-section">
          <ProblemsSection />
        </section>
      )}

      {/* When Microsoft stops telling us about each mailbox (0241). Above
          the access log because one is a thing to act on and the other is a
          record. */}
      {isAdmin && (
        <section id="mailbox-watch" className="page-section">
          <MailboxWatchSection />
        </section>
      )}

      {isAdmin && (
        <section id="access-log" className="page-section">
          <AccessLogSection searchParams={searchParams} />
        </section>
      )}

    </>
  );
}
