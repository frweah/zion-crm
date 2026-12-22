-- Onboarding nobody will finish, and what leaving does (0436), against the
-- real database.
--
-- Rollback-wrapped: fixtures built, asserted, nothing kept. Names are ZZ and
-- ZQ, which is the rule and what verify_zz_no_fixtures enforces.
--
-- What it asks:
--   1. a record over thirty days has its manual onboarding items closed, as
--      completed, by Admin, dated the day it runs
--   2. a record of thirty days or fewer is left alone, both edges
--   3. the sweep never ticks an automatic item - the database refuses it, and
--      a sweep that tried would take itself down rather than skip one
--   4. no active Admin is not the same as nothing to close
--   5. deactivating a record hands a client's task to that client's staff
--   6. and takes a task that is theirs alone off the list, saying who
--   7. a client with nobody assigned sends the task to Admin rather than
--      leaving it with somebody who has gone
--   8. and the practice, now: no active record over thirty days has a manual
--      onboarding item open, and no open task is assigned to a record that is
--      no longer active

begin;

do $$
declare
  v_admin    uuid;
  v_admin_u  uuid;
  v_other    uuid;
  v_old      uuid;
  v_new      uuid;
  v_edge     uuid;
  v_client   uuid;
  v_orphan   uuid;
  v_manual   uuid;
  v_auto     uuid;
  v_task     uuid;
  v_own      uuid;
  v_loose    uuid;
  v_n        integer;
  v_who      uuid;
  v_when     date;
  v_status   text;
  v_def      text;
  v_holder   uuid;
  failures   text[] := '{}';
begin
  v_admin := public.the_admin();
  if v_admin is null then
    raise exception 'there is no active Admin, so "closed by Admin" is asking about nothing';
  end if;
  select user_id into v_admin_u from public.staff where id = v_admin;
  select id into v_other from public.staff
   where active and not is_system and id <> v_admin order by created_at limit 1;

  -- The two manual items this asks about, found by rule: an onboarding item
  -- the system does not answer, and one it does. Named here, they would be
  -- a list that goes stale the first time somebody edits the checklist.
  select id into v_manual from public.checklist_tasks
   where active and phase = 'Onboarding' and auto_key is null
     and (applies_to is null or 'Contractor' = any (applies_to))
   order by sort_order limit 1;
  select id into v_auto from public.checklist_tasks
   where active and phase = 'Onboarding' and auto_key is not null
     and (applies_to is null or 'Contractor' = any (applies_to))
   order by sort_order limit 1;
  if v_manual is null or v_auto is null then
    raise exception 'the onboarding checklist has no manual item or no automatic one, so this asks nothing';
  end if;

  -- ── the fixtures ──────────────────────────────────────────
  -- Three records: well past thirty days, newly arrived, and exactly on the
  -- thirtieth day, which is the edge the rule says is left alone.
  insert into public.staff (name, role, active, email, accepted_at, created_at)
  values ('ZZ Longstanding', 'Job Search', true, 'zz-longstanding@example.invalid',
          now() - interval '90 days', now() - interval '90 days')
  returning id into v_old;
  insert into public.staff (name, role, active, email, accepted_at, created_at)
  values ('ZZ Newly Arrived', 'Job Search', true, 'zz-newly-arrived@example.invalid',
          now() - interval '3 days', now() - interval '3 days')
  returning id into v_new;
  insert into public.staff (name, role, active, email, accepted_at, created_at)
  values ('ZZ Thirty Days Today', 'Job Search', true, 'zz-thirty-days@example.invalid',
          now() - interval '30 days', now() - interval '30 days')
  returning id into v_edge;

  -- ── 1. over thirty days, closed as Admin, dated today ─────
  select public.close_stale_onboarding(public.practice_today()) into v_n;

  select done_by, done_on into v_who, v_when
    from public.staff_checklist_items
   where staff_id = v_old and task_id = v_manual;
  if v_who is null then
    failures := failures || 'FAILED: a manual onboarding item open for ninety days was not closed'::text;
  elsif v_who is distinct from v_admin then
    failures := failures || format(
      'FAILED: the item was closed by %s rather than by Admin', v_who)::text;
  elsif v_when is distinct from public.practice_today() then
    failures := failures || format(
      'FAILED: the item was dated %s rather than the day the sweep ran, %s',
      v_when, public.practice_today())::text;
  else
    raise notice 'ok  an item open more than thirty days is closed, by Admin, dated today';
  end if;

  -- ── 2. thirty days or fewer, left alone - both edges ──────
  perform 1 from public.staff_checklist_items
   where staff_id = v_new and task_id = v_manual and done_on is not null;
  if found then
    failures := failures || 'FAILED: a record three days old had its onboarding closed for it'::text;
  else
    perform 1 from public.staff_checklist_items
     where staff_id = v_edge and task_id = v_manual and done_on is not null;
    if found then
      failures := failures || 'FAILED: a record on its thirtieth day was swept; the rule is more than thirty'::text;
    else
      raise notice 'ok  three days and exactly thirty days are both left alone';
    end if;
  end if;

  -- ── 3. the automatic items are left to the facts ──────────
  --
  -- Not "the sweep skipped them" but "the sweep could not have done
  -- otherwise": reject_manual_tick refuses a done row on an item with an
  -- auto_key, so a sweep written to close everything would have failed at the
  -- insert rather than quietly marking a tax form as signed. Both halves are
  -- asked, because the second is what makes the first safe.
  perform 1 from public.staff_checklist_items
   where staff_id = v_old and task_id = v_auto and done_on is not null;
  if found then
    failures := failures || 'FAILED: the sweep ticked an item the system is supposed to answer'::text;
  else
    begin
      insert into public.staff_checklist_items (staff_id, task_id, done_on, done_by)
      values (v_old, v_auto, public.practice_today(), v_admin);
      failures := failures || 'FAILED: an automatic onboarding item can be ticked by hand after all'::text;
    exception when check_violation then
      raise notice 'ok  an automatic item is answered by the system and the database refuses to have it ticked';
    end;
  end if;

  -- ── 4. no Admin is not the same as nothing to close ───────
  --
  -- The sweep's own answer, asked by taking the Admin out of reach for the
  -- length of one call. Without this the function could return zero for the
  -- wrong reason and read as a quiet success for ever.
  -- Taken out of reach by replacing the lookup, not by deactivating the
  -- record: deactivating the Admin would fire the trigger this same migration
  -- adds, so the fixture for one rule would be exercising the other. The real
  -- definition is put back from the database's own text rather than retyped,
  -- because a second copy of a function body in a verify script is a second
  -- version of the rule.
  select pg_get_functiondef('public.the_admin'::regproc) into v_def;
  delete from public.staff_checklist_items where staff_id = v_old and task_id = v_manual;
  execute 'create or replace function public.the_admin() returns uuid language sql stable as $z$ select null::uuid $z$';
  select public.close_stale_onboarding(public.practice_today()) into v_n;
  if v_n <> 0 then
    failures := failures || format(
      'FAILED: with no active Admin the sweep closed %s item(s), so something was recorded as closed by nobody', v_n)::text;
  else
    perform 1 from public.staff_checklist_items
     where staff_id = v_old and task_id = v_manual and done_on is not null;
    if found then
      failures := failures || 'FAILED: an item was closed with no Admin to record as having closed it'::text;
    else
      raise notice 'ok  with no active Admin nothing is closed, rather than closed by nobody';
    end if;
  end if;
  /*
   * 0464 refuses a function body the practice has already moved on from, and
   * putting the real definition back after a stub is exactly that shape: the
   * stub became the newest body a moment ago. The escape names this one object
   * and lasts until this transaction ends, which is the case it was written
   * for - an old file re-run wholesale carries no such setting, which is what
   * happened on 17 December 2026.
   */
  perform set_config('zion.definition_return', 'public.the_admin()', true);
  execute v_def;
  if public.the_admin() is distinct from v_admin then
    raise exception 'the Admin lookup was not put back, so everything after this asks the wrong question';
  end if;

  -- ── what leaving does to the work ─────────────────────────
  insert into public.clients (name, status, stage, assigned_staff_id)
  values ('ZZ Handed On', 'Active', 'Intake', v_other)
  returning id into v_client;
  insert into public.clients (name, status, stage)
  values ('ZZ Nobody Assigned', 'Active', 'Intake')
  returning id into v_orphan;

  -- Acting as the Admin, which is who deactivates a record. The removal
  -- stamp reads the session, and a session that is postgres has no staff row.
  perform set_config('request.jwt.claims',
    json_build_object('sub', coalesce(v_admin_u::text, gen_random_uuid()::text))::text, true);

  insert into public.tasks (title, client_id, assigned_staff_id, status, created_by, due)
  values ('ZZ chase the authorization', v_client, v_old, 'Open', v_admin, public.practice_today())
  returning id into v_task;
  insert into public.tasks (title, assigned_staff_id, status, created_by, due)
  values ('ZZ read the SOPs', v_old, 'Open', v_admin, public.practice_today())
  returning id into v_own;
  insert into public.tasks (title, client_id, assigned_staff_id, status, created_by, due)
  values ('ZZ ring the counselor', v_orphan, v_old, 'Open', v_admin, public.practice_today())
  returning id into v_loose;

  update public.staff set active = false where id = v_old;

  -- ── 5. a client's task goes to that client's staff ────────
  select assigned_staff_id into v_holder from public.tasks where id = v_task;
  if v_holder is distinct from v_other then
    failures := failures || format(
      'FAILED: a task about a client is still held by %s rather than by the client''s own staff', v_holder)::text;
  else
    raise notice 'ok  a task about a client goes to whoever that client is assigned to';
  end if;

  -- ── 6. their own task comes off the list, saying who ──────
  select status, removed_by into v_status, v_who from public.tasks where id = v_own;
  if v_status is distinct from 'Removed' then
    failures := failures || format(
      'FAILED: a task that was theirs alone is still %s after they were deactivated', v_status)::text;
  elsif v_who is null then
    failures := failures || 'FAILED: a task was taken off the list and nothing says who did it'::text;
  elsif v_who is distinct from v_admin then
    failures := failures || format(
      'FAILED: the removal names %s rather than the person who deactivated the record', v_who)::text;
  else
    raise notice 'ok  a task that is theirs alone comes off the list and says who took it off';
  end if;

  -- ── 7. a client with nobody goes to Admin ─────────────────
  select assigned_staff_id into v_holder from public.tasks where id = v_loose;
  if v_holder is distinct from v_admin then
    failures := failures || format(
      'FAILED: a task whose client has nobody assigned went to %s rather than to Admin', v_holder)::text;
  else
    raise notice 'ok  a task that cannot be handed to the client''s staff goes to Admin';
  end if;

  -- ── 7b. and a deactivation with no seat still works ──────
  --
  -- The case the removal stamp's fallback exists for, and the one that would
  -- otherwise only ever be met in production. A path with no session staff
  -- row - a script, a job, a trigger on another table - used to leave
  -- removed_by null, which tasks_removal_is_recorded refuses, and the
  -- deactivation would have failed for the tidying rather than for anything
  -- the Admin did. Asked with the claims cleared, which is what postgres
  -- looks like to current_staff_id().
  perform set_config('request.jwt.claims', '', true);
  insert into public.tasks (title, assigned_staff_id, status, created_by, due)
  values ('ZZ nobody at the keyboard', v_new, 'Open', v_admin, public.practice_today())
  returning id into v_own;
  begin
    update public.staff set active = false where id = v_new;
    select status, removed_by into v_status, v_who from public.tasks where id = v_own;
    if v_status is distinct from 'Removed' then
      failures := failures || format(
        'FAILED: with no seat, a leaver''s own task is still %s', v_status)::text;
    elsif v_who is distinct from v_admin then
      failures := failures || format(
        'FAILED: with no seat, the removal names %s rather than Admin', v_who)::text;
    else
      raise notice 'ok  a deactivation from a path with no seat still hands the work on, as Admin';
    end if;
  exception when check_violation then
    failures := failures ||
      'FAILED: a deactivation with nobody at the keyboard is refused by the removal constraint'::text;
  end;

  -- And the rule that covers all three at once: nothing open is left with
  -- somebody who has gone.
  select count(*) into v_n
    from public.tasks t join public.staff s on s.id = t.assigned_staff_id
   where t.status = 'Open' and not s.active;
  if v_n > 0 then
    failures := failures || format(
      'FAILED: %s open task(s) are assigned to a record that is no longer active', v_n)::text;
  else
    raise notice 'ok  no open task is left with a record that is no longer active';
  end if;

  perform set_config('request.jwt.claims', '', true);

  -- ── 8. and the practice as it stands ──────────────────────
  select count(*) into v_n
    from public.staff s
    cross join public.checklist_tasks t
    left join public.staff_employment e on e.staff_id = s.id
    left join public.staff_onboarding so on so.staff_id = s.id
    left join public.staff_checklist_items i on i.staff_id = s.id and i.task_id = t.id
   where s.active and not s.is_system
     and s.name not like 'ZZ %'
     and t.active and t.phase = 'Onboarding' and t.auto_key is null
     and (t.applies_to is null or coalesce(e.employment_type, 'Contractor') = any (t.applies_to))
     and i.done_on is null
     and (public.practice_today() - coalesce(so.started_at, s.accepted_at, s.created_at)::date) > 30;
  if v_n > 0 then
    failures := failures || format(
      'FAILED: %s manual onboarding item(s) are open on records more than thirty days old, so the nightly sweep is not running', v_n)::text;
  else
    raise notice 'ok  no record over thirty days has a manual onboarding item open';
  end if;

  -- The job that keeps it that way.
  perform 1 from cron.job where jobname = 'zion-onboarding-sweep' and active;
  if not found then
    failures := failures || 'FAILED: zion-onboarding-sweep is not scheduled and active, so the thirty-day rule is a one-off after all'::text;
  else
    raise notice 'ok  the thirty-day sweep is scheduled and switched on';
  end if;

  if array_length(failures, 1) > 0 then
    raise exception using errcode = 'ZZ001',
      message = format('%s case(s) failed: %s', array_length(failures, 1), array_to_string(failures, ' | '));
  end if;

  raise notice '--- ONBOARDING CLOSES AND LEAVING HANDS ON: VERIFIED ---';
end $$;

rollback;
