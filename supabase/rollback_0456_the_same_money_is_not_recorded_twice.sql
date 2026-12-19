-- Rollback of 0456 — the same money is not recorded twice
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/rollback_0456_the_same_money_is_not_recorded_twice.sql
--
-- GENERATED from the live database before 0456 was applied, by
-- gen-rollback-0456.mjs, so what it restores is what was actually there rather
-- than the migration's account of it. Both definitions below are
-- pg_get_functiondef output, untouched.
--
-- What rolling this back costs: `record_payment` stops refusing a payment that
-- duplicates one already on the authorization, and `correct_payment` stops
-- refusing a billing letter already used on another payment of the same
-- authorization. The nightly detection script goes on finding both, which is
-- the state the practice was in before this - a duplicate is reported the next
-- morning rather than refused at the screen.
--
-- Nothing else changes. Neither signature moves, so every caller still
-- resolves, and the grants are untouched: these are create-or-replace of
-- existing functions, which keep their ACL.
--
-- 0455 is NOT undone by this file and does not need to be. The letter and the
-- day stay readable by Billing; they simply stop being refused when reused.

begin;

CREATE OR REPLACE FUNCTION public.record_payment(p_auth uuid, p_received date DEFAULT NULL::date, p_amount numeric DEFAULT NULL::numeric, p_warrant text DEFAULT NULL::text, p_voucher text DEFAULT NULL::text, p_claim text DEFAULT NULL::text, p_invoice uuid DEFAULT NULL::uuid)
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
  v_claim   text := nullif(upper(btrim(coalesce(p_claim, ''))), '');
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

  /**
   * The billing letter, which is what the practice calls a claim.
   *
   * `payments.claim` has held one since 0299 and no function has ever set
   * it: 31 of 166 payments carry a letter and every one of them arrived
   * through the workbook import. The column's own check says a single
   * capital, so the letter is tidied to one here rather than refused for
   * being typed in lower case.
   *
   * A letter already used on this authorization is refused by name. That is
   * the whole point of the letter - it says which claim this is - and two
   * payments both called B say nothing.
   */
  if v_claim is not null then
    if v_claim !~ '^[A-Z]$' then
      raise exception 'A billing letter is one letter, A to Z, and this is %.', p_claim
        using errcode = 'invalid_parameter_value';
    end if;
    if exists (select 1 from public.payments
                where auth_id = p_auth and upper(btrim(coalesce(claim, ''))) = v_claim) then
      raise exception 'Claim % is already recorded on this authorization.', v_claim
        using hint = 'Use the next letter, or correct the payment that already has it.',
              errcode = 'unique_violation';
    end if;
  end if;

  /**
   * The Zion invoice number, where the payment settles one.
   *
   * 163 of 166 payments are already linked and `record_payment` could not do
   * it, so a payment recorded by hand arrived unlinked and somebody joined it
   * up afterwards. The invoice has to belong to the same authorization: a
   * payment pointing at somebody else's invoice is worse than one pointing
   * at none, because `payment_settles_the_invoice` would then settle it.
   */
  if p_invoice is not null
     and not exists (select 1 from public.invoices
                      where id = p_invoice and auth_id = p_auth) then
    raise exception 'That invoice is not on this authorization.'
      using errcode = 'invalid_parameter_value';
  end if;

  select name into v_name from public.staff where id = v_staff;

  insert into public.payments
    (auth_id, amount, warrant_no, warrant_date, received_on, voucher, source, recorded_by, recorded_by_name,
     claim, invoice_id)
  values
    -- `received_on` since 0444, from the same v_when the warrant date and
    -- the authorization's paid date already take: at the moment a payment is
    -- recorded they are the same day, and a correction is what moves them apart.
    (p_auth, v_amount, v_warrant, v_when, v_when, coalesce(btrim(p_voucher), ''), 'By hand',
     v_staff, coalesce(v_name, ''), v_claim, p_invoice)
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

CREATE OR REPLACE FUNCTION public.correct_payment(p_payment uuid, p_fields jsonb, p_reason text)
 RETURNS TABLE(field text, was_value text, new_value text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  -- The keys are the columns. `warrant_no` rather than the brief's `warrant`,
  -- because the column is what has to be set and an alias is a trap.
  k_text   constant text[] := array['warrant_no', 'voucher', 'claim'];
  k_num    constant text[] := array['amount'];
  k_date   constant text[] := array['received_on', 'warrant_date'];
  v_pay    public.payments%rowtype;
  v_auth   public.authorizations%rowtype;
  v_me     uuid := public.current_staff_id();
  v_name   text;
  v_before jsonb;
  v_after  jsonb;
  v_key    text;
  v_sets   text[] := '{}';
begin
  -- coalesce, because a gate that cannot identify its caller must refuse
  -- rather than wave them through: `not null` is null, which is not true.
  if not coalesce(public.billing_hands(), false) then
    raise exception 'Correcting a payment is Billing''s, or an Admin''s.'
      using errcode = 'insufficient_privilege';
  end if;
  if v_me is null then
    raise exception 'A correction has to say who made it.'
      using errcode = 'insufficient_privilege';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'Say why this payment is being corrected.'
      using hint = 'It goes in the correction log, and the log is what somebody reads in a year.',
            errcode = 'check_violation';
  end if;

  /*
   * The warrant and the voucher are Admin's, in the same words record_payment
   * refuses them with, and refused before anything is read: a Billing seat
   * sending one finds out that it is refused, not that the payment exists.
   */
  if (p_fields ? 'warrant_no' or p_fields ? 'voucher')
     and not coalesce(public.warrant_hands(), false) then
    raise exception 'A warrant number goes on in Admin -> Warrants, not here.'
      using errcode = 'insufficient_privilege';
  end if;

  -- The amount paid is the sum of the payment rows, kept there by three
  -- triggers, so it is never typed. Refused rather than ignored: a caller
  -- still sending it is a screen nobody has changed.
  if p_fields ? 'paid_amount' then
    raise exception 'The amount paid is the sum of the payments - correct the payment''s own amount.'
      using errcode = 'check_violation';
  end if;

  select * into v_pay from public.payments where id = p_payment for update;
  if not found then
    raise exception 'That payment is not on file.' using errcode = 'no_data_found';
  end if;
  select * into v_auth from public.authorizations where id = v_pay.auth_id;
  v_before := to_jsonb(v_pay);

  foreach v_key in array k_text loop
    if p_fields ? v_key then
      -- Blank is a real answer here and the columns are NOT NULL: three
      -- payments on file carry a blank warrant and voucher tonight.
      v_sets := v_sets || format('%I = %L', v_key, coalesce(btrim(p_fields ->> v_key), ''));
    end if;
  end loop;

  foreach v_key in array k_num loop
    if p_fields ? v_key then
      if nullif(btrim(coalesce(p_fields ->> v_key, '')), '') is null then
        raise exception 'Give the amount, or take the payment back rather than emptying it.'
          using errcode = 'invalid_parameter_value';
      end if;
      if (p_fields ->> v_key) !~ '^-?\d+(\.\d+)?$' then
        raise exception '% is not a number.', p_fields ->> v_key
          using errcode = 'invalid_parameter_value';
      end if;
      if (p_fields ->> v_key)::numeric <= 0 then
        raise exception 'A payment of nothing is a payment taken back. Take it back instead.'
          using errcode = 'invalid_parameter_value';
      end if;
      v_sets := v_sets || format('%I = %L::numeric', v_key, p_fields ->> v_key);
    end if;
  end loop;

  foreach v_key in array k_date loop
    if p_fields ? v_key then
      if nullif(btrim(coalesce(p_fields ->> v_key, '')), '') is null then
        -- A warrant date can be emptied: the three blank-warrant payments have
        -- no warrant for a date to be about. The day the money arrived cannot.
        if v_key = 'received_on' then
          raise exception 'Every payment has a day the money arrived.'
            using errcode = 'invalid_parameter_value';
        end if;
        v_sets := v_sets || format('%I = null', v_key);
      else
        if (p_fields ->> v_key) !~ '^\d{4}-\d{2}-\d{2}$' then
          raise exception '"%" is not a date.', p_fields ->> v_key
            using errcode = 'invalid_parameter_value';
        end if;
        if (p_fields ->> v_key)::date > public.practice_today() then
          raise exception 'A payment cannot have arrived on %, which has not happened yet.',
            p_fields ->> v_key using errcode = 'check_violation';
        end if;
        v_sets := v_sets || format('%I = %L::date', v_key, p_fields ->> v_key);
      end if;
    end if;
  end loop;

  -- Nothing asked for is nothing done, and nothing logged.
  if array_length(v_sets, 1) is null then
    return;
  end if;

  execute format('update public.payments set %s where id = %L',
                 array_to_string(v_sets, ', '), p_payment);

  select to_jsonb(p) into v_after from public.payments p where p.id = p_payment;
  select name into v_name from public.staff where id = v_me;

  /*
   * One row per field that actually moved, read back off the row rather than
   * echoed from the form. `payments` has no correction-log trigger, so this
   * writes them itself the way remove_payment does.
   *
   * The warrant and the voucher record that they changed and not what to:
   * was_value and new_value are read by anybody who can open the
   * authorization, and 0364 took a bare warrant number out of the sibling log
   * for exactly that reason. verify_no_warrant_in_prose asks the same question
   * of every text column a Billing seat can read.
   */
  insert into public.authorization_corrections
    (auth_id, auth_number, field, was_value, new_value, reason, staff_id, staff_name)
  select v_auth.id, coalesce(v_auth.number, ''),
         case k
           when 'warrant_no'   then 'Payment warrant'
           when 'voucher'      then 'Payment voucher'
           when 'claim'        then 'Payment claim letter'
           when 'amount'       then 'Payment amount'
           when 'received_on'  then 'Payment received'
           when 'warrant_date' then 'Payment warrant date'
           else 'Payment ' || k
         end,
         case when k in ('warrant_no', 'voucher')
              then case when coalesce(btrim(v_before ->> k), '') = '' then '(none)' else '(recorded)' end
              else coalesce(v_before ->> k, '') end,
         case when k in ('warrant_no', 'voucher')
              then case when coalesce(btrim(v_after ->> k), '') = '' then '(none)' else '(recorded)' end
              else coalesce(v_after ->> k, '') end,
         btrim(p_reason), v_me, coalesce(v_name, '')
    from jsonb_object_keys(v_after) as k
   where k = any(k_text || k_num || k_date)
     and (v_before -> k) is distinct from (v_after -> k)
   order by k;

  -- And back to the caller, who is the one person allowed to change whatever
  -- they just changed, so the values themselves are theirs to see.
  return query
    select k, coalesce(v_before ->> k, ''), coalesce(v_after ->> k, '')
      from jsonb_object_keys(v_after) as k
     where k = any(k_text || k_num || k_date)
       and (v_before -> k) is distinct from (v_after -> k)
     order by k;
end;
$function$
;

commit;
