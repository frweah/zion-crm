-- Zion Vocational Rehab CRM — a claim can be paid twice (0447)
--
-- What has to hold, each tried from the direction that would break it:
--
--   A second payment on one authorization is recorded, because USOR settles
--   one authorization in more than one remittance.
--
--   The figure and the rows agree afterwards. `paid_amount` is the sum of
--   the payment rows, not the last one recorded, and the deferred check
--   `authorizations_paid_amount` passes at commit rather than refusing the
--   whole transaction.
--
--   Opening that gate opened nothing else. A Closed authorization is still
--   refused, a seat that is not Billing is still refused, and a warrant
--   number from a Billing seat is still refused - that is Admin's, and has
--   been since 14 November.
--
-- Everything is rolled back.

begin;

do $$
declare
  v_bill_staff uuid;
  v_bill_uid   uuid := gen_random_uuid();
  v_out_staff  uuid;
  v_out_uid    uuid := gen_random_uuid();
  v_client     uuid;
  v_auth       uuid;
  v_closed     uuid;
  v_pay        uuid;
  v_said       numeric;
  v_total      numeric;
  v_rows       integer;
  v_status     text;
  v_msg        text;
  failures     text[] := '{}';
begin
  -- ── the seats, and a client nobody is ──────────────────────
  insert into public.staff (name, email, role, active)
  values ('ZZ Twice Clerk', 'zz-twice-clerk@example.test', 'Billing', true)
  returning id into v_bill_staff;
  insert into public.staff (name, email, role, active)
  values ('ZZ Twice Outsider', 'zz-twice-outsider@example.test', 'Job Search', true)
  returning id into v_out_staff;
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (v_bill_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'zz-twice-clerk@example.test', '{}', '{}', now(), now()),
         (v_out_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'zz-twice-outsider@example.test', '{}', '{}', now(), now());
  update public.staff set user_id = v_bill_uid where id = v_bill_staff;
  update public.staff set user_id = v_out_uid  where id = v_out_staff;

  insert into public.clients (name, stage, status)
  values ('ZZ Twice Client', 'Job Placement', 'Active') returning id into v_client;

  -- Left at Authorized on purpose: record_payment takes Authorized and
  -- writes the submission date itself, so the status machine is not asked
  -- for a move it does not allow (Authorized straight to Submitted).
  insert into public.authorizations (
    client_id, number, service_type, rate_type, rate, total_hours,
    start_date, end_date, received_on
  ) values (
    v_client, 'ZZ-A-TWICE', 'WSA Tier 1', 'Hourly', 50, 10,
    date '2026-09-01', date '2026-12-31', date '2026-10-01'
  ) returning id into v_auth;

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_bill_uid, 'role', 'authenticated')::text, true);

  -- ── §1: the first payment, which has always worked ─────────
  v_pay := public.record_payment(v_auth, date '2026-10-10', 200);
  select status, coalesce(paid_amount, 0) into v_status, v_said
    from public.authorizations where id = v_auth;
  if v_status <> 'Paid' then
    failures := failures || format(
      'FAILED: one payment left the authorization %s rather than paid', lower(v_status));
  elsif v_said <> 200 then
    failures := failures || format(
      'FAILED: one payment of 200 left the amount paid saying %s', to_char(v_said, 'FM9999999.00'));
  else
    raise notice 'ok  a first payment is recorded and the authorization is paid';
  end if;

  -- ── §2: the second, which is the repeat claim ──────────────
  begin
    v_pay := public.record_payment(v_auth, date '2026-11-10', 150);
  exception when others then
    get stacked diagnostics v_msg = message_text;
    failures := failures || format('FAILED: the second payment was refused - %s', v_msg);
  end;

  select coalesce(sum(amount), 0), count(*) into v_total, v_rows
    from public.payments where auth_id = v_auth;
  select coalesce(paid_amount, 0) into v_said
    from public.authorizations where id = v_auth;

  if v_rows <> 2 then
    failures := failures || format(
      'FAILED: after two payments the authorization holds %s payment row(s)', v_rows);
  elsif v_total <> 350 then
    failures := failures || format(
      'FAILED: two payments of 200 and 150 come to %s', to_char(v_total, 'FM9999999.00'));
  elsif v_said is distinct from v_total then
    failures := failures || format(
      'FAILED: the amount paid says %s and its payments come to %s',
      to_char(v_said, 'FM9999999.00'), to_char(v_total, 'FM9999999.00'));
  else
    raise notice 'ok  a second payment is recorded and the figure is the sum of the rows';
  end if;

  -- ── §3: and the commit itself is not refused ───────────────
  --
  -- `authorizations_paid_amount` is deferred, so it speaks at commit and not
  -- at the update. Asking for it now is the whole point: the fault this
  -- script was written for passed every assertion above and then refused the
  -- transaction on the way out.
  begin
    set constraints all immediate;
    raise notice 'ok  the deferred check on the total passes at commit';
  exception when others then
    get stacked diagnostics v_msg = message_text;
    failures := failures || format('FAILED: the commit was refused - %s', v_msg);
  end;
  set constraints all deferred;

  -- ── §4: a Closed authorization is still refused ────────────
  --
  -- Out of the seat to build the fixture: `authenticated` holds no INSERT on
  -- authorizations, which is the point of the seat, so the row is made as
  -- postgres and the seat is put back on before the call being tested.
  perform set_config('role', 'postgres', true);
  insert into public.authorizations (
    client_id, number, service_type, rate_type, rate, total_hours,
    start_date, end_date, received_on
  ) values (
    v_client, 'ZZ-A-TWICE-SHUT', 'WSA Tier 1', 'Hourly', 50, 10,
    date '2026-09-01', date '2026-12-31', date '2026-10-01'
  ) returning id into v_closed;
  perform set_config('zion.correction_reason', 'Closed by the verify fixture.', true);
  update public.authorizations set status = 'Closed', closed_reason = 'Verify fixture.'
   where id = v_closed;
  perform set_config('zion.correction_reason', '', true);
  perform set_config('role', 'authenticated', true);

  begin
    v_pay := public.record_payment(v_closed, date '2026-10-10', 100);
    failures := failures || format(
      'FAILED: a payment was recorded against a closed authorization');
  exception when others then
    get stacked diagnostics v_msg = message_text;
    if v_msg not like '%closed%' then
      failures := failures || format(
        'FAILED: a closed authorization was refused, but not for being closed - %s', v_msg);
    else
      raise notice 'ok  a closed authorization is still refused';
    end if;
  end;

  -- ── §5: a warrant number is still Admin's ──────────────────
  begin
    v_pay := public.record_payment(v_auth, date '2026-11-20', 10, 'ZZ-W-1');
    failures := failures || format(
      'FAILED: a Billing seat put a warrant number on a payment');
  exception when others then
    get stacked diagnostics v_msg = message_text;
    if v_msg not like '%Warrants%' then
      failures := failures || format(
        'FAILED: the warrant was refused, but not as Admin''s - %s', v_msg);
    else
      raise notice 'ok  a warrant number from a Billing seat is still refused';
    end if;
  end;

  -- ── §6: and a seat that is not Billing records nothing ─────
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_out_uid, 'role', 'authenticated')::text, true);
  begin
    v_pay := public.record_payment(v_auth, date '2026-11-21', 10);
    failures := failures || format(
      'FAILED: a seat that is not Billing recorded a payment');
  exception when others then
    get stacked diagnostics v_msg = message_text;
    if v_msg not like '%Billing%' then
      failures := failures || format(
        'FAILED: the outsider was refused, but not as a Billing matter - %s', v_msg);
    else
      raise notice 'ok  a seat that is not Billing is still refused';
    end if;
  end;

  if array_length(failures, 1) > 0 then
    raise exception E'\n%', array_to_string(failures, E'\n');
  end if;
  raise notice '--- A CLAIM CAN BE PAID TWICE VERIFIED ---';
end $$;

rollback;
