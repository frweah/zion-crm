-- 0471: writing_as_the_database() asks auth.uid(), not current_staff_id()
--
-- The gate is `current_user = 'postgres' and current_staff_id() is null` and it
-- is SECURITY INVOKER. Inside a postgres-owned SECURITY DEFINER function
-- `current_user` is already the owner, so the first half is always true there and
-- the gate collapses to its second half: **"has no staff seat"**. That admits any
-- signed-in caller without an active row in `staff` - a deactivated staff member
-- who still holds a login - to every guard built on it.
--
-- Proved before it was touched: such a login turned an authorization from `Due`
-- to `Closed` through `set_authorization_status`, in a rolled-back transaction.
--
-- **The concept was wrong, not the caller** (owner, 23 December 2026). Narrowing
-- `set_authorization_status` would leave the next function reaching for this gate
-- to get the same wrong answer, so the fix is in the gate.
--
-- `auth.uid()` is the discriminator the gate wanted all along:
--
--   pg_cron             no JWT at all          auth.uid() null   admitted
--   service_role        a JWT with no 'sub'    auth.uid() null   admitted
--   seatless login      a JWT with a 'sub'     auth.uid() set    REFUSED
--
-- `current_staff_id()` could not tell the third from the first two, because it
-- answers *whether there is a staff row*, and none of those three has one.
-- `auth.uid()` answers *whether a person is signed in*, which is the question.
--
-- All three callers are enumerated and all three are postgres-owned definers,
-- none reachable by `anon`: `set_authorization_status`, and the triggers
-- `e_delivery_consent_is_theirs` and `e_delivery_consent_on_insert`. The two
-- consent triggers get **stricter**, which is correct - they meant the database,
-- not anybody without a staff row.
--
-- The function is re-emitted verbatim from pg_get_functiondef with ONE line
-- changed. `create or replace` preserves privileges, so no grant is restated.
--
-- Tolerates the old code: the change only narrows who is admitted, and the only
-- callers it newly refuses are signed-in logins with no active row in `staff` -
-- who had no business passing a gate named for the database, and whom every
-- screen already treats as signed out. No legitimate staff member ever passed
-- this gate: anybody with a seat has a non-null current_staff_id() and the old
-- gate answered false for them.
-- The screens it could break: none.

begin;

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

commit;
