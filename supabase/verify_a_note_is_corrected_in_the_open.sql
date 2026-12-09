/**
 * A note is corrected in the open, and never deleted.
 *
 * Record brief item 2, asked of the live database. Every rule 0435 put in is
 * asked here as a seat rather than read off the catalog, because what a
 * policy says and what a person can do are different questions and only the
 * second one matters.
 *
 * Runs inside a transaction that is rolled back, so the fixtures leave
 * nothing behind. It needs one active Admin seat and two active non-Admin
 * seats with logins: the whole point of most of it is the difference between
 * the person who wrote a note and somebody else.
 */
begin;

do $$
declare
  failures text[] := '{}';

  v_admin   record;
  v_author  record;
  v_other   record;

  v_client  uuid;
  v_note    uuid;
  v_n       integer;
  v_ok      boolean;
  v_text    text;
begin
  -- ── who is asking ──────────────────────────────────────────
  select id, user_id, name, role into v_admin from public.staff
   where role = 'Admin' and active and user_id is not null
   order by created_at limit 1;

  select id, user_id, name, role into v_author from public.staff
   where active and role <> 'Admin' and user_id is not null
   order by created_at limit 1;

  select id, user_id, name, role into v_other from public.staff
   where active and role <> 'Admin' and user_id is not null
     and id <> v_author.id
   order by created_at limit 1;

  if v_admin.user_id is null or v_author.user_id is null then
    raise exception 'VERIFY CANNOT RUN: this needs one active Admin and one active non-Admin seat with a login';
  end if;

  -- ── the fixture ────────────────────────────────────────────
  insert into public.clients (name, stage, status, assigned_staff_id, agency_id)
  values ('ZZ Note Testperson', 'Job Coaching', 'Active', v_admin.id, 'ZZ-0435')
  returning id into v_client;

  -- Written by the author, as the author, because `notes_insert` refuses a
  -- note filed under anybody else's name.
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_author.user_id::text, 'role', 'authenticated')::text, true);

  insert into public.notes (client_id, staff_id, staff_name, text, type, method, visible_roles)
  values (v_client, v_author.id, v_author.name, 'Met at the office as written.', 'Meeting',
          'In person',
          array['Admin', v_author.role, coalesce(v_other.role, v_author.role)])
  returning id into v_note;

  -- ── 1. nobody deletes ──────────────────────────────────────
  -- The grant is the gate, not the policy: "nobody deletes" is not something
  -- a policy can say while the grant is still there, because a policy decides
  -- which rows and a grant decides whether at all.
  begin
    delete from public.notes where id = v_note;
    failures := failures || format('FAILED: the author deleted their own note (%s rows)', 1)::text;
  exception when insufficient_privilege or sqlstate '42501' then
    raise notice 'ok  the person who wrote a note cannot delete it';
  end;

  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin.user_id::text, 'role', 'authenticated')::text, true);
  begin
    delete from public.notes where id = v_note;
    failures := failures || 'FAILED: Admin deleted a note'::text;
  exception when insufficient_privilege or sqlstate '42501' then
    raise notice 'ok  Admin cannot delete a note either';
  end;

  -- ── 2. somebody else cannot correct it ─────────────────────
  if v_other.user_id is null then
    raise notice 'ok  (there is only one non-Admin seat today, so there is nobody else to ask)';
  else
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_other.user_id::text, 'role', 'authenticated')::text, true);
    -- Silently, which is the point: an update RLS declines raises nothing and
    -- reports no rows, so a screen has to read the row back to notice.
    update public.notes set text = 'Taken over.' where id = v_note;
    get diagnostics v_n = row_count;
    if v_n <> 0 then
      failures := failures || format('FAILED: a %s seat corrected a note it did not write', v_other.role)::text;
    else
      raise notice 'ok  somebody who did not write a note cannot correct it';
    end if;
  end if;

  -- ── 3. the author corrects their own, and it is on the note ─
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_author.user_id::text, 'role', 'authenticated')::text, true);
  update public.notes
     set text = 'Met at the office, and the date was wrong.', method = 'Phone'
   where id = v_note;
  get diagnostics v_n = row_count;
  if v_n <> 1 then
    failures := failures || 'FAILED: the person who wrote a note cannot correct it'::text;
  else
    raise notice 'ok  the person who wrote it corrects the words and how it happened';
  end if;

  select exists (
    select 1 from public.note_events
     where note_id = v_note and action = 'Edited'
       and changes -> 'text' ->> 'from' = 'Met at the office as written.'
       and changes -> 'text' ->> 'to' = 'Met at the office, and the date was wrong.'
       and changes -> 'method' ->> 'from' = 'In person'
       and changes -> 'method' ->> 'to' = 'Phone'
       and staff_name = v_author.name
  ) into v_ok;
  if not v_ok then
    failures := failures || 'FAILED: the history does not hold what the correction changed, from and to, and who'::text;
  else
    raise notice 'ok  the history holds every corrected field, before and after, with the name';
  end if;

  -- ── 4. an update that changes none of the six is not an edit ─
  select count(*) into v_n from public.note_events where note_id = v_note;
  update public.notes set text = 'Met at the office, and the date was wrong.' where id = v_note;
  select count(*) - v_n into v_n from public.note_events where note_id = v_note;
  if v_n <> 0 then
    failures := failures || format('FAILED: an update that changed nothing wrote %s history line(s)', v_n)::text;
  else
    raise notice 'ok  an update that changed nothing is not recorded as an edit';
  end if;

  -- ── 5. the grant names the fields, not the whole row ───────
  -- RLS lets the author write this row; the grant decides what of it. Asked
  -- as a seat rather than read off the catalog, because the catalog says what
  -- was granted and this says what somebody can actually do.
  begin
    update public.notes set client_id = v_client where id = v_note;
    failures := failures || 'FAILED: the author moved their note to another client'::text;
  exception when insufficient_privilege or sqlstate '42501' then
    raise notice 'ok  which client a note is about is not the author''s to change';
  end;

  begin
    update public.notes set staff_name = 'somebody else' where id = v_note;
    failures := failures || 'FAILED: the author re-attributed their own note'::text;
  exception when insufficient_privilege or sqlstate '42501' then
    raise notice 'ok  who wrote a note is not the author''s to change';
  end;

  -- ── 6. entered in error: hidden, kept, said once ──────────
  update public.notes set in_error_at = now(), in_error_by = v_author.id where id = v_note;
  get diagnostics v_n = row_count;
  if v_n <> 1 then
    failures := failures || 'FAILED: the author cannot mark their own note entered in error'::text;
  else
    raise notice 'ok  the person who wrote it marks it entered in error';
  end if;

  select count(*) into v_n from public.note_events
   where note_id = v_note and action = 'Entered in error';
  if v_n <> 1 then
    failures := failures || format('FAILED: the history holds %s "Entered in error" line(s) for one withdrawal', v_n)::text;
  else
    raise notice 'ok  a withdrawal is its own line, not a field change';
  end if;

  /*
   * The author keeps the row, and that is the point rather than a leak.
   *
   * A row cannot be updated into invisibility: when the read policy excluded
   * a withdrawn note from its own author, Postgres refused the withdrawal
   * itself with "new row violates row-level security policy", because the row
   * the update produced would not have been visible to the seat producing it.
   * So the author stays able to read it - and the timeline, not the policy,
   * keeps it out of the default view.
   */
  select count(*) into v_n from public.notes where id = v_note;
  if v_n <> 1 then
    failures := failures || format(
      'FAILED: a %s seat cannot read the note it just withdrew, so it could not have withdrawn it',
      v_author.role)::text;
  else
    raise notice 'ok  the author keeps the note they withdrew, which is what lets them withdraw it';
  end if;

  if v_other.user_id is not null then
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_other.user_id::text, 'role', 'authenticated')::text, true);
    select count(*) into v_n from public.notes where id = v_note;
    if v_n <> 0 then
      failures := failures || format('FAILED: a %s seat still reads a note entered in error', v_other.role)::text;
    else
      raise notice 'ok  and gone from everybody else''s';
    end if;
  end if;

  -- Kept, and Admin can see it to put it back.
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin.user_id::text, 'role', 'authenticated')::text, true);
  select count(*) into v_n from public.notes where id = v_note and in_error_at is not null;
  if v_n <> 1 then
    failures := failures || 'FAILED: a note entered in error is not kept, or Admin cannot see it'::text;
  else
    raise notice 'ok  it is still on file, and Admin sees it';
  end if;

  select count(*) into v_n from public.notes where id = v_note and in_error_by = v_author.id;
  if v_n <> 1 then
    failures := failures || 'FAILED: a withdrawn note does not record who withdrew it'::text;
  end if;

  -- ── 7. Admin corrects any note, into the same log ─────────
  update public.notes set in_error_at = null, in_error_by = null where id = v_note;
  select count(*) into v_n from public.note_events
   where note_id = v_note and action = 'Put back';
  if v_n <> 1 then
    failures := failures || 'FAILED: putting a note back is not in the history'::text;
  else
    raise notice 'ok  putting one back is in the history too';
  end if;

  update public.notes set text = 'Corrected by Admin.' where id = v_note;
  get diagnostics v_n = row_count;
  if v_n <> 1 then
    failures := failures || 'FAILED: Admin cannot correct a note somebody else wrote'::text;
  else
    raise notice 'ok  Admin corrects a note somebody else wrote';
  end if;

  select exists (
    select 1 from public.note_events
     where note_id = v_note and action = 'Edited' and staff_name = v_admin.name
  ) into v_ok;
  if not v_ok then
    failures := failures || 'FAILED: the history does not say Admin was the one who changed it'::text;
  else
    raise notice 'ok  and the history says it was Admin';
  end if;

  select text into v_text from public.notes where id = v_note;
  if v_text is distinct from 'Corrected by Admin.' then
    failures := failures || 'FAILED: the note does not hold what it was last corrected to'::text;
  end if;

  -- ── 8. the history is a record, not a note ────────────────
  begin
    insert into public.note_events (note_id, action) values (v_note, 'Edited');
    failures := failures || 'FAILED: a line was written into a note''s history by hand'::text;
  exception when insufficient_privilege or sqlstate '42501' then
    raise notice 'ok  nobody writes a note''s history by hand';
  end;

  begin
    update public.note_events set staff_name = 'somebody else' where note_id = v_note;
    failures := failures || 'FAILED: a line in a note''s history was rewritten'::text;
  exception when insufficient_privilege or sqlstate '42501' then
    raise notice 'ok  a line in the history cannot be rewritten';
  end;

  begin
    delete from public.note_events where note_id = v_note;
    failures := failures || 'FAILED: a line in a note''s history was deleted'::text;
  exception when insufficient_privilege or sqlstate '42501' then
    raise notice 'ok  a line in the history cannot be deleted';
  end;

  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'postgres', true);

  if array_length(failures, 1) > 0 then
    raise exception '%', array_to_string(failures, E'\n');
  end if;

  raise notice '--- A NOTE IS CORRECTED IN THE OPEN, VERIFIED ---';
end $$;

rollback;
