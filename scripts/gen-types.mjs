/**
 * Generates lib/database.types.ts from the live schema.
 *
 *   node --env-file=.env.local scripts/gen-types.mjs
 *
 * The Supabase CLI's `gen types` wants a container runtime, which this machine
 * does not have. This reads information_schema over the same connection the
 * migrations use and emits the same shape supabase-js expects, so
 * createClient<Database>() gives typed rows everywhere.
 *
 * Re-run it after any migration that changes a table.
 */
import { writeFile } from "node:fs/promises";
import pg from "pg";

const TYPE_MAP = {
  uuid: "string",
  text: "string",
  varchar: "string",
  bpchar: "string",
  int2: "number",
  int4: "number",
  int8: "number",
  numeric: "number",
  float4: "number",
  float8: "number",
  bool: "boolean",
  date: "string",
  timestamp: "string",
  timestamptz: "string",
  time: "string",
  json: "Json",
  jsonb: "Json",
};

function tsType(udt) {
  if (udt.startsWith("_")) {
    const inner = TYPE_MAP[udt.slice(1)] ?? "string";
    return `${inner}[]`;
  }
  return TYPE_MAP[udt] ?? "string";
}

const client = new pg.Client({
  host: process.env.SUPABASE_DB_HOST,
  port: Number(process.env.SUPABASE_DB_PORT ?? 5432),
  user: process.env.SUPABASE_DB_USER ?? "postgres",
  password: process.env.SUPABASE_DB_PASSWORD,
  database: "postgres",
  ssl: { rejectUnauthorized: false },
});

await client.connect();

const { rows } = await client.query(`
  select c.table_name, c.column_name, c.udt_name, c.is_nullable,
         (c.column_default is not null) as has_default,
         c.is_generated, t.table_type
    from information_schema.columns c
    join information_schema.tables t
      on t.table_schema = c.table_schema and t.table_name = c.table_name
   where c.table_schema = 'public' and t.table_type in ('BASE TABLE', 'VIEW')
   order by c.table_name, c.ordinal_position
`);

// Functions the app calls through supabase.rpc(). Listed explicitly rather
// than swept up wholesale: trigger functions and internal helpers are not part
// of the client API and should not be typed as if they were.
const RPC_FUNCTIONS = [
  // The number a client is texted on, which is their own normalized. The
  // Friday drafting asks for it rather than normalizing a column itself:
  // `normalize_phone` has no TypeScript twin, and a second normalizer is how
  // a text goes to a number the thread is not filed under.
  "client_texting_number",
  // The authorization is the bill (Billing Simplification Brief §§1, 12.3).
  "authorization_gate",
  "authorization_gate_met",
  "authorization_can_submit",
  "authorization_missing_forms",
  // The same set as the sentence above, as template ids (0440).
  "authorization_missing_form_ids",
  "authorization_attention",
  "authorization_hours_used",
  "authorization_amount_for",
  "authorization_amount_basis",
  // Authorized is not delivered (0325).
  "set_service_delivered",
  // What is owed today (0335), asked by the chase route.
  "invoices_without_a_number",
  "hourly_work_without_hours",
  "clients_without_a_number",
  "authorizations_waiting_for_delivery",
  // A warrant accounts for every dollar on it (0326).
  "add_warrant_line",
  "correct_warrant_line",
  "warrants_not_accounted_for",
  // Needs review asks the record (0376).
  "warrant_review_queue",
  // A warrant is Admin's alone (0360). The warrant columns on `payments` are
  // granted to nobody signed in, so Billing reads a payment through these.
  "payments_for_billing",
  "payments_paid_between",
  // The billing board's row, one per authorization (0365). Read by Billing's
  // board and by the client dashboard's card, which is the same component.
  "billing_board",
  "claim_scheduled_text",
  "release_stale_text_claims",
  "authorization_attention_for",
  "billing_needs_action",
  "service_date_for",
  "billing_followups_on",
  "submit_authorization_on_send",
  // And the same door for a packet that went out by hand (0429).
  "that_packet_went_out",
  "that_was_not_a_submission",
  "escalate_unanswered_texts",
  "work_categories_for",
  // The days a person, or their manager, is owed an account of (0356).
  "days_to_account_for",
  "open_coaching_months_for",
  "current_staff_id",
  "current_staff_role",
  "is_active_staff",
  "is_admin",
  "can_see_restricted",
  "generate_notifications",
  "period_start",
  "period_end",
  "sign_tax_form",
  "get_tax_form_sensitive",
  "form_1099_candidates",
  "generate_1099_run",
  "set_checklist_item",
  "set_staff_pay",
  "delete_staff_pay",
  "pay_rate_on",
  "set_microsoft_tokens",
  "refresh_microsoft_tokens",
  "get_microsoft_tokens_for_sync",
  "set_microsoft_tokens_for_sync",
  "log_mail_message",
  "log_mail_message_for_sync",
  "log_shared_mail_message",
  "exclude_mail_thread",
  "get_microsoft_tokens",
  "set_microsoft_error",
  // The sweep has no session, so it reports a refused refresh its own way (0108).
  "set_microsoft_error_for_sync",
  "set_statement_adjustment",
  "staff_activity",
  "record_1099_delivery",
  "set_e_delivery_consent",
  "get_contractor_tin",
  "set_contractor_tin",
  "get_employer_details",
  "set_employer_details",
  "fmt_hours",
  "job_status_rank",
  "answer_reminder",
  "practice_today",
  "timer_elapsed_hours",
  "set_sms_consent",
  // A recording is read, and then confirmed (0344, 0345).
  "start_recording",
  "recordings_to_read",
  "recording_reading",
  "recording_read",
  "recording_drafted",
  "recording_failed",
  "confirm_recording",
  "set_recording_aside",
  "read_held_recording",
  "recording_minutes_this_month",
  "recording_hours_by_person",
  // The weekly update (0338, 0339).
  "draft_weekly_updates",
  "edit_weekly_update",
  "approve_weekly_update",
  "weekly_update_sent",
  "discard_weekly_update",
  "expire_weekly_updates",
  "weekly_update_facts",
  "weekly_update_body",
  // Several numbers, and the people around a client (0330, 0331).
  "add_client_phone",
  "remove_client_phone",
  "set_texting_number",
  "add_client_contact",
  "edit_client_contact",
  "remove_client_contact",
  "normalize_phone",
  /*
   * The phone app (0342).
   *
   * These three were in lib/database.types.ts and not in this list, so the
   * next person to regenerate - 14 November, building item F - dropped them
   * and broke the build. A generated file and its generator had drifted
   * apart, and regenerating was destructive. check-generated-types asks the
   * question that found it.
   */
  "phone_clock",
  "phone_post_message",
  "phone_to_file_confirm",
  // Called only by the inbound webhook, as the service role — typed here so
  // that call is checked like any other.
  "record_incoming_sms",
  // The only doors to the restricted tier — every call is a log entry.
  "read_client_private",
  "read_client_intake",
  "save_intake",
  "note_tax_form_access",
  "note_staff_file_access",
  "offboard_staff",
  "mileage_rate_on",
  "match_inbox_folder",
  "that_is_not_ours",
  "note_template_for",
  "record_disposition",
  "records_request_bundle",
  "answer_the_offer",
  "confirm_authorization_document",
  "inbox_seen",
  "file_document_as_note",
  "link_document_to_authorization",
  // A document says whose it is (0341).
  "assign_document_to_client",
  "client_from_document",
  "correct_authorization",
  "replace_placeholder_authorization",
  "reconcile_warrant_line",
  "reconcile_warrant_page",
  "dismiss_warrant_line",
  // What to reconcile with a CRP billing office (0091).
  "billing_office_reconciliation",
  // Access given to one person beyond their role (0092).
  "staff_has_area",
  "role_has_area",
  "grant_staff_access",
  "revoke_staff_access",
  "move_counselor_office",
  "onboarding_step_done",
  "onboarding_open_steps",
  "policy_signature_due",
  "inbox_document_open_to_me",
  "start_direct_conversation",
  "post_message",
  "mark_read",
  "my_unread",
  "presence_heartbeat",
  "staff_presence_status",
  "is_conversation_participant",
  // Staff chat (0106).
  "start_group_conversation",
  "add_conversation_participant",
  "leave_conversation",
  "archive_conversation",
  "edit_message",
  "remove_message",
  "search_messages",
  "can_staff_see_restricted",
  "messages_digest_due",
  "messages_digest_sent",
  "next_text_window",
  // The inbox holds texts and website chats, so these lost "text" (0107).
  "message_inbox",
  "assign_conversation",
  "match_conversation",
  "referral_from_conversation",
  "mark_conversation_spam",
  // The website chat (0107). The visitor's four are the service role's.
  "web_chat_config",
  "web_chat_live",
  "web_chat_thread",
  "web_chat_session",
  "start_web_chat",
  "post_visitor_message",
  "post_web_reply",
  "practice_now",
  // The client portal (0087, applied from the portal branch 15 Sep 2026).
  "portal_invite",
  "portal_note_invitation",
  "portal_disable_account",
  "portal_sign_out_everywhere",
  "portal_end_sessions",
  "portal_issue_code",
  "portal_check_code",
  "portal_begin_session",
  "portal_touch_session",
  "portal_end_my_session",
  "portal_record_consent",
  "portal_my_consent",
  "portal_me",
  // Portal messages and notices (0225).
  "portal_my_messages",
  "portal_unread",
  "portal_mark_read",
  "portal_send_message",
  "portal_set_notice_channel",
  "portal_my_notice_options",
  "portal_open_thread",
  "post_portal_reply",
  "portal_claim_notice",
  "portal_note_notice",
  // Portal requests and uploads (0228).
  "portal_request_document",
  "portal_cancel_request",
  "portal_review_request",
  "portal_my_requests",
  "portal_open_requests",
  "portal_upload_path",
  "portal_answer_request",
  // The resume builder (0229).
  "portal_my_resume",
  "portal_save_resume",
  "portal_resume_folder",
  "portal_submit_resume",
  "portal_review_resume",
  "portal_client_id",
  "portal_session_account_id",
  "record_identity_inspection",
  "submit_own_credential",
  "verify_credential",
  "confirm_onboarding_certifications",
  "sign_staff_policy",
  "refresh_onboarding",
  "note_staff_personal_access",
  // The client record at the centre (0109, 0110).
  "note_client_opened",
  "search_clients",
  "client_next_actions",
  "next_steps",
  "set_my_signature",
  "clear_my_signature",
  "have_my_signature",
  "draft_invoice_for_authorization",
  // The High Quality Indicator schedule (0112).
  "hqi_for_placement",
  "hqi_total",
  "client_merged_into",
  "merge_clients",
  // The books (0141-0144). post_journal is not here on purpose: it is the
  // posting engine the triggers call, and nothing outside the database is
  // meant to reach it.
  "post_manual_journal",
  "reverse_journal",
  "set_opening_balances",
  "close_ledger_month",
  "reopen_ledger_month",
  "import_bank_statement",
  "bank_suggestions",
  "match_bank_transaction",
  "post_bank_transaction",
  "ignore_bank_transaction",
  "bank_reconciliation",
  "reconcile_bank_statement",
  "ledger_trial_balance",
  "ledger_profit_and_loss",
  "ledger_balance_sheet",
  "ledger_cash_flow",
  "ledger_ap_aging",
  "ledger_general_ledger",
  "ledger_revenue_by",
  "ledger_contractor_cost",
  "ledger_1099_tie_out",
  // Budget and forecast (0146).
  "ledger_budget_variance",
  "ledger_revenue_forecast",
  "ledger_cost_forecast",
  "ledger_payment_lag",
  "ledger_cash_forecast",
  // Vendors, bills and their 1099s (0148, 0149).
  "approve_vendor_bill",
  "may_approve_bill",
  "bills_due_by",
  "vendor_1099_candidates",
  // Called by the nightly job as the service role, typed so that call is
  // checked like any other.
  "create_due_recurring_bills",
  // The asset register (0150). post_depreciation_for is the nightly job's.
  "assign_asset",
  "assets_held_by",
  "dispose_asset",
  "asset_register",
  "post_depreciation_for",
  // More than one set of books (0152).
  "my_entities",
  "create_entity",
  "post_inter_entity_transfer",
  // The authorization is the bill (Billing Simplification Brief).
  "bill_by_for",
  "add_authorization",
  "authorization_amount",
  "authorization_blocked_from",
  "billing_worklist",
  // One view of the money this month (0337), read by Billing and by Home.
  "billing_overview",
  // Ruling 1 of the forms brief: who owes a form this month (0440).
  "forms_owed_board",
  "clients_board",
  "clients_board_rows",
  // The reports board in one call (0377).
  "report_board_rows",
  // The client threads board, its thread, and the two things done from it
  // (0379). A call and a collected contact are written by the database so
  // that neither can be written by half.
  "client_threads_board",

  // The Friday text lists the week, and a reply answers it (0387-0389).
  "client_said_no_to",
  "weekly_update_list",
  "weekly_update_invitation",
  "sms_segments",
  "client_thread_stream",
  "collect_contact",
  "log_a_call",
  "move_client",
  // Part 3 of the clients board: the ask and the decision (0372).
  "request_stage_change",
  "decide_stage_request",
  "close_client",
  "reactivate_client",
  "deactivate_client",
  "client_for_thread",
  "file_mail_to_client",
  "unfile_mail",
  "set_mail_restricted",
  "mail_template_for",
  "mail_templates_for",
  "authorizations_fall_due",
  "close_empty_coaching_months",
  // Removing a client who should never have been a record (0178).
  "delete_client",
  // Intake from the counselor's email (Intake Automation Brief, 0181-0182).
  "intake_referral",
  "intake_referral_unreadable",
  "intake_authorization",
  "intake_other",
  "intake_record_mail",
  "intake_find_client",
  // Chasing what has not arrived (Intake Automation Brief, 0184).
  "referrals_without_authorization",
  "record_referral_nudge",
  "authorizations_ending_soon",
  // Texts that heard nothing back (0280).
  "mark_texts_not_delivered",
  "retry_text",
  "record_text_sent",
  "clock_in",
  "clock_out",
  "start_break",
  "end_break",
  "clock_lapse_hours",
  "close_forgotten_sessions",
  "confirm_auto_closed_session",
  "request_hours_correction",
  "decide_hours_correction",
  "hours_correction_needs_approval",
  "set_staff_schedule",
  "remind_to_clock_in",
  "remove_payment",
  "set_credential_requirement",
  "record_text_status",
  "record_text_failed",
  "cancel_scheduled_text",
  "replace_staff_document",
  "record_incoming_sms",
  "text_lapse_minutes",
  // The Monday health run (0278).
  "practice_health_summary",
  // Nothing heard about an application for a fortnight (0270).
  "mark_applications_with_no_reply",
  // Team chat (0272-0275): filing a message or a dropped file on a client,
  // recording a file, and taking a message off the screen.
  "file_message_to_client",
  "file_chat_file_to_client",
  "record_chat_file",
  "hide_message",
  "placement_clock_started",
  "referral_received_on",
  "notify_person",
  // The invoice ledger (0306-0309). raise_invoice is deliberately absent: it
  // is revoked from everybody and reachable only from the two functions that
  // carry the gates, so nothing in the app may call it and nothing should be
  // typed as though it could.
  "submit_invoice",
  "chase_invoices",
  "invoices_due",
  "billing_office_for_authorization",
  // And what came of querying one (0312).
  "record_invoice_query",
  // A close undone (0315).
  "reopen_authorization",
  // The Friday email about somebody's own week (0316).
  "staff_week",
  // "To file" (0317-0318): the inbox, the three actions, and the two sweeps
  // that may only offer.
  "to_file_offer",
  "to_file_assign",
  "to_file_confirm",
  "to_file_discard",
  "to_file_from_mail",
  "unassigned_filing_desk",
  "clients_named_in",
  // One call for a whole caseload rather than one per client (0189).
  "client_next_actions_for",
  "client_last_activity_for",
  "open_staff_day",
  "submit_staff_day",
  "reopen_staff_day",
  "staff_day_summary",
  "file_emailed_day",
  "take_money_baseline",
  "two_factor_state",
  "two_factor_roster",
  "notify_staff_day",
  "intake_scans_now_readable",
  "intake_rules_ran_late",
  // Billing stops being a one-way street (0190-0194).
  "record_payment",
  "edit_authorization",
  "set_authorization_status",
  "bulk_mark_paid",
  "bulk_close",
  // The directory, the staff record and the theme (0195-0200).
  "set_staff_change_note",
  "set_e_delivery_consent",
  "staff_by_email",
  "log_staff_document",
  "record_my_mailbox_address",
  // Who may put a restricted document on a client (0203).
  "clients_i_can_restrict",
  // Moving a payment to the month it actually arrived in (0255).
  "correct_payment",
  "correct_payment_date",
  // Which carrier the practice texts through (0392), and which one carries
  // this particular number (0450).
  "sms_provider",
  "sms_provider_for",
  // One rule for what a number looks like, and it is the database's. A second
  // copy in TypeScript is a second rule, and the two drift.
  "normalize_phone",
  // Calls in the browser, and what a voicemail is (0394-0395).
  "voice_here",
  "voice_gone",
  "staff_on_the_phones",
  "who_is_calling",
  "record_call_started",
  "record_call_answered",
  "record_call_ended",
  "record_voicemail",
  "file_voicemail",
];

const { rows: fns } = await client.query(
  `select p.proname,
          pg_get_function_result(p.oid) as result,
          pg_get_function_arguments(p.oid) as args
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = any($1)
    order by p.proname`,
  [RPC_FUNCTIONS],
);

/** "TABLE(dob date, address text)" into the row shape it returns. */
function tableRowType(result) {
  const inner = (result ?? "").replace(/^TABLE\(/i, "").replace(/\)$/, "");
  const fields = inner
    .split(",")
    .map((column) => {
      const parts = column.trim().split(/\s+/);
      const name = parts[0];
      const sqlType = parts.slice(1).join(" ").toLowerCase();
      // A returned text[] is a list of strings, not a string. Without this
      // the board's `services` and the portal's `conversation_ids` both came
      // out as `string` and every use of them as an array was a type error
      // waiting for somebody to write one (22 Oct 2026).
      const isArray = /\[\]\s*$/.test(sqlType);
      const base = sqlType.replace(/\[\]\s*$/, "");
      const ts = /^bool/.test(base)
        ? "boolean"
        : /^(int|bigint|numeric|smallint|real|double)/.test(base)
          ? "number"
          : "string";
      return name + ": " + (isArray ? `${ts}[]` : ts) + " | null";
    })
    .join("; ");
  return "{ " + fields + " }[]";
}

/** "d date, p_client_id uuid" -> { d: string; p_client_id: string } */
function argsType(args) {
  const trimmed = (args ?? "").trim();
  if (!trimmed) return "Record<string, never>";
  const fields = trimmed.split(",").map((a) => {
    const parts = a.trim().split(/\s+/);
    const name = parts[0];
    const declared = parts.slice(1).join(" ").toLowerCase();
    // An argument the function gives a default to is one the caller may leave
    // out, and the type says so - otherwise every call restates the default.
    // The default itself is not part of the type: "jsonb default '[]'::jsonb"
    // is a jsonb, and reading the whole phrase would make it a list.
    const optional = / default /.test(declared) ? "?" : "";
    const sqlType = declared.split(" default ")[0].trim();
    const base = /^jsonb?(\[\])?$/.test(sqlType)
      ? "Json"
      : /int|numeric|real|double|serial/.test(sqlType)
        ? "number"
        : /bool/.test(sqlType)
          ? "boolean"
          : "string";
    // uuid[] is a list of uuids, not a uuid. Without this an array argument
    // types as a single string and every call to it needs a cast.
    const ts = /\[\]$/.test(sqlType) && base !== "Json" ? `${base}[]` : base;
    // Every SQL parameter accepts null, so the argument types say so. Without
    // it a caller passing a genuinely optional value has to cast, and a cast
    // would also hide the one case where the mismatch was real.
    return `${name}${optional}: ${ts} | null`;
  });
  return `{ ${fields.join("; ")} }`;
}

// -- which writes a signed-in person can actually make ---------
//
// A table with RLS on, the grant in place and no **permissive** policy for a
// command refuses that command silently: the write matches no rows and
// PostgREST reports success. That is how every text sent from a screen stayed
// on 'Queued' for a week (0285).
//
// `scripts/check-writes.mjs` holds the line, and it runs on Vercel where there
// are no database credentials - so the answer is written down here, where the
// credentials are. The check re-derives this whenever it can, and says plainly
// when it could not.
//
// The grant is asked column by column, not table-wide. 0360 took the
// table-level SELECT and UPDATE off `payments`, `invoices` and
// `authorizations` and granted every column but the warrant ones by name,
// which is the only way to close one column - revoking a column out of a table
// grant does nothing. `has_table_privilege` then answers false for a table a
// person can still write most of, and this file said an authorization could
// not be updated at all while five screens were updating one. The question the
// check is for is whether a write can land, so the question here is whether
// any column can take it.
const { rows: policies } = await client.query(`
  select c.relname, x.cmd
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    cross join lateral (
      select cmd, letter, priv from (values
        ('select','r','SELECT'), ('insert','a','INSERT'),
        ('update','w','UPDATE'), ('delete','d','DELETE')) as t(cmd, letter, priv)
    ) x
   where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
     and case when x.cmd = 'delete'
                -- DELETE has no column-level form in Postgres: a row is
                -- deleted whole or not at all, so it is only ever a table
                -- privilege. Asking has_any_column_privilege for it raises.
                then has_table_privilege('authenticated', c.oid, x.priv)
                else has_any_column_privilege('authenticated', c.oid, x.priv)
           end
     and exists (select 1 from pg_policy p
                  where p.polrelid = c.oid and p.polpermissive
                    and p.polcmd in (x.letter, '*'))
   order by c.relname, x.cmd
`);

await client.end();

const tables = new Map();
const views = new Map();
for (const r of rows) {
  const target = r.table_type === "VIEW" ? views : tables;
  if (!target.has(r.table_name)) target.set(r.table_name, []);
  target.get(r.table_name).push(r);
}

const out = [];
out.push("// Generated by scripts/gen-types.mjs from the live schema. Do not edit by hand.");
out.push("// Re-run after any migration that changes a table.");
out.push("");
out.push("export type Json = string | number | boolean | null | { [key: string]: Json } | Json[];");
out.push("");
out.push("export type Database = {");
out.push("  public: {");
out.push("    Tables: {");

for (const [table, cols] of [...tables].sort((a, b) => a[0].localeCompare(b[0]))) {
  out.push(`      ${table}: {`);

  out.push("        Row: {");
  for (const c of cols) {
    const nullable = c.is_nullable === "YES" ? " | null" : "";
    out.push(`          ${c.column_name}: ${tsType(c.udt_name)}${nullable};`);
  }
  out.push("        };");

  out.push("        Insert: {");
  for (const c of cols) {
    const optional = c.has_default || c.is_nullable === "YES" || c.is_generated === "ALWAYS";
    const nullable = c.is_nullable === "YES" ? " | null" : "";
    out.push(`          ${c.column_name}${optional ? "?" : ""}: ${tsType(c.udt_name)}${nullable};`);
  }
  out.push("        };");

  out.push("        Update: {");
  for (const c of cols) {
    const nullable = c.is_nullable === "YES" ? " | null" : "";
    out.push(`          ${c.column_name}?: ${tsType(c.udt_name)}${nullable};`);
  }
  out.push("        };");

  // supabase-js requires this key to resolve its table generics; without it
  // every insert and update collapses to `never`.
  out.push("        Relationships: [];");

  out.push("      };");
}

out.push("    };");
// Views are readable only — no Insert/Update, which is what they are.
if (views.size === 0) {
  out.push("    Views: { [_ in never]: never };");
} else {
  out.push("    Views: {");
  for (const [view, cols] of [...views].sort((a, b) => a[0].localeCompare(b[0]))) {
    out.push(`      ${view}: {`);
    out.push("        Row: {");
    for (const c of cols) {
      const nullable = c.is_nullable === "YES" ? " | null" : "";
      out.push(`          ${c.column_name}: ${tsType(c.udt_name)}${nullable};`);
    }
    out.push("        };");
    out.push("        Relationships: [];");
    out.push("      };");
  }
  out.push("    };");
}
out.push("    Functions: {");
for (const f of fns) {
  out.push(`      ${f.proname}: {`);
  out.push(`        Args: ${argsType(f.args)};`);
  // A function returning TABLE(...) hands back rows, not a scalar. Calling it
  // "string" typechecked and was a lie — the callers that needed the columns
  // had to cast their way out of it, which is the opposite of what these
  // types are for. The column types are approximate; the shape is not.
  // The same lesson as TABLE(...) above, one type later: a function returning
  // jsonb was being typed "string", which typechecked and was false, and the
  // caller had to cast through unknown to read a single field out of it. A
  // type that has to be lied about to be used is not doing its job.
  // A function that returns uuid[] returns a list, and saying "string" sends
  // every caller that treats it as one into a type error it cannot read.
  // Same trap as the TABLE columns above, one level up (22 Oct 2026).
  const bare = (f.result ?? "").replace(/\[\]\s*$/, "");
  const listed = /\[\]\s*$/.test(f.result ?? "");
  const scalar =
    bare === "boolean"
      ? "boolean"
      : ["json", "jsonb"].includes(bare)
        ? "Json"
        : bare === "void"
          ? "undefined"
          : ["integer", "bigint", "numeric", "smallint", "real", "double precision"].includes(bare)
            ? "number"
            : "string";
  const returns = /^TABLE\(/i.test(f.result ?? "")
    ? tableRowType(f.result)
    : listed
      ? `${scalar}[]`
      : scalar;
  out.push(`        Returns: ${returns};`);
  out.push("      };");
}
out.push("    };");
out.push("    Enums: { [_ in never]: never };");
out.push("    CompositeTypes: { [_ in never]: never };");
out.push("  };");
out.push("};");
out.push("");
out.push("export type Tables<T extends keyof Database[\"public\"][\"Tables\"]> =");
out.push("  Database[\"public\"][\"Tables\"][T][\"Row\"];");
out.push("export type Insert<T extends keyof Database[\"public\"][\"Tables\"]> =");
out.push("  Database[\"public\"][\"Tables\"][T][\"Insert\"];");
out.push("export type Update<T extends keyof Database[\"public\"][\"Tables\"]> =");
out.push("  Database[\"public\"][\"Tables\"][T][\"Update\"];");
out.push("");

await writeFile("lib/database.types.ts", out.join("\n"), "utf8");
console.log(`lib/database.types.ts — ${tables.size} tables, ${rows.length} columns, ${fns.length} functions`);

const allowed = {};
for (const r of policies) (allowed[r.relname] ??= []).push(r.cmd);

await writeFile(
  "lib/rls-writes.json",
  `${JSON.stringify(
    {
      note:
        "Which commands a signed-in staff member can really run on each table: the tables " +
        "with RLS on, the grant in place, and a permissive policy for that command. Written " +
        "by scripts/gen-types.mjs, read by scripts/check-writes.mjs, which runs where there " +
        "are no database credentials. Do not edit by hand.",
      allowed,
    },
    null,
    2,
  )}
`,
  "utf8",
);
console.log(
  `lib/rls-writes.json - ${Object.keys(allowed).length} tables a signed-in person can write`,
);
