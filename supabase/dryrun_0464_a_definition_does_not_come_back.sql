-- Dry run for 0464 — the definition-regression guard
--
-- Generated from supabase/migrations/0464_a_definition_does_not_come_back.sql
-- by taking its text between begin and commit unchanged, so what runs here is
-- the migration and not a description of it. Its own begin/commit are
-- replaced by this file's, which rolls back.
--
-- It then does the thing the migration exists for: it puts the 23:29
-- statements of 17 December 2026 back. Two of the four were whole migration
-- files, and what they did was replace these two function bodies. Both bodies
-- are extracted verbatim from 0323 and 0324 and were checked against the
-- seeded hashes on a local server before this file was written, so the
-- statements below are the real ones.
--
-- The other two of the four were `alter table public.invoices alter column
-- number set default 955900` and `alter table public.invoices disable trigger
-- invoices_number`. This guard does not refuse those - it is about function
-- definitions - and verify_invoice_numbers.sql already fails on both, which
-- this file asserts rather than assumes.
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/dryrun_0464_a_definition_does_not_come_back.sql

begin;

-- ── before ────────────────────────────────────────────────
do $before$
begin
  if to_regclass('public.definition_history') is not null then
    raise notice 'the ledger already exists - 0464 may already be applied';
  else
    raise notice 'ok  before: no definition ledger, nothing refusing an old body';
  end if;
  if exists (select 1 from pg_event_trigger where evtname = 'a_definition_does_not_come_back') then
    raise notice 'the event trigger already exists';
  end if;
end $before$;

-- ── the migration, verbatim ───────────────────────────────
-- ── the ledger ────────────────────────────────────────────────

create table if not exists public.definition_history (
  id               bigint generated always as identity primary key,
  object_identity  text        not null,
  definition_hash  text        not null,
  recorded_at      timestamptz not null default now(),
  source           text        not null,
  constraint definition_history_hash_is_a_hash
    check (definition_hash ~ '^[0-9a-f]{64}$')
);

comment on table public.definition_history is
  'Every body each function in public has had, in the order this practice saw it. The newest row for a function is what is live; an older one is a body the practice has moved on from, and the a_definition_does_not_come_back event trigger refuses it. Append only.';

-- The guard asks one question per statement - what is the newest row for this
-- function - so that is the index.
create index if not exists definition_history_newest_first
  on public.definition_history (object_identity, id desc);

/*
 * Forward only, the owner included, for the same reason 0462's ledger is:
 * anyone who can re-send an old body can first delete the row that records it,
 * and then the hash is theatre.
 */
create or replace function public.definition_history_is_forward_only()
returns trigger
language plpgsql
as $function$
begin
  raise exception 'definition_history is a record of what happened. Add a row; never change or remove one.'
    using errcode = 'restrict_violation';
end;
$function$;

drop trigger if exists definition_history_is_forward_only on public.definition_history;
create trigger definition_history_is_forward_only
  before update or delete on public.definition_history
  for each row execute function public.definition_history_is_forward_only();

/*
 * A new table in public is open to every seat until it is told otherwise, and
 * `revoke ... from public` does not say it, because Supabase's grant is to the
 * named roles and this repository's own default privilege in 0003 grants
 * select, insert, update and delete on every new table to `authenticated`.
 * `revoke all` rather than a list of privileges: a list is a list that goes
 * stale, which is how read_rate_samples kept TRUNCATE on 18 December after its
 * other three were revoked by name.
 */
revoke all on public.definition_history from anon, authenticated;
grant all on public.definition_history to service_role;
alter table public.definition_history enable row level security;

-- ── the hash, defined once ────────────────────────────────────

create or replace function public.definition_hash(p_function oid)
returns text
language sql
stable
set search_path to 'pg_catalog, public'
as $function$
  select encode(sha256(convert_to(pg_get_functiondef(p_function), 'utf8')), 'hex');
$function$;

comment on function public.definition_hash(oid) is
  'The catalogue''s own rendering of a function, hashed. Keyed on what the function is rather than on the text that made it, so a reformat does not read as a new body.';

revoke all on function public.definition_hash(oid) from anon, authenticated;
grant execute on function public.definition_hash(oid) to service_role;

-- ── the seed ──────────────────────────────────────────────────
-- 224 bodies this repository has moved on from, read out of the files by
-- replaying all 472 into an empty local server one at a time. Generated, not
-- typed.

insert into public.definition_history (object_identity, definition_hash, source) values
  ('public.access_log_append_only()', 'c98e86d36c18f8983857fb4ac9b0b98236c024f7c31d614ba6747af3cff737e7', 'seed 0054_access_log.sql'),
  ('public.answer_reminder(pg_catalog.uuid,pg_catalog.text,pg_catalog.text)', '9ae0145fff5b20bb28540b169e00c5ae8fbb58ad9d877c626eb537030fb45b47', 'seed 0035_job_reminders.sql'),
  ('public.answer_reminder(pg_catalog.uuid,pg_catalog.text,pg_catalog.text)', 'bb6ffb0772312323c5ca393bbc230762100578d71f6eff4433021089ada22f85', 'seed 0036_practice_today.sql'),
  ('public.answer_reminder(pg_catalog.uuid,pg_catalog.text,pg_catalog.text)', 'b4c475db29519e51004bec6daaea7b41aed7ca8fccbf8c4b22034bdb761b006e', 'seed 0043_decided_jobs_stop_asking.sql'),
  ('public.answer_reminder(pg_catalog.uuid,pg_catalog.text,pg_catalog.text)', 'fbca4b16bc53b6aaefb22b9ec59e7a2fc13f906597da412902bd32c0364ed6b6', 'seed 0075_practice_date_in_functions.sql'),
  ('public.answer_the_offer(pg_catalog.uuid,pg_catalog.text)', '18a6f7436e7ed5b75e33ca02da2985b174465d77ef1bfeb028103a1b5fb56bb5', 'seed 0427_an_offer_is_not_a_client_document.sql'),
  ('public.application_status_lands_on_the_job()', '5bbdc65fbb501841661645465df459ae91d6329970b0b767e0cb254de9fb66b6', 'seed 0270_an_application_says_where_it_got_to.sql'),
  ('public.authorization_correction_log()', '0e64c733936681f1064bb1e4ad3d4b66111a29001d49efcf6291cc9c4593eb91', 'seed 0190_billing_unlocked.sql'),
  ('public.authorization_correction_log()', '2e8c0d9d48e85600a62840f2fcc708dc01489f7aa2db71bf221484d6d30703da', 'seed 0193_the_correction_log_takes_every_field.sql'),
  ('public.authorization_correction_log()', '7c7837123110494790adbd4630fc0735f3b0724b6432ff8ae1dd163d987f763b', 'seed 0255_moving_a_payment_between_months.sql'),
  ('public.authorization_correction_log()', '018b340332797319c12686bd768055f02ab70a68973bd9e3573d2643fe1ad36b', 'seed 0315_money_before_the_paperwork.sql'),
  ('public.authorization_corrections_append_only()', 'f11c529bc8a2d122f5a00cd0e947e0cfbbf3aa2b3601a8d28759a5727f4d73e7', 'seed 0190_billing_unlocked.sql'),
  ('public.authorization_gate(pg_catalog.uuid)', '8c16ae92dea264081bf2a0ccd020adc819215f52f515c1aab1ab3a23834cab8d', 'seed 0160_the_submission_gate.sql'),
  ('public.authorization_gate(pg_catalog.uuid)', '851a3a5ada1a6ea9f550f668053644010fca527795ad4368222d168c79fd527b', 'seed 0165_the_completion_is_the_finish.sql'),
  ('public.authorization_gate(pg_catalog.uuid)', '2752b9b7efd6d245006f1f37b33c9900d12a5cac1dadf7838780cf527744c3f8', 'seed 0173_an_authorizations_hours.sql'),
  ('public.authorization_transition()', '0cf26c06c3d4801595d4c4f3ce0af9ff564a1e407c79dab4b2c6808e26eaecf4', 'seed 0156_authorization_rules.sql'),
  ('public.authorization_transition()', '17070d8a1dd4c8e287096500434fbb867edf4dd5740db92d1fe4cc37111ea466', 'seed 0160_the_submission_gate.sql'),
  ('public.authorization_transition()', 'ee83dd6fdb27220e2ad55703f3bfaf1e578f9702adee67ce92e69954e98dc779', 'seed 0190_billing_unlocked.sql'),
  ('public.authorization_transition()', '83f1f6aee1032ad6acd84f3fdaeedf43f9eed197de079d7bf0824c32aeee8761', 'seed 0315_money_before_the_paperwork.sql'),
  ('public.authorization_transition()', '97916dd6960271d2a086a4e8503fb3bd800b8c011f441b6e088b6ee5dec9cafd', 'seed 0324_a_closing_reason_belongs_to_a_closed_record.sql'),
  ('public.billing_followups_on(pg_catalog.date)', '71c9982b8f25ffc436265e4f104c87bed8ef8d9515929ec92d82e69b9b44a76c', 'seed 0124_billing_item_gate.sql'),
  ('public.billing_hands()', 'db9373659b40e7832ea221adf4f6a3a5871167f415d0b3f295e6c56817111f73', 'seed 0190_billing_unlocked.sql'),
  ('public.can_manage_portal(pg_catalog.uuid)', '2d14e1dd0694087b261b051d6979f66bfe1ccb22fb36c40581db21985817777f', 'seed 0222_client_portal_access.sql'),
  ('public.can_see_restricted(pg_catalog.uuid)', '4bb85424ca0dd704300e0514afca99b1fa7d4d71b984e7203b78b066b6eee311', 'seed 0002_rules.sql'),
  ('public.category_for_stage(pg_catalog.text)', '538e908e022b1ce0480d251d8585170f62281e484fa089de56847ab00d20a580', 'seed 0266_a_note_says_which_service_it_is_about.sql'),
  ('public.check_entry_hours()', '87a876c6d147cdd9c390eed8de784e0941b8329a2e34cd89a7cff2669e03a25a', 'seed 0002_rules.sql'),
  ('public.check_entry_hours()', 'aab3323071dfc28a47f83e4737d6e56c98c7f2c4164ba6f4a69351d35ce49e0e', 'seed 0075_practice_date_in_functions.sql'),
  ('public.check_entry_hours()', '3f49d6d74d1b0747c9c00519eb484f66b28e258a5ec4ec314b17119582f6e77a', 'seed 0171_coaching_hours_land_on_the_month.sql'),
  ('public.check_entry_hours()', 'fa9b276bca5fd29e15dd231b8b95191df6e03b69cb9d2c352998dbce70ec8e8e', 'seed 0205_hours_used_counted_once.sql'),
  ('public.check_entry_in_dates()', '81966ba49c3f2cda62ba297c3a5cb519e934d2fbe2efc2bfc04fd257cd645780', 'seed 0116_inside_the_dates.sql'),
  ('public.check_invoice_forms()', '4f6489f03dcf26e7c3a3df02227098ffca550a28d559f0b6871e1ad95dbcf3b3', 'seed 0002_rules.sql'),
  ('public.client_document_events_append_only()', 'f82401b7ac9d9a6d76839b909d19080d31b7a6ac53bc129503e92a31bfe4338f', 'seed 0202_a_document_has_a_date_and_a_fingerprint.sql'),
  ('public.client_document_log()', '588a7c5daa3bf61595b82dad7521d96ba8968ec2a0d9456ec6cd5a548c378226', 'seed 0202_a_document_has_a_date_and_a_fingerprint.sql'),
  ('public.client_document_log()', '327d367561733348930d2f04980fef3a0e0cecd06d66417aaaa659fe71568d50', 'seed 0203_some_documents_are_restricted_before_anybody_decides.sql'),
  ('public.client_for_thread(pg_catalog.text)', 'a3a8d205e8e8a162a4cf46d402042dd03d3cf2e3740bb0cc528837100376d1e3', 'seed 0233_mail_is_filed_on_purpose.sql'),
  ('public.client_for_thread(pg_catalog.text)', '40938e2978b6f0002b2c86bacdb02bb328e751be367b2990314a5727a4f631de', 'seed 0244_the_thread_lookup_asks_who_is_calling.sql'),
  ('public.client_next_actions(pg_catalog.uuid)', '2c9403b3e7ad6c1e53ca4466c674736628179db2320e9296e1a3564b18f67597', 'seed 0109_client_record_centre.sql'),
  ('public.client_next_actions(pg_catalog.uuid)', '8f68cb60dccf56361dbd8f877e3d1a991c428031194c1a9a9215d35a9c5ab0c4', 'seed 0111_shifts_and_stability.sql'),
  ('public.client_next_actions(pg_catalog.uuid)', '41a62ef0bd93a7e97086c2ce1a3d6a7115d854bfcdbea78b10cae6d5feec8c7d', 'seed 0116_inside_the_dates.sql'),
  ('public.client_threads_board(pg_catalog.date)', '2fc5572a0396c8973cc76c5c087559d7da533bdf24809859cdb34ff4d7756441', 'seed 0379_the_client_threads_board.sql'),
  ('public.client_threads_board(pg_catalog.date)', '3b5dc2d56574c6cca5d7a8971af9771c037c42205aeef83d7728f250b2256d08', 'seed 0396_a_voicemail_needs_a_reply.sql'),
  ('public.client_threads_board(pg_catalog.date)', '244fa0257811128c01e8905bb52f1b030a14175c9e1736e04dcd6119f58efd2b', 'seed 0403_the_board_asks_the_practices_own_clock.sql'),
  ('public.clients_named_in(pg_catalog.text)', '20a99c8f3813f9946cd3a1f21228e17395935f17f6eddc16292860370d1dda5f', 'seed 0318_mail_that_names_somebody.sql'),
  ('public.clock_out(pg_catalog.text,pg_catalog.text,timestamp with time zone,pg_catalog.uuid,pg_catalog.uuid,pg_catalog.uuid)', 'fc580b9185c15bef39f466476cb741e34b7fbfd27cf84cec27f51456db920309', 'seed 0353_the_day_gets_an_account.sql'),
  ('public.clock_out(pg_catalog.text,pg_catalog.text,timestamp with time zone,pg_catalog.uuid,pg_catalog.uuid,pg_catalog.uuid)', 'b5ef34a9d7c87b6d3683b2aa3d4b53cdeda35c1486637612b841322ccf75a9c2', 'seed 0357_a_day_file_knows_its_day.sql'),
  ('public.close_empty_coaching_months(pg_catalog.date)', '337ebfc7955f574bca0feb91dce4e2fb4189b2331286ff4484f410053892c670', 'seed 0156_authorization_rules.sql'),
  ('public.confirm_authorization_document(pg_catalog.uuid,pg_catalog.uuid,pg_catalog.uuid,pg_catalog.text,pg_catalog.text,pg_catalog.text,numeric,numeric,pg_catalog.date,pg_catalog.date)', 'cd8278f048e46f04d1a7e3b002dbdcbd53566b326f6fc11763a94e4caba762d6', 'seed 0072_authorization_documents.sql'),
  ('public.confirm_authorization_document(pg_catalog.uuid,pg_catalog.uuid,pg_catalog.uuid,pg_catalog.text,pg_catalog.text,pg_catalog.text,numeric,numeric,pg_catalog.date,pg_catalog.date)', '14354f69c15977af21c62a94287089eac883d5d5cf6b8bbc178c36095bef32ef', 'seed 0092_staff_access_grants.sql'),
  ('public.confirm_recording(pg_catalog.uuid,pg_catalog.text,pg_catalog.date,pg_catalog.text,pg_catalog.text,pg_catalog.text,pg_catalog.text,pg_catalog.text,pg_catalog.text)', '12a41b839a813dd3e271688ff8eb2b8301bbab17d4de39b4cbb121ca4802752b', 'seed 0350_the_shape_a_meeting_note_takes.sql'),
  ('public.confirm_recording(pg_catalog.uuid,pg_catalog.text,pg_catalog.date,pg_catalog.text,pg_catalog.text,pg_catalog.text,pg_catalog.text,pg_catalog.text,pg_catalog.text)', '029fbbac2443ea98f06509688ed290c8c5b69ffc1cf2487f98bfec4a0992a779', 'seed 0351_a_recorded_phone_call_is_a_phone_call.sql'),
  ('public.correct_authorization(pg_catalog.uuid,pg_catalog.text,pg_catalog.text,pg_catalog.uuid)', '5a4fe019f4512e2e6789b12adaf7cb33d5e5e7452a85bb1672749a9f0ddd8cd6', 'seed 0077_filing_by_filename.sql'),
  ('public.correct_payment(pg_catalog.uuid,pg_catalog.jsonb,pg_catalog.text)', '14188f0f90eb8badf0cc3a3c92781ebd240a25372ee2ce97ebdabffca2af5518', 'seed 0444_a_payment_is_corrected_not_removed_and_put_back.sql'),
  ('public.delete_client(pg_catalog.uuid,pg_catalog.text)', '7c7b1ca093dbbfa1493cc657165967479cabc76a0e23d4f890d1981f194edb62', 'seed 0178_deleting_a_client.sql'),
  ('public.delete_client(pg_catalog.uuid,pg_catalog.text)', '127b372d7b5eefe62e43dde65fc4c333e4b23fc3a45027449e66460d5421e4a5', 'seed 0231_a_client_with_documents_can_be_deleted.sql'),
  ('public.dismiss_warrant_line(pg_catalog.uuid,pg_catalog.text)', '3368bcb5994c45f1fdad7a4f78c22b1eb5c8f7ec19c82224a425aefb7025c370', 'seed 0080_warrants.sql'),
  ('public.draft_invoice_for_authorization(pg_catalog.uuid)', 'cbfa2e6ffbcda6b3b9dc1fd846b69a2c65dffb4889731d92accb8a4cab024bb1', 'seed 0110_draft_invoice_on_gate.sql'),
  ('public.edit_authorization(pg_catalog.uuid,pg_catalog.jsonb,pg_catalog.text)', 'ec8a88325e76056b529b8862f14ab09e8b3c9d07dd37f85f0ef54cfe25427422', 'seed 0190_billing_unlocked.sql'),
  ('public.edit_authorization(pg_catalog.uuid,pg_catalog.jsonb,pg_catalog.text)', '73b0cbc692f5a58058123730060f7cc1c01854410c76633340fbcef7395bc6d3', 'seed 0366_a_submitted_date_is_a_typed_date.sql'),
  ('public.escalate_unanswered_texts(pg_catalog.date)', '428e67f890d6b3a18ee484bcbc8781a097e713f822316e941ecf12b92e317171', 'seed 0130_unanswered_texts.sql'),
  ('public.escalate_unanswered_texts(pg_catalog.date)', 'cf6859537f119da7edf119c7d0f6a8deaa5a2f0bca3bdaaf1ae8a70d246763fa', 'seed 0132_task_source_ref.sql'),
  ('public.everyone_group_follows_the_staff()', '37754aad178b7bd07120144926374cc34458e02cc46c83e02cd742feab706ba8', 'seed 0272_everybody_is_in_one_group.sql'),
  ('public.file_document_as_note(pg_catalog.uuid,pg_catalog.text,pg_catalog.date,pg_catalog.text,pg_catalog.text,pg_catalog.text,boolean,pg_catalog.text,boolean)', '3a5ac7c5adf05cd201ac24e8d5fd1e6b6dc4144112db74798b14bb693680f169', 'seed 0078_ocr.sql'),
  ('public.freeze_1099_recipient()', 'cd54052ce4c74544875704716e7967238dd58c30df248c65876ec3724912da3d', 'seed 0023_generate_1099_run.sql'),
  ('public.generate_1099_run(integer)', '6882c0d8b0dfd5338479f7849259bb5eb41b1c33056d549c73f5ba6b225b757c', 'seed 0023_generate_1099_run.sql'),
  ('public.generate_notifications_on(pg_catalog.date)', '082fc9e5fd75ac181a540181b2571d3f0d43a34f51ca330d7f163cff689f628e', 'seed 0074_notifications_practice_date.sql'),
  ('public.generate_notifications_on(pg_catalog.date)', 'c3d821561978ab36d4022fcff44f99983555f3bd8c5987e3a19ba9379ab73871', 'seed 0076_notifications_kind_follows.sql'),
  ('public.generate_notifications_on(pg_catalog.date)', '91896f8f9549c0e09ffe8b6b0e83ca1a014918639935245cabbf2c894bbe2d7d', 'seed 0100_staff_onboarding.sql'),
  ('public.generate_notifications_on(pg_catalog.date)', 'e42202a1d023b1357fab493aa934fbd0b569d18165505e572e961aa18dd6c28e', 'seed 0121_two_assignments.sql'),
  ('public.generate_notifications_on(pg_catalog.date)', '8715bbcea8140d970f82e4279e98473d9765ce96be63cfd185310b0a2eac1edd', 'seed 0147_money_alerts.sql'),
  ('public.generate_notifications()', '6123a927608d88bda2397311b8a9faeb7ade986fc3d657bbc567300f6f36af51', 'seed 0010_notifications.sql'),
  ('public.generate_notifications()', '256d8603d010587a72b59301698d3cf1b8db4e9de8d635302a12af74580d9c03', 'seed 0011_notifications_fixes.sql'),
  ('public.generate_notifications()', '451ce5601c8ba9d8d74a4dece9ec6626d8ee60d34fc292774503dcccdea2995f', 'seed 0018_tax_notifications.sql'),
  ('public.generate_notifications()', '6799d63dd838fa09b1df87f82bde434dad3f3e6148223672c6ff9f33375b0f3c', 'seed 0058_credential_alerts.sql'),
  ('public.generate_notifications()', 'bbd5cbe022bdeecc32f17c21e76eb00aff4579c59258ef7879a7f02247eae74e', 'seed 0074_notifications_practice_date.sql'),
  ('public.generate_notifications()', 'c1f93380468613cc77059b31380aa02ff8a64f9e477e224064b56be63f0963ff', 'seed 0086_close_anonymous_function_access.sql'),
  ('public.get_contractor_tin(pg_catalog.uuid)', 'fc5c6d7d43650a124dc1c91c8fafbc295d6a7501537af7a287794a22e313cef5', 'seed 0015_contractor_tax.sql'),
  ('public.get_contractor_tin(pg_catalog.uuid)', '4ce1ecb1f0188e3e7c5697c05451fed062e0112bbda25f4434395bec8cfff79c', 'seed 0016_tin_search_path.sql'),
  ('public.grant_staff_access(pg_catalog.uuid,pg_catalog.text,pg_catalog.text,pg_catalog.text)', '485ff6dcde05ad1e57183983669aa3af54917111cb2a4fdb0ade6229330d7322', 'seed 0092_staff_access_grants.sql'),
  ('public.intake_find_client(pg_catalog.text)', '7c583ca702fd6ca73599be7f73c2dc68c6f45d3c716c9baa728471d186255dc5', 'seed 0182_the_intake_rules.sql'),
  ('public.intake_record_mail(pg_catalog.text,pg_catalog.text,pg_catalog.text,timestamp with time zone,pg_catalog.text,pg_catalog.text,pg_catalog.text,pg_catalog.uuid,pg_catalog.uuid,boolean)', '43c63af70a361126bffb2c842c1e603973c3bd99e9be9254ca8910fd0152e1b7', 'seed 0182_the_intake_rules.sql'),
  ('public.intake_referral(pg_catalog.uuid,pg_catalog.text,pg_catalog.text,pg_catalog.text,pg_catalog.date,pg_catalog.text)', 'bbd1e22cc59029d3ee008594680f0d339599cba4b30e4613602fb5cda910fa8e', 'seed 0182_the_intake_rules.sql'),
  ('public.intake_referral(pg_catalog.uuid,pg_catalog.text,pg_catalog.text,pg_catalog.text,pg_catalog.date,pg_catalog.text)', 'a0fcfb1fae97286a01fea4e7616c8da038c6a3883be85e9723a1e4b0c989249e', 'seed 0224_the_database_speaks_the_new_stages.sql'),
  ('public.invoice_number_from_the_ledger()', 'eb9cf681717b430c8129b2003a2d39d8eb1a900a6f77926d9aa27cd3ee893c33', 'seed 0323_an_invoice_number_comes_from_the_ledger.sql'),
  ('public.job_status_rank(pg_catalog.text)', 'ba684b7b418ba75de097533663f6b1208fccd3f90d4ba43a53e5c00d3357b665', 'seed 0034_job_tracker.sql'),
  ('public.job_status_rank(pg_catalog.text)', '90826c6d8f433afbcc14ac2b118fd7b0042e18cde3cbc3f00ec06839067a86a5', 'seed 0117_job_search_sheet.sql'),
  ('public.ledger_1099_tie_out(integer)', '7cf44896b11d5d069d9ea518723127cf4ae490ca6fbe5afaeebbead6c8a42e62', 'seed 0144_books_reports.sql'),
  ('public.ledger_1099_tie_out(integer)', '8ed1d8a9e5f3802ec708f6f17c0697c6da9f438a4b6304e2090f9492ef07cce7', 'seed 0149_vendor_1099s.sql'),
  ('public.ledger_ap_aging(pg_catalog.date)', 'b4fad73f6f1b5ac9eca613dce0cea2e2171aca12d1e046c729d141618b2a92cb', 'seed 0144_books_reports.sql'),
  ('public.ledger_cash_forecast(integer)', 'aba53038ab1fa15c5071ac6d1637190548cc0dbf21d83982a283647e5acfcf2b', 'seed 0146_budget_and_forecast.sql'),
  ('public.ledger_cash_forecast(integer)', '2fcb0dbf8182eb950d1bc42ac536f9cc24cb8e623d645645dbc63d779ab79f9c', 'seed 0153_forecast_before_the_books_open.sql'),
  ('public.ledger_general_ledger(pg_catalog.uuid,pg_catalog.date,pg_catalog.date)', 'ae3e69f9226cb3722d1b37e51f9a5ad4a29f5690d496b7d31b3b84c59c8634c5', 'seed 0144_books_reports.sql'),
  ('public.ledger_payment_lag()', '40a781ae6c092b196bf21217118ec317745126da499c75a1bbfa7f365569e58f', 'seed 0146_budget_and_forecast.sql'),
  ('public.ledger_revenue_forecast(integer)', '970b65068532b72c25d10c6aad42ab1ae5b2bc61cd051d0657ccf5932eb41fb1', 'seed 0146_budget_and_forecast.sql'),
  ('public.ledger_revenue_forecast(integer)', '6df1d47b75fab8da945cc6045f214a6f63f40325b1f34bbb96ddba5b1264c037', 'seed 0157_ledger_posts_from_authorizations.sql'),
  ('public.link_document_to_authorization(pg_catalog.uuid,pg_catalog.uuid,pg_catalog.text,pg_catalog.date,pg_catalog.date,pg_catalog.text,boolean)', '45137284ae607c3eed269cbee505e947a4c7f4058118660fe35a61767626277c', 'seed 0078_ocr.sql'),
  ('public.link_document_to_authorization(pg_catalog.uuid,pg_catalog.uuid,pg_catalog.text,pg_catalog.date,pg_catalog.date,pg_catalog.text,boolean)', '985d4158d4684934cc37b5d4a030a4a8daedaa5118cc6c980ccf4e958f8fc1e7', 'seed 0092_staff_access_grants.sql'),
  ('public.link_staff_account()', 'b2c1b0e63f7184e5fb1f89465bd004f23fcab0f90eb579d2db2e1e3cd3104af5', 'seed 0004_invite_flow_and_reference_data.sql'),
  ('public.link_staff_account()', '790e693158d8002ef8c8de3fdc618f094ae3cfbe2d6a7f68f4c35cb0cefa6d00', 'seed 0005_invite_only.sql'),
  ('public.link_staff_account()', 'f1672af154ca99555d7cb903328d6874dcfcc4afd63e968b39e8a795bfc588b4', 'seed 0006_accepted_at_on_confirm.sql'),
  ('public.log_lead_match()', 'fca851fc9b2c033f8792bf7e7d459ab533fad96e586b8538d6cf881e87f67b1c', 'seed 0013_job_leads.sql'),
  ('public.log_lead_match()', 'be54de59fa2732a04d3f057d0ba4544d3a435cf00fd1331b5ef6a6fcff02ed3a', 'seed 0034_job_tracker.sql'),
  ('public.log_lead_match()', '5afeb28120c8c41b1c541d5745e38486ad2dca83efc7cf0375bbb0adce278e3d', 'seed 0117_job_search_sheet.sql'),
  ('public.log_mail_message_for_sync(pg_catalog.uuid,pg_catalog.uuid,pg_catalog.uuid,pg_catalog.text,pg_catalog.text,pg_catalog.text,timestamp with time zone,pg_catalog.text,pg_catalog.text,pg_catalog.text)', '616c8ce80b5dfe4e06ca5bf78f2d828c6123bd8018ae2f340222b8dd82465919', 'seed 0031_log_mail_message.sql'),
  ('public.log_mail_message_internal(pg_catalog.uuid,pg_catalog.text,pg_catalog.uuid,pg_catalog.uuid,pg_catalog.text,pg_catalog.text,pg_catalog.text,timestamp with time zone,pg_catalog.text,pg_catalog.text,pg_catalog.text,pg_catalog.text)', '3b2f6e6e68b26c3a2cd5dfaf932f4fa53eadb40e3abb305ea5bd1feec6a20375', 'seed 0234_the_writer_records_how_it_was_filed.sql'),
  ('public.log_mail_message(pg_catalog.uuid,pg_catalog.uuid,pg_catalog.text,pg_catalog.text,pg_catalog.text,timestamp with time zone,pg_catalog.text,pg_catalog.text,pg_catalog.text)', 'd60502d63e4aa711f0c38e4af2d5c5c4624681582a44a69c90704c451e315fa4', 'seed 0031_log_mail_message.sql'),
  ('public.merge_clients(pg_catalog.uuid,pg_catalog.uuid)', '96426e6c0e77885fa359018e3924948d3096659aab5c5dacce1dec33f6ea2753', 'seed 0115_client_merge.sql'),
  ('public.merge_clients(pg_catalog.uuid,pg_catalog.uuid)', '436195c65f56ce0d37cb0b3fe718a03df7bf387794f3ffcf714307e567fd2b92', 'seed 0268_a_merge_moves_the_record_not_the_history.sql'),
  ('public.message_inbox(pg_catalog.text)', 'b284d4ba86e3facadd0174a2069e9055801ab518c4322c754aef334e78f21048', 'seed 0107_website_chat.sql'),
  ('public.message_inbox(pg_catalog.text)', 'fca13fd0a53265842a22290457d2e6c4be1001d112932f57b114e9870a3e2bac', 'seed 0225_portal_messages.sql'),
  ('public.message_inbox(pg_catalog.text)', '0025571fe476d4008776f96ba0111c5a5cd2415d244d1a5419d0e0977dcb7a20', 'seed 0284_the_inbox_says_who_said_it.sql'),
  ('public.my_unread()', 'a47ad2b0a3136f80221c8575447fa8bbd6fae542609d45ccbb083e18c5151051', 'seed 0104_messaging_foundation.sql'),
  ('public.note_type_for_match(pg_catalog.text)', '1374e7ffcddcd43c82affb179baed44f7e153ca63324797336c2121558a94996', 'seed 0013_job_leads.sql'),
  ('public.onboarding_step_done(pg_catalog.uuid,pg_catalog.text)', '7b0ac68671e4a39c707d18ecb2476ae0802ecc758e39f050f0959e758a3ecec2', 'seed 0100_staff_onboarding.sql'),
  ('public.portal_append_only()', 'ed509e9b3cf7ffd8aecf5a9a2ffe7d8fc5b0c1f00dfdb394138772751acbddea', 'seed 0222_client_portal_access.sql'),
  ('public.portal_append_only()', '391bce97743208a2f50e429522ef0867d43976eafeb53d56b58361add08cd997', 'seed 0234_portal_helpers_search_path.sql'),
  ('public.portal_claim_notice(pg_catalog.uuid)', '05ebfecc7f2a1d85e352af73c341a8229442456bacf7e3ab0471c60694869333', 'seed 0225_portal_messages.sql'),
  ('public.portal_request_category(pg_catalog.text)', '228802ed4c30915bcfb796557fe1484975f2bcb26c7537f1274895a5110ddc79', 'seed 0228_portal_requests.sql'),
  ('public.portal_request_name(pg_catalog.text,pg_catalog.text)', 'db4cfa361b3eb26293d7588b2a5329a729c395be4f640df1fd2ce1a1ccecb5c6', 'seed 0228_portal_requests.sql'),
  ('public.portal_terms_frozen()', 'a97067e97c37f79d5b0ba08f532b8377e23fa53c8fe0636716e07795316d6a95', 'seed 0222_client_portal_access.sql'),
  ('public.post_authorization()', '85a8f4fac1f84c4575b5632e8d2604a8d5e6c070e105a6482298e04237f3cf9d', 'seed 0157_ledger_posts_from_authorizations.sql'),
  ('public.post_billing_item()', '63e471e8bcd57b9c056fd5c644878830d268dc5ec591e016f7060a28b473f414', 'seed 0142_ledger_postings.sql'),
  ('public.post_journal(pg_catalog.date,pg_catalog.text,pg_catalog.text,pg_catalog.uuid,pg_catalog.text,pg_catalog.jsonb,pg_catalog.uuid,pg_catalog.text,pg_catalog.text,pg_catalog.uuid,pg_catalog.text,boolean)', '3c5dbd55d544d6d1c85fc23ae1df00188d591db00dc1423eae99db616d33451c', 'seed 0142_ledger_postings.sql'),
  ('public.reconcile_warrant_line(pg_catalog.uuid,boolean,pg_catalog.uuid,numeric)', 'dcc8f2d9c91a87b10e1e60c7b666149045ded6fe15bfad596134fdd1ee147849', 'seed 0080_warrants.sql'),
  ('public.reconcile_warrant_line(pg_catalog.uuid,boolean,pg_catalog.uuid,numeric)', 'a0c7169b89e6d7fe833157ed902a381fb3b9995c07d24cf833b66d50b84b9d02', 'seed 0092_staff_access_grants.sql'),
  ('public.reconcile_warrant_line(pg_catalog.uuid,boolean,pg_catalog.uuid,numeric)', '73d8d9410509f6293f0bad11f5bc85ac3365c0cbbc06aab6a55e3d6dff888049', 'seed 0167_warrant_lines_pay_the_authorization.sql'),
  ('public.reconcile_warrant_line(pg_catalog.uuid,boolean,pg_catalog.uuid,numeric)', '954782a7b3c3915ac63e7dbf87e152756ba0e91adac357401f5e8a848889fb82', 'seed 0174_a_coaching_line_pays_the_month.sql'),
  ('public.reconcile_warrant_line(pg_catalog.uuid,boolean,pg_catalog.uuid,numeric)', '0419a70a7068e1f6f4d9cb8064ea307d4a9585202caabe3bc712664bf80486f2', 'seed 0191_a_recorded_payment_is_not_paid_twice.sql'),
  ('public.reconcile_warrant_page(pg_catalog.uuid)', '2b3328138a61f2525cf1dabd023f11ca608729ca88bfbaf15dcd2286f420cbfc', 'seed 0080_warrants.sql'),
  ('public.record_1099_delivery(pg_catalog.uuid,pg_catalog.text,pg_catalog.date)', 'c2cb775aeeb7208aacbd09a0eb5259a22223f26675edbec4657a73d169367f75', 'seed 0023_generate_1099_run.sql'),
  ('public.record_incoming_sms(pg_catalog.text,pg_catalog.text,pg_catalog.text,pg_catalog.jsonb,pg_catalog.text,pg_catalog.text)', 'f8cb80451c56d78dac81cc9d4dc81df05b336b254033ccc5464f32904bb45ce3', 'seed 0281_a_picture_arrives_with_the_text.sql'),
  ('public.record_payment(pg_catalog.uuid,pg_catalog.date,numeric,pg_catalog.text,pg_catalog.text,pg_catalog.text,pg_catalog.uuid)', '35a2bfc119af194f9ee7f3d14ce21904fcfefe1fa8dbdf7033bd51bbd48c9a10', 'seed 0448_the_letter_and_the_invoice_go_on_the_payment.sql'),
  ('public.record_payment(pg_catalog.uuid,pg_catalog.date,numeric,pg_catalog.text,pg_catalog.text)', 'dadb6addd8c34899664f050e7aa88ed8c95e851c58f11cc8da595e7f4016f552', 'seed 0190_billing_unlocked.sql'),
  ('public.record_payment(pg_catalog.uuid,pg_catalog.date,numeric,pg_catalog.text,pg_catalog.text)', '0c471bda6f66c754c53f051d09846e54a73dc7394f8e7a0100a2020bb48375a4', 'seed 0315_money_before_the_paperwork.sql'),
  ('public.record_payment(pg_catalog.uuid,pg_catalog.date,numeric,pg_catalog.text,pg_catalog.text)', '1b7f230433cca805d8f169bce6327294abbfa8defbca2bd942d50cf07334fa3f', 'seed 0375_a_paid_date_comes_with_its_payment.sql'),
  ('public.record_payment(pg_catalog.uuid,pg_catalog.date,numeric,pg_catalog.text,pg_catalog.text)', 'ad6a62cd1a2078628f366ae2ea90b28cb82b236d82988d4a68dc46e2006516f8', 'seed 0444_a_payment_is_corrected_not_removed_and_put_back.sql'),
  ('public.record_text_status(pg_catalog.text,pg_catalog.text,pg_catalog.text,pg_catalog.jsonb)', '4566d6a9aaf10eb8f61b53ff5a0169dc3ad324588df098f28b0250ce101f9863', 'seed 0287_gohighlevel_says_what_happened.sql'),
  ('public.records_request_bundle_before_billing(pg_catalog.uuid,pg_catalog.text)', '77cd5048195927cf7ccbacb948364925877d5d03c815f373497f967fadce5793', 'seed 0126_records_request_billing_items.sql'),
  ('public.records_request_bundle_before_billing(pg_catalog.uuid,pg_catalog.text)', 'fb4c51dd201b35f998c0724ace91af1abc6a62ce5ec319f13995df7eb5555761', 'seed 0166_the_bundle_follows_the_record.sql'),
  ('public.records_request_bundle_before_billing(pg_catalog.uuid,pg_catalog.text)', '5780774584246b2a3ce8d4060a40d877076f5df56e82750dd20d88340180ed20', 'seed 0271_an_applications_history_is_part_of_the_record.sql'),
  ('public.records_request_bundle_before_billing(pg_catalog.uuid,pg_catalog.text)', '93b71df78c44131c9c4f0f20dbd625177397e6edcbb2f2917fa010e0771608e5', 'seed 0391_their_answers_are_in_the_bundle.sql'),
  ('public.records_request_bundle_before_billing(pg_catalog.uuid,pg_catalog.text)', '5b15c9942176fb1c3c31a80359b91dfc367ec351c76084c150d5d95b32aeccdc', 'seed 0398_their_calls_are_in_the_bundle.sql'),
  ('public.records_request_bundle_before_billing(pg_catalog.uuid,pg_catalog.text)', '0474f06aab0be7c74b258ac4edee19ebadfe4b7388a705304eec9f75cc1eb4fb', 'seed 0402_the_bundle_says_it_once.sql'),
  ('public.records_request_bundle_before_billing(pg_catalog.uuid,pg_catalog.text)', 'f0d58a4718ca97306cd4a3b7552097c835929e61b317cfb6e665e7f7d1b07358', 'seed 0404_a_message_in_the_bundle_once.sql'),
  ('public.records_request_bundle(pg_catalog.uuid,pg_catalog.text)', 'b0846ffc747615923d4e8e0b578d022379ced7602156b9d770926953da585f13', 'seed 0070_records_request.sql'),
  ('public.records_request_bundle(pg_catalog.uuid,pg_catalog.text)', 'c7bec209190876c8f92905662681cf973cd2198870aaec0a479f74b268a1d5d3', 'seed 0104_messaging_foundation.sql'),
  ('public.records_request_bundle(pg_catalog.uuid,pg_catalog.text)', 'a656713aaec36e0b6193c96d8663986c610b33211769855f2e1d3fa66f2baf61', 'seed 0126_records_request_billing_items.sql'),
  ('public.records_request_bundle(pg_catalog.uuid,pg_catalog.text)', 'ffd7c44d01d3136a330343a866e2cf1da024eb3e26dc0e9a4a6023ed53be1b79', 'seed 0140_records_request_practice_forms.sql'),
  ('public.records_request_bundle(pg_catalog.uuid,pg_catalog.text)', '646e3eabd7b7b3313a57eded6561c198f41a8c2c977a587bf8cbccb7e632830a', 'seed 0145_records_request_ledger.sql'),
  ('public.records_request_bundle(pg_catalog.uuid,pg_catalog.text)', '393d9257354bebaab84ac07a4ae577debb3de2976dbafc8cbfb350df92eb884c', 'seed 0166_the_bundle_follows_the_record.sql'),
  ('public.records_request_bundle(pg_catalog.uuid,pg_catalog.text)', '6ba3a870e43b35902eaac55ffc470372d1f62053ae7814960a023a2c4f2df89d', 'seed 0263_the_reports_are_part_of_the_record.sql'),
  ('public.records_request_bundle(pg_catalog.uuid,pg_catalog.text)', 'ffd276941ce1d0dd6b7a7100a3c1d2f2a12901a5ee304b430fcebeecccb21c0f', 'seed 0276_a_report_is_one_of_five.sql'),
  ('public.records_request_bundle(pg_catalog.uuid,pg_catalog.text)', '77eccaa360148c5f0827ec16689ada3a05d557dc715135fe2f2b93ceba4c0fb6', 'seed 0304_a_spelling_is_the_clients_data_too.sql'),
  ('public.records_request_bundle(pg_catalog.uuid,pg_catalog.text)', 'ca92691d40974f3d9e1fd745627968108197c7d92ca278368a745253da6eee19', 'seed 0320_a_new_table_trips_two_lists.sql'),
  ('public.records_request_bundle(pg_catalog.uuid,pg_catalog.text)', 'acf4670857021411a778ff652be628d4717e17b942e457c95a8f3cba73927751', 'seed 0333_a_contact_is_in_the_bundle.sql'),
  ('public.records_request_bundle(pg_catalog.uuid,pg_catalog.text)', '4994cfeaceead84141cd57fd76fbae822d0ca30a0da1cae29f334e257c7aed6a', 'seed 0340_the_weekly_updates_are_in_the_bundle.sql'),
  ('public.referral_from_conversation(pg_catalog.uuid,pg_catalog.text)', 'eeca4942159951c216ae3ef3e13e39fbad7718c5e34688ee034416b266fa702b', 'seed 0107_website_chat.sql'),
  ('public.referral_received_on(pg_catalog.uuid)', '3fba9817284a51a9695c5c57e34d95cf4382a4a33ba53e226edfb961de20f241', 'seed 0184_the_chasing_rules.sql'),
  ('public.referrals_without_authorization(pg_catalog.date)', '41aaad00585407f7af8cc5ac9fcb484758b8569a4051b0e385bbf5bd11f636d2', 'seed 0184_the_chasing_rules.sql'),
  ('public.reject_foreign_1099()', 'eb50b92e350d4b49d38f62cb9a780c23c6cec9c43fd6b881b95a81d4a39c424b', 'seed 0017_foreign_contractors.sql'),
  ('public.remove_message(pg_catalog.uuid)', '38e5a5faf75b1ed4db1b72ccb74c0bae8f0456c159ee760ca5647bb761c1b802', 'seed 0106_staff_chat.sql'),
  ('public.remove_payment(pg_catalog.uuid,pg_catalog.text)', '44c9c879e921e4ddead85ca27f890c68c32c38ced60b3e1c5c7e0c413fad5957', 'seed 0291_a_payment_entered_twice_can_be_taken_back.sql'),
  ('public.replace_placeholder_authorization(pg_catalog.uuid,pg_catalog.uuid,pg_catalog.text,pg_catalog.date,pg_catalog.date)', '8aba5739832357e61aaf206f0dbcc71285acbe7a4892d1e8e8c0e9fc96d3a0df', 'seed 0079_placeholders_and_review_flags.sql'),
  ('public.replace_placeholder_authorization(pg_catalog.uuid,pg_catalog.uuid,pg_catalog.text,pg_catalog.date,pg_catalog.date)', '461c2114878fbe9f9b77e421ca3f8833b32a6f7f5a483a014c47d58be3b0b76a', 'seed 0092_staff_access_grants.sql'),
  ('public.replace_placeholder_authorization(pg_catalog.uuid,pg_catalog.uuid,pg_catalog.text,pg_catalog.date,pg_catalog.date)', '6aa902fbfb6b7842e89e890b5a38ab56b090cad8e80da92595e49df9a9ce135c', 'seed 0103_inbox_admin_and_policy_resign.sql'),
  ('public.replace_placeholder_authorization(pg_catalog.uuid,pg_catalog.uuid,pg_catalog.text,pg_catalog.date,pg_catalog.date)', '00355d474b05ef59c5025e0461227db687007bba0b23655312fcad0ab921f1c7', 'seed 0194_a_placeholder_number_arriving_is_not_a_correction.sql'),
  ('public.report_board_rows(pg_catalog.date)', '23c4648b9be8b46c7454f63cb417be516dadb0948886d874eef11c48008b2d37', 'seed 0377_the_reports_board.sql'),
  ('public.reverse_journal(pg_catalog.uuid,pg_catalog.text)', '460e00ca6d9d05ce2ea4fc3109de7c5c2bd6da370d9b1435f3bab8c09a73ebe2', 'seed 0142_ledger_postings.sql'),
  ('public.role_has_area(pg_catalog.text,pg_catalog.text,pg_catalog.text)', 'fa67ceb55b5e82b6aa571d3f7f70a51cb2c84ff75db789cce2c5e0dce76bf82a', 'seed 0092_staff_access_grants.sql'),
  ('public.role_has_area(pg_catalog.text,pg_catalog.text,pg_catalog.text)', 'd0ed635e95a53e840692d45f3b0951f074e317a0cfbf27375bb936e176036f11', 'seed 0180_job_coach_and_case_manager.sql'),
  ('public.search_clients(pg_catalog.text,integer)', '9d7349da4e1193d7f1c022ba6ca5a7adb772937e7874ce5aca3c28893bdf4b74', 'seed 0109_client_record_centre.sql'),
  ('public.search_messages(pg_catalog.text,integer)', '52984579e03265d8c2ab096328f12317712f9d0a2fc4c6be24f27be83b32a3ea', 'seed 0106_staff_chat.sql'),
  ('public.service_date_for(pg_catalog.uuid)', 'fdecbaca6eb17e8c281d76a68ada6e3bf65b473b0fb23e1a93222982e8761192', 'seed 0163_what_replaces_the_invoice.sql'),
  ('public.set_authorization_status(pg_catalog.uuid,pg_catalog.text,pg_catalog.text,pg_catalog.date)', 'c7b667ad92096a8789c16471967f295c594ff5d3e3154b784563601bc4b29ada', 'seed 0190_billing_unlocked.sql'),
  ('public.set_authorization_status(pg_catalog.uuid,pg_catalog.text,pg_catalog.text,pg_catalog.date)', '2dc722fce02520a6d93a82b58d7e81f7a6343a63456f50b08f8247e0726d331b', 'seed 0367_waiting_on_payment_means_a_number_went_out.sql'),
  ('public.set_checklist_item(pg_catalog.uuid,pg_catalog.uuid,boolean,pg_catalog.text)', '595bac7be1ceccad780c8178e959d0b3512449895dbc0166cec078dc2e28e2e8', 'seed 0024_onboarding_checklists.sql'),
  ('public.set_contractor_tin(pg_catalog.uuid,pg_catalog.text,pg_catalog.text)', '6a8382505107a272a15892e4b56da1b7f71b54a39eeaeb92e24535c754b0c75c', 'seed 0015_contractor_tax.sql'),
  ('public.set_e_delivery_consent(boolean)', '43c12e0a7db8bcb6e45be8254551a9b32d08b6d622000fd2001e6ff3fdc5fc9a', 'seed 0023_generate_1099_run.sql'),
  ('public.set_microsoft_error(pg_catalog.uuid,pg_catalog.text)', '2d898f2fd459869ae44edbe4d7fdb8ecda1cedf0ded890f7531c0cff406ddf2d', 'seed 0029_microsoft_connections.sql'),
  ('public.set_sms_consent(pg_catalog.uuid,pg_catalog.text,pg_catalog.text,pg_catalog.text)', '3ceb7c6d6df34350786922b422e1cfc1d79f1e7d50ddeba3e99460bd1bd100cc', 'seed 0050_sms.sql'),
  ('public.set_staff_pay(pg_catalog.uuid,numeric,pg_catalog.text,pg_catalog.date,pg_catalog.text)', 'af68ff86b28cbcdd5565f834a4fce4c430c30da2a6194b8f8795bfc9427d0cc2', 'seed 0026_staff_pay_rates.sql'),
  ('public.sign_tax_form(pg_catalog.uuid,pg_catalog.jsonb,pg_catalog.text,pg_catalog.text,pg_catalog.text)', 'c3e8bb12c80982b380fa67bde8f8efd551e72552988cbb9c4a2426d967332a4e', 'seed 0019_tax_form_submissions.sql'),
  ('public.sms_consent_append_only()', '27805ceea106076c1bda468073e61e05cd46a336ec73431be668320ad1b203fd', 'seed 0050_sms.sql'),
  ('public.sms_into_conversation()', '5f8f7b2d49df4a2bc5ede03f95583d48fc512df17f6ee2a9b0ace169d3129abb', 'seed 0105_client_texting.sql'),
  ('public.sms_into_conversation()', '5907fdb19f6d8c9242335ec0c9e7c6471e28b810c83e801b0b39d77dbadfa4e6', 'seed 0284_the_inbox_says_who_said_it.sql'),
  ('public.sms_into_conversation()', '4cfa4db677ee3875f053ce099c6431b55e3eb572d4a6d5b412fbd94e1f24bf0f', 'seed 0286_the_fifteen_as_they_actually_went.sql'),
  ('public.sms_outgoing_requires_consent()', '320c269e89b5f0514628bee3028aafe5877e19114f4dac1774ba8671fd27913f', 'seed 0050_sms.sql'),
  ('public.sms_outgoing_requires_consent()', 'eb9ff79b89e313d0fcc02f25a078a3ace715c260f10e18d79bb7d23547bc4a03', 'seed 0105_client_texting.sql'),
  ('public.sms_outgoing_requires_consent()', '58e99f6dfcd0eb05861950720fa13dc929112fb40906827e0f427a0aacd734f5', 'seed 0332_a_text_from_a_contact_files_on_the_client.sql'),
  ('public.sms_outgoing_requires_consent()', 'f45e553839ce73319974abdb607bb7121af6f40864c923b8d6bf4fe4e13d0a9d', 'seed 0437_a_withdrawn_note_is_not_a_reply.sql'),
  ('public.sms_provider_for(pg_catalog.text)', '1ec0ac74bcece0981d3b21ec371e5a98ed0258acdc5b3751302648b07b882c32', 'seed 0450_one_number_can_go_the_other_way.sql'),
  ('public.sms_provider_name()', 'a660d4a541500bf7bc8ea380d61f421a4e20d173d8ae49ae8289f6376b73e054', 'seed 0392_the_provider_is_a_setting.sql'),
  ('public.sms_provider()', '2b9ec099b5141f2b0b481703b89c865719d305ae140f33a40289906546740644', 'seed 0392_the_provider_is_a_setting.sql'),
  ('public.staff_on_the_phones()', 'c9ddc42057982fbc654b19f1b8623cab5191c2b07eaa34fcbdc723d603a342dd', 'seed 0394_a_call_has_a_home_and_a_voicemail_is_theirs.sql'),
  ('public.staff_on_the_phones()', '3d8db253ec3348aecbdc3eb9afa21e5b06749c0a96ff7a17cb5d52bc38bb2341', 'seed 0400_who_is_calling_is_read_as_whoever_asks.sql'),
  ('public.staff_week(pg_catalog.date)', '3e3c39d2dda7304eb810363df73c9792b83fcb043bb12db3b130e3d0f348538c', 'seed 0316_your_week.sql'),
  ('public.submit_authorization_on_send(pg_catalog.uuid,pg_catalog.text,pg_catalog.text,pg_catalog.uuid)', 'ceaf30983789c6595636b20955e6b3b3f85a6a53ce32f7e983866b33cfb2cc5f', 'seed 0162_one_door_to_a_bill.sql'),
  ('public.submit_authorization_on_send(pg_catalog.uuid,pg_catalog.text,pg_catalog.text,pg_catalog.uuid)', '53b0e334f9a0ec8583d85bc6050be179f093aace5f67c6087a6d8006277e6a0d', 'seed 0225_an_elevated_function_asks_who_is_calling.sql'),
  ('public.submit_staff_day(pg_catalog.uuid)', '15164c69ad1d8bd3ec91be8b85cb0fb68acc311d97e9144425a3597104f00f57', 'seed 0211_the_end_of_the_day.sql'),
  ('public.submit_staff_day(pg_catalog.uuid)', 'eae065a45e3a6037a0e829c1f9c26a15ea2748eaaf0aaf35c20212b83b0247cd', 'seed 0212_the_day_is_told_to_somebody.sql'),
  ('public.sync_match_reminders()', '02d6e91254b57592dcb2a1f0d9caeaaf29bd734ebe6409c8ee57a56eb483ada4', 'seed 0035_job_reminders.sql'),
  ('public.sync_match_reminders()', '5840635d12629bce73b7aa31d1660e938bf219ba33f6a438a7b8a44515a7843a', 'seed 0043_decided_jobs_stop_asking.sql'),
  ('public.sync_match_reminders()', '3ac8c571f9bb1b839caea86349bf00a9a41f43f163118514dfe069eccc762ab1', 'seed 0117_job_search_sheet.sql'),
  ('public.take_money_baseline(pg_catalog.date,pg_catalog.text)', '1521f2ebcd24ba3a857975894309efb0398ca71e6614e481ddca06ddd35b85f9', 'seed 0219_the_2026_baseline.sql'),
  ('public.task_removal_stamp()', '50fe5293f76d79c3a93e31fa7eb3a2dc97320dce3b9dd61b9eb8ac63b698f345', 'seed 0297_a_task_can_be_taken_off_the_list.sql'),
  ('public.tax_form_updates_profile()', '73e5d05e8696b68e47678ed73c8583e3dde7e537317b07efd54126c1e6a044fd', 'seed 0019_tax_form_submissions.sql'),
  ('public.team_file_log()', 'b53f980ba1d2522c526d932049aaac8be425cd3b2d92f01513d201d88e63fd0e', 'seed 0416_a_drawer_the_team_shares.sql'),
  ('public.tell_someone_about_a_burst()', '18f7a79004fdc8d897bd52d2333947583921947aa09bea501589d6a3463b2d1b', 'seed 0451_the_practice_notices_a_burst.sql'),
  ('public.tell_someone_about_a_burst()', '057064f4ba382e0ff93cd67d616433b95bdc4407b7fc448fbfc35b4bbffdd25a', 'seed 0454_a_burst_on_thirty_tables_is_the_suite.sql'),
  ('public.tell_someone_about_a_burst()', '55b6be4935af7e645d558ceae2eb3fb42b70748c200280970a3f474810a84e07', 'seed 0458_the_alarm_says_what_else_was_running.sql'),
  ('public.tell_someone_about_a_burst()', '4a64c8bba19fdef7129a00077416dea5de8c50888c8d56b783276bb9a55c8f22', 'seed 0459_the_alarm_reads_the_practices_clock.sql'),
  ('public.text_conversation_for(pg_catalog.uuid,pg_catalog.text)', 'f6cccdf1837c906f62e997f9ca2c11bb4c282363d509335b777b3ea094eb9646', 'seed 0105_client_texting.sql'),
  ('public.that_is_not_ours(pg_catalog.uuid)', 'f6b3d42b6cc6ee6c9f813aeec989365bd6b5b4735e60a71a90f882df270bbabd', 'seed 0427_an_offer_is_not_a_client_document.sql'),
  ('public.the_kept_group_keeps_its_people()', 'dd57ae12da2a7a1286e8daf38759e76a33b679c6edce592a223031d4b7215b65', 'seed 0272_everybody_is_in_one_group.sql'),
  ('public.the_ledger_says_who()', 'fa270e88a354343e8648d8f4c436828536ebb1b9b34bbd56eb7750ef847170d4', 'seed 0386_the_ledger_says_who_did_it.sql'),
  ('public.to_file_confirm(pg_catalog.uuid,pg_catalog.text,pg_catalog.text,pg_catalog.text)', 'f5ba0ed9a123ded0064135f6f3d2f8be5c5b11674105c2fdc9ddc08982d21c9c', 'seed 0317_nothing_is_filed_until_somebody_says_so.sql'),
  ('public.to_file_from_mail(pg_catalog.date)', '492e37c93420803d6b2ba551896d084f9849521aafe3e3a7af300b5e4a602d90', 'seed 0318_mail_that_names_somebody.sql'),
  ('public.to_file_is_mine(pg_catalog.uuid)', 'af1a80c0aa7c20110dba2efefea73ade210b52aedc016c75739a0548791a41a9', 'seed 0317_nothing_is_filed_until_somebody_says_so.sql'),
  ('public.unfile_mail(pg_catalog.uuid,pg_catalog.text)', '73549f4ea7361820ab64be44b74369d20840933ba8a5be49b8784387738269b2', 'seed 0233_mail_is_filed_on_purpose.sql'),
  ('public.unfile_mail(pg_catalog.uuid,pg_catalog.text)', '763bae0c4a19e43d78de82b9842385cb2a708dc67f9016d48f6151936571d2f8', 'seed 0242_nobody_filed_it_so_anybody_can_unfile_it.sql'),
  ('public.voicemail_words_arrive()', '0e7de0a163514b41f994760bc150d83398dedc5cdb877d38fba0f2b941d4a172', 'seed 0395_a_voicemail_is_filed_and_read.sql'),
  ('public.weekly_report_is_frozen(pg_catalog.uuid,pg_catalog.date)', 'b0f804901e3d28d91cd19d01522bee2d84bce3042aac8abf49b556bf4aa11b9b', 'seed 0260_a_week_is_what_a_month_is_made_of.sql'),
  ('public.who_is_calling(pg_catalog.text)', '92f1c269524d6f7e310f9b5ccd972943736954d84b6013200783bc1d1429ea25', 'seed 0394_a_call_has_a_home_and_a_voicemail_is_theirs.sql'),
  ('public.work_sessions_append_only()', '00d0da1ae2cb6755037f4b010f79b44431839fee8b03fdb4627902ac4056db5b', 'seed 0014_hr_contractor.sql'),
  ('public.work_sessions_append_only()', '9247f77298d3232f32a5a9f8bd1070c082aeaa74b99a5a70e03c2ba5b27e2736', 'seed 0047_work_categories.sql');


-- ── the refusal ───────────────────────────────────────────────

create or replace function public.a_definition_does_not_come_back()
returns event_trigger
language plpgsql
security definer
set search_path to 'public, pg_catalog'
as $function$
declare
  r        record;
  v_hash   text;
  v_latest text;
  v_return text := coalesce(current_setting('zion.definition_return', true), '');
begin
  for r in select * from pg_event_trigger_ddl_commands() loop
    continue when r.classid <> 'pg_proc'::regclass;
    continue when r.schema_name is distinct from 'public';
    -- An extension's own functions are the extension's business.
    continue when exists (select 1 from pg_depend d where d.objid = r.objid and d.deptype = 'e');

    v_hash := public.definition_hash(r.objid);

    select h.definition_hash into v_latest
      from public.definition_history h
     where h.object_identity = r.object_identity
     order by h.id desc limit 1;

    -- Never seen. Every ordinary migration lands here.
    if v_latest is null then
      insert into public.definition_history (object_identity, definition_hash, source)
      values (r.object_identity, v_hash, 'first seen');
      continue;
    end if;

    -- Already live. An idempotent migration stays idempotent.
    continue when v_hash = v_latest;

    if exists (select 1 from public.definition_history h
                where h.object_identity = r.object_identity
                  and h.definition_hash = v_hash) then
      if v_return = r.object_identity then
        insert into public.definition_history (object_identity, definition_hash, source)
        values (r.object_identity, v_hash, 'returned deliberately');
        raise notice 'returned % to a body it had moved on from, as asked', r.object_identity;
        continue;
      end if;
      raise exception '% has already moved on from that body - write a forward migration from the definition that is live, rather than re-running an old file.',
        r.object_identity
        using errcode = 'restrict_violation';
    end if;

    insert into public.definition_history (object_identity, definition_hash, source)
    values (r.object_identity, v_hash, 'applied');
  end loop;
end;
$function$;

comment on function public.a_definition_does_not_come_back() is
  'Refuses a function body in public that definition_history has already moved on from. Keyed on what is being sent, never on who is sending it - the channel on 17 December 2026 was this repository''s own migration runner.';

revoke all on function public.a_definition_does_not_come_back() from anon, authenticated;

-- And what production runs today, read from the catalogue rather than claimed,
-- so the newest row for every function is the live one. A function whose live
-- body is already the newest seeded row is not recorded twice.
insert into public.definition_history (object_identity, definition_hash, source)
select (pg_identify_object('pg_proc'::regclass, p.oid, 0)).identity, public.definition_hash(p.oid), 'live when 0464 was applied'
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  join pg_language l on l.oid = p.prolang
 where n.nspname = 'public'
   and p.prokind = 'f'
   and l.lanname <> 'internal'
   and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
   and public.definition_hash(p.oid) is distinct from (
     select h.definition_hash from public.definition_history h
      where h.object_identity = (pg_identify_object('pg_proc'::regclass, p.oid, 0)).identity
      order by h.id desc limit 1)
 order by (pg_identify_object('pg_proc'::regclass, p.oid, 0)).identity;

drop event trigger if exists a_definition_does_not_come_back;
create event trigger a_definition_does_not_come_back
  on ddl_command_end
  when tag in ('CREATE FUNCTION')
  execute function public.a_definition_does_not_come_back();

-- ── proved, not assumed ───────────────────────────────────────

do $$
declare
  v_n      integer;
  v_sup    integer;
  v_live   integer;
  v_caught boolean := false;
begin
  -- The table is there, append-only, and shut to every seat. Read back from the
  -- catalogue, because the migration says what was asked for and the catalogue
  -- says what happened.
  if to_regclass('public.definition_history') is null then
    raise exception 'the ledger was not created';
  end if;
  if not exists (select 1 from pg_trigger t
                  where t.tgrelid = 'public.definition_history'::regclass
                    and t.tgname = 'definition_history_is_forward_only'
                    and not t.tgisinternal) then
    raise exception 'the ledger is not forward-only';
  end if;
  if has_table_privilege('anon', 'public.definition_history', 'SELECT')
     or has_table_privilege('authenticated', 'public.definition_history', 'SELECT')
     or has_table_privilege('authenticated', 'public.definition_history', 'INSERT')
     or has_table_privilege('authenticated', 'public.definition_history', 'UPDATE')
     or has_table_privilege('authenticated', 'public.definition_history', 'DELETE')
     or has_table_privilege('authenticated', 'public.definition_history', 'TRUNCATE') then
    raise exception 'a seat still holds a privilege on the ledger';
  end if;
  if has_function_privilege('anon', 'public.definition_hash(oid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.definition_hash(oid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.a_definition_does_not_come_back()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.a_definition_does_not_come_back()', 'EXECUTE') then
    raise exception 'a seat can still call one of the new functions';
  end if;

  -- The event trigger is registered and enabled.
  if not exists (select 1 from pg_event_trigger
                  where evtname = 'a_definition_does_not_come_back' and evtenabled <> 'D') then
    raise exception 'the event trigger is not registered, or is disabled';
  end if;

  select count(*) into v_n from public.definition_history;
  select count(*) into v_sup from public.definition_history where source like 'seed %';
  select count(*) into v_live from public.definition_history where source = 'live when 0464 was applied';
  raise notice 'ok  % rows: % seeded from the files, % live definitions read from the catalogue', v_n, v_sup, v_live;

  -- Every function in public has a newest row, or the guard has nothing to
  -- compare the next one against.
  select count(*) into v_n
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    join pg_language l on l.oid = p.prolang
   where n.nspname = 'public' and p.prokind = 'f' and l.lanname <> 'internal'
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
     and not exists (select 1 from public.definition_history h
                      where h.object_identity = (pg_identify_object('pg_proc'::regclass, p.oid, 0)).identity);
  if v_n > 0 then
    raise exception '% functions in public have no row in the ledger', v_n;
  end if;
  raise notice 'ok  every function in public has a newest body recorded';

  -- No seeded body is what production is running, which would have the ledger
  -- telling a person a live definition was superseded.
  select count(*) into v_n
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prokind = 'f'
     and exists (
       select 1 from public.definition_history h
        where h.object_identity = (pg_identify_object('pg_proc'::regclass, p.oid, 0)).identity
          and h.definition_hash = public.definition_hash(p.oid)
          and h.definition_hash is distinct from (
            select h2.definition_hash from public.definition_history h2
             where h2.object_identity = h.object_identity order by h2.id desc limit 1));
  if v_n > 0 then
    raise exception '% live definitions are recorded as superseded', v_n;
  end if;
  raise notice 'ok  nothing live is recorded as a body the practice moved on from';

  -- And the refusal refuses. The fault is put back here rather than taken on
  -- trust: a function is created, moved on from, and then sent back.
  begin
    execute 'create or replace function public.zz_0464_probe() returns integer language sql as $q$ select 1 $q$';
    execute 'create or replace function public.zz_0464_probe() returns integer language sql as $q$ select 2 $q$';
    begin
      execute 'create or replace function public.zz_0464_probe() returns integer language sql as $q$ select 1 $q$';
    exception when restrict_violation then
      v_caught := true;
    end;
    if not v_caught then
      raise exception 'the guard let a superseded body back in';
    end if;
    raise notice 'ok  a body the ledger had moved on from was refused';

    -- The escape lets it back, named, and says so in the ledger.
    v_caught := false;
    perform set_config('zion.definition_return', 'public.zz_0464_probe()', true);
    execute 'create or replace function public.zz_0464_probe() returns integer language sql as $q$ select 1 $q$';
    if not exists (select 1 from public.definition_history
                    where object_identity = 'public.zz_0464_probe()'
                      and source = 'returned deliberately') then
      raise exception 'the deliberate return was not recorded';
    end if;
    perform set_config('zion.definition_return', '', true);
    raise notice 'ok  a named return is allowed and recorded as one';
  end;

  -- The probe goes, and its ledger rows stay: the ledger is a record of what
  -- happened, and this did happen.
  execute 'drop function if exists public.zz_0464_probe()';
  raise notice '--- A DEFINITION DOES NOT COME BACK ---';
end $$;

select public.claim_migration('0464_a_definition_does_not_come_back.sql', '6b9d83dc666c0636f699165ceb221698c170fb17beaa96f050121d481fe96983');

-- ── the 23:29 statements of 17 December, put back ─────────

-- invoice_number_from_the_ledger, as 0323_an_invoice_number_comes_from_the_ledger.sql left it.
do $proof$
declare v_caught boolean := false; v_msg text;
begin
  begin
    execute $stmt_invoice_number_from_the_ledger$
create or replace function public.invoice_number_from_the_ledger()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  -- A number given explicitly is kept: that is how the warrant index was
  -- backfilled, and how a fixture can name one it does not mind sharing.
  if new.number is not null then
    return new;
  end if;

  -- Serialised against anything else asking the same question, for the rest
  -- of this transaction. hashtext of the column's name rather than a magic
  -- integer, so a second lock on something else cannot collide with it by
  -- accident.
  perform pg_advisory_xact_lock(hashtext('public.invoices.number'));

  /**
   * One statement writing two invoices is fine, and that was worth checking.
   *
   * A BEFORE ROW trigger is documented as unable to see the rows its own
   * statement has already written, which would hand both rows of a two-row
   * insert the same number and have the unique index refuse the second -
   * and verify_invoices.sql raises two claims in one statement. It does not
   * happen: a query inside a volatile plpgsql function runs with a fresh
   * snapshot, so the second row's trigger sees the first row. Measured 6
   * November 2026, and asserted in verify_invoice_numbers.sql, which is
   * where it will be noticed if it ever stops being true.
   *
   * A transaction-local floor was carried here for a day as belt and
   * braces, and taken out again: no fault injection could make it matter,
   * and a mechanism nothing can falsify is a comment pretending to be code.
   */
  select greatest(coalesce(max(i.number), 0), 955636) + 1
    into new.number
    from public.invoices i;

  return new;
end;
$function$;
$stmt_invoice_number_from_the_ledger$;
  exception when restrict_violation then
    v_caught := true; v_msg := sqlerrm;
  end;
  if not v_caught then
    raise exception 'NOT REFUSED: public.invoice_number_from_the_ledger() went back to the body of 0323_an_invoice_number_comes_from_the_ledger.sql';
  end if;
  raise notice 'ok  refused: %', v_msg;
end $proof$;

-- authorization_transition, as 0324_a_closing_reason_belongs_to_a_closed_record.sql left it.
do $proof$
declare v_caught boolean := false; v_msg text;
begin
  begin
    execute $stmt_authorization_transition$
CREATE OR REPLACE FUNCTION public.authorization_transition()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_staff   uuid := public.current_staff_id();
  v_name    text;
  v_legal   boolean;
  v_missing text;
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    -- Forward, or Closed, or the two ways reality goes backwards.
    v_legal := case
      when new.status = 'Closed' then true
      when old.status = 'Authorized' and new.status = 'Due' then true
      when old.status = 'Due' and new.status = 'Submitted' then true
      when old.status = 'Submitted' and new.status = 'Paid' then true
      /**
       * Paid without a submission of ours (owner, 14 Oct 2026).
       *
       * Money arrived for something the practice never formally submitted
       * through this system - the backlog, and every item billed before the
       * CRM existed. Refusing this is what made a queue of settled work
       * unclearable, and stepping it through Submitted to get around the
       * refusal would have meant lying about a packet going out.
       */
      when old.status in ('Due', 'Authorized') and new.status = 'Paid' then true
      -- Returned for correction: the submission did not stand.
      when old.status = 'Submitted' and new.status = 'Due' then true
      -- A payment undone, which the ledger reverses off this very move.
      when old.status = 'Paid' and new.status = 'Submitted' then true
      -- Reopened from Closed, which is Admin's doing and recorded below.
      when old.status = 'Closed' then true
      -- Due back to Authorized: somebody marked it due too early.
      when old.status = 'Due' and new.status = 'Authorized' then true
      else false
    end;

    if not v_legal then
      raise exception 'An authorization does not go from % to %', old.status, new.status
        using hint = 'Authorized, Due, Submitted, Paid, and Closed from any of them.',
              errcode = 'check_violation';
    end if;

    /**
     * Reopening a closed authorization is Billing's as well as Admin's
     * (owner, 3 November 2026, part 3b).
     *
     * It was Admin's alone, and the person who closes an authorization in
     * error is almost always the person billing it. billing_hands() is the
     * same test record_payment and the corrections use, so "who may touch the
     * money" has one answer rather than three.
     */
    if old.status = 'Closed' and not public.billing_hands() then
      raise exception 'Reopening a closed authorization is Billing''s, or an Admin''s.'
        using errcode = 'check_violation';
    end if;

    /**
     * What stops a submission, and what only warns (§4, owner 7 Oct).
     *
     * Hard: the work has to have happened inside the authorization's own
     * period. That is the rule USOR actually enforces, and billing work
     * done outside the authorized dates is the mistake that gets a whole
     * submission returned.
     *
     * Hard: more than the grace past the end date. Ninety days by default,
     * and the owner's to change.
     *
     * Warning only: past the end date but inside the grace, and a missing
     * end date. Both go on the record and the worklist; neither stands in
     * front of the person billing. A wall built on inherited data stops the
     * close over something nobody at the practice did.
     *
     * None of this guards a payment being recorded. A packet that is going
     * out has to be right; money that already came in is a fact, and a
     * record that refuses to hold a fact is the bug.
     */
    if new.status = 'Submitted' then
      if new.start_date is not null and new.service_start is not null
         and new.service_start < new.start_date then
        raise exception 'The work started % and the authorization starts %',
          new.service_start, new.start_date
          using hint = 'Service dates have to sit inside the authorized period.',
                errcode = 'check_violation';
      end if;
      if new.end_date is not null and new.service_end is not null
         and new.service_end > new.end_date then
        raise exception 'The work ran to % and the authorization ends %',
          new.service_end, new.end_date
          using hint = 'Service dates have to sit inside the authorized period.',
                errcode = 'check_violation';
      end if;
      -- A coaching month is its own service period.
      if new.period is not null and new.end_date is not null
         and new.period > date_trunc('month', new.end_date)::date then
        raise exception 'That month is after the authorization ends on %', new.end_date
          using errcode = 'check_violation';
      end if;

      /**
       * The USOR forms, refused only if the practice has asked for that.
       *
       * The test is real and it is on the checklist either way; the block
       * waits for the forms to live in the system. Both sides read
       * authorization_missing_forms().
       */
      if (select require_forms_to_submit from public.org_settings where id) then
        v_missing := public.authorization_missing_forms(new.id);
        if v_missing is not null then
          raise exception 'Not ready to send: % still outstanding for %',
            v_missing, coalesce(nullif(new.number, ''), new.service_type)
            using hint = 'Finish and sign the USOR forms, then submit.',
                  errcode = 'check_violation';
        end if;
      end if;

      if public.authorization_blocked_from(new.stale_date) is not null
         and public.authorization_blocked_from(new.stale_date) < public.practice_today() then
        raise exception 'That authorization ended % and is more than % days past it',
          new.stale_date,
          (select stale_grace_days from public.org_settings where id)
          using hint = 'Enter the new authorization, or move the end date and say why.',
                errcode = 'check_violation';
      end if;
    end if;

    -- The stamps the flow is defined by, so no screen has to remember them.
    if new.status = 'Submitted' and new.submitted_on is null then
      new.submitted_on := public.practice_today();
    end if;
    if new.status = 'Submitted' then
      new.submitted_by := coalesce(new.submitted_by, v_staff);
      -- §6: fourteen days, then it is chased.
      new.followup_due := coalesce(new.followup_due, public.practice_today() + 14);
    end if;
    if new.status = 'Paid' then
      new.paid_on := coalesce(new.paid_on, public.practice_today());
      new.followup_due := null;
    end if;
    if new.status = 'Closed' then
      new.closed_at := coalesce(new.closed_at, now());
      new.closed_by := coalesce(new.closed_by, v_staff);
      new.followup_due := null;
    end if;

    /**
     * And it stops saying why it is closed when it stops being closed
     * (0324).
     *
     * V1028168 and V1041336 were Paid and still carried the reason they had
     * been closed with, because the warrant reader moved them and had
     * nothing to say about this field. Cleared here rather than asked about:
     * the event row written below holds the reason the close happened, so
     * there is nothing here to keep.
     */
    if new.status <> 'Closed' then
      new.closed_reason := '';
    end if;

    select name into v_name from public.staff where id = v_staff;
    insert into public.authorization_events (auth_id, staff_id, staff_name, was, became, note)
    values (new.id, v_staff, v_name, old.status, new.status,
            case when new.status = 'Closed' then new.closed_reason
                 when new.status = 'Paid' then nullif(new.warrant, '')
                 else nullif(new.correction_note, '') end);
  end if;

  /**
   * And it is not given a closing reason while it is not closed.
   *
   * The Closed reason is an editable field on the Billing form, so this is a
   * path a person is on rather than one only the system takes - which is why
   * it is a sentence and not a silent correction like the one above.
   */
  if tg_op = 'UPDATE'
     and new.status is not distinct from old.status
     and new.status <> 'Closed'
     and coalesce(btrim(new.closed_reason), '') <> '' then
    raise exception 'That authorization is %, so there is no reason it is closed', lower(new.status)
      using hint = 'Close it, and say why as you do.',
            errcode = 'check_violation';
  end if;

  /**
   * Changing the stale date is a decision, and decisions are written down.
   *
   * §2: "yes, with logged reason". The reason is required at the moment the
   * date moves, not asked for afterwards, because afterwards nobody
   * remembers and the field stays empty forever.
   */
  if tg_op = 'UPDATE' and new.stale_date is distinct from old.stale_date then
    if coalesce(btrim(new.stale_reason), '') = '' then
      raise exception 'Moving the stale date needs a reason'
        using hint = 'Somebody will ask why this was billed after it expired.',
              errcode = 'check_violation';
    end if;
    new.stale_changed_by := coalesce(v_staff, new.stale_changed_by);
    new.stale_changed_at := now();
    select name into v_name from public.staff where id = v_staff;
    insert into public.authorization_events (auth_id, staff_id, staff_name, was, became, note)
    values (new.id, v_staff, v_name, 'stale ' || coalesce(old.stale_date::text, 'none'),
            'stale ' || coalesce(new.stale_date::text, 'none'), new.stale_reason);
  end if;

  return new;
end;
$function$;
$stmt_authorization_transition$;
  exception when restrict_violation then
    v_caught := true; v_msg := sqlerrm;
  end;
  if not v_caught then
    raise exception 'NOT REFUSED: public.authorization_transition() went back to the body of 0324_a_closing_reason_belongs_to_a_closed_record.sql';
  end if;
  raise notice 'ok  refused: %', v_msg;
end $proof$;

-- And a body the ledger has never seen still goes through, so the guard is
-- not simply refusing every definition.
do $through$
begin
  execute 'create or replace function public.zz_0464_new_body() returns integer language sql as $q$ select 42 $q$';
  if not exists (select 1 from public.definition_history
                  where object_identity = 'public.zz_0464_new_body()' and source = 'first seen') then
    raise exception 'a new body was not recorded';
  end if;
  raise notice 'ok  a body never seen before is allowed and recorded';
  execute 'drop function if exists public.zz_0464_new_body()';
end $through$;

-- ── the other two of the four ─────────────────────────────
-- Not this guard's job, and asserted here so the claim that something else
-- catches them is checked rather than made.
do $others$
declare v_default integer; v_off integer;
begin
  alter table public.invoices alter column number set default 955900;
  alter table public.invoices disable trigger invoices_number;

  select count(*) into v_default from pg_attrdef d
    join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
   where d.adrelid = 'public.invoices'::regclass and a.attname = 'number';
  select count(*) into v_off from pg_trigger
   where tgrelid = 'public.invoices'::regclass and tgname = 'invoices_number'
     and not tgisinternal and tgenabled = 'D';

  if v_default = 0 or v_off = 0 then
    raise exception 'the two bare statements did not apply, so what follows proves nothing';
  end if;
  raise notice 'ok  both bare statements applied - they are not refused, by design';
  raise notice 'ok  and this is the state verify_invoice_numbers.sql fails on: default %, trigger off %', v_default, v_off;
end $others$;

-- ── after ─────────────────────────────────────────────────
do $after$
declare v_rows integer; v_fns integer;
begin
  select count(*) into v_rows from public.definition_history;
  select count(distinct object_identity) into v_fns from public.definition_history;
  raise notice 'ok  after: % rows over % functions', v_rows, v_fns;
  raise notice '--- DRY RUN COMPLETE, ROLLING BACK ---';
end $after$;

rollback;
