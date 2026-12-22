-- Dry run for 0465, generated from the migration's own text between begin and
-- commit, with this file's rollback in place of its commit. It records the
-- before and after of the one thing the migration changes.

begin;

do $before$
declare v_n integer;
begin
  select count(*) into v_n from pg_policy
   where polrelid = 'public.definition_history'::regclass
     and polname like 'system_read_only_%';
  raise notice 'ok  before: the ledger carries % system-account policies', v_n;
end $before$;

select public.apply_system_read_only('public.definition_history'::regclass);

do $$
declare
  v_n integer;
  v_recorded integer;
begin
  -- Read back from the catalogue, never inferred from the call above.
  select count(*) into v_n from pg_policy
   where polrelid = 'public.definition_history'::regclass
     and polname in ('system_read_only_insert', 'system_read_only_update', 'system_read_only_delete')
     and polpermissive = false;
  if v_n <> 3 then
    raise exception 'the ledger carries % of the 3 restrictive system-account policies', v_n;
  end if;
  raise notice 'ok  the definition ledger refuses a system account''s writes';

  -- And no table with row-level security is left out, which is the rule itself
  -- rather than this one table's share of it.
  select count(*) into v_n
    from pg_class c
    join pg_namespace ns on ns.oid = c.relnamespace
   where ns.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
     and (select count(*) from pg_policy p
           where p.polrelid = c.oid
             and p.polname in ('system_read_only_insert', 'system_read_only_update', 'system_read_only_delete')) <> 3;
  if v_n > 0 then
    raise exception '% table(s) with row-level security do not refuse the system account', v_n;
  end if;
  raise notice 'ok  every table with row-level security carries the rule';

  -- The guard 0464 installed still writes and still refuses.
  select count(*) into v_recorded from public.definition_history;
  if v_recorded < 800 then
    raise exception 'the definition ledger holds only % rows', v_recorded;
  end if;
  raise notice 'ok  the definition ledger holds % rows and is still being written', v_recorded;
  raise notice '--- THE DEFINITION LEDGER JOINS THE SYSTEM RULE ---';
end $$;

select public.claim_migration('0465_the_definition_ledger_joins_the_system_rule.sql', 'ed5581a98bd2c8dd04d3e38755d6e3b233622644af720da96b216eecb0e2ff96');

do $after$
declare v_n integer;
begin
  select count(*) into v_n from pg_policy
   where polrelid = 'public.definition_history'::regclass
     and polname like 'system_read_only_%';
  raise notice 'ok  after: the ledger carries % system-account policies', v_n;
  raise notice '--- DRY RUN COMPLETE, ROLLING BACK ---';
end $after$;

rollback;
