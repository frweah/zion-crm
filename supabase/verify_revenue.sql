-- Zion Vocational Rehab CRM — what an authorization is worth
--
-- A revenue screen is believed on sight. The ways it can lie are all
-- arithmetic: counting a non-billable hour as money, counting a flat fee
-- before the service was completed, counting a voided invoice, or showing a
-- closed authorization as owing something nobody will ever collect.
--
-- Runs inside a transaction that is rolled back. Nothing here is left behind.

begin;

do $$
declare
  v_admin   uuid;
  v_client  uuid;
  v_month   uuid;
  v_hourly  uuid;
  v_flat    uuid;
  v_invoice uuid;
  v_admin_uid uuid;
  r         record;
  failures  text[] := '{}';
begin
  select id, user_id into v_admin, v_admin_uid
    from public.staff where role = 'Admin' and active and user_id is not null order by created_at limit 1;
  select id into v_client from public.clients order by created_at limit 1;

  -- ── hourly: earns by the hour, and only billable hours ─────
  insert into public.authorizations (client_id, number, service_type, total_hours, rate,
                                     rate_type, status, start_date, carried_used)
  values (v_client, 'ZZ-HOURLY', 'Job Coaching', 10, 45, 'Hourly', 'Authorized', public.practice_today(), 0)
  returning id into v_hourly;

  select * into r from public.authorization_economics where auth_id = v_hourly;
  if r.authorized <> 450 then
    failures := failures || format('FAILED: ten hours at $45 is authorized as %s', r.authorized);
  elsif r.earned <> 0 or r.committed <> 450 then
    failures := failures || format('FAILED: before any work, earned is %s and committed %s',
                                   r.earned, r.committed);
  else
    raise notice 'ok  ten hours at $45 is $450 authorized, none of it earned yet';
  end if;

  -- Coaching is monthly, so the hours land on the month they were worked and
  -- what they earn is the month's (§§5, 12.5). The authorization keeps what it
  -- authorized and stops counting the earned part as still to do (0172).
  insert into public.service_entries (auth_id, date, hours, staff_id, primary_code)
  values (v_hourly, public.practice_today(), 3, v_admin, 'JC');
  select id into v_month from public.authorizations
   where parent_id = v_hourly and period = date_trunc('month', public.practice_today())::date;

  select * into r from public.authorization_economics where auth_id = v_month;
  if r.earned <> 135 or r.unbilled <> 135 then
    failures := failures || format('FAILED: after 3 hours the month earned %s / unbilled %s',
                                   r.earned, r.unbilled);
  end if;
  select * into r from public.authorization_economics where auth_id = v_hourly;
  if r.committed <> 315 then
    failures := failures || format('FAILED: 3 of 10 hours worked leaves committed at %s, not 315', r.committed);
  else
    raise notice 'ok  three hours earns $135 on the month, and the authorization owes 315 of work';
  end if;

  insert into public.service_entries (auth_id, date, hours, staff_id, primary_code, non_billable)
  values (v_hourly, public.practice_today(), 2, v_admin, 'JC', true);

  select * into r from public.authorization_economics where auth_id = v_month;
  if r.earned <> 135 then
    failures := failures || format('FAILED: two non-billable hours moved earned to %s', r.earned);
  else
    raise notice 'ok  a non-billable hour is worth nothing, which is what non-billable means';
  end if;

  -- ── submitting is asking for the money (§1, §10) ──────────
  --
  -- The invoice is gone. Draft, Sent, Paid and Void on an invoice are now
  -- the authorization's own status, so the shapes this script used to try -
  -- a part-invoiced authorization, a voided invoice - no longer exist to be
  -- tried. What is left is the sequence that does exist.
  --
  -- The forms rule came across from the invoice, where it was
  -- check_invoice_forms, and 0160 put it behind a setting: it is always on the
  -- checklist and it refuses a submission only when an Admin has asked it to.
  -- It starts off, because the practice signs its forms on paper. Here it is
  -- turned on for the one assertion that is about it, and turned back off,
  -- because the rest of this script is about the money.
  update public.authorizations set status = 'Due' where id = v_hourly;
  update public.org_settings set require_forms_to_submit = true where id;
  begin
    update public.authorizations set status = 'Submitted', recipient = 'ZZ' where id = v_hourly;
    failures := failures || 'FAILED: an authorization was submitted with USOR forms outstanding'::text;
  exception when check_violation then
    raise notice 'ok  with the block on, the database refuses to submit while a required USOR form is unfinished';
  end;
  update public.org_settings set require_forms_to_submit = false where id;

  insert into public.forms (template_id, client_id, auth_id, status, data)
  select t.id, v_client, v_month, 'Completed', '{}'::jsonb
    from public.form_templates t
   where t.required_for_billing and 'Job Coaching' = any (t.services);

  -- The month is the bill (§5), so the month is what is submitted.
  --
  -- And submitting raises a claim, so there is one here. This fixture used to
  -- set the status word and expect 135 of invoiced to follow from it, which is
  -- the exact belief Property 1 exists to remove: a number the practice can
  -- read off a record was being produced by a word instead. The practice does
  -- not bill that way and neither does this now.
  --
  -- Written rather than raised, and numbered out of the way: `raise_invoice`
  -- takes the next number from a sequence and a rollback does not give one
  -- back (0333 spent 138 of them).
  update public.authorizations set status = 'Due' where id = v_month;
  insert into public.invoices (number, client_id, auth_id, amount, status, sent_to, source, submitted_by)
  values (9000101, v_client, v_month, 135, 'Submitted', 'zz-usor@example.test', 'Backfill', v_admin)
  returning id into v_invoice;
  update public.authorizations set status = 'Submitted', recipient = 'ZZ USOR' where id = v_month;
  select * into r from public.authorization_economics where auth_id = v_month;
  if r.invoiced <> 135 or r.outstanding <> 135 or r.unbilled <> 0 then
    failures := failures || format('FAILED: submitted reads invoiced %s / outstanding %s / unbilled %s',
                                   r.invoiced, r.outstanding, r.unbilled);
  else
    raise notice 'ok  submitting a month asks for the work done in it, and leaves nothing unbilled';
  end if;

  -- Through the one door the practice uses, so a payment record exists and
  -- `received` is the sum of what arrived rather than a column somebody kept
  -- in step by hand.
  -- Recording a payment is Billing's or an Admin's, so this asks as one. The
  -- seat goes back to the owner straight after: the rest of the script builds
  -- fixtures that a seat is not allowed to build.
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  perform public.record_payment(v_month, public.practice_today(), 135);
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', null, true);
  select * into r from public.authorization_economics where auth_id = v_month;
  if r.received <> 135 or r.outstanding <> 0 then
    failures := failures || format('FAILED: paid reads received %s / outstanding %s',
                                   r.received, r.outstanding);
  else
    raise notice 'ok  paid moves out of owed and into received';
  end if;


  -- ── you cannot work past what USOR authorized ──────────────
  -- The revenue screen warns when an authorization is nearly spent. This is
  -- why that warning is worth reading: the hours after it are simply refused.
  begin
    insert into public.service_entries (auth_id, date, hours, staff_id, primary_code)
    values (v_hourly, public.practice_today(), 9, v_admin, 'JC');
    failures := failures || 'FAILED: nine hours went onto an authorization with seven left'::text;
  exception when others then
    raise notice 'ok  hours beyond the authorization are refused, not quietly earned';
  end;

  -- ── an amendment downward does not become negative money ───
  -- A counselor can amend an authorization to fewer hours than have already
  -- been worked. That is a conversation to have, not a negative number.
  --
  -- And since 0190 it is a conversation the database wants on the record:
  -- cutting the authorized hours changes what the authorization comes to, so
  -- it asks why at the moment it happens. The fixture says why, the way the
  -- screen now makes a person say why.
  perform set_config('zion.correction_reason',
                     'ZZ counselor amended the authorization down to 2 hours', true);
  update public.authorizations set total_hours = 2 where id = v_hourly;
  perform set_config('zion.correction_reason', '', true);

  select * into r from public.authorization_economics where auth_id = v_hourly;
  if r.committed <> 0 or r.hours_left <> 0 then
    failures := failures || format('FAILED: an authorization amended below what was worked shows committed %s, hours left %s',
                                   r.committed, r.hours_left);
  else
    raise notice 'ok  amended below what was already worked, it shows nothing left rather than less than nothing';
  end if;

  -- Put back for what follows, which is also a correction and also says why.
  perform set_config('zion.correction_reason',
                     'ZZ the amendment was withdrawn; back to the 10 authorized', true);
  update public.authorizations set total_hours = 10 where id = v_hourly;
  perform set_config('zion.correction_reason', '', true);

  -- ── flat fee earns on completion, not on effort ────────────
  insert into public.authorizations (client_id, number, service_type, rate, rate_type,
                                     status, start_date)
  values (v_client, 'ZZ-FLAT', 'Job Placement', 1000, 'Flat Fee', 'Authorized', public.practice_today())
  returning id into v_flat;

  insert into public.service_entries (auth_id, date, hours, staff_id, primary_code)
  values (v_flat, public.practice_today(), 20, v_admin, 'JP');

  select * into r from public.authorization_economics where auth_id = v_flat;
  if r.earned <> 0 or r.authorized <> 1000 then
    failures := failures || format('FAILED: twenty hours on a flat fee earned %s of %s',
                                   r.earned, r.authorized);
  else
    raise notice 'ok  twenty hours on a flat fee earns nothing until the service is completed';
  end if;

  insert into public.completions (auth_id, start_date, completion)
  values (v_flat, public.practice_today(), public.practice_today());

  select * into r from public.authorization_economics where auth_id = v_flat;
  if r.earned <> 1000 or r.unbilled <> 1000 or r.committed <> 0 then
    failures := failures || format('FAILED: on completion, earned %s / unbilled %s / committed %s',
                                   r.earned, r.unbilled, r.committed);
  else
    raise notice 'ok  completing it earns the whole fee, and the whole fee is owed to us';
  end if;

  -- ── a closed authorization is settled ──────────────────────
  -- Closed, not Paid: §4 allows Closed from any state, and v_flat has never
  -- been submitted, so it could not be paid.
  update public.authorizations
     set status = 'Closed', closed_reason = 'ZZ settled' where id in (v_hourly, v_flat);

  select sum(unbilled) as u, sum(committed) as c into r
    from public.authorization_economics where auth_id in (v_hourly, v_flat);
  if r.u <> 0 or r.c <> 0 then
    failures := failures || format('FAILED: closed authorizations still show %s unbilled and %s to earn',
                                   r.u, r.c);
  else
    raise notice 'ok  a closed authorization owes nothing and promises nothing — nobody can act on it';
  end if;

  -- ── carried-over hours are hours ───────────────────────────
  -- Everything before the migration lives in carried_used. Ignoring it would
  -- show a year of finished work as still to do.
  if not exists (
    select 1 from public.authorization_economics e
     join public.authorizations a on a.id = e.auth_id
    where coalesce(a.carried_used, 0) > 0 and e.hours_used >= a.carried_used
  ) and exists (select 1 from public.authorizations where coalesce(carried_used, 0) > 0) then
    failures := failures || 'FAILED: hours carried over at migration are not counted as used'::text;
  else
    raise notice 'ok  hours carried over at migration count as used';
  end if;

  if failures = '{}' then
    raise notice '';
    raise notice '--- AUTHORIZATION ECONOMICS VERIFIED ---';
  else
    raise notice '';
    raise notice '%  PROBLEM(S):', array_length(failures, 1);
    raise exception '%', array_to_string(failures, E'\n');
  end if;
end $$;

rollback;
