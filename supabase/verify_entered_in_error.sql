-- An application entered in error (0421)
--
-- What has to hold:
--
--   An application marked as entered in error is gone from everything that
--   counts or shows applications - the client's status history, their
--   timeline, what is next for them, when anything last happened, the clients
--   board, the Friday text's counts and its list, and what is next to do.
--
--   It is not gone from the record. client_job_history still returns it and
--   says when it was marked and by whom, which is what the Admin Removed list
--   on the client's record reads.
--
--   Who marked it and when are the database's answer. A screen sending a date
--   of its own, or somebody else's name, is overruled.
--
--   It stays marked for everybody but Admin, who can put one back (0423).
--   Nothing arrives already marked.
--
--   Whoever may record a job search may mark one. A Billing seat cannot, even
--   for a client assigned to them: the application status rule admits assigned
--   staff and this one does not, and that was the ruling (owner, 3 December
--   2026) - the existing five-role rule, no new access rule.
--
--   The interview it booked is taken off the calendar and out of the task
--   list, because a reminder left behind is a text the practice sends a client
--   about a job nobody applied for.
--
--   Marking one writes no note and no contact-log line. log_lead_match fires
--   on status, and a mistake must not land in a month's job-search activity.
--
-- Every reader is asked twice, before the mark and after it. A reader that
-- came back empty either way would otherwise pass this script while hiding
-- everything, and the first draft of it did: "what is next for this client"
-- read the right answer for the wrong reason, because the kept application's
-- own reminder fell on the same day as the mistaken one's interview. The two
-- applications are now on two employers whose names are not each other's
-- prefix, and the assertions name the employer rather than the date.
--
-- report_board_rows is the one reader with the same clause that is not asked
-- here: getting a fixture onto the monthly report means an authorization, a
-- template and a form, and verify_reports_board already builds that and would
-- fail if the clause had broken the function.
--
-- Everything is rolled back.

begin;

do $$
declare
  v_searcher uuid; v_searcher_uid uuid := gen_random_uuid();
  v_biller   uuid; v_biller_uid   uuid := gen_random_uuid();
  v_client uuid; v_employer uuid; v_kept_employer uuid;
  v_lead uuid; v_kept_lead uuid; v_third_lead uuid;
  v_match uuid; v_kept uuid;
  v_today date;
  v_n integer; v_at timestamptz; v_by uuid;
  v_facts jsonb; v_date date; v_title text; v_found boolean;
  v_log_before integer; v_notes_before integer;
  -- What each reader said before anything was marked.
  b_status integer; b_activity integer; b_next_up text; b_last date;
  b_last_for date; b_applied integer; b_next_interview date; b_list integer;
  b_steps integer; b_board integer; b_tasks integer; b_events integer;
  failures text[] := '{}';
begin
  v_today := public.practice_today();

  -- ── the people ─────────────────────────────────────────────
  insert into public.staff (name, email, role, active)
  values ('ZZ Void Searcher', 'zz-void-searcher@example.test', 'Job Search', true)
  returning id into v_searcher;
  -- Billing is the active role outside can_record_job_search, and the client
  -- below is assigned to them, which is the pair the access rule turns on.
  insert into public.staff (name, email, role, active)
  values ('ZZ Void Biller', 'zz-void-biller@example.test', 'Billing', true)
  returning id into v_biller;

  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (v_searcher_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'zz-void-searcher@example.test', '{}', '{}', now(), now()),
         (v_biller_uid,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'zz-void-biller@example.test',   '{}', '{}', now(), now());

  -- ── the client and two applications ────────────────────────
  insert into public.clients (name, stage, status, assigned_staff_id)
  values ('ZZ Void Client', 'Job Search', 'Active', v_biller) returning id into v_client;

  insert into public.employers (name, created_by)
  values ('ZZ Void Employer', v_searcher) returning id into v_employer;
  insert into public.employers (name, created_by)
  values ('ZZ Void Kept Employer', v_searcher) returning id into v_kept_employer;

  insert into public.job_leads (employer_id, title, created_by)
  values (v_employer, 'ZZ Void Position', v_searcher) returning id into v_lead;
  insert into public.job_leads (employer_id, title, created_by)
  values (v_kept_employer, 'ZZ Void Kept Position', v_searcher) returning id into v_kept_lead;
  -- A third opening, for the one insert below that has to be refused by the
  -- rule rather than by the unique index on (client, opening). With the rule
  -- taken away on purpose, that insert was refused anyway - by the index - and
  -- took the whole script down with an error nobody had written a sentence
  -- for, which is what made the first fault injection look like a check that
  -- cannot fail.
  insert into public.job_leads (employer_id, title, created_by)
  values (v_employer, 'ZZ Void Third Position', v_searcher) returning id into v_third_lead;

  -- The one to be marked. Its interview is this week, so it is what is next to
  -- do; its follow-up is after everything else, so it is when anything last
  -- happened. Both answers have to move when it is marked.
  insert into public.lead_matches (client_id, lead_id, status, applied_on, interview_on, follow_up_on, created_by)
  values (v_client, v_lead, 'Applied', v_today, v_today + 2, v_today + 20, v_searcher)
  returning id into v_match;

  insert into public.lead_matches (client_id, lead_id, status, applied_on, interview_on, created_by)
  values (v_client, v_kept_lead, 'Applied', v_today, v_today + 10, v_searcher)
  returning id into v_kept;

  insert into public.job_status_history (match_id, status, at, reported_by, reported_by_name, automatic)
  values (v_match, 'Applied', v_today, v_searcher, 'ZZ Void Searcher', false);

  -- Putting an application forward writes a note and a contact-log line of its
  -- own (log_lead_match), so the question is not whether there are any but
  -- whether marking one adds to them.
  select count(*) into v_log_before from public.contact_log where client_id = v_client;
  select count(*) into v_notes_before from public.notes where client_id = v_client;

  -- ── what every reader says first ───────────────────────────
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_searcher_uid, 'role', 'authenticated')::text, true);

  select count(*) into b_status from public.client_application_status where match_id = v_match;
  select count(*) into b_activity from public.client_activity where ref_id = v_match;
  select title into b_next_up from public.client_next_up where client_id = v_client;
  select max(last_activity_at)::date into b_last from public.client_last_activity where client_id = v_client;
  select max(last_activity_at)::date into b_last_for from public.client_last_activity_for(array[v_client]);
  v_facts := public.weekly_update_facts(v_client, v_today - 7, v_today);
  b_applied := (v_facts->>'applied')::integer;
  b_next_interview := (v_facts->>'interview_next')::date;
  select count(*) into b_list from public.weekly_update_list(v_client, v_today - 7, v_today);
  select count(*) into b_steps from public.next_steps('client', null, v_client) s
   where s.what like '%ZZ Void Employer%';
  select coalesce(max(applied_7d), 0), bool_or(true) into b_board, v_found
    from public.clients_board_rows(v_today) b where b.client_id = v_client;
  if not coalesce(v_found, false) then
    failures := failures || 'FAILED: the fixture is not on the clients board, so nothing it says about the board means anything'::text;
  end if;
  select count(*) into b_tasks from public.tasks where source_match_id = v_match and status = 'Open';
  select count(*) into b_events from public.calendar_events where source_match_id = v_match;

  -- Each of those has to have found the mistake, or the assertion after the
  -- mark is a question about an empty table.
  if b_status = 0 or b_activity = 0 or b_next_up not like '%ZZ Void Employer%'
     or b_last is distinct from v_today + 20 or b_last_for is distinct from v_today + 20
     or b_applied <> 2 or b_next_interview is distinct from v_today + 2 or b_list <> 2
     or b_steps = 0 or b_board <> 2 or b_tasks = 0 or b_events = 0 then
    failures := failures || format(
      'FAILED: the fixture is not what the assertions need - history %s, timeline %s, next up %s, last %s/%s, applied %s, next interview %s, listed %s, steps %s, board %s, tasks %s, events %s',
      b_status, b_activity, coalesce(b_next_up, 'nothing'), b_last, b_last_for,
      b_applied, b_next_interview, b_list, b_steps, b_board, b_tasks, b_events);
  end if;

  -- ── a Billing seat cannot mark one ─────────────────────────
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_biller_uid, 'role', 'authenticated')::text, true);

  update public.lead_matches set in_error_at = now(), in_error_by = v_biller where id = v_match;
  select count(*) into v_n from public.lead_matches
   where id = v_match and in_error_at is not null;
  if v_n > 0 then
    failures := failures || 'FAILED: a Billing seat marked an application as entered in error'::text;
  else
    raise notice 'ok  a Billing seat cannot mark an application as entered in error';
  end if;

  -- ── the searcher marks it, and is not asked who or when ────
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_searcher_uid, 'role', 'authenticated')::text, true);

  -- A date from the last century and somebody else's name, both sent on
  -- purpose. Neither is what the row ends up holding.
  update public.lead_matches
     set in_error_at = timestamptz '2001-01-01 00:00+00', in_error_by = v_biller
   where id = v_match;

  select in_error_at, in_error_by into v_at, v_by
    from public.lead_matches where id = v_match;
  if v_at is null then
    failures := failures || 'FAILED: a Job Search seat could not mark an application as entered in error'::text;
  elsif v_at < now() - interval '5 minutes' then
    failures := failures || format('FAILED: the mark kept the date it was sent (%s)', v_at);
  elsif v_by is distinct from v_searcher then
    failures := failures || 'FAILED: the mark kept the name it was sent rather than the person who did it'::text;
  else
    raise notice 'ok  who marked it and when are the database''s answer, not the screen''s';
  end if;

  -- ── it stays marked, for the seat that marked it ───────────
  --
  -- Admin can put one back (0423, owner, 4 December 2026) and nobody else
  -- can, which is still what the claims here are: the Job Search seat that
  -- marked it. The refusal moved with the rule - it is the access sentence
  -- now rather than the paired-null one - and verify_putting_it_back asks the
  -- other half.
  begin
    update public.lead_matches set in_error_at = null, in_error_by = null where id = v_match;
    failures := failures || 'FAILED: the seat that marked an application could unmark it'::text;
  exception when insufficient_privilege then
    raise notice 'ok  a mark cannot be undone by whoever made it';
  end;

  -- A day later, which is a different value: re-sending the same instant
  -- inside one transaction changes nothing and is not refused.
  begin
    update public.lead_matches set in_error_at = now() + interval '1 day' where id = v_match;
    failures := failures || 'FAILED: a mark can be re-dated'::text;
  exception when check_violation then
    raise notice 'ok  a mark cannot be re-dated';
  end;

  -- Half a mark is no mark. The paired-null check is what says so.
  begin
    update public.lead_matches set in_error_by = v_searcher where id = v_kept;
    failures := failures || 'FAILED: an application can say who marked it without saying when'::text;
  exception when check_violation then
    raise notice 'ok  an application cannot say who without saying when';
  end;

  begin
    insert into public.lead_matches (client_id, lead_id, status, created_by, in_error_at, in_error_by)
    values (v_client, v_third_lead, 'Saved', v_searcher, now(), v_searcher);
    failures := failures || 'FAILED: an application can arrive already marked as entered in error'::text;
  exception
    when check_violation then
      raise notice 'ok  nothing arrives already marked';
    when others then
      failures := failures || format(
        'FAILED: an application arriving marked was refused by something other than the rule (%s)', sqlstate);
  end;

  -- ── and what every reader says now ─────────────────────────
  select count(*) into v_n from public.client_application_status where match_id = v_match;
  if v_n > 0 then
    failures := failures || 'FAILED: the status history of a mistaken application is still on the record'::text;
  end if;

  select count(*) into v_n from public.client_activity where ref_id = v_match;
  if v_n > 0 then
    failures := failures || format('FAILED: %s line(s) for a mistaken application are still on the timeline', v_n);
  end if;

  select title into v_title from public.client_next_up where client_id = v_client;
  if coalesce(v_title, '') like '%ZZ Void Employer%' then
    failures := failures || format('FAILED: what is next for this client is still the mistake (%s)', v_title);
  end if;

  select max(last_activity_at)::date into v_date from public.client_last_activity where client_id = v_client;
  if v_date is distinct from v_today + 10 then
    failures := failures || format('FAILED: the last activity reads %s where the kept application is the latest thing at %s',
                                   coalesce(v_date::text, 'nothing'), v_today + 10);
  end if;

  select max(last_activity_at)::date into v_date
    from public.client_last_activity_for(array[v_client]);
  if v_date is distinct from v_today + 10 then
    failures := failures || format('FAILED: the clients list says the last activity was %s',
                                   coalesce(v_date::text, 'nothing'));
  end if;

  v_facts := public.weekly_update_facts(v_client, v_today - 7, v_today);
  if (v_facts->>'applied')::integer is distinct from 1 then
    failures := failures || format('FAILED: the Friday text counts %s application(s) where one was a mistake',
                                   v_facts->>'applied');
  end if;
  if (v_facts->>'interview_next')::date is distinct from v_today + 10 then
    failures := failures || format('FAILED: the Friday text names the next interview as %s',
                                   coalesce(v_facts->>'interview_next', 'nothing'));
  end if;

  select count(*) into v_n from public.weekly_update_list(v_client, v_today - 7, v_today);
  if v_n is distinct from 1 then
    failures := failures || format('FAILED: the Friday text lists %s application(s)', v_n);
  end if;

  select count(*) into v_n from public.next_steps('client', null, v_client) s
   where s.what like '%ZZ Void Employer%';
  if v_n > 0 then
    failures := failures || format('FAILED: %s next step(s) still name the mistake', v_n);
  end if;

  select coalesce(max(applied_7d), 0) into v_n
    from public.clients_board_rows(v_today) b where b.client_id = v_client;
  if v_n is distinct from 1 then
    failures := failures || format('FAILED: the clients board counts %s application(s) this week', v_n);
  end if;

  -- ── and the one reader that keeps it ───────────────────────
  select count(*) into v_n from public.client_job_history
   where match_id = v_match and in_error_at is not null and in_error_by = v_searcher;
  if v_n is distinct from 1 then
    failures := failures || 'FAILED: the record cannot say that this application was entered in error'::text;
  else
    raise notice 'ok  the application is gone from every count and still in the record';
  end if;

  -- ── the reminders it booked ────────────────────────────────
  perform set_config('role', 'postgres', true);

  select count(*) into v_n from public.tasks
   where source_match_id = v_match and status = 'Open';
  if v_n > 0 then
    failures := failures || format('FAILED: %s reminder(s) for a mistaken application are still open', v_n);
  end if;

  select count(*) into v_n from public.calendar_events
   where source_match_id = v_match
     and coalesce(push_state, '') <> 'To remove';
  if v_n > 0 then
    failures := failures || format('FAILED: %s appointment(s) for a mistaken application are still on the calendar', v_n);
  else
    raise notice 'ok  the interview it booked is off the calendar and out of the task list';
  end if;

  -- ── and it wrote nothing anybody counts ────────────────────
  select count(*) into v_n from public.contact_log where client_id = v_client;
  if v_n is distinct from v_log_before then
    failures := failures || format('FAILED: marking an application wrote %s contact-log line(s)',
                                   v_n - v_log_before);
  end if;

  select count(*) into v_n from public.notes where client_id = v_client;
  if v_n is distinct from v_notes_before then
    failures := failures || format('FAILED: marking an application wrote %s note(s)', v_n - v_notes_before);
  else
    raise notice 'ok  marking an application writes nothing a month is counted from';
  end if;

  -- ── a deletion still behaves ───────────────────────────────
  --
  -- The reminder trigger now reads new.in_error_at, and it fires on DELETE
  -- too, where there is no new row at all. Asked rather than assumed.
  delete from public.lead_matches where id = v_kept;
  select count(*) into v_n from public.calendar_events
   where source_match_id = v_kept and coalesce(push_state, '') <> 'To remove';
  if v_n > 0 then
    failures := failures || 'FAILED: deleting an application left its appointment on the calendar'::text;
  else
    raise notice 'ok  deleting an application still clears what it booked';
  end if;

  if array_length(failures, 1) > 0 then
    raise exception '%', array_to_string(failures, E'\n');
  end if;
  raise notice '--- AN APPLICATION ENTERED IN ERROR VERIFIED ---';
end $$;

rollback;
