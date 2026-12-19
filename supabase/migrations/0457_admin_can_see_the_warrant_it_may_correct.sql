-- Admin can see the warrant it is allowed to correct
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/migrations/0457_admin_can_see_the_warrant_it_may_correct.sql
--
-- Owner, 19 December 2026, on the four fields a payment could not be corrected
-- in: "Warrant number and voucher are Admin's by the standing rule and must
-- stay so. They are closed to Admin too only because the column grant went to
-- the role everyone shares - that is a side effect, not a decision. Restore
-- Admin's intended access with a SECURITY DEFINER reader gated on
-- warrant_hands(), returning those two columns to Admin and nobody else."
--
-- What was already true, read off the catalog rather than off a migration:
-- `authenticated` holds SELECT on `claim`, `received_on` and `warrant_date`
-- and does NOT hold it on `warrant_no` or `voucher`. A column grant has one
-- role to give to and every signed-in seat shares it, so closing those two to
-- Billing closed them to Admin in the same stroke. The ruling of 14 November
-- made warrants Admin's; it did not make them nobody's.
--
-- The correction half of the ruling needed nothing. `correct_payment` already
-- refuses `warrant_no` and `voucher` to anybody who fails `warrant_hands()`,
-- before it reads the payment, and the correction log it writes records
-- "(none)" or "(recorded)" rather than the number - which is why this
-- migration is a reader and not a reader and a writer. That was read off
-- `pg_proc` and off the live policy on `authorization_corrections`, which
-- gates a warrant correction on `warrant_hands()` already.
--
-- Nothing is widened for Billing. `billing_hands()` is true for an Admin seat
-- and for a Billing one; `warrant_hands()` is `current_staff_role() = 'Admin'`
-- and nothing else, so a Billing seat gets no rows here, exactly as it gets no
-- rows from `warrant_lines`.
--
-- Tolerates the old code: nothing deployed calls this function. A new function
-- cannot refuse anything that is already being sent, so there is no old code
-- for it to be ahead of.

begin;

create or replace function public.payment_warrants_for_admin(p_payments uuid[])
returns table (id uuid, warrant_no text, voucher text)
language sql
stable
security definer
set search_path to 'public'
as $function$
  /*
   * One row per payment asked for that actually carries a warrant or a
   * voucher, and no row at all for a seat that is not Admin.
   *
   * No rows rather than an exception, which is the shape every other gate on
   * this data has: `warrant_lines` answers a Billing seat with nothing rather
   * than an error, and `payments_for_billing` ends its own where clause with
   * `is_active_staff()`. A screen that gets nothing shows nothing, and a
   * screen that gets an exception has to be taught to swallow one - which is
   * how a real refusal ends up swallowed too.
   *
   * Payments with neither field are left out instead of returned empty, so the
   * caller can tell "there is no warrant on this payment" from "I am not
   * allowed to see it" only by its own role, never by the shape of the answer.
   */
  select p.id,
         nullif(btrim(coalesce(p.warrant_no, '')), ''),
         nullif(btrim(coalesce(p.voucher, '')), '')
    from public.payments p
   where p.id = any(coalesce(p_payments, '{}'::uuid[]))
     and (select public.warrant_hands())
     and ( nullif(btrim(coalesce(p.warrant_no, '')), '') is not null
        or nullif(btrim(coalesce(p.voucher, '')), '') is not null )
   order by p.received_on desc nulls last, p.id;
$function$;

-- Supabase's default privileges hand every new function in `public` to `anon`
-- and `authenticated`, and `revoke ... from public` does not touch a grant made
-- to a named role. Three migrations in one evening arrived open that way. So
-- the grant is written out explicitly and then read back from the catalog,
-- because the migration says what was asked for and the catalog says what
-- happened.
revoke execute on function public.payment_warrants_for_admin(uuid[]) from anon, authenticated;
grant execute on function public.payment_warrants_for_admin(uuid[]) to authenticated;
grant execute on function public.payment_warrants_for_admin(uuid[]) to service_role;

do $$
declare
  v_anon    boolean := has_function_privilege('anon', 'public.payment_warrants_for_admin(uuid[])', 'EXECUTE');
  v_auth    boolean := has_function_privilege('authenticated', 'public.payment_warrants_for_admin(uuid[])', 'EXECUTE');
  v_service boolean := has_function_privilege('service_role', 'public.payment_warrants_for_admin(uuid[])', 'EXECUTE');
  v_cols    int;
begin
  if v_anon then
    raise exception 'anon can execute payment_warrants_for_admin.';
  end if;
  if not v_auth then
    raise exception 'authenticated cannot execute payment_warrants_for_admin, so no seat can reach it.';
  end if;
  if not v_service then
    raise exception 'service_role cannot execute payment_warrants_for_admin.';
  end if;

  select count(*) into v_cols
    from unnest(string_to_array(
           replace(replace(pg_get_function_result(
             'public.payment_warrants_for_admin(uuid[])'::regprocedure), 'TABLE(', ''), ')', ''), ',')) ;
  if v_cols <> 3 then
    raise exception 'The reader returns % columns, expected 3.', v_cols;
  end if;

  -- And the columns themselves are still shut to the shared role. The whole
  -- point of the function is that it is the only way in; if the grant were
  -- open as well, the gate would be decoration.
  if has_column_privilege('authenticated', 'public.payments', 'warrant_no', 'SELECT')
     or has_column_privilege('authenticated', 'public.payments', 'voucher', 'SELECT') then
    raise exception 'warrant_no or voucher is granted to authenticated, so the reader is not the only way in.';
  end if;

  raise notice 'ok  payment_warrants_for_admin: anon cannot execute, authenticated and service_role can, 3 columns, and the columns stay shut - read from the catalog';
end $$;

commit;
