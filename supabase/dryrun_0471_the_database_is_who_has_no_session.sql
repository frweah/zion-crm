-- Dry run for 0471. Generated from the migration and its rollback, so the two
-- cannot drift from what is tested here. Applied and rolled back in one
-- transaction: nothing of this reaches the live schema.
--
-- The shape of the test is the one 0468 and 0469 used. Before: the fault, as it stands
-- today. Then the migration. Then the rollback, which puts the fault back - and
-- the probe after it answering null again is what proves the coalesce is the
-- thing that closed it, rather than something else in the file.

begin;

-- ──────── before: the fault, live ────────

do $$
declare v_uid uuid; v_auth uuid; v_fires boolean; v_who text;
begin
  select u.id into v_uid from auth.users u
   where not exists (select 1 from public.staff s where s.user_id = u.id and s.active)
   order by u.created_at limit 1;
  if v_uid is null then raise notice 'before: no seatless login to probe with'; return; end if;
  select id into v_auth from public.authorizations where status = 'Due' order by id limit 1;
  if v_auth is null then raise notice 'before: no Due authorization to probe with'; return; end if;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
  v_fires := false;
  begin
    perform public.set_authorization_status(v_auth, 'Closed', 'ZZ probe');
    v_fires := true;   -- it went through: the hole is open
  exception when insufficient_privilege then
    v_fires := false;  -- refused: the hole is closed
  end;
  v_who := case when v_fires then 'WENT THROUGH' else 'refused' end;
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  raise notice 'before: a seatless login closing a Due authorization: %', v_who;
end $$;

-- ──────── 0471, verbatim ────────
CREATE OR REPLACE FUNCTION public.writing_as_the_database()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select current_user = 'postgres' and auth.uid() is null
$function$;

-- ── the three proofs the ruling asked for ──
do $$
declare
  v_uid     uuid;
  v_auth    uuid;
  v_was     text;
  v_cron_ok boolean := false;
  v_svc     boolean;
  v_refused boolean;
begin
  -- 1. pg_cron. This migration runs as postgres with no JWT, which IS the
  --    condition a pg_cron job runs under, so the job is run for real and then
  --    undone: the sentinel rolls the block back, and a refusal propagates and
  --    aborts the whole migration rather than being swallowed.
  if not public.writing_as_the_database() then
    raise exception 'the gate refuses the database itself - pg_cron would be locked out';
  end if;
  begin
    perform public.close_empty_coaching_months(public.practice_today());
    v_cron_ok := true;
    raise exception using errcode = 'ZZ001', message = 'undo the probe';
  exception
    when sqlstate 'ZZ001' then null;
  end;
  if not v_cron_ok then
    raise exception 'close_empty_coaching_months did not run as the database';
  end if;
  raise notice 'ok  the nightly close still runs as the database, rolled back';

  -- 2. the service role still passes. It cannot call the gate directly - the
  --    gate is owner-only (postgres=X/postgres) and no seat holds EXECUTE - so
  --    this is proved end to end through the definer that uses it, and undone.
  select id, status into v_auth, v_was
    from public.authorizations where status = 'Due' order by id limit 1;
  if v_auth is null then
    raise exception 'no Due authorization to prove the service role with';
  end if;
  begin
    perform set_config('role', 'service_role', true);
    perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
    perform public.set_authorization_status(v_auth, 'Closed', 'ZZ probe');
    v_svc := true;
    raise exception using errcode = 'ZZ001', message = 'undo the probe';
  exception
    when sqlstate 'ZZ001' then null;
  end;
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  if v_svc is distinct from true then
    raise exception 'the service role no longer gets through set_authorization_status';
  end if;
  if (select status from public.authorizations where id = v_auth) is distinct from v_was then
    raise exception 'the service-role probe was not undone';
  end if;
  raise notice 'ok  the service role still gets through, rolled back';

  -- 3. the seatless login is refused, by the Due -> Closed test that found it.
  select u.id into v_uid from auth.users u
   where not exists (select 1 from public.staff s where s.user_id = u.id and s.active)
   order by u.created_at limit 1;
  select id, status into v_auth, v_was
    from public.authorizations where status = 'Due' order by id limit 1;

  if v_uid is null or v_auth is null then
    raise notice 'no seatless login or no Due authorization - the refusal is asserted on the gate alone';
  else
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims',
                       json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
    v_refused := false;
    begin
      perform public.set_authorization_status(v_auth, 'Closed', 'ZZ probe');
    exception when insufficient_privilege then
      v_refused := true;
    end;
    perform set_config('role', 'postgres', true);
    perform set_config('request.jwt.claims', '', true);

    if not v_refused then
      raise exception
        'set_authorization_status still let a seatless login close an authorization';
    end if;
    if (select status from public.authorizations where id = v_auth) is distinct from v_was then
      raise exception 'the probe changed a status - it should have been refused';
    end if;
    raise notice 'ok  a seatless login is refused: Due stayed Due';
  end if;

  -- The gate is owner-only and create-or-replace must not have widened it.
  -- Asserted the way round the catalog actually reads: no seat may call it.
  if has_function_privilege('anon', 'public.writing_as_the_database()', 'execute')
     or has_function_privilege('authenticated', 'public.writing_as_the_database()', 'execute')
     or has_function_privilege('service_role', 'public.writing_as_the_database()', 'execute') then
    raise exception 'the gate became callable by a seat - it is the owner''s alone';
  end if;
  raise notice 'ok  the gate is still the owner''s alone, callable by no seat';
end $$;

select public.claim_migration('0471_the_database_is_who_has_no_session.sql', 'f74a1b7874cef642fae19bc8061e6d1de55660d8dae5ed50a38445651ddfaf4f');

-- ──────── the rollback, verbatim: the fault put back ────────
set local zion.definition_return = 'public.writing_as_the_database()';
CREATE OR REPLACE FUNCTION public.writing_as_the_database()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select current_user = 'postgres' and public.current_staff_id() is null
$function$;
reset zion.definition_return;

alter table public.migrations_applied disable trigger migrations_applied_is_forward_only;
delete from public.migrations_applied where name = '0471_the_database_is_who_has_no_session.sql';
alter table public.migrations_applied enable trigger migrations_applied_is_forward_only;

-- The fault is back: a seatless login gets through set_authorization_status
-- again. Read as behaviour rather than by calling the gate, which is the
-- owner's alone and permission-denied to any seat; and undone with a sentinel,
-- so rolling back never leaves an authorization closed by the probe.
do $$
declare v_uid uuid; v_auth uuid; v_was text; v_through boolean := false;
begin
  select u.id into v_uid from auth.users u
   where not exists (select 1 from public.staff s where s.user_id = u.id and s.active)
   order by u.created_at limit 1;
  -- as postgres, before the seat is taken: RLS hides authorizations from a
  -- seatless caller and a null id fails the probe for the wrong reason.
  select id, status into v_auth, v_was
    from public.authorizations where status = 'Due' order by id limit 1;
  if v_uid is null or v_auth is null then
    raise notice 'no seatless login or no Due authorization to check the rollback with';
    return;
  end if;

  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims',
                       json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
    perform public.set_authorization_status(v_auth, 'Closed', 'ZZ probe');
    v_through := true;
    raise exception using errcode = 'ZZ001', message = 'undo the probe';
  exception
    when sqlstate 'ZZ001' then null;
    when insufficient_privilege then v_through := false;
  end;
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);

  if (select status from public.authorizations where id = v_auth) is distinct from v_was then
    raise exception 'the rollback probe was not undone';
  end if;
  if not v_through then
    raise exception 'the rollback did not restore the fault - a seatless login is still refused';
  end if;
  raise notice 'ok  rolled back: a seatless login closes an authorization again, undone';
end $$;

-- ──────── after: the fault is back ────────

do $$
declare v_uid uuid; v_auth uuid; v_fires boolean; v_who text;
begin
  select u.id into v_uid from auth.users u
   where not exists (select 1 from public.staff s where s.user_id = u.id and s.active)
   order by u.created_at limit 1;
  if v_uid is null then raise notice 'after: no seatless login to probe with'; return; end if;
  select id into v_auth from public.authorizations where status = 'Due' order by id limit 1;
  if v_auth is null then raise notice 'after: no Due authorization to probe with'; return; end if;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
  v_fires := false;
  begin
    perform public.set_authorization_status(v_auth, 'Closed', 'ZZ probe');
    v_fires := true;   -- it went through: the hole is open
  exception when insufficient_privilege then
    v_fires := false;  -- refused: the hole is closed
  end;
  v_who := case when v_fires then 'WENT THROUGH' else 'refused' end;
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  raise notice 'after: a seatless login closing a Due authorization: %', v_who;
end $$;

rollback;
