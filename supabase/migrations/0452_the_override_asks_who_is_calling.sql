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

commit;
