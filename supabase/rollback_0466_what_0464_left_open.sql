-- Zion Vocational Rehab CRM — rollback of 0466: what 0464 left open
--
-- Authored before the migration, as every rollback is. It puts the two grants
-- back exactly as Supabase's default privileges left them, which is what
-- production held between 21 and 22 December 2026 — not a state anybody chose,
-- but the state 0466 changed, and a rollback restores what was there rather
-- than what should have been.
--
-- There is nothing else to undo. 0466 creates no object, drops none, and
-- touches no row.

begin;

grant usage, select, update on sequence public.definition_history_id_seq
  to anon, authenticated;
grant execute on function public.definition_history_is_forward_only()
  to authenticated;

-- The ledger refuses UPDATE and DELETE from everybody, the owner included, so
-- its row is removed the way 0463 established: disable the trigger, delete,
-- enable it again. Inside this transaction, so a failure leaves both the row
-- and the trigger as they were.
alter table public.migrations_applied disable trigger migrations_applied_is_forward_only;
delete from public.migrations_applied where name = '0466_what_0464_left_open.sql';
alter table public.migrations_applied enable trigger migrations_applied_is_forward_only;

do $$
begin
  if not has_sequence_privilege('authenticated', 'public.definition_history_id_seq', 'USAGE') then
    raise exception 'the rollback did not put the sequence grant back';
  end if;
  if not has_function_privilege('authenticated', 'public.definition_history_is_forward_only()', 'EXECUTE') then
    raise exception 'the rollback did not put the function grant back';
  end if;
  if exists (select 1 from public.migrations_applied where name = '0466_what_0464_left_open.sql') then
    raise exception 'the ledger still records 0466 as applied';
  end if;
  raise notice 'ok  both grants are back and the ledger no longer records 0466';
  raise notice '--- 0466 ROLLED BACK ---';
end $$;

commit;
