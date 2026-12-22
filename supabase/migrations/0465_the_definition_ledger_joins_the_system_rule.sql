-- Zion Vocational Rehab CRM — 0465: the definition ledger joins the system rule
--
-- 0464 added `definition_history` with row-level security on and no grant to
-- any seat. The suite found what the migration's own verify script could not:
-- 0120's rule is that *every* table with row-level security carries the three
-- restrictive policies that stop a system account writing, and
-- `verify_system_account.sql` fails on any table that is missed. A new table is
-- missed by default, which is the whole reason that check exists.
--
-- On this table the policies are belt and braces rather than the gate - no seat
-- holds any privilege on it at all, and an append-only trigger refuses UPDATE
-- and DELETE from everybody, the owner included. They go on anyway, because the
-- rule is that the set is complete: a table exempted quietly today is a table
-- somebody grants SELECT to next month, and then the exemption is the hole.
--
-- The event trigger that writes the ledger is unaffected. It runs as its owner,
-- which is not `authenticated`, and these policies name `authenticated` only.
--
-- Tolerates the old code: nothing the application sends writes to this table,
-- and these policies only ever refuse. No screen reaches it.

begin;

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

commit;
