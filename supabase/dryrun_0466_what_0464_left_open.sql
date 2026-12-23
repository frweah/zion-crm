-- Dry run for 0466 — what 0464 left open
--
-- Generated from supabase/migrations/0466_what_0464_left_open.sql and from
-- supabase/rollback_0466_what_0464_left_open.sql, by taking the text of each
-- between its begin and its commit unchanged. What runs here is the two
-- files; their begin/commit are replaced by this file's, which rolls back.
--
-- Three things are proved, in order: the state the migration expects to find,
-- the migration itself, and that the rollback puts back what it found.

begin;

do $dry$
declare v_n integer;
begin
  select count(*) into v_n from (values ('USAGE'),('SELECT'),('UPDATE')) p(priv)
   cross join (values ('anon'),('authenticated')) r(who)
   where has_sequence_privilege(r.who,'public.definition_history_id_seq',p.priv);
  if v_n <> 6 then
    raise exception 'before: expected 6 open sequence grants, found %', v_n;
  end if;
  if not has_function_privilege('authenticated','public.definition_history_is_forward_only()','EXECUTE') then
    raise exception 'before: the trigger function is already shut';
  end if;
  raise notice 'before  6 sequence grants open, and the trigger function executable by a seat';
end $dry$;

-- ---- 0466, verbatim ----
revoke all on sequence public.definition_history_id_seq from anon, authenticated;
revoke all on function public.definition_history_is_forward_only() from anon, authenticated;

do $$
declare
  v_open text;
begin
  -- Read back from the catalogue. The migration says what was asked for.
  select string_agg(format('%s on %s to %s', priv, obj, who), ', ')
    into v_open
    from (
      select p.priv, 'definition_history_id_seq' as obj, r.who
        from (values ('USAGE'), ('SELECT'), ('UPDATE')) as p(priv)
       cross join (values ('anon'), ('authenticated')) as r(who)
       where has_sequence_privilege(r.who, 'public.definition_history_id_seq', p.priv)
      union all
      select 'EXECUTE', 'definition_history_is_forward_only()', r.who
        from (values ('anon'), ('authenticated')) as r(who)
       where has_function_privilege(r.who, 'public.definition_history_is_forward_only()', 'EXECUTE')
    ) still_open;
  if v_open is not null then
    raise exception 'still open to a seat: %', v_open;
  end if;
  raise notice 'ok  the ledger''s sequence and all three of its functions are shut to anon and authenticated';

  -- And the two 0464 closed on purpose are still closed, so this did not read as
  -- green by having lost track of them.
  if has_function_privilege('authenticated', 'public.definition_hash(oid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.a_definition_does_not_come_back()', 'EXECUTE') then
    raise exception 'one of the two functions 0464 closed is executable by a seat again';
  end if;
  raise notice 'ok  the two 0464 closed are still closed';

  -- Nothing was taken from the roles that do the work.
  if not has_sequence_privilege('service_role', 'public.definition_history_id_seq', 'USAGE') then
    raise exception 'service_role lost USAGE on the ledger sequence';
  end if;
  raise notice 'ok  service_role still holds the sequence';
end $$;

-- The guard still records, with the sequence shut. An identity column asks
-- Postgres for the next value rather than asking the caller's privileges, and
-- this is the statement that proves it rather than the comment that claims it.
do $$
declare
  v_before bigint;
  v_after bigint;
begin
  select count(*) into v_before from public.definition_history;
  create or replace function public.zz_0466_probe() returns text
    language sql immutable as $probe$ select 'first' $probe$;
  select count(*) into v_after from public.definition_history;
  if v_after <= v_before then
    raise exception 'the guard stopped recording when the sequence was shut';
  end if;
  raise notice 'ok  the guard still records with the sequence shut (% rows)', v_after;
  drop function public.zz_0466_probe();
end $$;

select public.claim_migration('0466_what_0464_left_open.sql', '67587045b489ea8242a929315391ac89b183491a3bf6fde8d34c129304a9a09a');
-- ---- end of 0466 ----

do $dry$
begin
  if not exists (select 1 from public.migrations_applied where name = '0466_what_0464_left_open.sql') then
    raise exception 'after: the ledger does not record 0466';
  end if;
  raise notice 'after   the ledger records 0466 by name and hash';
end $dry$;

-- ---- the rollback, verbatim ----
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
-- ---- end of the rollback ----

do $dry$
declare v_n integer;
begin
  select count(*) into v_n from (values ('USAGE'),('SELECT'),('UPDATE')) p(priv)
   cross join (values ('anon'),('authenticated')) r(who)
   where has_sequence_privilege(r.who,'public.definition_history_id_seq',p.priv);
  if v_n <> 6 then
    raise exception 'the rollback restored % of the 6 sequence grants', v_n;
  end if;
  raise notice 'ok  the rollback puts all six back, and the ledger row with them';
  raise notice '--- 0466 DRY RUN ---';
end $dry$;

rollback;
