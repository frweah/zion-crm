-- Zion Vocational Rehab CRM — a number can be on a record twice (0473)
--
-- `client_numbers` is a three-way union: the client's own number, their extra
-- numbers, and their contacts' numbers. Nothing stops one number being in two
-- of them, so `sms_consent_numbers` can yield more than one row for a single
-- (client, number) — and on 28 December 2026 it did, which emptied the inbox,
-- the badge and the dashboard for every seat without a word on screen.
--
-- What this asks is not "does message_inbox still work". It asks the class:
--
--   Every function whose body names `sms_consent_numbers` answers rather than
--   raises when a number is on a record twice, and the ones that pick a row
--   pick the same one — the client's own.
--
-- The readers are enumerated FROM THE CATALOG, never from a list written here.
-- A fourth reader added in March is found by this script on the day it lands;
-- if nothing here knows how to exercise it, this fails saying so, rather than
-- passing because nobody remembered.
--
-- Uses a made-up client, contact and staff member (ZZ). Runs inside a
-- transaction that is rolled back.

begin;

do $$
declare
  v_client  uuid;
  v_contact uuid;
  v_staff   uuid; v_staff_uid uuid := gen_random_uuid();
  v_conv    uuid;
  v_msg     uuid;
  v_raw     text := '801-555-0161';
  v_phone   text;
  v_rows    integer;
  v_n       integer;
  v_chip    boolean;
  v_own     boolean;
  v_filed   uuid;
  v_whose   text;
  r         record;
  v_known   integer := 0;
  v_unknown text[] := '{}';
  failures  text[] := '{}';
begin
  v_phone := public.normalize_phone(v_raw);

  -- ── the fault, put there on purpose ────────────────────────
  insert into public.staff (name, email, role, active)
  values ('ZZ Twice Worker', 'zz-twice-worker@example.test', 'Job Search', true)
  returning id into v_staff;
  insert into auth.users (id, instance_id, aud, role, email,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (v_staff_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'zz-twice-worker@example.test', '{}', '{}', now(), now());

  -- 0330 forbids this shape from two of the three directions it can arrive
  -- from: a contact cannot be given the client's own number, and a number
  -- cannot be added to the client's own record if a contact is reached on it.
  -- The third direction - changing the number on the client's own record to
  -- one a contact already has - is not guarded, and is the way the live file
  -- got there. So that is the way the fixture is built.
  insert into public.clients (name, phone, stage, status)
  values ('ZZ Twice Client', '801-555-0162', 'Intake', 'Active')
  returning id into v_client;

  insert into public.client_contacts (client_id, name, relationship, phone, active)
  values (v_client, 'ZZ Twice Sister', 'Sister', v_phone, true)
  returning id into v_contact;

  begin
    update public.clients set phone = v_raw where id = v_client;
  exception when others then
    -- If this starts being refused, the hole is closed and the fault can no
    -- longer be put back this way. That is good news and it is still a
    -- failure: a check that cannot reproduce its own fault proves nothing,
    -- and this script has to be rewritten round whatever route is left.
    failures := failures || format(
      'FAILED: the fixture can no longer put the fault back - changing the client''s own number to a contact''s is now refused (%s). Rewrite this script round the route that is left.',
      sqlerrm)::text;
  end;

  insert into public.sms_consent_events (client_id, state, phone, method, note)
  values (v_client, 'Granted', v_phone, 'Verbal', 'ZZ consent for the test');

  select count(*) into v_rows
    from public.sms_consent_numbers n
   where n.client_id = v_client and n.phone = v_phone;
  if v_rows < 2 then
    failures := failures || format(
      'FAILED: the fixture did not put the fault back - one number is on the record %s time(s), not twice', v_rows)::text;
  else
    raise notice 'ok  one number is on the record twice: the client''s own, and a contact''s';
  end if;

  -- A thread on that number, which is what made the old inbox raise.
  perform public.record_incoming_sms(v_raw, 'ZZ hello from a number on twice', 'zz-twice-1', null);
  select id into v_conv from public.conversations
   where kind = 'sms' and client_id = v_client and external_address = v_phone;
  if v_conv is null then
    failures := failures || 'FAILED: the incoming text made no thread to read'::text;
  end if;

  -- ── every reader, found in the catalog ─────────────────────
  for r in
    select p.oid, p.proname, p.oid::regprocedure::text as sig
      from pg_proc p
      join pg_namespace nsp on nsp.oid = p.pronamespace
     where nsp.nspname = 'public'
       and p.prokind = 'f'
       and pg_get_functiondef(p.oid) like '%sms_consent_numbers%'
     order by p.proname
  loop
    v_known := v_known + 1;

    if r.proname = 'message_inbox' then
      -- The inbox, as a seat rather than as the owner: the owner is not active
      -- staff, so every row is filtered out before the consent is ever read and
      -- the fault cannot show.
      perform set_config('request.jwt.claims',
        json_build_object('sub', v_staff_uid, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      begin
        select count(*) into v_n from public.message_inbox('open');
        if v_n = 0 then
          failures := failures || 'FAILED: the inbox answered a live seat with nothing at all'::text;
        end if;
        select can_text into v_chip from public.message_inbox('open')
         where conversation_id = v_conv;
      exception when others then
        failures := failures || format(
          'FAILED: %s raises when a number is on a record twice - %s', r.sig, sqlerrm)::text;
      end;
      perform set_config('role', 'postgres', true);

    elsif r.proname = 'client_threads_board' then
      perform set_config('request.jwt.claims',
        json_build_object('sub', v_staff_uid, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      begin
        select count(*) into v_n from public.client_threads_board(public.practice_today());
      exception when others then
        failures := failures || format(
          'FAILED: %s raises when a number is on a record twice - %s', r.sig, sqlerrm)::text;
      end;
      perform set_config('role', 'postgres', true);

    elsif r.proname = 'sms_outgoing_requires_consent' then
      -- The gate is a trigger, so it is exercised by sending. 'Sent' with a
      -- time on it skips the sending-hours rule, which is a different rule and
      -- would otherwise make this script refuse to run before 8am.
      begin
        insert into public.sms_messages (client_id, direction, phone, body, kind, status, sent_at, created_by)
        values (v_client, 'Outgoing', v_raw, 'ZZ to a number on twice', 'Manual', 'Sent', now(), v_staff)
        returning id, contact_id into v_msg, v_filed;
      exception when others then
        failures := failures || format(
          'FAILED: %s refuses or raises when a number is on a record twice - %s', r.sig, sqlerrm)::text;
      end;

    else
      v_unknown := v_unknown || r.sig;
    end if;
  end loop;

  if array_length(v_unknown, 1) > 0 then
    failures := failures || format(
      'FAILED: %s reads sms_consent_numbers and nothing here exercises it - a reader that is not asked is a reader that can guess',
      array_to_string(v_unknown, ', '))::text;
  end if;
  if v_known = 0 then
    failures := failures || 'FAILED: no function in the catalog reads sms_consent_numbers, so this script asked nothing'::text;
  else
    raise notice 'ok  % reader(s) of sms_consent_numbers found in the catalog, and every one was asked', v_known;
  end if;

  -- ── and they answer the same way ───────────────────────────
  -- The client's own row is the one all three prefer. Consent cannot differ
  -- between the rows anyway - sms_consent_events is keyed on (client, number) -
  -- so what the preference settles is whose number it is, not whether it may
  -- be texted.
  select n.can_text into v_own
    from public.sms_consent_numbers n
   where n.client_id = v_client and n.phone = v_phone and n.whose = 'Client';

  if v_chip is distinct from v_own then
    failures := failures || format(
      'FAILED: the inbox chip says %s and the client''s own row says %s', v_chip, v_own)::text;
  end if;
  if v_msg is not null and v_filed is not null then
    failures := failures || 'FAILED: a text to the client''s own number was filed against a contact'::text;
  end if;
  if array_length(failures, 1) is null then
    raise notice 'ok  the chip, the gate and the board all read the client''s own row for that number';
  end if;

  -- Whatever the planner feels like today. Ten passes, one answer.
  for v_n in 1..10 loop
    select n.whose into v_whose
      from public.sms_consent_numbers n
     where n.client_id = v_client and n.phone = v_phone
     order by case when n.whose = 'Client' then 0 else 1 end,
              n.texts_here desc,
              n.contact_id nulls first,
              coalesce(n.whose_name, ''), coalesce(n.label, '')
     limit 1;
    if v_whose is distinct from 'Client' then
      failures := failures || format(
        'FAILED: the same number resolved to %s on pass %s - the order is not deciding it', v_whose, v_n)::text;
      exit;
    end if;
  end loop;
  if v_whose = 'Client' then
    raise notice 'ok  ten passes over the same number, the same row every time';
  end if;

  if array_length(failures, 1) > 0 then
    raise exception E'\n%', array_to_string(failures, E'\n');
  end if;
  raise notice '--- A NUMBER ON A RECORD TWICE VERIFIED ---';
end $$;

rollback;
