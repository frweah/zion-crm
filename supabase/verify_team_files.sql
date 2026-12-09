-- Zion Vocational Rehab CRM — the drawer the team shares (0416)
--
-- Team files is the one place in this system that is deliberately open to
-- everybody: a report written for a counselor is no use in the writer's
-- inbox. Which makes the questions worth asking of the database rather than
-- of the screen the opposite of the usual ones. Not "who is kept out" but:
--
--   * can every active role actually read what is in it, including a report
--     somebody else filed - because a shared drawer that is not shared is
--     just a slower email;
--
--   * is taking one down Admin's, and only Admin's (owner, 2 December 2026);
--
--   * does the warrant refusal reach this table's own text columns, or did
--     the drawer quietly become the route round 0384;
--
--   * and does the bucket refuse audio, because "no transcripts or audio" is
--     a promise the storage layer keeps or nobody does. A screen's `accept`
--     list is a suggestion; `allowed_mime_types` is the rule.
--
-- Nothing here reads a migration. Everything is asked of the live policy, the
-- live trigger and the live bucket, and everything is rolled back.

begin;

do $$
declare
  failures text[] := '{}';

  v_admin  record;
  v_filer  record;
  v_other  record;

  v_file   uuid;
  v_month  date := date_trunc('month', current_date)::date;
  v_n      integer;
  v_mimes  text[];
  v_ok     boolean;
begin
  -- ── who is asking ──────────────────────────────────────────
  select s.id, s.user_id, s.name, s.role into v_admin
    from public.staff s
   where s.active and s.user_id is not null and s.role = 'Admin'
     and not coalesce(s.is_system, false)
   order by s.created_at limit 1;

  -- Somebody who is not Admin files the report: that is who writes them.
  select s.id, s.user_id, s.name, s.role into v_filer
    from public.staff s
   where s.active and s.user_id is not null and s.role <> 'Admin'
     and not coalesce(s.is_system, false)
   order by s.created_at limit 1;

  -- And a second non-Admin seat, in a different role where there is one, to
  -- ask the question the drawer exists for: can somebody read a report they
  -- did not file.
  select s.id, s.user_id, s.name, s.role into v_other
    from public.staff s
   where s.active and s.user_id is not null and s.role <> 'Admin'
     and s.id <> v_filer.id and not coalesce(s.is_system, false)
   order by (s.role = v_filer.role), s.created_at limit 1;

  if v_admin.user_id is null or v_filer.user_id is null then
    raise exception 'VERIFY CANNOT RUN: this needs one active Admin and one active non-Admin seat with a login';
  end if;

  -- ── 1. the bucket refuses what the drawer must not hold ────
  -- Asked of storage, not of the form. No audio, no images, no video: a
  -- transcript or a recording cannot arrive here whatever a screen offers.
  select b.allowed_mime_types into v_mimes from storage.buckets b where b.id = 'team-files';
  if v_mimes is null then
    failures := failures || 'FAILED: the team-files bucket takes any type at all'::text;
  elsif exists (
    select 1 from unnest(v_mimes) m
     where m like 'audio/%' or m like 'image/%' or m like 'video/%'
  ) then
    failures := failures || format('FAILED: the team-files bucket admits %s', array_to_string(v_mimes, ', '))::text;
  else
    raise notice 'ok  the bucket takes % and nothing else', array_to_string(v_mimes, ', ');
  end if;

  -- ── 2. a month is a month ──────────────────────────────────
  -- The 14th of a month would put two readings of "November" in the list.
  perform set_config('role', 'postgres', true);
  begin
    insert into public.team_files (filename, storage_path, category, month, uploaded_by, uploaded_by_name)
    values ('ZZ mid month', 'verify/mid-month', 'Other', v_month + 13, v_admin.id, v_admin.name);
    failures := failures || 'FAILED: a team file was filed against the middle of a month'::text;
  exception when check_violation then
    raise notice 'ok  a month that is not the first of one is refused';
  end;

  -- ── 3. somebody who is not Admin files one ─────────────────
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_filer.user_id::text, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  insert into public.team_files (filename, storage_path, category, month, note, uploaded_by, uploaded_by_name)
  values ('ZZ job search monthly', 'verify/' || gen_random_uuid()::text, 'Job search monthly',
          v_month, 'Filed by the verify suite', v_filer.id, v_filer.name)
  returning id into v_file;

  if v_file is null then
    failures := failures || format('FAILED: %s cannot file a report at all', v_filer.role)::text;
  else
    raise notice 'ok  a non-Admin seat files a report under their own name';
  end if;

  -- Nobody files under somebody else's name, because the log would then say
  -- the wrong thing about who did it.
  begin
    insert into public.team_files (filename, storage_path, category, month, uploaded_by, uploaded_by_name)
    values ('ZZ not mine', 'verify/not-mine', 'Other', v_month, v_admin.id, v_admin.name);
    failures := failures || 'FAILED: a report was filed under another person''s name'::text;
  exception when insufficient_privilege then
    raise notice 'ok  nobody files a report under another person''s name';
  end;

  -- ── 4. the warrant refusal reaches the name and the note ───
  -- 0384's rule, asked of this table. F and eight digits is the practice's
  -- warrant shape; the script never prints a real one, and this is a made-up
  -- one in a rolled-back transaction.
  begin
    insert into public.team_files (filename, storage_path, category, month, uploaded_by, uploaded_by_name)
    values ('ZZ paid on F00000000', 'verify/warrant-name', 'Billing', v_month, v_filer.id, v_filer.name);
    failures := failures || 'FAILED: a warrant number typed into a team file''s name was accepted'::text;
  exception when raise_exception then
    raise notice 'ok  a warrant number in the name is refused';
  end;

  begin
    insert into public.team_files (filename, storage_path, category, month, note, uploaded_by, uploaded_by_name)
    values ('ZZ November billing', 'verify/warrant-note', 'Billing', v_month,
            'paid on warrant 00000000', v_filer.id, v_filer.name);
    failures := failures || 'FAILED: a warrant number typed into a team file''s note was accepted'::text;
  exception when raise_exception then
    raise notice 'ok  a warrant number in the note is refused';
  end;

  -- An authorization number is deliberately not matched: staff write those
  -- all day, and a rule that refused them would be turned off within a week.
  begin
    insert into public.team_files (filename, storage_path, category, month, note, uploaded_by, uploaded_by_name)
    values ('ZZ intake pack', 'verify/' || gen_random_uuid()::text, 'Intake', v_month,
            'against C1234567', v_filer.id, v_filer.name);
    raise notice 'ok  an authorization number in a note is left alone';
  exception when raise_exception then
    failures := failures || 'FAILED: an authorization number in a note was refused as a warrant'::text;
  end;

  -- ── 5. somebody else reads what they did not file ──────────
  if v_other.user_id is null then
    raise notice 'ok  (there is only one non-Admin seat today, so there is nobody else to ask)';
  else
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_other.user_id::text, 'role', 'authenticated')::text, true);
    select count(*) into v_n from public.team_files where id = v_file;
    if v_n <> 1 then
      failures := failures || format('FAILED: %s cannot read a report %s filed', v_other.role, v_filer.role)::text;
    else
      raise notice 'ok  a % seat reads a report a % seat filed', v_other.role, v_filer.role;
    end if;
  end if;

  -- ── 6. taking one down is Admin's ──────────────────────────
  -- Asked of the person who filed it, which is the case that matters: on a
  -- client's record the uploader may remove their own, and here they may not.
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_filer.user_id::text, 'role', 'authenticated')::text, true);
  delete from public.team_files where id = v_file;
  get diagnostics v_n = row_count;
  if v_n <> 0 then
    failures := failures || format('FAILED: %s took down a team file', v_filer.role)::text;
  else
    raise notice 'ok  the person who filed it cannot take it down';
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin.user_id::text, 'role', 'authenticated')::text, true);
  delete from public.team_files where id = v_file;
  get diagnostics v_n = row_count;
  if v_n <> 1 then
    failures := failures || 'FAILED: Admin cannot take a team file down'::text;
  else
    raise notice 'ok  Admin takes one down';
  end if;

  -- ── 7. every write is in the log, and the log is a record ──
  select count(*) into v_n from public.team_file_events
   where file_id = v_file and action in ('Added', 'Removed');
  if v_n <> 2 then
    failures := failures || format('FAILED: the log holds %s of the 2 writes to that file', v_n)::text;
  else
    raise notice 'ok  filing one and taking it down are both in the log, with the names';
  end if;

  select exists (
    select 1 from public.team_file_events
     where file_id = v_file and action = 'Removed' and staff_name = v_admin.name
  ) into v_ok;
  if not v_ok then
    failures := failures || 'FAILED: the log does not say who took it down'::text;
  end if;

  -- Nobody writes the log by hand, Admin included.
  begin
    insert into public.team_file_events (filename, action) values ('ZZ invented', 'Added');
    failures := failures || 'FAILED: a line was written into the Team files log by hand'::text;
  exception when insufficient_privilege or sqlstate '42501' then
    raise notice 'ok  nobody writes the log by hand';
  end;

  begin
    update public.team_file_events set staff_name = 'somebody else' where file_id = v_file;
    failures := failures || 'FAILED: a line in the Team files log was rewritten'::text;
  exception when insufficient_privilege or sqlstate '42501' then
    raise notice 'ok  a line in the log cannot be rewritten';
  end;

  -- ── 8. the type is data, and an invented one is refused ────
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_filer.user_id::text, 'role', 'authenticated')::text, true);
  begin
    insert into public.team_files (filename, storage_path, category, month, uploaded_by, uploaded_by_name)
    values ('ZZ invented type', 'verify/invented-type', 'Whatever', v_month, v_filer.id, v_filer.name);
    failures := failures || 'FAILED: a team file was filed under a type that is not in the list'::text;
  exception when foreign_key_violation then
    raise notice 'ok  a type that is not in team_file_categories is refused';
  end;

  select count(*) into v_n from public.team_file_categories where active;
  if v_n < 4 then
    failures := failures || format('FAILED: the drawer offers %s type(s); the owner named four', v_n)::text;
  else
    raise notice 'ok  % type(s) offered, from the table rather than from a file', v_n;
  end if;

  -- ── 9. correcting one is the uploader's, and Admin's ───────
  -- A fresh file, because section 6 took the first one down.
  insert into public.team_files
    (filename, storage_path, category, month, note, uploaded_by, uploaded_by_name)
  select 'ZZ correctable.pdf', 'verify/zz-correctable', k.key, v_month,
         'the note as filed', v_filer.id, v_filer.name
    from public.team_file_categories k where k.active
   order by k.sort_order limit 1
  returning id into v_file;

  if v_other.user_id is not null then
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_other.user_id::text, 'role', 'authenticated')::text, true);
    -- Silently, which is the point: an update RLS declines raises nothing and
    -- reports no rows, so the screen has to read the row back to notice.
    update public.team_files set filename = 'ZZ taken over.pdf' where id = v_file;
    get diagnostics v_n = row_count;
    if v_n <> 0 then
      failures := failures || format('FAILED: a %s seat corrected a report it did not file', v_other.role)::text;
    else
      raise notice 'ok  somebody who did not file it cannot correct it';
    end if;
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', v_filer.user_id::text, 'role', 'authenticated')::text, true);
  update public.team_files
     set filename = 'ZZ corrected.pdf', note = 'the note as corrected'
   where id = v_file;
  get diagnostics v_n = row_count;
  if v_n <> 1 then
    failures := failures || 'FAILED: the person who filed a report cannot correct it'::text;
  else
    raise notice 'ok  the person who filed it corrects the name and the note';
  end if;

  select exists (
    select 1 from public.team_file_events
     where file_id = v_file and action = 'Edited'
       and changes -> 'filename' ->> 'from' = 'ZZ correctable.pdf'
       and changes -> 'filename' ->> 'to' = 'ZZ corrected.pdf'
       and changes -> 'note' ->> 'from' = 'the note as filed'
  ) into v_ok;
  if not v_ok then
    failures := failures || 'FAILED: the log does not hold what the correction changed, from and to'::text;
  else
    raise notice 'ok  the log holds every corrected field, before and after';
  end if;

  -- ── 10. the grant names the fields, not the whole row ──────
  -- RLS lets the uploader write this row; the column grant decides *what* of
  -- it. Asked here rather than read off the catalog, because the catalog says
  -- what was granted and this says what a seat can actually do.
  begin
    update public.team_files set storage_path = 'verify/somewhere-else' where id = v_file;
    failures := failures || 'FAILED: the uploader pointed a team file at a different stored object'::text;
  exception when insufficient_privilege or sqlstate '42501' then
    raise notice 'ok  the stored path is not the uploader''s to change';
  end;

  -- ── 11. withdrawn is hidden and kept, and said once ────────
  update public.team_files set in_error_at = now() where id = v_file;
  get diagnostics v_n = row_count;
  if v_n <> 1 then
    failures := failures || 'FAILED: the person who filed a report cannot withdraw it'::text;
  else
    raise notice 'ok  the person who filed it marks it added in error';
  end if;

  select count(*) into v_n from public.team_files where id = v_file and in_error_at is not null;
  if v_n <> 1 then
    failures := failures || 'FAILED: a withdrawn report is not kept'::text;
  else
    raise notice 'ok  a withdrawn report is still on file, and says who withdrew it';
  end if;

  select exists (
    select 1 from public.team_files where id = v_file and in_error_by = v_filer.id
  ) into v_ok;
  if not v_ok then
    failures := failures || 'FAILED: a withdrawn report does not record who withdrew it'::text;
  end if;

  -- Its own word in the log, not a field change: the practice reads "Added in
  -- error", not "in_error_at: from null to a timestamp".
  select count(*) into v_n from public.team_file_events
   where file_id = v_file and action = 'Added in error';
  if v_n <> 1 then
    failures := failures || format('FAILED: the log holds %s "Added in error" line(s) for one withdrawal', v_n)::text;
  else
    raise notice 'ok  a withdrawal is its own line in the log';
  end if;

  update public.team_files set in_error_at = null, in_error_by = null where id = v_file;
  select count(*) into v_n from public.team_file_events
   where file_id = v_file and action = 'Put back';
  if v_n <> 1 then
    failures := failures || 'FAILED: putting a withdrawn report back is not in the log'::text;
  else
    raise notice 'ok  putting one back is in the log too';
  end if;

  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'postgres', true);

  if array_length(failures, 1) > 0 then
    raise exception '%', array_to_string(failures, E'\n');
  end if;
  raise notice '--- TEAM FILES VERIFIED ---';
end $$;

rollback;
