-- Rollback for 0475 — the money view is the caller's
--
-- Returns `authorization_economics` to running as its owner, which is the
-- state in which a signed-in caller with no staff row reads every row of it
-- the moment nothing else in the query happens to filter them out. Only run
-- this if 0475 broke something; the hole it closes is real and open.
--
-- Proves the fault is back rather than announcing it: a seatless seat reads
-- authorizations through an owner-run view again.

begin;

alter view public.authorization_economics reset (security_invoker);

do $rollback$
declare
  v_inv text;
begin
  select coalesce((select option_value from pg_options_to_table(c.reloptions)
                    where option_name = 'security_invoker'), 'not set')
    into v_inv
    from pg_class c
   where c.oid = 'public.authorization_economics'::regclass;

  if v_inv <> 'not set' then
    raise exception 'the view still carries security_invoker = %', v_inv;
  end if;

  -- What this means, said plainly rather than measured: the view is read with
  -- its owner's rights again, so `authorizations_read` does not apply to it,
  -- and the only thing keeping a seatless caller out is the inner join to
  -- `authorization_amount_for` happening to return them nothing. Reading the
  -- view here would show that join still working and prove nothing.
  -- `verify_the_money_view_is_the_callers` is what fails from here.
  raise notice 'rolled back: the view runs as its owner again, and the wall is an inner join';
end $rollback$;

-- The ledger is forward-only, so the row has to be removed with the trigger
-- stood down, or this migration can never be applied again.
alter table public.migrations_applied disable trigger user;
delete from public.migrations_applied
 where name = '0475_the_money_view_is_the_callers.sql';
alter table public.migrations_applied enable trigger user;

commit;
