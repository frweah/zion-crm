-- Rollback of 0452 — the override asks who is calling
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/rollback_0452_the_override_asks_who_is_calling.sql
--
-- Authored before 0452 was applied, as every migration's rollback now is.
--
-- It DROPS the function rather than restoring 0450's version of it, and that
-- is the whole point: 0450's version is the one the suite failed, an elevated
-- function over an Admin-only table with no check of who is calling. A
-- rollback that put it back would undo a security fix and leave the suite red,
-- which is not a rollback anybody wants at two in the morning.
--
-- Dropping it returns the practice to where it stood before 1d: no per-number
-- routing at all. That is safe by construction. `sms_provider()` and
-- `org_settings.sms_provider` are untouched, so every number goes by the
-- practice-wide switch, and a send whose code calls the missing function fails
-- and is recorded Failed and retryable rather than going out by the wrong
-- carrier. The override rows themselves are left where they are - the table is
-- 0450's, not this migration's, and `rollback_0450` is what removes it.

begin;

drop function if exists public.sms_provider_for(text);

do $$
begin
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'sms_provider_for'
  ) then
    raise exception 'sms_provider_for is still there, so the rollback did not take';
  end if;
  raise notice 'ROLLBACK OF 0452 COMPLETE — no function routes by number; every number follows the practice switch';
end $$;

commit;
