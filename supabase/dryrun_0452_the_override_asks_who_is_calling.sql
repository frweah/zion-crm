-- 0452 — the override asks who is calling
--
-- 0450 gave every signed-in seat a SECURITY DEFINER function that reads a
-- table only Admin may read, and did not ask who was calling. The suite caught
-- it the same evening:
--
--   verify_portal_rls.sql — FAILED: elevated functions a signed-in user can
--   call with no check of who is calling: sms_provider_for
--
-- 0450's own verify script was green, and this is the rule it was never asked
-- to prove: a script written for a new rule proves the new rule, and only the
-- suite proves the old ones still hold. The hole is the shape of the whole
-- reason that rule exists - the care taken to make `sms_number_carrier`
-- Admin-only was undone one statement later by a definer function over it that
-- anybody could call. A seat that cannot open the table could still ask this
-- function, number by number, which numbers the practice has moved.
--
-- The caller check is `is_active_staff()` rather than Admin. Admin would be
-- wrong: every seat that sends a text has to be able to route one, and routing
-- is the whole job of this function. What was never intended is that somebody
-- who is not staff at all, or whose account has been turned off, can ask it.
--
-- Null rather than an exception, because the application already has one
-- answer for every way of not knowing which carrier to use: `readSwitch`
-- refuses the send and says so. An exception here would be a second way of
-- saying the same thing, and a stack trace instead of a sentence.
--
-- Tolerates the old code: the signature does not change and the answer does not
-- change for any seat that could legitimately send a text, which is every
-- caller the live code has.

begin;

-- GENERATED from 0452 by hand-free substitution. Do not edit: edit 0452.
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname='sms_provider_for';
  if d is null then raise exception 'BEFORE: sms_provider_for is not there at all'; end if;
  if d ~ '(current_staff_id|current_staff_role|is_admin|is_active_staff|filing_caller_role|can_see_restricted|can_manage_portal|portal_session_account_id|portal_client_id|auth[.]uid[(][)]|auth[.]jwt[(][)])' then
    raise exception 'BEFORE: it already checks the caller, so there is nothing to prove';
  end if;
  raise notice 'BEFORE 1: sms_provider_for is elevated and checks nobody - this is what the suite failed';
end $$;


create or replace function public.sms_provider_for(p_phone text)
returns text
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select case
    -- The sweeps send without anybody watching and they connect as
    -- `service_role`, which carries no `auth.uid()` - so a bare
    -- `is_active_staff()` here would have refused every reminder and every
    -- scheduled text the practice sends. That is a worse fault than the one
    -- this migration fixes, and it would have shown up as texts quietly not
    -- going out rather than as anything failing loudly. Twenty-seven of this
    -- database's definer functions already admit `service_role` this way.
    when coalesce((select auth.role()), '') = 'service_role' then coalesce(
      (select o.provider
         from public.sms_number_carrier o
        where o.phone = public.normalize_phone(p_phone)),
      (select s.sms_provider from public.org_settings s where s.id = true)
    )
    when not (select public.is_active_staff()) then null
    else coalesce(
      (select o.provider
         from public.sms_number_carrier o
        where o.phone = public.normalize_phone(p_phone)),
      (select s.sms_provider from public.org_settings s where s.id = true)
    )
  end;
$$;

revoke all on function public.sms_provider_for(text) from public;
grant execute on function public.sms_provider_for(text) to authenticated, service_role;


do $$
declare d text; v_as_nobody text; v_as_service text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname='sms_provider_for';

  if d !~ '(current_staff_id|current_staff_role|is_admin|is_active_staff|filing_caller_role|can_see_restricted|can_manage_portal|portal_session_account_id|portal_client_id|auth[.]uid[(][)]|auth[.]jwt[(][)])' then
    raise exception 'AFTER 1: still no caller check, so verify_portal_rls would still fail';
  end if;
  raise notice 'AFTER 1: the definition now checks who is calling';

  -- This session is the migration runner: not staff, no JWT, not service_role.
  select public.sms_provider_for('+13605550111') into v_as_nobody;
  if v_as_nobody is not null then
    raise exception 'AFTER 2: a caller who is not staff still got the answer %', v_as_nobody;
  end if;
  raise notice 'AFTER 2: a caller who is not active staff is told nothing';

  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  select public.sms_provider_for('+13605550111') into v_as_service;
  if v_as_service is distinct from public.sms_provider() then
    raise exception 'AFTER 3: the sweeps would be refused - service_role got % and the switch says %', v_as_service, public.sms_provider();
  end if;
  raise notice 'AFTER 3: the sweeps still route (service_role reads %), so no reminder stops going out', v_as_service;
  perform set_config('request.jwt.claims', '', true);
end $$;

rollback;
