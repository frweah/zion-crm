-- An expired authorization can still be billed, and a payment can still be
-- recorded against it (0478).
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/verify_expired_authorizations_can_still_be_billed.sql
--
-- Two fixtures, matching the two failures billing staff met:
--
--   A coaching authorization whose period ended 2026-09-30. Sixteen billable
--   hours dated 2026-10-30 go in, open the October month, and a payment of
--   720 can be recorded on that month. The parent still refuses a payment,
--   because its months are what get paid.
--
--   A Life Skills authorization whose period ended 2026-09-30, paid 90 with
--   360 still left to bill. Status is not Paid. October hours go in. The
--   remaining 360 can be recorded.
--
-- Hour caps still refuse. Duplicate payments still refuse. Everything is
-- rolled back. Synthetic names only.

begin;

do $$
declare
  v_bil      uuid;
  v_bil_uid  uuid := gen_random_uuid();
  v_client   uuid;
  v_coach    uuid;
  v_life     uuid;
  v_oct      uuid;
  v_id       uuid;
  v_pay      uuid;
  v_status   text;
  v_outside  boolean;
  v_left     numeric;
  failures   text := '';
  said       text;
begin
  insert into public.staff (name, email, role, active)
  values ('ZZ Expired Billing', 'zz-expired-billing@example.test', 'Billing', true)
  returning id into v_bil;
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (v_bil_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'zz-expired-billing@example.test', '{}', '{}', now(), now());
  update public.staff set user_id = v_bil_uid where id = v_bil;

  insert into public.clients (name, status, stage)
  values ('ZZ Expired Auth Client', 'Active', 'Job Coaching')
  returning id into v_client;

  -- ── scenario 1: coaching V-fixture, October hours after 30 Sep ─
  insert into public.authorizations
    (client_id, number, service_type, rate_type, rate, total_hours,
     start_date, end_date, stale_date, status)
  values
    (v_client, 'ZQ-EXP-COACH', 'Job Coaching', 'Hourly', 45, 40,
     date '2026-08-07', date '2026-09-30', date '2026-09-30', 'Authorized')
  returning id into v_coach;

  begin
    insert into public.service_entries (auth_id, date, hours, primary_code)
    values (v_coach, date '2026-10-30', 16, '5')
    returning id into v_id;
  exception when others then
    failures := failures || E'\n  October coaching hours were refused: ' || sqlerrm;
  end;

  select e.outside_period, e.auth_id into v_outside, v_id
    from public.service_entries e
    join public.authorizations ch on ch.id = e.auth_id
   where ch.parent_id = v_coach and e.date = date '2026-10-30';
  if v_id is null then
    failures := failures || E'\n  October hours did not land on a month';
  elsif v_outside is not true then
    failures := failures || E'\n  October hours were logged and the row does not say they sat outside the period';
  end if;

  select id into v_oct from public.authorizations
   where parent_id = v_coach and period = date '2026-10-01';
  if v_oct is null then
    failures := failures || E'\n  logging October hours did not open the October month';
  end if;

  -- Hour cap still refuses.
  begin
    insert into public.service_entries (auth_id, date, hours, primary_code)
    values (v_coach, date '2026-10-29', 30, '5');
    failures := failures || E'\n  hours over the authorized total were allowed';
  exception when others then
    said := sqlerrm;
    if said not like '%exceeds the hours left%' then
      failures := failures || E'\n  the hour cap refused, but not in its own words: ' || said;
    end if;
  end;

  -- Submission of the October month is allowed, with the date recorded.
  if v_oct is not null then
    begin
      update public.authorizations
         set status = 'Due' where id = v_oct;
      update public.authorizations
         set status = 'Submitted', recipient = 'zz-office@example.test' where id = v_oct;
    exception when others then
      failures := failures || E'\n  the October month could not be submitted: ' || sqlerrm;
    end;
    if not public.authorization_can_submit(v_oct)
       and (select status from public.authorizations where id = v_oct) <> 'Submitted' then
      failures := failures || E'\n  the checklist still stops a month after the authorization ended';
    end if;
  end if;

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_bil_uid, 'role', 'authenticated')::text, true);

  -- Payment on the parent is still refused; the month is what gets paid.
  begin
    perform public.record_payment(v_coach, date '2026-12-15', 720, null, null);
    failures := failures || E'\n  a payment was recorded on the coaching parent';
  exception when others then
    said := sqlerrm;
    if said not like '%coaching authorization itself%' then
      failures := failures || E'\n  the parent refused, but not as the coaching authorization: ' || said;
    end if;
  end;

  if v_oct is not null then
    begin
      v_pay := public.record_payment(v_oct, date '2026-12-15', 720, null, null);
    exception when others then
      failures := failures || E'\n  720 could not be recorded on the October month: ' || sqlerrm;
    end;
    select status into v_status from public.authorizations where id = v_oct;
    if v_pay is null then
      failures := failures || E'\n  recording 720 on October wrote no payment';
    elsif v_status <> 'Paid' then
      failures := failures || format(E'\n  October was paid 720 and reads %s rather than Paid', v_status);
    end if;

    -- Duplicate payment still refuses.
    begin
      perform public.record_payment(v_oct, date '2026-12-15', 720, null, null);
      failures := failures || E'\n  the same 720 was recorded twice';
    exception when others then
      said := sqlerrm;
      if said not like '%already recorded%' then
        failures := failures || E'\n  the duplicate refused, but not as a duplicate: ' || said;
      end if;
    end;
  end if;

  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'postgres', true);

  -- ── scenario 2: Life Skills, 90 received, 360 left to bill ─
  insert into public.authorizations
    (client_id, number, service_type, rate_type, rate, total_hours,
     start_date, end_date, stale_date, status)
  values
    (v_client, 'ZQ-EXP-LIFE', 'Life Skills', 'Hourly', 45, 10,
     date '2026-08-01', date '2026-09-30', date '2026-09-30', 'Authorized')
  returning id into v_life;

  insert into public.service_entries (auth_id, date, hours)
  values (v_life, date '2026-09-15', 2);

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_bil_uid, 'role', 'authenticated')::text, true);

  begin
    perform public.record_payment(v_life, date '2026-10-01', 90, null, null);
  exception when others then
    failures := failures || E'\n  the first 90 could not be recorded: ' || sqlerrm;
  end;

  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'postgres', true);

  select status into v_status from public.authorizations where id = v_life;
  v_left := public.authorization_left_to_bill(v_life);
  if v_status = 'Paid' then
    failures := failures || E'\n  Life Skills reads Paid with money still left to bill';
  end if;
  if v_left < 359 then
    failures := failures || format(E'\n  left to bill is %s, not the 360 still authorized', v_left);
  end if;

  -- October dates of service, after the period ended.
  begin
    insert into public.service_entries (auth_id, date, hours)
    values (v_life, date '2026-10-05', 4);
    insert into public.service_entries (auth_id, date, hours)
    values (v_life, date '2026-10-12', 4);
  exception when others then
    failures := failures || E'\n  October Life Skills hours were refused: ' || sqlerrm;
  end;

  if (select count(*) from public.service_entries
       where auth_id = v_life and date in (date '2026-10-05', date '2026-10-12')
         and outside_period) <> 2 then
    failures := failures || E'\n  October Life Skills hours were not marked as outside the period';
  end if;

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_bil_uid, 'role', 'authenticated')::text, true);

  begin
    perform public.record_payment(v_life, date '2026-12-15', 360, null, null, 'B', null);
  exception when others then
    failures := failures || E'\n  the remaining 360 could not be recorded: ' || sqlerrm;
  end;

  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'postgres', true);

  select status into v_status from public.authorizations where id = v_life;
  if v_status <> 'Paid' then
    failures := failures || format(E'\n  Life Skills was paid in full and reads %s rather than Paid', v_status);
  end if;

  -- Attention no longer says the row cannot be submitted just because it ended.
  if exists (
    select 1 from public.authorization_attention_for(array[v_coach], date '2026-12-31') a
     where a.blocked or coalesce(a.attention, '') like 'Cannot be submitted%'
  ) then
    failures := failures || E'\n  an expired unpaid coaching authorization is still treated as blocked';
  end if;

  if failures <> '' then
    raise exception 'verify_expired_authorizations_can_still_be_billed: %', failures;
  end if;
  raise notice 'ok  October hours and payments go on an authorization whose end date has passed';
  raise notice 'ok  Paid is not the status while money is still left to bill';
  raise notice 'ok  hour caps and duplicate payments still refuse';
end $$;

rollback;
