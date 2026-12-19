-- Rollback of 0448 — the letter and the invoice go on the payment
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/rollback_0448_the_letter_and_the_invoice_go_on_the_payment.sql
--
-- GENERATED from the live database before 0448 was applied, by
-- scratchpad gen-rollback-0448.mjs, so what it restores is what was actually
-- there rather than the migration's account of it. Both definitions below are
-- pg_get_functiondef and pg_get_triggerdef output, untouched.
--
-- What rolling this back costs: record_payment goes back to five arguments, so
-- a payment recorded by hand can carry no billing letter and no invoice link
-- again - which is the state in which Melanie cannot enter the three payments
-- that are waiting. The trigger goes back to asking its question of the wrong
-- row, which is to say asking nothing. Neither is dangerous; both are the
-- problem 0448 exists to fix.
--
-- The seven-argument function is dropped rather than left beside the old one,
-- for the same reason 0448 drops the five: two functions differing only by
-- defaulted arguments make a five-argument call ambiguous, and bulk_mark_paid
-- passes five.

begin;

drop function if exists public.record_payment(uuid, date, numeric, text, text, text, uuid);

CREATE OR REPLACE FUNCTION public.record_payment(p_auth uuid, p_received date DEFAULT NULL::date, p_amount numeric DEFAULT NULL::numeric, p_warrant text DEFAULT NULL::text, p_voucher text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_auth    public.authorizations%rowtype;
  v_amount  numeric;
  v_when    date := coalesce(p_received, public.practice_today());
  v_warrant text := coalesce(btrim(p_warrant), '');
  v_staff   uuid := public.current_staff_id();
  v_name    text;
  v_pay     uuid;
begin
  if not public.billing_hands() then
    raise exception 'Recording a payment is Billing''s, or an Admin''s.'
      using errcode = 'insufficient_privilege';
  end if;

  /*
   * The amount and the day are Billing's; the warrant number is not.
   *
   * Billing goes on recording a payment - what arrived, when - and the warrant
   * goes on afterwards from the stub, which is what the warrant reader has
   * always done. A payment with no warrant yet is a shape the practice already
   * holds (0311), so nothing new is needed underneath this.
   */
  if (coalesce(btrim(p_warrant), '') <> '' or coalesce(btrim(p_voucher), '') <> '')
     and not public.warrant_hands() then
    raise exception 'A warrant number goes on in Admin -> Warrants, not here.'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_auth from public.authorizations where id = p_auth for update;
  if not found then
    raise exception 'That authorization does not exist.' using errcode = 'no_data_found';
  end if;

  /**
   * Submitted, Due, or Authorized (owner, 3 November 2026, part 3a).
   *
   * Money arrives for work nobody got round to marking as sent. Refusing it
   * meant the person with the remittance in their hand had to move the status
   * by hand first and then record the payment, which is two acts to record
   * one fact - and the status machine has allowed Authorized straight to Paid
   * since 14 October for exactly this reason.
   *
   * What it does not do is step through Submitted on the way. Submitting runs
   * the submission gate - service dates inside the authorized period, the
   * USOR forms where the practice has asked for that - and putting that gate
   * in front of money that has already arrived is the bug the 14 October
   * ruling exists to prevent. Instead the day the money came is written as
   * the submission date, with the reason in the correction log, so the ledger
   * and the chasing rules have a date to count from and the record says where
   * it came from.
   */
  /**
   * And Paid, because a claim can be paid twice (owner, 17 December 2026).
   *
   * USOR settles one authorization in more than one remittance: part now,
   * the rest on a later warrant, and the billing letter on `payments.claim`
   * is the practice's own name for which of them this is. Ten authorizations
   * already hold more than one payment and every one of them arrived through
   * the workbook import, which inserts the row and lets
   * `payments_set_the_total` work the figure out - so the repeat claim is
   * the one path nobody had walked through this function, and walking it
   * found the status gate in the way. Three payments are waiting on it.
   *
   * Paid to Paid is not a move, so the status machine is not asked for one;
   * `paid_on` takes the day the latest money arrived, which is what a
   * remittance date is.
   */
  if v_auth.status not in ('Submitted', 'Due', 'Authorized', 'Paid') then
    raise exception 'That authorization is %, and a payment is recorded against one that is Authorized, Due, Submitted or Paid.',
      lower(v_auth.status)
      using hint = 'Reopen it if it was closed, and the record says who did.',
            errcode = 'check_violation';
  end if;

  -- A coaching parent is never paid; its months are.
  if exists (select 1 from public.authorizations c where c.parent_id = p_auth) then
    raise exception 'That is the coaching authorization itself. Its months are what get paid.'
      using errcode = 'check_violation';
  end if;

  if v_when > public.practice_today() then
    raise exception 'A payment cannot have arrived on %, which has not happened yet.', v_when
      using errcode = 'invalid_parameter_value';
  end if;

  v_amount := coalesce(nullif(p_amount, 0), public.authorization_amount(p_auth));
  if coalesce(v_amount, 0) <= 0 then
    raise exception '% comes to nothing, so there is no amount to record.',
      coalesce(nullif(v_auth.number, ''), v_auth.service_type)
      using hint = 'Type the amount received, or put the rate and hours on the record first.',
            errcode = 'invalid_parameter_value';
  end if;

  select name into v_name from public.staff where id = v_staff;

  insert into public.payments
    (auth_id, amount, warrant_no, warrant_date, received_on, voucher, source, recorded_by, recorded_by_name)
  values
    -- `received_on` since 0444, from the same v_when the warrant date and
    -- the authorization's paid date already take: at the moment a payment is
    -- recorded they are the same day, and a correction is what moves them apart.
    (p_auth, v_amount, v_warrant, v_when, v_when, coalesce(btrim(p_voucher), ''), 'By hand',
     v_staff, coalesce(v_name, ''))
  returning id into v_pay;

  /**
   * And the one authorization moves. Nothing else: not the client, not its
   * other authorizations, not the coaching parent. The where clause is the
   * whole guarantee and it is one id.
   *
   * The warrant is only written when one was given - an empty warrant number
   * overwriting one already on the record would lose it.
   */
  -- Submitted on payment, where nobody had marked it sent. Written before
  -- the move to Paid so the log reads in the order it happened, and with the
  -- reason set because the status is one of the logged fields now.
  if v_auth.status = 'Authorized' and v_auth.submitted_on is null then
    perform set_config('zion.correction_reason',
      'Submitted on payment: the money arrived before anybody marked the packet sent.', true);
    update public.authorizations
       set submitted_on = v_when,
           submitted_by = coalesce(submitted_by, v_staff)
     where id = p_auth;
    perform set_config('zion.correction_reason', '', true);
  end if;

  /**
   * The paid date is a logged change like any other (owner, 19 November
   * 2026).
   *
   * Until 0375 this reason was set only when the status had been Authorized,
   * so an ordinary payment moved the status and wrote the paid date with
   * nothing in the correction log: the trigger logs a field that needs no
   * reason only when a reason was given. The payment row said who and how
   * much and the event log said the status moved, but the record's own
   * "what changed and why" was silent on the one thing it is opened for.
   *
   * Now the sentence is the payment, so the log reads as the money history:
   * what arrived and on what day here, and what was taken back and why from
   * remove_payment, which has written its own row since 0364.
   *
   * It is two rows, not three - Status and Paid on. `paid_amount` is already
   * the sum by the time this update runs, because inserting the payment above
   * fired `payments_set_the_total`, so the figure here does not change and
   * the trigger logs only what moved.
   *
   * That sentence was true of the comment and false of the code until now:
   * the update went on to set `paid_amount = v_amount`, which is this
   * payment's amount and not the sum. On a first payment the two are equal
   * and nothing shows. On a second they are not, and
   * `authorizations_paid_amount` - deferred, so it speaks at commit - would
   * have refused the whole transaction with "the amount paid on ... says ...
   * and its payments come to ...". The column is the trigger's to set, so
   * this update no longer names it.
   */
  perform set_config('zion.correction_reason',
    format('%s received %s.', to_char(v_amount, 'FM9999999.00'),
           to_char(v_when, 'FMDD FMMonth YYYY')), true);
  update public.authorizations
     set status      = 'Paid',
         paid_on     = v_when,
         warrant     = case when v_warrant <> '' then v_warrant else warrant end
   where id = p_auth;
  perform set_config('zion.correction_reason', '', true);

  return v_pay;
end;
$function$
;

revoke all on function public.record_payment(uuid, date, numeric, text, text) from public;
revoke execute on function public.record_payment(uuid, date, numeric, text, text) from anon;
grant execute on function public.record_payment(uuid, date, numeric, text, text)
  to authenticated, service_role;

-- The trigger goes back to the function it ran before, and the function 0448
-- introduced goes with it - nothing else references it.
drop trigger if exists payments_agree_with_the_total on public.payments;
CREATE CONSTRAINT TRIGGER payments_agree_with_the_total AFTER INSERT OR DELETE OR UPDATE ON public.payments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION paid_amount_is_the_sum();
drop function if exists public.payments_agree_with_the_total();

do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'record_payment'
                and pg_get_function_identity_arguments(p.oid) like '%p_claim%') then
    raise exception 'the seven-argument record_payment is still here';
  end if;
  if not has_function_privilege('authenticated',
       'public.record_payment(uuid, date, numeric, text, text)', 'execute') then
    raise exception 'the restored function is closed to every seat';
  end if;
  raise notice 'ROLLBACK OF 0448 COMPLETE — five arguments again, and the trigger asks about an authorization id';
end $$;

commit;
