-- Rollback of 0457. Authored before the migration was applied.
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/rollback_0457_admin_can_see_the_warrant_it_may_correct.sql
--
-- 0457 adds one function and nothing else: no column, no grant on an existing
-- object, no policy. So the rollback is the drop, and the drop takes the
-- function's own grants with it. Nothing existed under this name before 0457,
-- which is read back below rather than assumed - a rollback that silently
-- dropped somebody else's function would be worse than the thing it undoes.

begin;

do $$
begin
  if to_regprocedure('public.payment_warrants_for_admin(uuid[])') is null then
    raise notice 'ok  nothing to roll back - the function is not there';
  else
    drop function public.payment_warrants_for_admin(uuid[]);
    raise notice 'ok  payment_warrants_for_admin dropped, its grants with it';
  end if;

  if to_regprocedure('public.payment_warrants_for_admin(uuid[])') is not null then
    raise exception 'The function is still there after the drop.';
  end if;

  -- And the thing 0457 never touched is still true: the two columns stay shut
  -- to the role everybody shares. If this ever reads true, something other
  -- than the rollback has opened them.
  if has_column_privilege('authenticated', 'public.payments', 'warrant_no', 'SELECT')
     or has_column_privilege('authenticated', 'public.payments', 'voucher', 'SELECT') then
    raise exception 'The warrant columns are open to authenticated, which 0457 never did.';
  end if;
  raise notice 'ok  warrant_no and voucher are still closed to anon and authenticated';
end $$;

commit;
