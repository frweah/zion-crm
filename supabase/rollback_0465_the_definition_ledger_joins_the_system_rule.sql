-- Rollback for 0465 — the definition ledger joins the system-account rule
--
-- Written before the migration. It takes the three restrictive policies off
-- definition_history and leaves everything else alone. 0464's guard, its event
-- trigger and the ledger's own rows are untouched: this migration adds nothing
-- but policies, so there is nothing else to undo.
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/rollback_0465_the_definition_ledger_joins_the_system_rule.sql

begin;

drop policy if exists system_read_only_insert on public.definition_history;
drop policy if exists system_read_only_update on public.definition_history;
drop policy if exists system_read_only_delete on public.definition_history;

alter table public.migrations_applied disable trigger migrations_applied_is_forward_only;
delete from public.migrations_applied where name = '0465_the_definition_ledger_joins_the_system_rule.sql';
alter table public.migrations_applied enable trigger migrations_applied_is_forward_only;

do $$
declare v_n integer;
begin
  select count(*) into v_n from pg_policy
   where polrelid = 'public.definition_history'::regclass
     and polname like 'system_read_only_%';
  if v_n <> 0 then
    raise exception '% system-account policies are still on the ledger', v_n;
  end if;
  if exists (select 1 from public.migrations_applied
              where name = '0465_the_definition_ledger_joins_the_system_rule.sql') then
    raise exception 'the ledger still records 0465 as applied';
  end if;
  raise notice 'ok  0465 is rolled back';
end $$;

commit;
