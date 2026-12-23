-- Zion Vocational Rehab CRM — notification rule verification
--
-- Builds a situation that ought to trip every rule, runs the generator, and
-- checks each one fired. An alert system that quietly produces nothing is
-- worse than not having one, because everybody assumes it is watching.
--
-- Runs inside a transaction that is rolled back.

begin;

do $$
declare
  v_counselor uuid;
  v_client    uuid;
  v_staff     uuid;
  a_exhausted uuid;
  a_low       uuid;
  a_ending    uuid;
  a_flat      uuid;
  a_coaching  uuid;
  v_personal  uuid;
  last_month  text := to_char((date_trunc('month', current_date) - interval '1 day'), 'YYYY-MM');
  last_day    date := (date_trunc('month', current_date) - interval '1 day')::date;
begin
  select id into v_staff from public.staff where role = 'Job Search' and active limit 1;

  insert into public.counselors (name, email) values ('ZZ Notify Counselor', 'zz@example.test')
    returning id into v_counselor;
  insert into public.clients (name, counselor_id, assigned_staff_id)
    values ('ZZ Notify Client', v_counselor, v_staff)
    returning id into v_client;

  -- 1. no hours left
  insert into public.authorizations
    (client_id, number, service_type, total_hours, carried_used, rate_type, rate, status)
  values (v_client, 'ZZ-EXHAUSTED', 'Job Coaching', 10, 10, 'Hourly', 45, 'Authorized')
    returning id into a_exhausted;

  -- 2. under 10% remaining
  insert into public.authorizations
    (client_id, number, service_type, total_hours, carried_used, rate_type, rate, status)
  values (v_client, 'ZZ-LOW', 'Job Coaching', 100, 95, 'Hourly', 45, 'Authorized')
    returning id into a_low;

  -- 3. ending within 14 days
  insert into public.authorizations
    (client_id, number, service_type, total_hours, carried_used, rate_type, rate, status, end_date)
  values (v_client, 'ZZ-ENDING', 'Job Coaching', 50, 0, 'Hourly', 45, 'Authorized', current_date + 7)
    returning id into a_ending;

  -- 4. submitted and long unpaid. There is no invoice any more (§1, §10):
  --    the authorization's own submitted date is what the rule reads, so the
  --    fixture states it outright rather than sending anything.
  insert into public.authorizations
    (client_id, number, service_type, rate_type, rate, status, submitted_on, recipient)
  values (v_client, 'ZZ-FLAT', 'Other', 'Flat Fee', 500, 'Submitted',
          current_date - 95, 'ZZ USOR')
    returning id into a_flat;
  update public.completions set completion = current_date - 100 where auth_id = a_flat;

  -- 5. overdue task
  insert into public.tasks (client_id, assigned_staff_id, title, due, status)
  values (v_client, v_staff, 'ZZ overdue task', current_date - 3, 'Open');

  -- 6. monthly USOR reports, with activity last month to report on
  insert into public.authorizations
    (client_id, number, service_type, total_hours, carried_used, rate_type, rate, status)
  values (v_client, 'ZZ-COACH', 'Job Coaching', 40, 0, 'Hourly', 45, 'Authorized')
    returning id into a_coaching;
  insert into public.notes (client_id, text, type, at, visible_roles)
  values (v_client, 'ZZ activity last month', 'Job search', last_day,
          array['Admin','Job Search','Reports','Billing']);

  -- 6b. the same month, proved by a note that must not prove it.
  --
  -- Personal is not a service. It is the category that means this is on the
  -- record because the practice needs it and it is nobody else's business,
  -- and the monthly report goes to a counselor. A client whose only mark on
  -- last month is a personal note is owed nothing, and a rule that counted
  -- it would put a form on three roles' lists off the back of it.
  insert into public.clients (name, counselor_id, assigned_staff_id)
    values ('ZZ Personal Only', v_counselor, v_staff)
    returning id into v_personal;
  insert into public.authorizations
    (client_id, number, service_type, total_hours, carried_used, rate_type, rate, status)
  values (v_personal, 'ZZ-PERSONAL', 'Job Coaching', 40, 0, 'Hourly', 45, 'Authorized');
  -- A coaching session is a contact note, so it says how it happened (0378).
  insert into public.notes (client_id, text, type, category, method, at, visible_roles)
  values (v_personal, 'ZZ personal note', 'Coaching session', 'Personal', 'In person',
          last_day, array['Admin']);

  -- 7. counselor follow-up now due
  insert into public.contact_log (counselor_id, client_id, date, method, topic, follow_up, staff_id)
  values (v_counselor, v_client, current_date - 10, 'Phone call',
          'ZZ chase authorization', current_date - 1, v_staff);

  raise notice 'fixtures created; last month = %', last_month;
end $$;

-- ─────────────────────────────────────────────────────────────
do $$
declare
  n_open   integer;
  failures text[] := '{}';
  r        record;

  procedure_check text;

  function_missing boolean;
-- unseated: the recalculation admits a caller with no auth.uid() on purpose - `if auth.uid() is not null and ...` - because the nightly sweep has none
begin
  n_open := public.generate_notifications();
  raise notice 'generate_notifications() returned % open notification(s)', n_open;

  for r in
    select kind, level, text from public.notifications
     where resolved_at is null and text like 'ZZ%' or text like '%ZZ-%'
     order by kind
  loop
    raise notice '  [%] % — %', r.level, r.kind, left(r.text, 90);
  end loop;

  -- Four kinds became one (§13.11): out of hours, nearly out, ending soon and
  -- submitted-unpaid were separate alerts, and one authorization could raise
  -- two at once. Each of these four used to assert its own kind; each now
  -- asserts that the one alert for that authorization says the right thing.
  if not exists (select 1 from public.notifications
                  where kind = 'authorization' and level = 'bad'
                    and text like '%ZZ-EXHAUSTED%' and text like '%No hours left%'
                    and resolved_at is null) then
    failures := failures || 'the alert for an authorization out of hours did not fire, or did not say so'::text;
  end if;

  if not exists (select 1 from public.notifications
                  where kind = 'authorization' and text like '%ZZ-LOW%'
                    and text like '%hours left%' and resolved_at is null) then
    failures := failures || 'the alert for an authorization nearly out of hours did not fire'::text;
  end if;

  if not exists (select 1 from public.notifications
                  where kind = 'authorization' and text like '%ZZ-ENDING%'
                    and text like '%Ends %' and resolved_at is null) then
    failures := failures || 'the alert for an authorization ending soon did not fire'::text;
  end if;

  -- The alert names the authorization now, not an invoice number (§1, §10).
  if not exists (select 1 from public.notifications
                  where kind = 'authorization' and level = 'bad'
                    and text like '%ZZ-FLAT%' and text like '%no payment%'
                    and resolved_at is null) then
    failures := failures || 'the chase for a submission with no payment did not fire as bad'::text;
  end if;

  -- And one authorization is one alert.
  --
  -- Asked of the link rather than of the key. The key used to be
  -- authorization:<id>:<urgency> and the id was its second field; it is
  -- step:<kind>:<client>:<hash> now, and the thing that names one
  -- authorization is the href the alert opens.
  if exists (select 1 from (
       select href a, count(*) c from public.notifications
        where kind = 'authorization' and resolved_at is null group by 1 having count(*) > 1) d) then
    failures := failures || 'an authorization raised more than one alert'::text;
  end if;

  if not exists (select 1 from public.notifications
                  where kind = 'task' and text like '%ZZ overdue task%'
                    and resolved_at is null) then
    failures := failures || 'a task alert did not fire'::text;
  end if;

  if not exists (select 1 from public.notifications
                  where kind = 'followup' and text like '%ZZ chase authorization%'
                    and resolved_at is null) then
    failures := failures || 'a follow-up alert did not fire'::text;
  end if;

  -- The monthly USOR report.
  --
  -- This was its own rule with its own kind and a gate on the 15th until
  -- 0405 folded it into the engine as a `form` item. The gate has gone with
  -- it: a report that was due on the 15th is more overdue on the 16th, not
  -- out of season.
  --
  -- This assertion named `monthly_forms` for a week after the kind stopped
  -- existing, and it passed every night of that week, because it was gated
  -- on the day of the month and ran out of season. The fixture above is a
  -- client with a Job Coaching authorization and a note dated last month,
  -- which is exactly the case the old rule caught and the engine lost: it
  -- asked `client_paperwork` for a month with hours in it, and this practice
  -- logs none. Nothing fired between 1 November and 0418.
  if not exists (select 1 from public.notifications
                  where kind = 'form' and text like '%ZZ Notify Client%'
                    and text like '%DWS-USOR%' and resolved_at is null) then
    failures := failures ||
      'the monthly USOR report was not asked for, on a month a note says somebody worked'::text;
  else
    raise notice 'ok  a month with a note in it and no form raises the monthly report';
  end if;

  -- A personal note is not evidence that a report is owed.
  if exists (select 1 from public.notifications
              where kind = 'form' and text like '%ZZ Personal Only%'
                and resolved_at is null) then
    failures := failures ||
      'LEAK: a personal note put a monthly report on Admin, Billing and Job Search lists'::text;
  else
    raise notice 'ok  a month whose only note is Personal is owed no report';
  end if;

  -- And it does not claim nothing happened in it.
  if exists (select 1 from public.notifications
              where kind = 'form' and text like '%ZZ Notify Client%'
                and text like '%0. hours logged%') then
    failures := failures || 'the monthly report alert says "0. hours logged"'::text;
  end if;

  -- An overdue task must reach Admin and the role it sits with, not everyone.
  if exists (select 1 from public.notifications
              where kind = 'task' and text like '%ZZ overdue task%'
                and 'Billing' = any (roles)) then
    failures := failures || 'LEAK: an overdue Job Search task was addressed to Billing'::text;
  end if;

  if array_length(failures, 1) is not null then
    raise exception E'NOTIFICATION FAILURES:\n  %', array_to_string(failures, E'\n  ');
  end if;

  raise notice '--- ALL NOTIFICATION RULES FIRED ---';
end $$;

-- ─────────────────────────────────────────────────────────────
-- Re-running must not duplicate, and a condition that passes must clear.
-- ─────────────────────────────────────────────────────────────
do $$
declare
  before_count integer;
  after_count  integer;
  first_seen   timestamptz;
  still_seen   timestamptz;
  v_staff      uuid;
  v_staff_uid  uuid;
begin
  select count(*), min(created_at) into before_count, first_seen
    from public.notifications where text like '%ZZ-EXHAUSTED%';

  -- unseated: the recalculation admits a caller with no auth.uid() on purpose - `if auth.uid() is not null and ...` - because the nightly sweep has none
  perform public.generate_notifications();

  select count(*), min(created_at) into after_count, still_seen
    from public.notifications where text like '%ZZ-EXHAUSTED%';

  if after_count <> before_count then
    raise exception 'FAILED: re-running duplicated notifications (% then %)', before_count, after_count;
  end if;
  if still_seen <> first_seen then
    raise exception 'FAILED: re-running reset created_at, so "flagged since" would be wrong';
  end if;
  raise notice 'ok  re-running neither duplicated nor reset the raised date';

  -- Close the task; its alert should clear on the next run.
  update public.tasks set status = 'Done', done_at = current_date
   where title = 'ZZ overdue task';
  -- unseated: the recalculation admits a caller with no auth.uid() on purpose - `if auth.uid() is not null and ...` - because the nightly sweep has none
  perform public.generate_notifications();

  if exists (select 1 from public.notifications
              where text like '%ZZ overdue task%' and resolved_at is null) then
    raise exception 'FAILED: completing the task did not clear its alert';
  end if;
  raise notice 'ok  completing the task cleared its alert';

  -- ── certifications ─────────────────────────────────────────
  -- The nightly run is the only thing that will ever mention a CPR card
  -- before the day it is needed.
  select id, user_id into v_staff, v_staff_uid from public.staff
   where active and role <> 'Admin' and not is_system order by created_at limit 1;

  -- The training hours are asked of the people who deliver job coaching and
  -- supported employment, not of everybody (0288). So this says that of its
  -- own person rather than hoping somebody on the roster happens to qualify -
  -- which is how this assertion came to depend on who was employed.
  insert into public.staff_employment (staff_id, delivers_services)
  values (v_staff, true)
  on conflict (staff_id) do update set delivers_services = true;

  -- unseated: the recalculation admits a caller with no auth.uid() on purpose - `if auth.uid() is not null and ...` - because the nightly sweep has none
  perform public.generate_notifications();

  if not exists (
    select 1 from public.notifications
     where kind = 'credential_missing' and staff_id = v_staff
       and text like '%CPR%' and level = 'bad' and resolved_at is null
  ) then
    raise exception 'FAILED: a missing CPR card raised no alert';
  end if;
  raise notice 'ok  a credential nobody has recorded is flagged, in red';

  -- Addressed to the person, not to their role: a colleague has no business
  -- knowing whose card has run out.
  if not exists (
    select 1 from public.notifications
     where kind = 'credential_missing' and staff_id = v_staff
       and roles = array['Admin'] and resolved_at is null
  ) then
    raise exception 'FAILED: the alert went to a role rather than to the person';
  end if;
  raise notice 'ok  and addressed to them and to Admin, rather than to everybody in their role';

  -- A card recorded clears it.
  insert into public.staff_credentials (staff_id, type_key, issued_on, expires_on, verified_at)
  values (v_staff, 'cpr', public.practice_today(), public.practice_today() + 400, now());
  -- unseated: the recalculation admits a caller with no auth.uid() on purpose - `if auth.uid() is not null and ...` - because the nightly sweep has none
  perform public.generate_notifications();

  if exists (
    select 1 from public.notifications
     where kind = 'credential_missing' and staff_id = v_staff
       and text like '%CPR%' and resolved_at is null
  ) then
    raise exception 'FAILED: recording the card did not clear its alert';
  end if;
  raise notice 'ok  recording the card clears it';

  -- Expiring and expired are separate flags, so the day it turned from one
  -- into the other is still readable afterwards.
  update public.staff_credentials set expires_on = public.practice_today() + 30
   where staff_id = v_staff and type_key = 'cpr';
  -- unseated: the recalculation admits a caller with no auth.uid() on purpose - `if auth.uid() is not null and ...` - because the nightly sweep has none
  perform public.generate_notifications();

  if not exists (
    select 1 from public.notifications
     where kind = 'credential_expiring' and staff_id = v_staff and level = 'warn'
       and resolved_at is null
  ) then
    raise exception 'FAILED: a card a month from expiry raised nothing';
  end if;
  raise notice 'ok  a month out it warns';

  -- Utah's date, not the server's. The status view decides expiry by
  -- practice_today(), and in the evening in Utah the server's date is
  -- already tomorrow: a card set to expire "yesterday" by current_date is
  -- still expiring today where the practice is. This failed at 22:40 local
  -- for exactly that reason. The view was right; the test was not.
  --
  -- Both dates, because the table refuses a card that expires before it was
  -- issued — which is the constraint doing its job, and a test that has to
  -- work around it is a test that was describing something impossible.
  update public.staff_credentials
     set issued_on = public.practice_today() - 800, expires_on = public.practice_today() - 1
   where staff_id = v_staff and type_key = 'cpr';
  -- unseated: the recalculation admits a caller with no auth.uid() on purpose - `if auth.uid() is not null and ...` - because the nightly sweep has none
  perform public.generate_notifications();

  if exists (
    select 1 from public.notifications
     where kind = 'credential_expiring' and staff_id = v_staff and resolved_at is null
  ) then
    raise exception 'FAILED: the expiring flag survived the card actually expiring';
  end if;
  if not exists (
    select 1 from public.notifications
     where kind = 'credential_expired' and staff_id = v_staff and level = 'bad'
       and resolved_at is null
  ) then
    raise exception 'FAILED: a card that has run out raised no alert';
  end if;
  raise notice 'ok  and once it runs out that flag closes and a red one opens';

  -- ── who sees a personal alert ──────────────────────────────
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_staff_uid, 'role', 'authenticated')::text, true);

  if not exists (
    select 1 from public.notifications
     where kind = 'credential_expired' and resolved_at is null
  ) then
    raise exception 'FAILED: somebody cannot see an alert about their own card';
  end if;
  raise notice 'ok  the person sees the one about their own card';

  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);

  -- ── training hours stay quiet until October ────────────────
  if extract(month from current_date) < 10 then
    if exists (select 1 from public.notifications
                where kind = 'credential_ce' and resolved_at is null) then
      raise exception 'FAILED: training hours are being chased in month %',
                      extract(month from current_date);
    end if;
    raise notice 'ok  training hours are not chased in month % — a flag that cries all year gets scrolled past',
                 extract(month from current_date);
  else
    if not exists (select 1 from public.notifications
                    where kind = 'credential_ce' and resolved_at is null) then
      raise exception 'FAILED: it is month % and short training hours raise nothing',
                      extract(month from current_date);
    end if;
    raise notice 'ok  from October, short training hours are chased';
  end if;

  raise notice '--- NOTIFICATIONS VERIFIED ---';
end $$;

-- ── the alerts date from the day they are given ──────────────
-- generate_notifications() used the server's date, so between six in the
-- evening and midnight in Utah every rule ran a day ahead. The rules now take
-- the day they are given, and generate_notifications() gives them Utah's.
-- A W-8BEN's expiry is worked out from when it was signed and cannot be set,
-- so this moves the day around the card rather than the card.
do $$
declare
  v_staff   uuid;
  v_expires date;
begin
  select s.id, p.w8ben_expires_on into v_staff, v_expires
    from public.staff s
    join public.contractor_profiles p on p.staff_id = s.id
   where s.active and p.tax_status = 'Foreign person' and p.w8ben_expires_on is not null
   order by s.created_at
   limit 1;

  if v_staff is null then
    raise notice 'ok  (no active foreign contractor with a W-8BEN to date the rules against)';
    return;
  end if;

  perform public.generate_notifications_on(v_expires);
  if not exists (select 1 from public.notifications
                  where staff_id = v_staff and kind = 'w8ben_expiring' and resolved_at is null) then
    raise exception 'FAILED: on its last valid day a W-8BEN was not reported as expiring';
  end if;
  raise notice 'ok  on its last valid day a W-8BEN is expiring, not expired';

  perform public.generate_notifications_on(v_expires + 1);
  if not exists (select 1 from public.notifications
                  where staff_id = v_staff and kind = 'w8ben_expired' and resolved_at is null) then
    raise exception 'FAILED: the day after its last valid day, the W-8BEN was not reported as expired';
  end if;
  raise notice 'ok  and expired the day after: the rules date from the day they are given';

  -- The name pg_cron and the app call dates from the practice's today. For a
  -- card more than sixty days from expiry, nothing about it should be open.
  -- unseated: the recalculation admits a caller with no auth.uid() on purpose - `if auth.uid() is not null and ...` - because the nightly sweep has none
  perform public.generate_notifications();
  if v_expires > public.practice_today() + 60 and exists (
       select 1 from public.notifications
        where staff_id = v_staff and kind in ('w8ben_expiring', 'w8ben_expired') and resolved_at is null) then
    raise exception 'FAILED: generate_notifications() did not date the rules from the practice''s today';
  end if;
  raise notice 'ok  generate_notifications() dates everything from the practice''s today';

  if has_function_privilege('authenticated', 'public.generate_notifications_on(date)', 'EXECUTE') then
    raise exception 'FAILED: somebody signed in can run the alerts for a day of their choosing';
  end if;
  raise notice 'ok  choosing the day is not open to anybody signed in';
end $$;

rollback;
