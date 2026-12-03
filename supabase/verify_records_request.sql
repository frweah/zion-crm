-- Zion Vocational Rehab CRM — answering a records request
--
-- The claim is completeness, and completeness is the hard thing to test:
-- everything held about a person has to be in the bundle, and "everything"
-- grows every time a table is added. So this checks two different things.
--
--   That what is there, is there. A client with something in every corner of
--   the system comes back with all of it.
--
--   That nothing has been added since without being included. Every table in
--   the schema that holds a client_id is either in the bundle or on a written
--   list of the ones that deliberately are not — so the next table somebody
--   adds fails this script rather than quietly going missing from the answer
--   to a legal request.
--
-- And the rest: only Admin, and producing one is logged before a single field
-- is returned.
--
-- Runs inside a transaction that is rolled back.

begin;

do $$
declare
  v_admin    uuid;
  v_adm_uid  uuid;
  v_other    uuid;
  v_oth_uid  uuid;
  v_role     text;
  v_client   uuid;
  v_auth     uuid;
  v_employer uuid; v_lead uuid; v_match uuid;
  v_before   bigint;
  v_bundle   jsonb;
  v_count    int;
  v_missing  text[] := '{}';
  v_tbl      text;
  failures   text[] := '{}';

  -- Which section of the bundle each table's rows come out in. The sections
  -- are named for people rather than for tables — work_sessions appear under
  -- "service hours", mail_log under "email" — so the mapping is written down
  -- rather than guessed at. The first version of this check tried to match
  -- the names to each other and reported eight tables missing that were all
  -- present; a heuristic that cries wolf about a legal obligation is worse
  -- than no check.
  covered constant text[] := array[
    'clients=client',
    'client_private=restricted_details',
    'intakes=intake',
    'client_stage_history=stage_history',
    'notes=notes',
    'contact_log=counselor_contacts',
    'tasks=tasks',
    'authorizations=authorizations',
    -- The authorization is the bill (§§1, 10), so the billing section is
    -- its own history. There is no invoice and no billing item to disclose.
    'authorization_events=billing',
    -- What the client asked for in their own portal and what they wrote
    -- there. Their own words about themselves, so a records request that
    -- left them out would be incomplete (0228).
    'portal_requests=portal_requests',
    'portal_resumes=portal_resume',
    'practice_form_entries=practice_forms',
    -- The ledger postings that name the person (0145), in words rather than
    -- in debits and credits.
    'journal_lines=books',
    'work_sessions=service_hours',
    'forms=forms',
    'placements=placements',
    'lead_matches=jobs_applied_for',
    -- What they said about each of those places, in their own words, from
    -- their reply to the Friday text (0387-0391).
    'application_feedback=what_they_said_about_places',
    'calendar_events=appointments',
    'sms_messages=texts',
    -- Every call either way, and the message they left (0394, 0398). A
    -- voicemail is the client's own voice asking the practice something,
    -- which is the clearest case there is for something belonging in their
    -- record. `staff_voice_presence` is not here and does not need to be: it
    -- holds a member of staff and a timestamp and no client at all.
    'voice_calls=calls',
    'sms_consent_events=texting_consent',
    -- The other spellings of their own name (0303): held so a warrant or an
    -- invoice under one of them finds the record, and theirs to see.
    'client_aliases=other_spellings',
    -- The invoices sent about them (0306), with the services on each.
    'invoices=invoices',
    -- What was noticed and not yet filed (0317). Deliberately not on the
    -- client's record - that is what keeps an unconfirmed item out of a
    -- report - and still something the practice holds with this client's
    -- name against it, including the ones somebody discarded, because those
    -- rows stay so the sweep does not offer them again.
    'to_file=noticed_not_filed',
    'mail_log=email',
    -- Texts, web chats and staff threads about the client (0104).
    'conversations=conversations',
    'attachments=files',
    'access_log=who_read_this_record',
    'portal_accounts=portal_access',
    'portal_consents=portal_consent',
    'portal_activity=portal_activity',
    -- The reports about this person: the month the practice signs and sends to
    -- the counselor, and the weeks it is assembled from (0260, 0263).
    'client_weekly_reports=weekly_reports',
    -- The five templates share one table since 0276, and the section says
    -- which of them each report is - a bundle that called a Job Coaching
    -- Update a monthly report would misdescribe what it hands over.
    'client_reports=reports',
    -- The numbers besides the one texts go to, and the people around them
    -- (0330). A contact's name, relationship and number are held because of
    -- this client, so they are as much the client's data as their own.
    'client_phones=other_numbers',
    'client_contacts=contacts',
    -- The weekly updates drafted about them, sent or not (0338). A text the
    -- practice wrote about this client and sent to their phone is plainly
    -- theirs; so is one it drafted and decided not to send, and the reason.
    'weekly_updates=weekly_updates',
    -- The recordings of meetings with them, and what was made of them
    -- (0344). A recording of a client talking about their own life is
    -- theirs, and so is a machine's transcript of it - including one nobody
    -- confirmed, because the practice holds it either way.
    'recordings=recordings',
    -- Who pays for them, in billing order, and which office the bills
    -- go to (0410). Held because of this client, so it is theirs, and a
    -- payer that has been dated out is disclosed with the current one.
    'payers=who_pays'
  ];

  -- Tables carrying a client_id that are deliberately not in a bundle, each
  -- with the reason. Anything in neither list is a hole.
  skipped constant text[] := array[
    'notifications',         -- our own nagging, not the client's record
    'expenses',              -- a staff member's mileage claim, not their file
    'inbox_documents',       -- plumbing; the filed copy is in attachments
    /*
     * A line on somebody's end-of-day report (0211).
     *
     * Skipped for the same reason as inbox_documents: the filed copy is
     * already in the bundle. Submitting a day writes every line that names a
     * client to that client's contact log, description and notes and all, and
     * contact_log is disclosed as counselor_contacts above. Disclosing both
     * would hand the client the same sentence twice.
     *
     * And a line that has not been submitted is a draft of a day somebody has
     * not finished writing. The practice discloses what it recorded, not what
     * a member of staff had half-typed at four o'clock.
     *
     * If that reasoning ever stops holding - if a line starts carrying
     * something the contact log does not - this is the line to delete, and
     * the check will say so.
     */
    'staff_day_lines',
    'inbox_folder_map',      -- a folder name on somebody's PC
    'work_session_timers',   -- a running stopwatch, gone in an hour
    'legal_holds',           -- about the record rather than in it
    'retention_dispositions',
    'records_requests',      -- the request, not the record
    -- Which records a staff member had open lately, so the search box can
    -- offer them (0109). It is staff navigation, not anything about the
    -- client: it holds no fact about them that is not already on the record,
    -- and the reads that are disclosable - somebody opening the restricted
    -- tier - are in access_log, which is in the bundle above.
    'client_recents',
    /**
     * What staff did to a client's documents - added, renamed, redated,
     * removed - and who did it (0202).
     *
     * Out of the bundle, and the reason is worth reading rather than taking
     * on trust, because it cuts both ways. The documents themselves are
     * disclosed, in the files section. This is the handling record on top of
     * them, and access_log - who opened the restricted tier - *is* in the
     * bundle, so "the practice's own handling is disclosable" is already the
     * house position for reads.
     *
     * It is skipped because extending that to writes is the practice's call
     * and not a thing to decide while adding an upload button. Nothing is
     * lost by waiting: the rows are kept, append-only, and can be added to a
     * section whenever somebody says they should be.
     */
    'client_document_events',
    /**
     * Corrections the practice made to its own filing, and why (0267).
     *
     * This one sat on the line for a while. Three sentences for and against.
     *
     * For: a correction is often the most useful thing on a record. The first
     * entries in it say a referral spent four days filed under a name read off
     * the wrong line of a form, which somebody might well want to know.
     *
     * Against, and the reason it is here: what the column holds is the
     * practice's account of its own mistake, in the practice's own terms. The
     * entries written on 29 October name a function, a migration number and a
     * polling interval. "A person reads about their work, not about ours" is
     * the house rule, and a bundle that hands a client a paragraph about
     * intake_referral has broken it.
     *
     * And nothing about the client is lost by leaving it out: every correction
     * is a correction *to* something already in the bundle, and what the bundle
     * discloses is that thing as it now correctly reads.
     *
     * If the log ever starts carrying a correction a client could not see the
     * effect of elsewhere, this is the line to delete.
     */
    'client_corrections',
    -- What the practice removed and why (0178). It can only hold somebody who
    -- no longer has a record, and a records request is one of the things that
    -- refuses the delete in the first place - so a request for a live client
    -- can never find a row here. It is the practice's account of its own
    -- decision, kept where the delete cannot reach it.
    'client_deletions',
    -- Which email a document arrived in and what the automation decided about
    -- it (0182). Plumbing, the same as inbox_documents above: what the client
    -- is entitled to is the document, which is in attachments, and the fact
    -- that the referral was received, which is in the contact log. Neither is
    -- this row.
    'intake_mail',
    /**
     * A stage change somebody asked an administrator for, and what came of it
     * (0372).
     *
     * Here rather than in a section, and this one is on the line - the owner
     * should read it rather than take it on trust.
     *
     * Against including it: an approved request has already been disclosed.
     * The move it asked for is in stage_history above, and the note on that
     * row carries both lines and both names, so the asking, the reason, the
     * decision and the decider are all in the bundle in the one place a
     * person would look for them. What is left over is a declined request -
     * a move that did not happen - written in the practice's own workflow
     * terms, which is the same argument that keeps client_corrections out.
     *
     * For including it: a decline's reason is a judgement about the person
     * ("not ready for job search"), written about them, and that is not the
     * practice's filing - it is the practice's opinion of the client, which
     * is the kind of thing a records request is for.
     *
     * Ruled by the owner on 18 November 2026: it stays out. A declined stage
     * change is an internal deliberation - two members of staff working out
     * what to do next - and not part of the client's record. What the client
     * is entitled to is what happened, and what happened is in the stage
     * history with both names on it.
     *
     * Which is the reversible half of the decision, deliberately: adding this
     * to the bundle later discloses more, and taking it back out again does
     * not undo a bundle already sent. If that ruling changes, this is the line
     * to delete, `records_request_bundle` gains a section, and the decline
     * form says above its reason box that this is part of the client's record.
     */
    'client_stage_requests',
    -- How many times the counselor has been chased (0184). What the client is
    -- entitled to is that the practice asked, which is in contact_log and in
    -- the bundle above as counselor_contacts. This is the number beside it,
    -- kept because counting prose is how something gets sent three times.
    'chase_sent',
    /**
     * A report the team left for each other, which happens to name a client
     * (0416).
     *
     * Skipped, ruled by the owner on 2 December 2026, and the reason is the
     * reason the column exists: the client link on a team file is a pointer
     * for finding, not a filing decision. A billing monthly naming eleven
     * people carries one client_id because somebody set out to find it again
     * next month, and a bundle built from that link would hand one of those
     * eleven a document about the other ten.
     *
     * And nothing about the client is lost. A document that belongs on a
     * client's record belongs on their record, where the restricted rule can
     * hold it and where the files section of this bundle already discloses
     * it. A report in this drawer is either a copy of that, or it is about
     * the practice's month rather than about the person.
     *
     * If the drawer ever becomes somewhere client documents are filed rather
     * than shared, this is the line to delete.
     */
    'team_files'
  ];
begin
  select id, user_id into v_admin, v_adm_uid from public.staff
   where role = 'Admin' and active order by created_at limit 1;
  select id, user_id, role into v_other, v_oth_uid, v_role from public.staff
   where active and role <> 'Admin' order by created_at limit 1;

  -- ── a client with something in every corner ────────────────
  insert into public.clients (name, stage, status, assigned_staff_id, agency_id)
  values ('ZZ Request Testperson', 'Job Coaching', 'Active', v_admin, 'ZZ-0001')
  returning id into v_client;

  insert into public.client_private (client_id, dob, address)
  values (v_client, date '1988-04-04', '9 ZZ Lane, Provo');

  insert into public.notes (client_id, staff_id, staff_name, text, type, method, visible_roles)
  values (v_client, v_admin, 'ZZ Admin', 'Ordinary note everybody can see.', 'Meeting', 'In person',
          array['Admin','Job Search','Reports','Billing']);

  -- The one that matters for review: written for a narrower audience.
  insert into public.notes (client_id, staff_id, staff_name, text, type, visible_roles)
  values (v_client, v_admin, 'ZZ Admin', 'Mentions a third party.', 'General',
          array['Admin']);

  insert into public.authorizations (client_id, number, service_type, total_hours, rate_type, rate, status)
  values (v_client, 'ZZ-AUTH-1', 'Job Coaching', 20, 'Hourly', 45, 'Authorized')
  returning id into v_auth;

  -- Some hours on it, so the billing section of the bundle has something to
  -- disclose. The invoice this used to insert no longer exists (§10).
  insert into public.service_entries (auth_id, date, hours)
  values (v_auth, public.practice_today() - 2, 4);

  insert into public.placements (client_id, employer, title, start_date)
  values (v_client, 'ZZ Grocery', 'Clerk', public.practice_today());

  -- An application and where it got to (0270, 0271). The statuses are reached
  -- through the application rather than through the client, so the sweep at
  -- the bottom of this script cannot see them and this fixture is what holds
  -- them in the bundle.
  insert into public.employers (name, created_by) values ('ZZ Request Employer', v_admin)
  returning id into v_employer;
  insert into public.job_leads (employer_id, title, created_by)
  values (v_employer, 'ZZ Request Position', v_admin) returning id into v_lead;
  insert into public.lead_matches (lead_id, client_id, status, created_by)
  values (v_lead, v_client, 'Saved', v_admin) returning id into v_match;
  insert into public.job_status_history (match_id, status, at, note, reported_by, reported_by_name)
  values (v_match, 'Applied', public.practice_today() - 30, 'ZQ sent the form', v_admin, 'ZZ Admin');

  insert into public.sms_messages (client_id, direction, phone, body, kind, status)
  values (v_client, 'Incoming', '+13850000000', 'Reminder about tomorrow', 'Reminder', 'Sent');

  insert into public.attachments (client_id, storage_path, filename, mime_type, category, uploaded_by)
  values (v_client, 'x/y.pdf', 'signed-96.pdf', 'application/pdf', 'Signed USOR form', v_admin);

  -- ── produced by Admin, and logged ──────────────────────────
  select count(*) into v_before from public.access_log;

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_adm_uid, 'role', 'authenticated')::text, true);

  v_bundle := public.records_request_bundle(v_client, 'Asked for by the client');

  -- `is distinct from` rather than `not (... = ...)`, which is null and so
  -- falsy when the section is missing altogether - the fault this was written
  -- for fell through to the branch below and reported the wrong thing.
  if v_bundle->'jobs_applied_for'->0->'statuses'->0->>'status' is distinct from 'Applied' then
    failures := failures || 'FAILED: the bundle discloses an application and not where it got to'::text;
  elsif v_bundle->'jobs_applied_for'->0->'statuses'->0->>'reported_by' is null then
    failures := failures || 'FAILED: the disclosed statuses do not say who reported them'::text;
  else
    raise notice 'ok  an application is disclosed with every status it has been through';
  end if;

  if (select count(*) from public.access_log) <> v_before + 1 then
    failures := failures || 'FAILED: gathering a whole record wrote nothing to the access log'::text;
  else
    raise notice 'ok  gathering a record is logged, like any other read of it';
  end if;

  if (select subject from public.access_log order by id desc limit 1) <> 'Records request' then
    failures := failures || 'FAILED: the log does not say a records request is what happened'::text;
  else
    raise notice 'ok  and the log says what it was, not just that something was read';
  end if;

  -- ── everything is in it ────────────────────────────────────
  if v_bundle->'client'->>'name' is distinct from 'ZZ Request Testperson' then
    failures := failures || 'FAILED: the client themselves is not in the bundle'::text;
  elsif v_bundle->'restricted_details'->>'dob' is null then
    failures := failures || 'FAILED: the date of birth was left out of a request for everything'::text;
  else
    raise notice 'ok  the record and the restricted details are both in it';
  end if;

  for v_tbl, v_count in
    select * from (values
      ('notes', jsonb_array_length(v_bundle->'notes')),
      ('authorizations', jsonb_array_length(v_bundle->'authorizations')),
      ('billing', jsonb_array_length(v_bundle->'billing')),
      ('placements', jsonb_array_length(v_bundle->'placements')),
      ('texts', jsonb_array_length(v_bundle->'texts')),
      ('files', jsonb_array_length(v_bundle->'files')),
      ('stage_history', jsonb_array_length(v_bundle->'stage_history'))
    ) as t(name, n)
  loop
    if v_count = 0 then
      failures := failures || format('FAILED: %s was empty in the bundle but has rows', v_tbl);
    end if;
  end loop;
  if failures = '{}' then
    raise notice 'ok  notes, authorizations, billing, placements, texts, files and stage history are all present';
  end if;

  -- The restricted note is in it. A records request answered with only the
  -- notes that were comfortable to hand over is not answered — the judgement
  -- about what may be disclosed belongs to the person reviewing it, and they
  -- cannot make it about something they were never shown.
  if not (v_bundle->'notes')::text like '%Mentions a third party%' then
    failures := failures || 'FAILED: a note visible only to Admin was quietly left out'::text;
  else
    raise notice 'ok  a note written for one role only is included — and carries who could see it';
  end if;

  if not (v_bundle->'notes')::text like '%visible_roles%' then
    failures := failures || 'FAILED: nothing marks which notes were written for a narrow audience'::text;
  else
    raise notice 'ok  — which is what tells the reviewer where to look twice before disclosing';
  end if;

  -- ── nothing has been added and forgotten ───────────────────
  -- The test that will still be working in a year. Every table holding a
  -- client_id must be in the bundle or on the written list of exclusions.
  -- Every mapped section actually exists in what came back. A key renamed in
  -- the function and not here would otherwise leave the list looking complete.
  for v_tbl in select split_part(x, '=', 2) from unnest(covered) x loop
    if not (v_bundle ? v_tbl) then
      failures := failures || format('FAILED: the bundle has no section called "%s"', v_tbl);
    end if;
  end loop;

  -- And every table holding client data is on one list or the other, so the
  -- next one somebody adds fails here rather than quietly going missing from
  -- the answer to a legal request.
  for v_tbl in
    select c.relname from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r'
       and (exists (select 1 from pg_attribute a
                     where a.attrelid = c.oid and a.attname = 'client_id' and not a.attisdropped)
            or c.relname = 'clients')
       and not (c.relname = any (skipped))
     order by c.relname
  loop
    if not exists (select 1 from unnest(covered) x where split_part(x, '=', 1) = v_tbl) then
      v_missing := v_missing || v_tbl;
    end if;
  end loop;

  if array_length(v_missing, 1) > 0 then
    failures := failures || format(
      'FAILED: %s hold(s) client data and are in no section of the bundle: %s. Add them, or add them to the skipped list with a reason.',
      array_length(v_missing, 1), array_to_string(v_missing, ', '));
  else
    raise notice 'ok  every table holding client data is either in the bundle or listed as deliberately out';
  end if;

  -- ── who may produce one ────────────────────────────────────
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_oth_uid, 'role', 'authenticated')::text, true);

  begin
    v_bundle := public.records_request_bundle(v_client, 'curiosity');
    failures := failures || format('FAILED: %s produced a complete client record', v_role);
  exception when insufficient_privilege then
    raise notice 'ok  only Admin gathers a record — it is a disclosure decision, not a report';
  end;

  select count(*) into v_count from public.records_requests;
  if v_count <> 0 then
    failures := failures || format('FAILED: %s can read who has asked for records', v_role);
  else
    raise notice 'ok  and only Admin sees who has asked';
  end if;

  -- ── a request that arrived, arrived ────────────────────────
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_adm_uid, 'role', 'authenticated')::text, true);

  insert into public.records_requests (client_id, client_name, requested_by, created_by)
  values (v_client, 'ZZ Request Testperson', 'The client', v_admin);

  delete from public.records_requests where client_id = v_client;
  get diagnostics v_count = row_count;
  if v_count <> 0 then
    failures := failures || 'FAILED: a records request was deleted'::text;
  else
    raise notice 'ok  a request cannot be deleted — "we were asked and did nothing" stays visible';
  end if;

  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);

  if failures = '{}' then
    raise notice '';
    raise notice '--- RECORDS REQUEST VERIFIED ---';
  else
    raise notice '';
    raise notice '%  PROBLEM(S):', array_length(failures, 1);
    raise exception '%', array_to_string(failures, E'\n');
  end if;
end $$;

rollback;
