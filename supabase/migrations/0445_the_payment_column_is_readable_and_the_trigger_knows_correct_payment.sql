-- The new payment column is readable, and the ledger trigger knows the twelfth
-- function (0444's two loose ends)
--
-- 0444 added `payments.received_on` and `correct_payment`, and the full suite
-- found two things the step's own verify script did not ask about. Neither
-- breaks anything today, which is exactly why they would have sat there.
--
-- 1. The column arrived closed. `payments` is one of the tables whose columns
--    are granted one at a time, because the warrant number, the voucher and
--    the warrant line are closed to everybody signed in (14 November). A new
--    column gets no grant at all, so `received_on` landed in the same state as
--    those three and `verify_warrants_are_admins` reported it as a column
--    closed to everybody - which is what it was. Nothing reads it yet, so no
--    screen has broken; the first one to try would have, and a `select *` as a
--    signed-in seat would have failed before that.
--
--    SELECT only, which is what every other readable column on this table has.
--    Writes go through the functions.
--
-- 2. The trigger did not know correct_payment. `the_ledger_says_who` trusts a
--    list of functions by reading the call stack, and anything not on it has to
--    name an active staff member on the row instead. correct_payment does name
--    one, so it has worked all along - but the list is asserted against the
--    catalog precisely so that, in the trigger's own words, a twelfth function
--    that writes one of these tables cannot quietly arrive and be refused in
--    production. It is the twelfth.
--
-- Tolerates the old code: a grant only widens, and nothing deployed reads the
-- column yet. The trigger change moves correct_payment from the branch that
-- checks the row to the branch that trusts the caller, and correct_payment
-- stamps the caller on every row it writes, so both branches said yes before
-- and after.

grant select (received_on) on public.payments to authenticated;

CREATE OR REPLACE FUNCTION public.the_ledger_says_who()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  /**
   * The ledger's own functions, every one of which stamps who the caller is
   * or has already checked that the caller may do this without being a
   * person. `verify_the_ledger_says_who` asserts this list against the
   * catalog, so a twelfth function that writes one of these tables cannot
   * quietly arrive and be refused in production.
   *
   * `reconcile_warrant_line` is here and `reconcile_warrant_page` is not:
   * the page function only calls the line function, which is what writes,
   * and the stack names the inner one. The catalog assertion found it on
   * this list, writing nothing.
   */
  k_blessed constant text[] := array[
    'record_payment',
    'remove_payment',
    'payment_settles_the_invoice',
    'raise_invoice',
    'reconcile_warrant_line',
    'correct_authorization',
    'authorization_correction_log',
    'add_warrant_line',
    'correct_warrant_line',
    'dismiss_warrant_line',
    -- The twelfth, since 0445. It stamps the caller on every correction row
    -- it writes, so it passed the other branch; the catalog assertion is
    -- what asked for it to be said here instead of inferred.
    'correct_payment'
  ];
  v_col   text := tg_argv[0];
  v_what  text := tg_argv[1];
  v_stack text;
  v_fn    text;
  v_who   uuid;
begin
  get diagnostics v_stack = pg_context;
  foreach v_fn in array k_blessed loop
    if position('function ' || v_fn || '(' in v_stack) > 0 then
      return new;
    end if;
  end loop;

  execute format('select ($1).%I', v_col) into v_who using new;
  if v_who is not null and exists (select 1 from public.staff s where s.id = v_who and s.active) then
    return new;
  end if;

  raise exception '% has to say who did it - record it on the screen that does, or name the staff member whose act it is.', v_what
    using errcode = 'check_violation';
end $function$
;
