-- Rollback for 0464 — the definition-regression guard
--
-- Written before the migration, as every rollback here is. It takes the guard
-- away and leaves the database as it was: no event trigger, no ledger of
-- definitions, and nothing refusing an old function body.
--
-- What it deliberately does not do: put any function definition back. 0464
-- changes no function but its own, so there is nothing to restore. If a body
-- was reverted by hand while the guard was in place, that is a separate repair
-- and a forward migration, not this file's job.
--
-- Run it the same way as any other migration here:
--   node --env-file=.env.local scripts/run-sql.mjs supabase/rollback_0464_a_definition_does_not_come_back.sql

begin;

drop event trigger if exists a_definition_does_not_come_back;
drop function if exists public.a_definition_does_not_come_back();
drop function if exists public.definition_hash(oid);
drop trigger if exists definition_history_is_forward_only on public.definition_history;
drop function if exists public.definition_history_is_forward_only();
drop table if exists public.definition_history;

-- The ledger row for 0464 goes too, or the database would refuse to apply it
-- again after a rollback - which is the one case where re-applying a migration
-- is the right thing. migrations_applied refuses DELETE through a trigger, so
-- this is done the way 0462's own rollback does it.
alter table public.migrations_applied disable trigger migrations_applied_is_forward_only;
delete from public.migrations_applied where name = '0464_a_definition_does_not_come_back.sql';
alter table public.migrations_applied enable trigger migrations_applied_is_forward_only;

do $$
begin
  if exists (select 1 from pg_event_trigger where evtname = 'a_definition_does_not_come_back') then
    raise exception 'the event trigger is still there';
  end if;
  if to_regclass('public.definition_history') is not null then
    raise exception 'the ledger table is still there';
  end if;
  if exists (select 1 from public.migrations_applied where name = '0464_a_definition_does_not_come_back.sql') then
    raise exception 'the ledger still records 0464 as applied';
  end if;
  raise notice 'ok  0464 is rolled back: no guard, no ledger, no row';
end $$;

commit;
