-- Rollback of 0463. Authored before 0463 was applied.
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/rollback_0463_the_ledger_refuses_the_system_account.sql
--
-- This is the first rollback written since the ledger existed, and it runs into
-- the thing the ledger is for: **a claimed migration cannot simply be
-- un-recorded.** The forward-only trigger refuses a DELETE to the owner
-- included, so undoing 0463's effects would leave its hash on the record and
-- the file could never be applied again - which would be the rule working
-- correctly and still be useless.
--
-- So this uses the escape hatch the trigger's own message names: drop the
-- trigger on purpose, remove the one row, put the trigger back. Written out
-- rather than hidden in a helper, because a rollback that quietly erases a
-- ledger entry is the shape of the thing being guarded against. Three
-- properties keep it honest: it names the one row by the migration it is
-- undoing, it is inside the same transaction as the rest of the rollback, and
-- it asserts the trigger is back before it commits.

begin;

-- 0463 only calls apply_system_read_only, which drops and recreates its three
-- policies, so undoing it is dropping them.
drop policy if exists system_read_only_insert on public.migrations_applied;
drop policy if exists system_read_only_update on public.migrations_applied;
drop policy if exists system_read_only_delete on public.migrations_applied;

alter table public.migrations_applied disable trigger migrations_applied_is_forward_only;
delete from public.migrations_applied
 where name = '0463_the_ledger_refuses_the_system_account.sql';
alter table public.migrations_applied enable trigger migrations_applied_is_forward_only;

do $$
declare
  v_blocked boolean;
begin
  if exists (
    select 1 from pg_policies
     where schemaname = 'public' and tablename = 'migrations_applied'
       and policyname in ('system_read_only_insert', 'system_read_only_update', 'system_read_only_delete')
  ) then
    raise exception 'A system_read_only policy survived the rollback.';
  end if;

  if exists (select 1 from public.migrations_applied
              where name = '0463_the_ledger_refuses_the_system_account.sql') then
    raise exception '0463 is still on the record, so the file could never be applied again.';
  end if;

  -- The hatch is shut again. Asserted by using it, because a trigger that is
  -- present and disabled looks exactly like one that is working.
  begin
    v_blocked := false;
    delete from public.migrations_applied where recorded = 'backfilled';
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'The forward-only trigger is still off after the rollback, which leaves the ledger writable.';
  end if;

  raise notice 'ok  the policies are gone, 0463 is off the record, and the ledger is forward-only again';
end $$;

commit;
