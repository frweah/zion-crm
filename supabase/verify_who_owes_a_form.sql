-- Zion Vocational Rehab CRM — who owes a form this month (0440)
--
-- The owner's ruling 1, 9 December 2026: a month owes a form when the
-- authorization is live *and* something was delivered under that service in
-- the month - a confirmed week with a line under it, or logged hours. An open
-- authorization with nothing delivered owes nothing.
--
-- What makes this worth a verify script is how many plausible wrong answers
-- there are, and that they are all numbers rather than errors. Asked of the
-- live data today the board is 34 rows and every one of them says "no service
-- this month"; 30 of those 34 have a required form outstanding, which is the
-- number a board written the obvious way would have put on somebody's list to
-- chase. Nothing on a screen would look broken either way.
--
-- So the two halves of the ruling are asked separately, against a fixture, and
-- each of the four things that must *not* count as delivery is put in and
-- watched to not count: a drafted week, a line under another service, a
-- standing line, and a line dated outside the month.
--
-- Everything is rolled back.

begin;

do $$
declare
  failures text[] := '{}';

  v_client   uuid;
  v_place    uuid;
  v_coach    uuid;
  v_child    uuid;
  v_week     uuid;
  v_seat     uuid;
  v_state    text;
  v_ids      text[];
  v_n        integer;
  v_bad      text;

  -- The month the fixture answers for, and a day inside it.
  c_month    constant date := date '2026-11-01';
  c_day      constant date := date '2026-11-04';
begin
  -- ── 1. the live data, asked three ways ──────────────────────
  select string_agg(distinct b.state, ', ') into v_bad
    from public.forms_owed_board(date_trunc('month', current_date)::date) b
   where b.state not in ('Owes a form', 'No service this month', 'Nothing owed');
  if v_bad is not null then
    failures := failures || format('FAILED: the board answered %s', v_bad)::text;
  else
    raise notice 'ok  the board answers with nothing but its three states';
  end if;

  select count(*) into v_n
    from public.forms_owed_board(date_trunc('month', current_date)::date) b
   where exists (select 1 from public.authorizations k where k.parent_id = b.auth_id);
  if v_n > 0 then
    failures := failures || format(
      'FAILED: %s coaching parent(s) are on the board beside their own children', v_n)::text;
  else
    raise notice 'ok  no authorization whose children get billed is on the board';
  end if;

  select count(*) into v_n
    from public.forms_owed_board(date_trunc('month', current_date)::date) b
   where b.period is not null
     and b.period is distinct from date_trunc('month', current_date)::date;
  if v_n > 0 then
    failures := failures || format(
      'FAILED: %s monthly child(ren) answered for a month that was not asked for', v_n)::text;
  else
    raise notice 'ok  a monthly child answers for its own month and no other';
  end if;

  -- ── 2. the sentence and the set are one answer ──────────────
  select count(*) into v_n
    from public.authorizations a
   where public.authorization_missing_forms(a.id) is distinct from (
     select string_agg(t.usor, ' + ' order by t.sort_order)
       from public.form_templates t
      where t.id = any (public.authorization_missing_form_ids(a.id)));
  if v_n > 0 then
    failures := failures || format(
      'FAILED: the forms sentence and the forms set disagree about %s authorization(s)', v_n)::text;
  else
    raise notice 'ok  what is wanted reads the same whether asked as words or as ids';
  end if;

  -- ── 3. nobody signed out may ask ────────────────────────────
  for v_bad in
    select p.oid::regprocedure::text
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('forms_owed_board', 'authorization_missing_form_ids')
       and has_function_privilege('anon', p.oid, 'execute')
  loop
    failures := failures || format('FAILED: anon may execute %s', v_bad)::text;
  end loop;
  if not exists (
    select 1 from unnest(failures) f where f like '%anon may execute%') then
    raise notice 'ok  anon may execute neither the board nor the set behind it';
  end if;

  -- ── 4. the fixture: a placement, and a week ─────────────────
  insert into public.clients (name, status, stage)
  values ('ZQ Forms Owed Fixture', 'Active', 'Job Placement')
  returning id into v_client;

  insert into public.authorizations
    (client_id, number, service_type, rate_type, rate, start_date, end_date, status)
  values
    (v_client, 'ZQ-OWED-1', 'Job Placement', 'Flat Fee', 1000,
     date '2026-10-01', date '2026-12-31', 'Authorized')
  returning id into v_place;

  -- a. nothing delivered
  select b.state, b.owed_ids into v_state, v_ids
    from public.forms_owed_board(c_month) b where b.auth_id = v_place;
  if v_state is distinct from 'No service this month' then
    failures := failures || format(
      'FAILED: an authorization with nothing delivered says "%s"', coalesce(v_state, 'nothing'))::text;
  elsif v_ids is distinct from array['usor60', 'usor92'] then
    failures := failures || format(
      'FAILED: a Job Placement wants %s rather than USOR 60 and 92',
      coalesce(array_to_string(v_ids, ', '), 'nothing'))::text;
  else
    raise notice 'ok  nothing delivered is no service this month, and it still names 60 and 92';
  end if;

  -- b. a week nobody confirmed is not an account
  insert into public.client_weekly_reports (client_id, week_start, status, due_on, content)
  values (v_client, date '2026-11-02', 'Draft', date '2026-11-09', jsonb_build_object(
    'from', '2026-11-02', 'to', '2026-11-08', 'hours', 0,
    'sections', jsonb_build_array(jsonb_build_object(
      'service', 'Job Placement', 'code', '',
      'lines', jsonb_build_array(jsonb_build_object(
        'on', to_char(c_day, 'YYYY-MM-DD'), 'kind', 'note', 'text', 'ZQ fixture line'))))))
  returning id into v_week;

  select b.state into v_state from public.forms_owed_board(c_month) b where b.auth_id = v_place;
  if v_state is distinct from 'No service this month' then
    failures := failures || 'FAILED: a drafted week counted as a service delivered'::text;
  else
    raise notice 'ok  a week nobody confirmed delivers nothing';
  end if;

  -- c. confirmed, it is an account
  /*
   * Confirming a week is three facts or none. client_weekly_reports_confirmed
   * ties the status to `confirmed_at`, and client_weekly_reports_confirmed_by
   * ties `confirmed_at` to `confirmed_by`: a week cannot be Confirmed without
   * saying when, or when without saying by whom.
   *
   * The seat is found by a rule rather than named, the way a brief names a
   * desk: any seat will do, because what this asserts is about the week.
   */
  select st.id into v_seat from public.staff st order by st.id limit 1;
  if v_seat is null then
    failures := failures || 'FAILED: no staff row, so no week can be confirmed'::text;
  end if;

  update public.client_weekly_reports
     set status = 'Confirmed', confirmed_at = now(), confirmed_by = v_seat
   where id = v_week;
  select b.state into v_state from public.forms_owed_board(c_month) b where b.auth_id = v_place;
  if v_state is distinct from 'Owes a form' then
    failures := failures || format(
      'FAILED: a confirmed week with a line under it says "%s"', coalesce(v_state, 'nothing'))::text;
  else
    raise notice 'ok  a confirmed week with a line under it owes the form';
  end if;

  -- d. a line under another service is another service
  update public.client_weekly_reports
     set content = jsonb_set(content, '{sections,0,service}', '"Job Coaching"')
   where id = v_week;
  select b.state into v_state from public.forms_owed_board(c_month) b where b.auth_id = v_place;
  if v_state is distinct from 'No service this month' then
    failures := failures || 'FAILED: a line under another service counted for this one'::text;
  else
    raise notice 'ok  a line under another service is not this service delivered';
  end if;

  -- e. a standing line says where something stands, not that it happened
  update public.client_weekly_reports
     set content = jsonb_set(
           jsonb_set(content, '{sections,0,service}', '"Job Placement"'),
           '{sections,0,lines,0,standing}', 'true')
   where id = v_week;
  select b.state into v_state from public.forms_owed_board(c_month) b where b.auth_id = v_place;
  if v_state is distinct from 'No service this month' then
    failures := failures || 'FAILED: a standing line counted as a service delivered'::text;
  else
    raise notice 'ok  a standing line delivers nothing';
  end if;

  -- f. a line dated outside the month belongs to the other month
  update public.client_weekly_reports
     set content = jsonb_set(
           jsonb_set(content, '{sections,0,lines,0,standing}', 'false'),
           '{sections,0,lines,0,on}', '"2026-12-02"')
   where id = v_week;
  select b.state into v_state from public.forms_owed_board(c_month) b where b.auth_id = v_place;
  if v_state is distinct from 'No service this month' then
    failures := failures || 'FAILED: a line dated in December counted towards November'::text;
  else
    raise notice 'ok  a line is counted by its own date, not by the week it is filed under';
  end if;

  -- g. with both forms on file it owes nothing
  update public.client_weekly_reports
     set content = jsonb_set(content, '{sections,0,lines,0,on}', to_jsonb(to_char(c_day, 'YYYY-MM-DD')))
   where id = v_week;
  insert into public.forms (template_id, client_id, auth_id, status)
  values ('usor60', v_client, v_place, 'Completed'), ('usor92', v_client, v_place, 'Completed');
  select b.state into v_state from public.forms_owed_board(c_month) b where b.auth_id = v_place;
  if v_state is distinct from 'Nothing owed' then
    failures := failures || format(
      'FAILED: every form on file and it says "%s"', coalesce(v_state, 'nothing'))::text;
  else
    raise notice 'ok  every form on file owes nothing';
  end if;

  -- ── 5. hours on a coaching parent land on the month ─────────
  --
  -- Logging an hour on a coaching authorization opens that month's child
  -- (route_entry_to_month), which is the practice's own behaviour and the
  -- reason the board must not count the parent as well. So this asks both at
  -- once: the parent leaves the board and the month it opened is on it.
  insert into public.authorizations
    (client_id, number, service_type, rate_type, rate, total_hours,
     start_date, end_date, stale_date, status)
  values
    (v_client, 'ZQ-OWED-2', 'Job Coaching', 'Hourly', 30, 100,
     date '2026-10-01', date '2026-12-31', date '2026-12-31', 'Authorized')
  returning id into v_coach;

  insert into public.service_entries (auth_id, date, hours, primary_code)
  values (v_coach, c_day, 2, '5');

  select a.id into v_child
    from public.authorizations a
   where a.parent_id = v_coach and a.period = c_month;

  if v_child is null then
    -- Not a failure of this rule: it means hours no longer open the month, and
    -- the board is then asked of the parent, which is what the next two checks
    -- do under that reading.
    raise notice 'ok  (no month was opened, so the parent is what the board must answer for)';
    select b.state into v_state from public.forms_owed_board(c_month) b where b.auth_id = v_coach;
    if v_state is distinct from 'Owes a form' then
      failures := failures || format(
        'FAILED: an hour logged on a coaching authorization says "%s"',
        coalesce(v_state, 'nothing'))::text;
    else
      raise notice 'ok  an hour logged owes the month its forms';
    end if;
  else
    select count(*) into v_n
      from public.forms_owed_board(c_month) b where b.auth_id = v_coach;
    if v_n > 0 then
      failures := failures ||
        'FAILED: the coaching parent is on the board beside the month it opened'::text;
    else
      raise notice 'ok  the parent steps aside once its month exists';
    end if;

    select b.state, b.owed_ids into v_state, v_ids
      from public.forms_owed_board(c_month) b where b.auth_id = v_child;
    if v_state is distinct from 'Owes a form' then
      failures := failures || format(
        'FAILED: the month an hour opened says "%s"', coalesce(v_state, 'nothing'))::text;
    elsif v_ids is distinct from array['usor93', 'usor95'] then
      failures := failures || format(
        'FAILED: a coaching month wants %s rather than USOR 93 and 95',
        coalesce(array_to_string(v_ids, ', '), 'nothing'))::text;
    else
      raise notice 'ok  the month an hour opened owes USOR 93 and 95';
    end if;
  end if;

  if array_length(failures, 1) > 0 then
    raise exception '%', array_to_string(failures, E'\n');
  end if;

  raise notice 'ok  a month owes a form when the service was delivered, and not before';
end $$;

rollback;
