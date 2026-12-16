-- Zion Vocational Rehab CRM — no automated account touches the money (0443)
--
-- What has to hold, each tried from the direction that would break it:
--
--   An automated seat is refused by the money functions, even though its role
--   is Billing. The tables have refused it since 0295; the functions are
--   SECURITY DEFINER, so the refusal has to be in the gate.
--
--   A person with the same role is not refused. A gate that shuts on everybody
--   is not a gate, and this is the half that would go unnoticed.
--
--   The scheduled close still runs, through set_authorization_status rather
--   than around it, and names itself on the event row it writes.
--
--   A signed-in seat cannot borrow the scheduler's way in.
--
--   The four closes that already carry no person are left alone.
--
-- Run: node --env-file=.env.local scripts/run-sql.mjs supabase/verify_no_automated_money.sql

begin;

do $$
declare
  failures text[] := '{}';
  v_system   uuid;
  v_person   uuid;
  v_auth     uuid := '00000000-0000-4000-8000-000000000000';
  v_blank_before integer;
  v_blank_after  integer;
  v_closed   integer;
  v_named    integer;
  v_said     text;
begin
  select s.user_id into v_system from public.staff s
   where coalesce(s.is_system, false) and s.role = 'Billing'
     and s.active and s.user_id is not null
   limit 1;
  select s.user_id into v_person from public.staff s
   where not coalesce(s.is_system, false) and s.role = 'Billing'
     and s.active and s.user_id is not null
   limit 1;

  if v_system is null then
    -- Not a failure: the practice may have no automated Billing seat. Say so,
    -- because the first half of this script then proves nothing.
    raise notice 'note  no active automated Billing seat, so the refusal was not exercised';
  else
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_system, 'role', 'authenticated')::text, true);

    if public.current_staff_role() is distinct from 'Billing' then
      failures := failures || format('the automated seat is %s, so this script is not asking about the money at all',
                                     coalesce(public.current_staff_role(), 'nothing'))::text;
    end if;
    if coalesce(public.billing_hands(), false) then
      failures := failures || 'an automated seat still satisfies billing_hands()'::text;
    end if;

    -- The three the sweep posts, and the three the ruling names.
    begin
      perform public.set_authorization_status(v_auth, 'Due', null, null);
      failures := failures || 'set_authorization_status did not refuse an automated seat'::text;
    exception
      when insufficient_privilege then null;
      when others then
        failures := failures || format('set_authorization_status refused an automated seat for the wrong reason: %s', sqlerrm)::text;
    end;
    begin
      perform public.record_payment(v_auth, current_date, 1.00, null, null);
      failures := failures || 'record_payment did not refuse an automated seat'::text;
    exception
      when insufficient_privilege then null;
      when others then
        failures := failures || format('record_payment refused an automated seat for the wrong reason: %s', sqlerrm)::text;
    end;
    begin
      perform public.edit_authorization(v_auth, '{"number":"ZQ-VERIFY"}'::jsonb, 'ZZ verify');
      failures := failures || 'edit_authorization did not refuse an automated seat'::text;
    exception
      when insufficient_privilege then null;
      when others then
        failures := failures || format('edit_authorization refused an automated seat for the wrong reason: %s', sqlerrm)::text;
    end;

    -- And it cannot borrow the scheduler's way in, which is the whole point of
    -- that test being current_user plus no staff seat rather than a flag.
    if coalesce(public.writing_as_the_database(), false) then
      failures := failures || 'a signed-in automated seat passes writing_as_the_database()'::text;
    end if;
  end if;

  -- The person. Refused at the gate is the failure; "no such row" is the pass,
  -- because it means the gate let them through to look.
  if v_person is null then
    raise notice 'note  no active human Billing seat, so the other half was not exercised';
  else
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_person, 'role', 'authenticated')::text, true);
    if not coalesce(public.billing_hands(), false) then
      failures := failures || 'a real Billing seat no longer satisfies billing_hands()'::text;
    end if;
    begin
      perform public.set_authorization_status(v_auth, 'Due', null, null);
      failures := failures || 'set_authorization_status answered nothing for a real Billing seat'::text;
    exception
      when insufficient_privilege then
        failures := failures || 'a real Billing seat was refused the gate on set_authorization_status'::text;
      when no_data_found then null;
      when others then
        v_said := sqlerrm;
        failures := failures || format('a real Billing seat got an unexpected answer: %s', v_said)::text;
    end;
  end if;

  -- The scheduler: no staff seat at all.
  perform set_config('request.jwt.claims', '', true);
  if not coalesce(public.writing_as_the_database(), false) then
    failures := failures || 'the database writing as itself does not satisfy writing_as_the_database()'::text;
  end if;

  select count(*) into v_blank_before from public.authorization_events
   where became = 'Closed' and staff_id is null and staff_name is null;

  -- Driven far enough forward that there is something to close, so the path is
  -- exercised rather than reported empty. Rolled back with everything else.
  select public.close_empty_coaching_months(public.practice_today() + 400) into v_closed;
  if v_closed is null then
    failures := failures || 'the scheduled close answered nothing'::text;
  elsif v_closed = 0 then
    raise notice 'note  nothing was closeable even 400 days out, so the naming was not exercised';
  else
    select count(*) into v_named from public.authorization_events
     where became = 'Closed' and staff_name = 'The scheduler';
    if v_named < v_closed then
      failures := failures || format('%s months were closed and only %s of the event rows name the job',
                                     v_closed, v_named)::text;
    end if;

    -- It went through the front door, so the trigger's own stamps are on it.
    if exists (select 1 from public.authorizations a
                where a.status = 'Closed' and a.closed_reason = 'Zero hours'
                  and a.closed_at is null) then
      failures := failures || 'a month was closed without closed_at, so it did not go through the one door'::text;
    end if;
  end if;

  select count(*) into v_blank_after from public.authorization_events
   where became = 'Closed' and staff_id is null and staff_name is null;
  if v_blank_after is distinct from v_blank_before then
    failures := failures || format('the closes that carry no person went from %s to %s - those rows are left alone',
                                   v_blank_before, v_blank_after)::text;
  end if;

  if array_length(failures, 1) > 0 then
    raise exception '%', array_to_string(failures, E'\n');
  end if;

  raise notice 'ok  an automated Billing seat is refused by the money, and a person is not';
  raise notice 'ok  the scheduled close runs through the one door and signs its own work';
  raise notice 'ok  the % closes that carry no person are untouched', v_blank_before;
end $$;

rollback;

-- --- NO AUTOMATED MONEY VERIFIED ---
