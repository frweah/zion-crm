-- Rollback of 0462. Authored before 0462 was applied.
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/rollback_0462_forward_only_by_content_hash.sql
--
-- 0462 creates three new objects and changes none that existed, so this drops
-- them and restores nothing. Written anyway, and read back from the catalog,
-- because "the rollback is obvious" is how a rollback comes to be sketched
-- rather than authored - and because the one thing here that is NOT obvious is
-- the order: `claim_migration` and the trigger function both depend on the
-- table, so the table cannot go first.
--
-- WHAT THIS THROWS AWAY, said plainly: the record of which migrations have been
-- applied. After this runs, nothing in the database knows that the four hundred
-- and seventy files were applied, and `record-applied-migrations.mjs` is the
-- only way to put that back. It reads the files, so it can only say what they
-- hash to today - not when each went in or who sent it. That is a real loss and
-- it is the reason to be sure before running this.

begin;

drop trigger if exists migrations_applied_is_forward_only on public.migrations_applied;
drop function if exists public.migrations_applied_is_forward_only();
drop function if exists public.claim_migration(text, text);
drop table if exists public.migrations_applied;

do $$
begin
  if to_regclass('public.migrations_applied') is not null then
    raise exception 'The ledger is still there after the rollback.';
  end if;
  if to_regprocedure('public.claim_migration(text,text)') is not null then
    raise exception 'claim_migration survived the rollback, so it would refuse against a table that is gone.';
  end if;
  if to_regprocedure('public.migrations_applied_is_forward_only()') is not null then
    raise exception 'The forward-only trigger function survived the rollback.';
  end if;
  raise notice 'ok  the ledger, its guard and its claim function are gone';
end $$;

commit;
