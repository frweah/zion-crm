-- Zion Vocational Rehab CRM — rollback of 0467: the practice records its
-- schema changes
--
-- Authored before the migration. Event triggers go first, because while one is
-- registered its function cannot be dropped, and a half-dropped audit is worse
-- than either state.

begin;

drop event trigger if exists a_schema_change_is_recorded;
drop event trigger if exists a_dropped_object_is_recorded;
drop function if exists public.a_schema_change_is_recorded();
drop function if exists public.a_dropped_object_is_recorded();
drop trigger if exists schema_changes_is_forward_only on public.schema_changes;
drop function if exists public.schema_changes_is_forward_only();
drop table if exists public.schema_changes;

alter table public.migrations_applied disable trigger migrations_applied_is_forward_only;
delete from public.migrations_applied where name = '0467_the_practice_records_its_schema_changes.sql';
alter table public.migrations_applied enable trigger migrations_applied_is_forward_only;

do $$
begin
  if exists (select 1 from pg_event_trigger
              where evtname in ('a_schema_change_is_recorded', 'a_dropped_object_is_recorded')) then
    raise exception 'an event trigger survived the rollback';
  end if;
  if to_regclass('public.schema_changes') is not null then
    raise exception 'public.schema_changes survived the rollback';
  end if;
  if exists (select 1 from public.migrations_applied
              where name = '0467_the_practice_records_its_schema_changes.sql') then
    raise exception 'the ledger still records 0467 as applied';
  end if;
  raise notice 'ok  both event triggers, all three functions and the table are gone';
  raise notice '--- 0467 ROLLED BACK ---';
end $$;

commit;
