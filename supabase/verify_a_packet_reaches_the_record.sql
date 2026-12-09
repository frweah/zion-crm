-- Zion Vocational Rehab CRM — a packet sent by hand reaches the record (0429)
--
-- There is one door that marks an authorization submitted and it is the one
-- that sends the packet: `submit_authorization_on_send` moves Authorized → Due
-- → Submitted, raises the invoice and starts the fourteen-day chase. A packet
-- put together in Word and emailed from Outlook calls nothing, and the only
-- trace it leaves is the copy filed in the client's folder.
--
-- So the copy raises a question with two answers, and this asks every rule
-- that question from the direction that would break it:
--
--   a 148 on a client with one open authorization proposes that authorization;
--   a second open authorization stops it proposing either, because a guess
--     between two authorizations bills the wrong one;
--   paper that is neither an invoice nor a 148 is not on the list at all, and
--     nor is paper on a client with nothing open — tried both ways round,
--     because a list that showed everything would pass the first assertion;
--   "it went out" goes through the send door: Submitted, with an invoice
--     carrying a number, which is what the status gate has required since
--     0367;
--   "not a submission" takes the row off the list and moves no money;
--   either answer, asked twice, is refused;
--   a seat without billing hands is refused, and the refusal is checked by
--     the code it raises rather than by having raised — signed in as nobody
--     every one of these refuses for lack of a seat, which would prove the
--     seat rule twice and the rule under test not at all;
--   an authorization belonging to another client is refused;
--   and the list reads as the person reading it and is not writable.
--
-- Everything is rolled back. The invoice number comes from the ledger rather
-- than from a sequence (0323), so a run spends none.

begin;

do $$
declare
  v_bil      uuid;
  v_bil_uid  uuid := gen_random_uuid();
  v_other    uuid;
  v_other_uid uuid := gen_random_uuid();
  v_client   uuid;
  v_second   uuid;
  v_auth     uuid;
  v_extra    uuid;
  v_theirs   uuid;
  v_148      uuid;
  v_report   uuid;
  v_nothing  uuid;
  v_n        integer;
  v_text     text;
  v_status   text;
  v_said     text;
  v_choices  integer;
  v_sent     date;
  v_proposed uuid;
  failures   text[] := '{}';
begin
  -- ── seats ──────────────────────────────────────────────────
  insert into public.staff (name, email, role, active)
  values ('ZZ Packet Billing', 'zz-packet-billing@example.test', 'Billing', true)
  returning id into v_bil;
  insert into public.staff (name, email, role, active)
  values ('ZZ Packet Searcher', 'zz-packet-search@example.test', 'Job Search', true)
  returning id into v_other;
  insert into auth.users (id, instance_id, aud, role, email,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (v_bil_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'zz-packet-billing@example.test', '{}', '{}', now(), now()),
         (v_other_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'zz-packet-search@example.test', '{}', '{}', now(), now());
  update public.staff set user_id = v_bil_uid where id = v_bil;
  update public.staff set user_id = v_other_uid where id = v_other;

  insert into public.clients (name, stage, status)
  values ('ZZ Packet Client', 'Assessment', 'Active') returning id into v_client;
  insert into public.clients (name, stage, status)
  values ('ZZ Packet Other', 'Assessment', 'Active') returning id into v_second;

  -- WSA Tier 2 rather than Job Coaching: Job Coaching is the one monthly
  -- service and its month is a case of its own, below.
  --
  -- Flat Fee at 585, because that is what the service is: all 32 of the
  -- practice's WSA Tier 2 authorizations are flat fee at that rate and not one
  -- is hourly. The first version of this fixture said Hourly with 20 hours and
  -- none logged, which is the one case `submit_authorization_on_send` is
  -- deliberately tolerant of - nothing to bill yet raises no invoice - so the
  -- packet went out, the authorization moved, and the assertion below that an
  -- invoice carries a number failed against code that was doing the right
  -- thing. A fixture billing a service in a way the practice never bills it
  -- tests the tolerance, not the rule.
  insert into public.authorizations
    (client_id, number, service_type, rate_type, rate, status, start_date, end_date)
  values (v_client, 'V9000101', 'WSA Tier 2', 'Flat Fee', 585, 'Authorized',
          public.practice_today() - 60, public.practice_today() + 60)
  returning id into v_auth;

  insert into public.authorizations
    (client_id, number, service_type, rate_type, rate, status, start_date, end_date)
  values (v_second, 'V9000102', 'Job Development', 'Flat Fee', 560, 'Authorized',
          public.practice_today() - 60, public.practice_today() + 60)
  returning id into v_theirs;

  -- ── 1. the paper that raises the question ──────────────────
  insert into public.attachments
    (client_id, filename, category, restricted, storage_path, mime_type, size_bytes,
     document_date, uploaded_by, uploaded_by_name)
  values (v_client, 'zq form 148 signed.pdf', 'Signed USOR form', false,
          'clients/zq/zq-148.pdf', 'application/pdf', 1000,
          public.practice_today() - 2, v_bil, 'ZZ Packet Billing')
  returning id into v_148;

  insert into public.attachments
    (client_id, filename, category, restricted, storage_path, mime_type, size_bytes,
     document_date, uploaded_by, uploaded_by_name)
  values (v_client, 'zq monthly report.pdf', 'Signed USOR form', false,
          'clients/zq/zq-report.pdf', 'application/pdf', 1000,
          public.practice_today() - 2, v_bil, 'ZZ Packet Billing')
  returning id into v_report;

  insert into public.attachments
    (client_id, filename, category, restricted, storage_path, mime_type, size_bytes,
     document_date, uploaded_by, uploaded_by_name)
  values (v_second, 'zq 148 for them.pdf', 'Signed USOR form', false,
          'clients/zq/zq-148-them.pdf', 'application/pdf', 1000,
          public.practice_today() - 2, v_bil, 'ZZ Packet Billing')
  returning id into v_nothing;

  select choices, auth_id into v_choices, v_proposed
    from public.packets_to_confirm where document_id = v_148;
  if v_choices is distinct from 1 then
    failures := failures || format('a 148 on a client with one open authorization offers %s choices', coalesce(v_choices, -1))::text;
  elsif v_proposed is distinct from v_auth then
    failures := failures || 'the one authorization it could be is not the one proposed'::text;
  end if;

  if exists (select 1 from public.packets_to_confirm where document_id = v_report) then
    failures := failures || 'a monthly report is read as a packet that may have gone out'::text;
  end if;

  -- ── 2. two open authorizations propose neither ─────────────
  insert into public.authorizations
    (client_id, number, service_type, rate_type, rate, status, start_date, end_date)
  values (v_client, 'V9000103', 'Job Development', 'Flat Fee', 560, 'Due',
          public.practice_today() - 60, public.practice_today() + 60)
  returning id into v_extra;

  select choices, auth_id into v_choices, v_proposed
    from public.packets_to_confirm where document_id = v_148;
  if v_choices is distinct from 2 then
    failures := failures || format('a client with two open authorizations offers %s choices', coalesce(v_choices, -1))::text;
  elsif v_proposed is not null then
    failures := failures || 'an authorization is proposed where there are two it could be'::text;
  end if;

  -- And with the second one submitted it is unambiguous again, which is the
  -- same rule read the other way: the count is of what is still open.
  update public.authorizations set status = 'Closed', closed_reason = 'ZQ' where id = v_extra;
  select choices, auth_id into v_choices, v_proposed
    from public.packets_to_confirm where document_id = v_148;
  if v_choices is distinct from 1 or v_proposed is distinct from v_auth then
    failures := failures || 'closing the second authorization does not make the first the one it could be'::text;
  end if;

  -- ── 3. a client with nothing open is not asked about ───────
  update public.authorizations set status = 'Closed', closed_reason = 'ZQ' where id = v_theirs;
  if exists (select 1 from public.packets_to_confirm where document_id = v_nothing) then
    failures := failures || 'a 148 on a client with no open authorization is still asked about'::text;
  end if;

  -- ── 4. a seat without billing hands is refused ─────────────
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_other_uid, 'role', 'authenticated')::text, true);

  begin
    perform public.that_packet_went_out(v_148, v_auth, '');
    failures := failures || 'anybody can mark a packet as sent'::text;
  exception when others then
    if sqlstate <> '42501' then
      failures := failures || format('a seat without billing hands is refused as %s, not for want of the hands', sqlstate)::text;
    end if;
  end;

  begin
    perform public.that_was_not_a_submission(v_148);
    failures := failures || 'anybody can say a packet was not a submission'::text;
  exception when others then
    if sqlstate <> '42501' then
      failures := failures || format('saying it was not a submission is refused as %s, not for want of billing hands', sqlstate)::text;
    end if;
  end;

  -- ── 5. and the billing seat may ────────────────────────────
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_bil_uid, 'role', 'authenticated')::text, true);

  -- Another client's authorization first, because a door that accepts it is
  -- a bill on the wrong person's file.
  begin
    perform public.that_packet_went_out(v_148, v_theirs, '');
    failures := failures || 'a packet can be marked sent against another client''s authorization'::text;
  exception when others then
    if sqlstate <> '23514' then
      failures := failures || format('another client''s authorization is refused as %s, not as a bad answer', sqlstate)::text;
    end if;
  end;

  select public.that_packet_went_out(v_148, v_auth, '') into v_text;
  if coalesce(v_text, '') = '' then
    failures := failures || 'marking a packet as sent says nothing back'::text;
  end if;

  select status into v_status from public.authorizations where id = v_auth;
  if v_status is distinct from 'Submitted' then
    failures := failures || format('the authorization is %s after its packet was marked sent', coalesce(v_status, 'gone'))::text;
  end if;

  select count(*) into v_n from public.invoices
   where auth_id = v_auth and number is not null;
  if v_n < 1 then
    failures := failures || 'the packet went out and no invoice carries a number, which is what the status gate requires'::text;
  end if;

  /**
   * The date is the paper's, not the click's.
   *
   * The fixture's 148 is dated two days ago and this runs today, so a door
   * that stamps the moment of the click records today and fails here. That
   * is the whole of what step 3 was missing: `submitted_on` is the column
   * the billing board calls the day the packet went to USOR, and before
   * 0433 nothing filled it, so an authorization reached Submitted carrying
   * no date at all.
   */
  select submitted_on into v_sent from public.authorizations where id = v_auth;
  if v_sent is null then
    failures := failures || 'the authorization is Submitted and records no day the packet went out'::text;
  elsif v_sent is distinct from public.practice_today() - 2 then
    failures := failures || format(
      'the day the packet went out is recorded as %s, and the paper is dated %s',
      v_sent, public.practice_today() - 2)::text;
  end if;

  select packet_said into v_said from public.attachments where id = v_148;
  if v_said is distinct from 'Submitted' then
    failures := failures || 'the answer is not recorded on the paper that raised the question'::text;
  end if;

  if exists (select 1 from public.packets_to_confirm where document_id = v_148) then
    failures := failures || 'an answered packet is still on the list'::text;
  end if;

  -- ── 6. and it is asked once ────────────────────────────────
  begin
    perform public.that_packet_went_out(v_148, v_auth, '');
    failures := failures || 'a packet can be marked sent twice'::text;
  exception when others then
    if sqlstate <> '23514' then
      failures := failures || format('marking it sent twice is refused as %s, not as a bad answer', sqlstate)::text;
    end if;
  end;

  -- ── 7. not a submission ────────────────────────────────────

  -- Seeding is the owner's work, not the seat's: `authenticated` holds no
  -- INSERT on authorizations, so a fixture built while still wearing the
  -- billing seat fails on the grant and proves nothing about the rule.
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  insert into public.authorizations
    (client_id, number, service_type, rate_type, rate, status, start_date, end_date)
  values (v_client, 'V9000104', 'Job Development', 'Flat Fee', 560, 'Authorized',
          public.practice_today() - 60, public.practice_today() + 60)
  returning id into v_extra;

  insert into public.attachments
    (client_id, filename, category, restricted, storage_path, mime_type, size_bytes,
     document_date, uploaded_by, uploaded_by_name)
  values (v_client, 'zq billable hours again.pdf', 'Signed USOR form', false,
          'clients/zq/zq-148-again.pdf', 'application/pdf', 1000,
          public.practice_today() - 1, v_bil, 'ZZ Packet Billing')
  returning id into v_148;

  -- Back to the billing seat this section asks as. `packets_to_confirm` reads
  -- as the person reading it, so asking it as the owner would answer past the
  -- rule rather than through it.
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_bil_uid, 'role', 'authenticated')::text, true);

  if not exists (select 1 from public.packets_to_confirm where document_id = v_148) then
    failures := failures || 'a second piece of billable-hours paper raises no question'::text;
  end if;

  select public.that_was_not_a_submission(v_148) into v_text;
  select packet_said into v_said from public.attachments where id = v_148;
  if v_said is distinct from 'Not a submission' then
    failures := failures || 'saying it was not a submission is not recorded'::text;
  end if;
  if exists (select 1 from public.packets_to_confirm where document_id = v_148) then
    failures := failures || 'paper said not to be a submission is still asked about'::text;
  end if;
  select status into v_status from public.authorizations where id = v_extra;
  if v_status is distinct from 'Authorized' then
    failures := failures || format('saying it was not a submission moved the authorization to %s', v_status)::text;
  end if;

  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);

  -- ── 8. the list reads as the person reading it ─────────────
  select count(*) into v_n from pg_class
   where oid = 'public.packets_to_confirm'::regclass
     and (reloptions @> array['security_invoker=true']
       or reloptions @> array['security_invoker=on']);
  if v_n <> 1 then
    failures := failures || 'packets_to_confirm does not read as the person reading it'::text;
  end if;

  select count(*) into v_n from information_schema.role_table_grants
   where table_schema = 'public' and table_name = 'packets_to_confirm'
     and grantee = 'authenticated' and privilege_type <> 'SELECT';
  if v_n <> 0 then
    failures := failures || 'packets_to_confirm is writable'::text;
  end if;
  select count(*) into v_n from information_schema.role_table_grants
   where table_schema = 'public' and table_name = 'packets_to_confirm'
     and grantee = 'authenticated' and privilege_type = 'SELECT';
  if v_n <> 1 then
    failures := failures || 'packets_to_confirm cannot be read at all'::text;
  end if;

  if array_length(failures, 1) > 0 then
    raise exception E'\n  FAILED  %', array_to_string(failures, E'\n  FAILED  ');
  end if;
  raise notice 'ok  a packet sent by hand reaches the record';
end $$;

rollback;
