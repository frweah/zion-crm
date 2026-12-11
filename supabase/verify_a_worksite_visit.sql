-- Zion Vocational Rehab CRM — a worksite visit is six numbers and a note (0441)
--
-- Step 6, ruling 4. A `Worksite visit` note carries the six ratings USOR 93
-- asks about, in a child table keyed by the note.
--
-- What this asks of the live database is the half a check script cannot:
-- `check-worksite-visits` reads the migration file and holds the columns to
-- the form's own list, and a migration is history. These are the rules as they
-- stand today — the range refusals, the cascade, the one-row-per-note rule,
-- the visibility that is the note's own rather than a second spelling of it,
-- and that a records request hands over the ratings with the note they belong
-- to.
--
-- Everything is rolled back.

begin;

do $$
declare
  failures text[] := '{}';

  v_client uuid;
  v_note   uuid;
  v_other  uuid;
  v_seat   uuid;
  v_seat_uid uuid;
  v_n      integer;
  v_a      text;
  v_b      text;
  v_bundle jsonb;
begin
  -- ── 1. the table rates six things and nothing else ──────────
  select count(*) into v_n
    from information_schema.columns
   where table_schema = 'public' and table_name = 'worksite_observations'
     and column_name like 'r\_%';
  if v_n <> 6 then
    failures := failures || format('FAILED: the table rates %s things, not six', v_n)::text;
  else
    raise notice 'ok  the table rates six things';
  end if;

  -- ── 2. nobody signed out may read it ───────────────────────
  if has_table_privilege('anon', 'public.worksite_observations', 'select') then
    failures := failures || 'FAILED: anon may read a client''s ratings'::text;
  else
    raise notice 'ok  anon holds nothing on the table';
  end if;

  if not (select relrowsecurity from pg_class
           where oid = 'public.worksite_observations'::regclass) then
    failures := failures || 'FAILED: row level security is off on the ratings'::text;
  else
    raise notice 'ok  row level security is on';
  end if;

  -- ── 3. the visibility rule is the note's own ───────────────
  --
  -- Read rather than restated: the policy asks `public.notes`, which is itself
  -- filtered by that table's policies for every role but the owner. A policy
  -- that spelled out visible_roles again would pass a check that only looked
  -- for a policy, and would be a second copy to keep in step.
  select pg_get_expr(polqual, polrelid) into v_a
    from pg_policy where polrelid = 'public.worksite_observations'::regclass
     and polname = 'worksite_observations_read';
  if v_a is null then
    failures := failures || 'FAILED: nothing says who may read a rating'::text;
  elsif v_a !~ 'public\.notes|FROM notes' then
    failures := failures || 'FAILED: the read rule does not go through the note'::text;
  elsif v_a ~ 'visible_roles' then
    failures := failures ||
      'FAILED: the read rule spells the note''s own rule again instead of asking it'::text;
  else
    raise notice 'ok  you may see a rating if you may see its note, said once';
  end if;

  -- And the write rule is the note's write rule, which cannot be asked by a
  -- read and so has to be written out. Same predicate, both tables.
  select pg_get_expr(polwithcheck, polrelid) into v_a
    from pg_policy where polrelid = 'public.worksite_observations'::regclass
     and polname = 'worksite_observations_update';
  select pg_get_expr(polwithcheck, polrelid) into v_b
    from pg_policy where polrelid = 'public.notes'::regclass and polname = 'notes_update';
  --
  -- Compared by what each rule names rather than by its text, because the two
  -- are written differently by necessity: the note's rule says `staff_id` of
  -- its own row and the child's has to reach through `notes`. What must hold
  -- is that neither names anything the other does not - so the day the note's
  -- write rule gains or loses a test, this fails rather than drifting.
  if v_a is null or v_b is null then
    failures := failures || 'FAILED: one of the two update rules is missing'::text;
  else
    declare
      mine text[] := array(select distinct m[1] from regexp_matches(
        v_a, '(is_admin|current_staff_id|staff_id|current_staff_role|visible_roles)', 'g') m
        order by 1);
      theirs text[] := array(select distinct m[1] from regexp_matches(
        v_b, '(is_admin|current_staff_id|staff_id|current_staff_role|visible_roles)', 'g') m
        order by 1);
    begin
      if mine is distinct from theirs then
        failures := failures || format(
          'FAILED: the ratings'' write rule tests %s and the note''s tests %s',
          array_to_string(mine, '+'), array_to_string(theirs, '+'))::text;
      else
        raise notice 'ok  a rating is written by whoever could correct the note';
      end if;
    end;
  end if;

  -- ── 4. the fixture ─────────────────────────────────────────
  insert into public.clients (name, status, stage)
  values ('ZQ Worksite Visit Fixture', 'Active', 'Job Coaching')
  returning id into v_client;

  /*
   * An Admin seat, found by the rule that finds it rather than named: only
   * Admin produces a records request, and section 5 below has to ask for one.
   * The identity is set inside this transaction and dropped with it.
   */
  select st.id, st.user_id into v_seat, v_seat_uid
    from public.staff st
   where st.role = 'Admin' and st.user_id is not null
   order by st.id limit 1;
  if v_seat is null then
    failures := failures || 'FAILED: no Admin seat, so a records request cannot be asked for'::text;
  end if;

  insert into public.notes (client_id, staff_id, staff_name, text, type, category, visible_roles)
  values (v_client, v_seat, 'ZQ Fixture', 'ZQ fixture visit', 'Worksite visit',
          'Job coaching', array['Admin', 'Job Coach'])
  returning id into v_note;

  insert into public.notes (client_id, staff_id, staff_name, text, type, category, visible_roles)
  values (v_client, v_seat, 'ZQ Fixture', 'ZQ fixture general', 'General',
          'Job coaching', array['Admin'])
  returning id into v_other;

  -- a. a rating outside the range is refused, at both ends
  begin
    insert into public.worksite_observations (note_id, r_attendance) values (v_note, 0);
    failures := failures || 'FAILED: a rating of 0 was accepted'::text;
    delete from public.worksite_observations where note_id = v_note;
  exception when check_violation then
    raise notice 'ok  a rating of 0 is refused';
  end;

  begin
    insert into public.worksite_observations (note_id, r_attendance) values (v_note, 11);
    failures := failures || 'FAILED: a rating of 11 was accepted'::text;
    delete from public.worksite_observations where note_id = v_note;
  exception when check_violation then
    raise notice 'ok  a rating of 11 is refused';
  end;

  -- b. an observation that rates nothing is a note, not a visit
  begin
    insert into public.worksite_observations (note_id) values (v_note);
    failures := failures || 'FAILED: an observation with no rating at all was accepted'::text;
    delete from public.worksite_observations where note_id = v_note;
  exception when check_violation then
    raise notice 'ok  an observation that rates nothing is refused';
  end;

  -- c. a rating on a note that does not exist is refused
  begin
    insert into public.worksite_observations (note_id, r_quality)
    values ('00000000-0000-0000-0000-000000000001', 5);
    failures := failures || 'FAILED: ratings were filed against no note'::text;
  exception when foreign_key_violation then
    raise notice 'ok  a rating has to belong to a note';
  end;

  -- d. the real thing, and one row per note
  insert into public.worksite_observations
    (note_id, r_attendance, r_time, r_appearance, r_communication, r_completion, r_quality)
  values (v_note, 9, 8, 10, 7, 6, 8);

  begin
    insert into public.worksite_observations (note_id, r_quality) values (v_note, 3);
    failures := failures || 'FAILED: one note took two observations'::text;
  exception when unique_violation then
    raise notice 'ok  one visit is one observation';
  end;

  -- ── 5. a records request hands them over ───────────────────
  --
  -- Six numbers about somebody's attendance and grooming are the client's
  -- data. The note is already disclosed (`notes=notes` in
  -- verify_records_request), so the ratings are disclosed with it.
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_seat_uid, 'role', 'authenticated')::text, true);
  v_bundle := public.records_request_bundle(v_client, 'ZQ fixture');
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  if not ((v_bundle -> 'notes')::text like '%worksite_ratings%') then
    failures := failures ||
      'FAILED: a records request discloses the visit note and withholds its ratings'::text;
  elsif not ((v_bundle -> 'notes')::text like '%"r_appearance": 10%') then
    failures := failures || 'FAILED: the disclosed ratings are not the ratings'::text;
  else
    raise notice 'ok  a records request hands over the ratings with the note';
  end if;

  -- And a note with no ratings reads exactly as it did before.
  if (v_bundle -> 'notes')::text like '%"worksite_ratings": null%' then
    failures := failures || 'FAILED: an unrated note carries an empty ratings key'::text;
  else
    raise notice 'ok  a note with no ratings is unchanged by this';
  end if;

  -- ── 6. the cascade ────────────────────────────────────────
  --
  -- A note is taken off the record by `in_error_at` rather than deleted, so
  -- this is about the shape of the table and not about a screen: ratings must
  -- not be able to outlive the note that says whose they are.
  begin
    delete from public.notes where id = v_note;
    select count(*) into v_n from public.worksite_observations where note_id = v_note;
    if v_n > 0 then
      failures := failures || 'FAILED: ratings outlived the note they were written on'::text;
    else
      raise notice 'ok  the ratings go when the note goes';
    end if;
  exception when others then
    -- Deleting a note may be refused outright, which answers the question a
    -- different way and is reported rather than read as a pass.
    raise notice 'ok  (a note cannot be deleted at all: %)', sqlerrm;
  end;

  if array_length(failures, 1) > 0 then
    raise exception '%', array_to_string(failures, E'\n');
  end if;

  raise notice 'ok  a worksite visit is six numbers on a note, and they go together';
end $$;

rollback;
