-- Putting an application back (0423)
--
-- What has to hold:
--
--   Admin can put an application that was marked as entered in error back on
--   the board, and nobody else can - not even the person who marked it, who
--   may mark one and may not unmark it (owner, 4 December 2026).
--
--   Putting it back clears both columns. Half a mark is no mark, and the
--   screen has no field for the second one, so the trigger clears it rather
--   than letting the paired-null check refuse the row.
--
--   What happened is logged rather than kept on the row, because clearing the
--   row is the whole point. Both halves are written - the mark and the
--   put-back - with who did it taken from whoever is asking and when from the
--   clock, never from what was sent.
--
--   The log is a record: added to, never changed or removed, and not writable
--   by hand by anybody signed in.
--
--   The log is Admin's to read. The two columns on the row stay readable by
--   every active staff member; the log is only shown on the Removed list,
--   which is Admin's.
--
--   The line under Removed names the job and who put it back, and it is the
--   log's own policy that gates it - which is only true while the view reads
--   as the person reading it rather than as its owner.
--
--   The application comes back to the readers that dropped it, and its
--   interview comes back onto the calendar - the same reminder the mark took
--   away.
--
--   A put-back is not a one-way door. An application put back can be marked
--   again, and the log says all three things in the order they happened.
--
-- Everything is rolled back.

begin;

do $$
declare
  v_admin    uuid; v_admin_uid    uuid := gen_random_uuid();
  v_searcher uuid; v_searcher_uid uuid := gen_random_uuid();
  v_nobody_uid uuid := gen_random_uuid();
  v_client uuid; v_employer uuid; v_lead uuid; v_match uuid;
  v_today date;
  v_n integer; v_at timestamptz; v_by uuid; v_said text;
  v_action text; v_staff uuid; v_name text;
  b_status integer; b_events integer;
  failures text[] := '{}';
begin
  v_today := public.practice_today();

  -- ── the people ─────────────────────────────────────────────
  insert into public.staff (name, email, role, active)
  values ('ZZ Back Admin', 'zz-back-admin@example.test', 'Admin', true)
  returning id into v_admin;
  insert into public.staff (name, email, role, active)
  values ('ZZ Back Searcher', 'zz-back-searcher@example.test', 'Job Search', true)
  returning id into v_searcher;

  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (v_admin_uid,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'zz-back-admin@example.test',    '{}', '{}', now(), now()),
         (v_searcher_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'zz-back-searcher@example.test', '{}', '{}', now(), now());

  update public.staff set user_id = v_admin_uid    where id = v_admin;
  update public.staff set user_id = v_searcher_uid where id = v_searcher;

  -- ── the application ────────────────────────────────────────
  --
  -- Assigned to the searcher so the reminder has somebody to belong to: a
  -- put-back rebuilds the reminder the mark deleted, and calendar_events
  -- wants an owner for it.
  insert into public.clients (name, stage, status, assigned_staff_id)
  values ('ZZ Back ZQ Client', 'Job Search', 'Active', v_searcher) returning id into v_client;

  insert into public.employers (name, created_by)
  values ('ZQ Back Employer', v_searcher) returning id into v_employer;
  insert into public.job_leads (employer_id, title, created_by)
  values (v_employer, 'ZQ Back Position', v_searcher) returning id into v_lead;

  insert into public.lead_matches (client_id, lead_id, status, applied_on, interview_on, created_by)
  values (v_client, v_lead, 'Applied', v_today, v_today + 3, v_searcher)
  returning id into v_match;

  insert into public.job_status_history (match_id, status, at, reported_by, reported_by_name, automatic)
  values (v_match, 'Applied', v_today, v_searcher, 'ZZ Back Searcher', false);

  -- What the two readers said before any of this, so the assertions after the
  -- put-back are not questions about an empty table.
  select count(*) into b_status from public.client_application_status where match_id = v_match;
  select count(*) into b_events from public.calendar_events where source_match_id = v_match;
  if b_status = 0 or b_events = 0 then
    failures := failures || format(
      'FAILED: the fixture is not what the assertions need - history %s, reminders %s', b_status, b_events);
  end if;

  -- ── the searcher marks it ──────────────────────────────────
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_searcher_uid, 'role', 'authenticated')::text, true);

  update public.lead_matches set in_error_at = now(), in_error_by = v_searcher where id = v_match;

  -- ── and cannot unmark it ───────────────────────────────────
  begin
    update public.lead_matches set in_error_at = null where id = v_match;
    failures := failures || 'FAILED: a Job Search seat put a removed job back'::text;
  exception when insufficient_privilege then
    raise notice 'ok  the seat that marked one cannot put it back';
  end;

  -- Nor can an identity with no staff row behind it at all - and that one is
  -- refused a row earlier than the trigger. `lead_matches_update` admits the
  -- five roles, so a seat with none of them updates no rows at all: no
  -- exception, nothing changed. The first draft read that silence as the
  -- put-back going through and said so.
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_nobody_uid, 'role', 'authenticated')::text, true);
  begin
    update public.lead_matches set in_error_at = null where id = v_match;
    get diagnostics v_n = row_count;
    if v_n > 0 then
      failures := failures || 'FAILED: somebody with no staff row put a removed job back'::text;
    else
      raise notice 'ok  an identity with no staff row cannot put one back - no row to update';
    end if;
  exception when insufficient_privilege then
    raise notice 'ok  an identity with no staff row cannot put one back - refused';
  end;

  -- Asked as the database rather than as the seat that was just refused. A
  -- `select into` that returns no rows leaves the variable null, and that
  -- seat cannot read lead_matches either - so the question "is it still
  -- marked?" came back null and was read as "the mark is gone".
  perform set_config('role', 'none', true);
  select in_error_at into v_at from public.lead_matches where id = v_match;
  if v_at is null then
    failures := failures || 'FAILED: one of the refused put-backs went through anyway'::text;
  else
    raise notice 'ok  the job is still marked after both refusals';
  end if;
  perform set_config('role', 'authenticated', true);

  -- ── the log is Admin''s to read ────────────────────────────
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_searcher_uid, 'role', 'authenticated')::text, true);
  select count(*) into v_n from public.application_error_changes where match_id = v_match;
  if v_n <> 0 then
    failures := failures || format('FAILED: a Job Search seat reads %s line(s) of the log', v_n);
  else
    raise notice 'ok  the log is not readable by a Job Search seat';
  end if;

  -- Nor writable by hand, by them or by anybody else signed in. A log
  -- somebody can type a line into says what they typed, not what happened.
  begin
    insert into public.application_error_changes (match_id, action, staff_id, staff_name)
    values (v_match, 'Put back', v_admin, 'ZZ Back Admin');
    failures := failures || 'FAILED: a line can be written into the log by hand'::text;
  exception when insufficient_privilege then
    raise notice 'ok  the log cannot be written into by hand';
  end;

  -- ── Admin puts it back ─────────────────────────────────────
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin_uid, 'role', 'authenticated')::text, true);

  select count(*) into v_n from public.application_error_changes where match_id = v_match;
  if v_n <> 1 then
    failures := failures || format('FAILED: Admin reads %s line(s) of the log where the mark is one', v_n);
  else
    raise notice 'ok  Admin reads the log';
  end if;

  -- The screen sends the one column, because that is the field it has. If the
  -- trigger stops clearing the other one, the paired-null check refuses the
  -- row - and with the fault put back, that refusal came out as the
  -- constraint's own name rather than as anything a person could act on. A
  -- script that dies in somebody else's words is a script nobody can read.
  begin
    update public.lead_matches set in_error_at = null where id = v_match;
  exception when check_violation then
    failures := failures ||
      'FAILED: putting it back left the row half marked, and the paired-null rule refused it'::text;
  end;

  select in_error_at, in_error_by into v_at, v_by from public.lead_matches where id = v_match;
  if v_at is not null then
    failures := failures || 'FAILED: Admin could not put a removed job back'::text;
  elsif v_by is not null then
    failures := failures || 'FAILED: the job came back still saying who had marked it'::text;
  else
    raise notice 'ok  Admin puts one back, and both columns go with it';
  end if;

  -- ── what the log says ──────────────────────────────────────
  select count(*) into v_n from public.application_error_changes where match_id = v_match;
  if v_n <> 2 then
    failures := failures || format('FAILED: the log says %s of the two things that happened', v_n);
  end if;

  select action, staff_id, staff_name, at
    into v_action, v_staff, v_name, v_at
    from public.application_error_changes
   where match_id = v_match order by seq limit 1;
  if v_action is distinct from 'Marked' or v_staff is distinct from v_searcher then
    failures := failures || format('FAILED: the first line of the log says %s by %s', v_action, coalesce(v_name, 'nobody'));
  elsif v_name is distinct from 'ZZ Back Searcher' then
    failures := failures || format('FAILED: the log does not say who marked it (%s)', coalesce(v_name, 'nobody'));
  elsif v_at < now() - interval '5 minutes' then
    failures := failures || format('FAILED: the mark was logged at %s', v_at);
  else
    raise notice 'ok  the log says who marked it and when';
  end if;

  select action, staff_id, staff_name, at
    into v_action, v_staff, v_name, v_at
    from public.application_error_changes
   where match_id = v_match order by seq desc limit 1;
  if v_action is distinct from 'Put back' or v_staff is distinct from v_admin then
    failures := failures || format('FAILED: the last line of the log says %s by %s', v_action, coalesce(v_name, 'nobody'));
  elsif v_name is distinct from 'ZZ Back Admin' then
    failures := failures || format('FAILED: the log does not say who put it back (%s)', coalesce(v_name, 'nobody'));
  else
    raise notice 'ok  the log says who put it back';
  end if;

  -- ── the line under Removed ─────────────────────────────────
  --
  -- What Admin reads on the client's record (0424). The log holds a match_id
  -- and nothing else, so the view is what makes the line name the job.
  select count(*) into v_n from public.client_put_backs where client_id = v_client;
  if v_n <> 1 then
    failures := failures || format('FAILED: the put-back list says %s line(s) where one job was put back', v_n);
  else
    select employer_name, staff_name into v_said, v_name
      from public.client_put_backs where client_id = v_client;
    if v_said is distinct from 'ZQ Back Employer' or v_name is distinct from 'ZZ Back Admin' then
      failures := failures || format('FAILED: the put-back line says %s put back by %s',
        coalesce(v_said, 'nothing'), coalesce(v_name, 'nobody'));
    else
      raise notice 'ok  the put-back line names the job and who put it back';
    end if;
  end if;

  -- And it is the log's policy that gates it, which is only true while the
  -- view reads as the person reading it. A `create or replace view` clears
  -- that option while keeping the grants (0419, 0420).
  if not exists (
    select 1 from pg_class
     where oid = 'public.client_put_backs'::regclass
       and 'security_invoker=true' = any (reloptions)
  ) then
    failures := failures || 'FAILED: the put-back list reads as its owner, so the log''s policy does not gate it'::text;
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', v_searcher_uid, 'role', 'authenticated')::text, true);
  select count(*) into v_n from public.client_put_backs where client_id = v_client;
  if v_n <> 0 then
    failures := failures || format('FAILED: a Job Search seat reads %s line(s) of the put-back list', v_n);
  else
    raise notice 'ok  the put-back list is not readable by a Job Search seat';
  end if;
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin_uid, 'role', 'authenticated')::text, true);

  -- ── the readers have it again ──────────────────────────────
  perform set_config('role', 'none', true);

  select count(*) into v_n from public.client_application_status where match_id = v_match;
  if v_n <> b_status then
    failures := failures || format(
      'FAILED: the application is back on the board but its status history says %s where it said %s', v_n, b_status);
  else
    raise notice 'ok  the application is back in its own history';
  end if;

  select count(*) into v_n from public.calendar_events where source_match_id = v_match;
  if v_n < b_events then
    failures := failures || format(
      'FAILED: the interview did not come back onto the calendar (%s where it was %s)', v_n, b_events);
  else
    raise notice 'ok  the interview is back on the calendar';
  end if;

  -- ── a put-back is not a one-way door ───────────────────────
  -- Wrapped for the same reason as the put-back above: with the put-back
  -- broken, the row is still marked here, and marking it again is refused by
  -- the rule against re-dating a mark. That refusal took the script down
  -- before it could raise the failure it had already recorded - so the one
  -- sentence a person would have read was the trigger's, about a rule that
  -- was working.
  perform set_config('role', 'authenticated', true);
  begin
    update public.lead_matches set in_error_at = now(), in_error_by = v_admin where id = v_match;
  exception when check_violation then
    failures := failures || 'FAILED: an application that came back could not be marked again'::text;
  end;

  select in_error_at, in_error_by into v_at, v_by from public.lead_matches where id = v_match;
  if v_at is null then
    failures := failures || 'FAILED: an application put back cannot be marked again'::text;
  elsif v_by is distinct from v_admin then
    failures := failures || 'FAILED: the second mark does not say who made it'::text;
  end if;

  select count(*) into v_n from public.application_error_changes where match_id = v_match;
  if v_n <> 3 then
    failures := failures || format('FAILED: the log says %s of the three things that happened', v_n);
  else
    select string_agg(action, ', ' order by seq) into v_said
      from public.application_error_changes where match_id = v_match;
    if v_said is distinct from 'Marked, Put back, Marked' then
      failures := failures || format('FAILED: the log says %s', v_said);
    else
      raise notice 'ok  the log says all three in the order they happened';
    end if;
  end if;

  -- ── and it is a record ─────────────────────────────────────
  --
  -- Asked as the owner of the table rather than as somebody signed in: a
  -- seat with no UPDATE grant is refused by the grant, which would pass this
  -- while the log was quietly editable by anything running as the database.
  perform set_config('role', 'none', true);
  begin
    update public.application_error_changes set action = 'Marked' where match_id = v_match;
    failures := failures || 'FAILED: a line of the log can be changed'::text;
  exception when insufficient_privilege then
    raise notice 'ok  a line of the log cannot be changed';
  end;

  begin
    delete from public.application_error_changes where match_id = v_match;
    failures := failures || 'FAILED: a line of the log can be removed'::text;
  exception when insufficient_privilege then
    raise notice 'ok  a line of the log cannot be removed';
  end;

  -- ── the fixture exercised the rule ─────────────────────────
  select count(*) into v_n from public.application_error_changes where match_id = v_match;
  if v_n < 3 then
    failures := failures || format(
      'FAILED: the fixture only logged %s line(s), so most of this asked nothing', v_n);
  end if;

  if array_length(failures, 1) > 0 then
    raise exception E'putting an application back:\n  - %', array_to_string(failures, E'\n  - ');
  end if;
  raise notice 'putting an application back: all ok';
end $$;

rollback;
