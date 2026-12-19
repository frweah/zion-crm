-- Zion Vocational Rehab CRM — a payment's warrant is Admin's to see (0457)
--
-- The ruling of 14 November made a warrant number and a voucher Admin's. The
-- column grant that enforced it had one role to give to - `authenticated`,
-- which every signed-in seat shares - so it shut Admin out as well, and for a
-- month the practice's own Admin could correct a warrant number it could not
-- read. 0457 restored the sight through a SECURITY DEFINER reader gated on
-- `warrant_hands()`, which is `current_staff_role() = 'Admin'` and nothing
-- else.
--
-- Three things have to stay true together, and any one of them alone reads as
-- fine while the rule is broken:
--
--   1. An Admin seat gets the warrant and the voucher from the reader.
--   2. A Billing seat gets no rows from it.
--   3. The columns themselves stay shut to `authenticated`, so the reader is
--      the gate rather than a second door standing beside an open one.
--
-- The seat is switched with `set local role`, not with `request.jwt.claims`
-- alone. The claims decide what `current_staff_role()` answers and nothing
-- else: a column grant is enforced against the database role, and the suite
-- connects as one that holds every column. The first draft of 0457's dry run
-- impersonated an Admin by claims alone, read `warrant_no` successfully, and
-- reported there was nothing to restore.
--
-- Nothing here prints a warrant number or a voucher. A script that reports a
-- leaked warrant number by quoting it is the leak, and the fixture's own
-- values are synthetic besides.

begin;

create temp table zz_warrant_seats (k text primary key, v uuid);

do $$
declare
  v_seat uuid;
begin
  for v_seat in
    select s.id from public.staff s
     where s.active and not coalesce(s.is_system, false) and s.user_id is not null
     order by s.id
  loop
    perform set_config('request.jwt.claims',
      json_build_object('sub', (select user_id from public.staff where id = v_seat),
                        'role', 'authenticated')::text, true);
    exit when coalesce(public.warrant_hands(), false);
    v_seat := null;
  end loop;
  if v_seat is null then
    raise exception 'No active seat with a sign-in passes warrant_hands(), so this rule cannot be asked.';
  end if;
  insert into zz_warrant_seats values ('admin', v_seat);

  -- A seat that passes billing_hands() and fails warrant_hands(): asked of the
  -- functions themselves rather than picked by role, because a seat can hold
  -- the billing area at edit level without its role saying so.
  for v_seat in
    select s.id from public.staff s
     where s.active and not coalesce(s.is_system, false) and s.user_id is not null
     order by s.id
  loop
    perform set_config('request.jwt.claims',
      json_build_object('sub', (select user_id from public.staff where id = v_seat),
                        'role', 'authenticated')::text, true);
    exit when coalesce(public.billing_hands(), false)
          and not coalesce(public.warrant_hands(), false);
    v_seat := null;
  end loop;
  if v_seat is not null then
    insert into zz_warrant_seats values ('billing', v_seat);
  end if;
  perform set_config('request.jwt.claims', '', true);
end $$;

do $$
declare
  v_client uuid;
  v_auth   uuid;
  v_pay    uuid;
begin
  insert into public.clients (name, stage, status)
  values ('ZZ Warrant Sight', 'Job Placement', 'Active') returning id into v_client;
  insert into public.authorizations (client_id, number, service_type, rate_type, rate,
                                     total_hours, start_date, end_date, received_on, status)
  values (v_client, 'ZZ-A-SIGHT', 'WSA Tier 1', 'Hourly', 50, 10,
          date '2026-09-01', date '2026-12-31', date '2026-10-01', 'Authorized')
  returning id into v_auth;
  insert into public.payments (auth_id, amount, received_on, warrant_no, voucher, source, recorded_by)
  values (v_auth, 125, date '2026-10-10', 'ZQ-W-55501', 'ZQ-V-902', 'Warrant',
          (select v from zz_warrant_seats where k = 'admin'))
  returning id into v_pay;
  insert into zz_warrant_seats values ('client', v_client), ('auth', v_auth), ('pay', v_pay);
end $$;

do $$
declare
  failures text[] := '{}';
  v_pay uuid := (select v from zz_warrant_seats where k = 'pay');
  v_n   int;
  v_w   text;
  v_v   text;
  v_txt text;
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', (select user_id from public.staff
                               where id = (select v from zz_warrant_seats where k = 'admin')),
                      'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  select count(*) into v_n from public.payment_warrants_for_admin(array[v_pay]);
  if v_n <> 1 then
    failures := failures || format('an Admin seat got %s row(s) from the reader, expected 1', v_n);
  else
    select w.warrant_no, w.voucher into v_w, v_v
      from public.payment_warrants_for_admin(array[v_pay]) w;
    if v_w is null or v_v is null then
      failures := failures || 'an Admin seat got the row back with the warrant or the voucher empty'::text;
    end if;
  end if;

  begin
    execute 'select warrant_no from public.payments limit 1' into v_txt;
    failures := failures || 'an Admin seat can read payments.warrant_no directly, so the reader is not the gate'::text;
  exception when insufficient_privilege then
    null;
  end;

  if array_length(failures, 1) > 0 then
    raise exception '%', array_to_string(failures, E'\n');
  end if;
  raise notice 'ok  an Admin seat reads a payment warrant only through payment_warrants_for_admin';
end $$;

reset role;

do $$
declare
  failures  text[] := '{}';
  v_pay     uuid := (select v from zz_warrant_seats where k = 'pay');
  v_auth    uuid := (select v from zz_warrant_seats where k = 'auth');
  v_billing uuid := (select v from zz_warrant_seats where k = 'billing');
  v_n       int;
begin
  if v_billing is null then
    raise notice 'ok  no seat passes billing_hands() while failing warrant_hands(), so there is none to shut out';
    return;
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', (select user_id from public.staff where id = v_billing),
                      'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  select count(*) into v_n from public.payment_warrants_for_admin(array[v_pay]);
  if v_n <> 0 then
    failures := failures || format('a Billing seat got %s row(s) from the Admin reader', v_n);
  end if;

  -- The other half of the same rule: shutting the warrant must not have shut
  -- what Billing is meant to see.
  select count(*) into v_n from public.payments_for_billing(array[v_auth]);
  if v_n < 1 then
    failures := failures || 'a Billing seat cannot see the payment at all through payments_for_billing'::text;
  end if;

  if array_length(failures, 1) > 0 then
    raise exception '%', array_to_string(failures, E'\n');
  end if;
  raise notice 'ok  a Billing seat gets no warrant and still sees the payment';
end $$;

reset role;

do $$
begin
  if has_column_privilege('authenticated', 'public.payments', 'warrant_no', 'SELECT')
     or has_column_privilege('authenticated', 'public.payments', 'voucher', 'SELECT') then
    raise exception 'payments.warrant_no or payments.voucher is granted to authenticated.';
  end if;
  if has_function_privilege('anon', 'public.payment_warrants_for_admin(uuid[])', 'EXECUTE') then
    raise exception 'anon can execute payment_warrants_for_admin.';
  end if;
  raise notice 'ok  the columns stay shut to anon and authenticated, and anon cannot reach the reader';
end $$;

rollback;
