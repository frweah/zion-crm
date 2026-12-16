-- Zion Vocational Rehab CRM — the stage board (0371)
--
-- Clients › Board became one row per client grouped by stage (owner, 17
-- November 2026), reading `clients_board_rows`. What has to hold is what the
-- brief said, asked of the database rather than of the screen:
--
--   every active client is on it exactly once, and nobody else is;
--   it is staff only, and says so in the body as well as in the grant;
--   each of the four things the tiles count is a fact about the row, so a
--     tile and the rows it filters to cannot disagree;
--   last contact means somebody was reached - not that a note was written;
--   and there is no money on it at all.
--
-- Everything is rolled back.

begin;

do $$
declare
  failures text[] := '{}';
  v_staff  record;
  v_client uuid;
  v_note   uuid;
  v_task   uuid;
  v_event  uuid;
  n integer;
  v_text text;
  r record;
  v_before record;
  v_after  record;
begin
  select s.id, s.user_id, s.name into v_staff
    from public.staff s
   where s.active and s.user_id is not null and not coalesce(s.is_system, false)
     and s.role = 'Job Search'
   order by s.created_at limit 1;
  if v_staff.user_id is null then
    raise exception 'This needs a signed-in member of staff to ask as.';
  end if;

  -- ── 1. no money on it, by name ─────────────────────────────
  -- Asked of the signature rather than of a row, so a column added in six
  -- months fails here rather than appearing on a screen the whole team reads.
  select coalesce(string_agg(a.attname, ', ' order by a.i), '') into v_text
    from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
    cross join lateral unnest(p.proargnames) with ordinality as a(attname, i)
   where ns.nspname = 'public' and p.proname = 'clients_board_rows'
     and a.attname ~* 'warrant|voucher|invoice|amount|paid|rate|transcript|personal';
  if v_text <> '' then
    failures := failures || format('FAILED: the stage board returns %s, and this screen is the whole team''s', v_text)::text;
  else
    raise notice 'ok  the stage board carries no money, no warrant and no transcript';
  end if;

  -- ── 2. staff only ──────────────────────────────────────────
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  select count(*) into n from public.clients_board_rows();
  if n <> 0 then
    failures := failures || format('FAILED: a signed-in account that is not staff read %s clients off the board', n)::text;
  else
    raise notice 'ok  a signed-in account that is not staff gets nothing from it';
  end if;

  perform set_config('role', 'anon', true);
  begin
    perform public.clients_board_rows();
    failures := failures || 'FAILED: anon can call the board'::text;
  exception when insufficient_privilege then
    raise notice 'ok  anon cannot call it at all';
  when others then
    raise notice 'ok  anon cannot call it (%)', sqlerrm;
  end;

  -- ── as a member of staff, for the rest ─────────────────────
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_staff.user_id, 'role', 'authenticated')::text, true);

  -- ── 3. everybody active, once, and nobody else ─────────────
  select count(*) into n
    from public.clients c
   where c.status = 'Active' and c.merged_into is null
     and not exists (select 1 from public.clients_board_rows() b where b.client_id = c.id);
  if n <> 0 then
    failures := failures || format('FAILED: %s active client(s) are on no row of the board', n)::text;
  else
    raise notice 'ok  every active client is on the board';
  end if;

  select count(*) into n
    from public.clients_board_rows() b
    join public.clients c on c.id = b.client_id
   where c.status <> 'Active' or c.merged_into is not null;
  if n <> 0 then
    failures := failures || format('FAILED: %s closed, inactive or merged client(s) are on the board', n)::text;
  else
    raise notice 'ok  a client who is not active is not on it';
  end if;

  select count(*) into n from (
    select b.client_id from public.clients_board_rows() b
     group by b.client_id having count(*) > 1
  ) x;
  if n <> 0 then
    failures := failures || format('FAILED: %s client(s) are on the board twice', n)::text;
  else
    raise notice 'ok  one row per client';
  end if;

  -- ── 4. what the tiles count is true of the row ─────────────
  --
  -- The tile was "Authorization ends within 30 days" and read a date column
  -- the board worked out for itself. It is "Authorization needs attention"
  -- now and filters on next_kinds, which is the engine's answer and the same
  -- one the cell beside it shows. So the question is no longer whether a
  -- date is within thirty days - it is whether a row claims an authorization
  -- when the client has none live.
  select count(*) into n
    from public.clients_board_rows() b
   where 'authorization' = any (b.next_kinds)
     and not exists (
       select 1 from public.authorizations a
        where a.client_id = b.client_id
          and a.status in ('Authorized', 'Due', 'Submitted')
          and not a.is_placeholder);
  if n <> 0 then
    failures := failures || format('FAILED: %s row(s) flag an authorization the client does not have', n)::text;
  else
    raise notice 'ok  a row flags an authorization only where there is one to flag';
  end if;

  -- And the cell says one of the things the engine lists for that client,
  -- never a sentence of the board's own.
  select count(*) into n
    from public.clients_board_rows() b
   where b.next_step is not null
     and not exists (
       select 1 from public.next_steps('client', null, b.client_id) x
        where x.what = b.next_step);
  if n <> 0 then
    failures := failures || format('FAILED: %s row(s) name a next step the record does not list', n)::text;
  else
    raise notice 'ok  the cell says one of the things the record says';
  end if;

  select count(*) into n
    from public.clients_board_rows() b
    join public.clients c on c.id = b.client_id
   where (b.assigned_staff_id is null) <> (c.assigned_staff_id is null);
  if n <> 0 then
    failures := failures || format('FAILED: %s row(s) disagree with the client about who is assigned', n)::text;
  else
    raise notice 'ok  "no assigned staff" is the client''s own answer';
  end if;

  -- ── 5. last contact means somebody was reached ─────────────
  select coalesce(string_agg(distinct b.last_contact_kind, ', '), '') into v_text
    from public.clients_board_rows() b
   where b.last_contact_kind is not null
     and b.last_contact_kind not in ('Text', 'Mail', 'Counselor', 'Appointment');
  if v_text <> '' then
    failures := failures || format('FAILED: last contact counted %s, which is not somebody being reached', v_text)::text;
  else
    raise notice 'ok  last contact is a text, an email, a counselor contact or an appointment';
  end if;

  -- A note written today does not become "last contact": writing a meeting
  -- up a week later would otherwise move every client to today.
  --
  -- Picked while the seat is still on, which is the fix for 23 November 2026.
  -- This ran as postgres, where `clients_board_rows` answers nothing - it is
  -- gated on is_active_staff - so it fell through to "the first Active
  -- client", unordered, which may be somebody this person's board does not
  -- carry at all. Then the control below looked for a row that was never
  -- there and reported the whole question as unanswerable. It passed for
  -- weeks because the unordered row happened to be on the board, and failed
  -- the day the physical order changed.
  -- Picked so the control below can decide, which is the fix for 15
  -- December 2026. A contact_log line carries a date and lands at midnight,
  -- so against a client who was already texted at six in the evening it is
  -- not the newest row at all - and asserting that it became "last contact"
  -- asks a question whose answer is correctly no. The control then reported
  -- the whole section as unanswerable while nothing was wrong with it.
  --
  -- So: a client whose last contact is older than today, where a line dated
  -- today is unambiguously newer, ordered so it is the same client every
  -- run rather than whichever row the heap offered.
  select b.client_id into v_client
    from public.clients_board_rows() b
   where b.last_contact_at is null
      or b.last_contact_at < public.practice_today()::timestamptz
   order by b.client_id
   limit 1;

  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);

  if v_client is null then
    raise exception 'The board answered no rows for %, so there is nothing to ask about a note.', v_staff.name;
  end if;

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_staff.user_id, 'role', 'authenticated')::text, true);
  select b.last_contact_at into r from public.clients_board_rows() b where b.client_id = v_client;
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);

  insert into public.notes (client_id, staff_id, staff_name, text, type, at, visible_roles)
  values (v_client, v_staff.id, 'ZZ Verify', 'ZZ a note written up afterwards', 'General', now(),
          array['Admin', 'Job Search', 'Reports', 'Billing', 'Case Manager', 'Job Coach'])
  returning id into v_note;

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_staff.user_id, 'role', 'authenticated')::text, true);
  select count(*) into n from public.clients_board_rows() b
   where b.client_id = v_client and b.last_contact_at > now() - interval '1 minute';
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  delete from public.notes where id = v_note;

  if n <> 0 then
    failures := failures || 'FAILED: writing a note moved "last contact" to today'::text;
  else
    raise notice 'ok  a note is not contact';
  end if;

  -- The control for the assertion above. A logged counselor contact *is*
  -- contact, so it has to move the date. If neither a note nor a contact
  -- moves it, the assertion above is passing on a query that answers
  -- nothing.
  insert into public.contact_log (client_id, staff_id, date, method, topic, outcome)
  values (v_client, v_staff.id, public.practice_today(), 'Email', 'ZZ verify', 'ZZ reached them');

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_staff.user_id, 'role', 'authenticated')::text, true);
  select b.last_contact_at, b.last_contact_kind into v_after
    from public.clients_board_rows() b where b.client_id = v_client;
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);

  -- Compared against the reading this check already took, rather than
  -- against an absolute date and kind (owner, 12 December 2026). The
  -- absolute form asked whether the board says Counselor and today, which
  -- is the wrong question whenever something later already happened today.
  -- What the control actually has to prove is that the contact moved the
  -- date the check itself read a moment ago.
  if v_after.last_contact_kind is distinct from 'Counselor'
     or v_after.last_contact_at is null
     or (r.last_contact_at is not null
         and v_after.last_contact_at <= r.last_contact_at) then
    failures := failures || format(
      'FAILED: a logged counselor contact did not move "last contact" past the reading this check already took (was %s, now %s / %s), so the note check above asks the wrong question',
      coalesce(r.last_contact_at::text, 'nothing'),
      coalesce(v_after.last_contact_at::text, 'nothing'),
      coalesce(v_after.last_contact_kind, 'nothing'))::text;
  else
    raise notice 'ok  a counselor contact does move it, which is what makes the line above mean something';
  end if;

  -- ── 5b. an appointment that has not happened is not contact ─
  -- The fault 0442 was written for. The contact CTE had no guard on the
  -- date, so an appointment booked for next week became the client's last
  -- contact the moment somebody entered it, and the board read as though
  -- they had been reached. A future appointment is a next step and the
  -- board already carries one (owner, 11 December 2026).
  --
  -- Put the fault back: book one a week out and compare against the reading
  -- taken a moment before, so this passes only because the guard is there
  -- and not because today happens to hold no future rows. On 15 December
  -- 2026 the whole file held none, so an absolute question here would have
  -- passed with the guard taken straight back out.
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_staff.user_id, 'role', 'authenticated')::text, true);
  select b.last_contact_at, b.last_contact_kind into v_before
    from public.clients_board_rows() b where b.client_id = v_client;
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);

  insert into public.calendar_events (client_id, staff_id, title, starts_at, ends_at)
  values (v_client, v_staff.id, 'ZZ an appointment next week',
          now() + interval '7 days', now() + interval '7 days' + interval '1 hour')
  returning id into v_event;

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_staff.user_id, 'role', 'authenticated')::text, true);
  select b.last_contact_at, b.last_contact_kind into v_after
    from public.clients_board_rows() b where b.client_id = v_client;
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  delete from public.calendar_events where id = v_event;

  if v_after.last_contact_at is distinct from v_before.last_contact_at
     or v_after.last_contact_kind is distinct from v_before.last_contact_kind then
    failures := failures || format(
      'FAILED: an appointment a week away became "last contact" (was %s / %s, now %s / %s)',
      coalesce(v_before.last_contact_at::text, 'nothing'),
      coalesce(v_before.last_contact_kind, 'nothing'),
      coalesce(v_after.last_contact_at::text, 'nothing'),
      coalesce(v_after.last_contact_kind, 'nothing'))::text;
  else
    raise notice 'ok  an appointment that has not happened is not last contact';
  end if;

  -- ── 6. the next task is the soonest open one ───────────────
  insert into public.tasks (client_id, title, status, due, assigned_staff_id)
  values (v_client, 'ZZ the soonest task', 'Open', public.practice_today() - 30, v_staff.id)
  returning id into v_task;

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_staff.user_id, 'role', 'authenticated')::text, true);
  -- The row carried the next open task in four columns of its own; it
  -- carries one cell from the engine now, and a task thirty days overdue is
  -- the worst thing this client has, so it is what the cell says.
  select count(*) into n from public.clients_board_rows() b
   where b.client_id = v_client
     and 'task' = any (b.next_kinds)
     and b.next_step_severity = 1
     and exists (
       select 1 from public.next_steps('client', null, v_client) x
        where x.kind = 'task' and x.severity = 1
          and x.what like '%ZZ the soonest task%');
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  delete from public.tasks where id = v_task;

  if n <> 1 then
    failures := failures || 'FAILED: the row did not take the overdue task as what is next'::text;
  else
    raise notice 'ok  an overdue task is what the row says is next, at the top severity';
  end if;

  if failures = '{}' then
    raise notice '';
    raise notice '--- THE STAGE BOARD VERIFIED ---';
  else
    raise notice '';
    raise notice '%  PROBLEM(S):', array_length(failures, 1);
    raise exception '%', array_to_string(failures, E'\n');
  end if;
end $$;

rollback;
