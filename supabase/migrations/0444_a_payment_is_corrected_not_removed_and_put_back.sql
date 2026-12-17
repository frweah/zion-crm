-- A payment is corrected, not removed and put back (owner, 16 December 2026)
--
-- Step 1 of docs/briefs/2026-12-16-correcting-your-own-area.md. Today a
-- payment's date is the only thing that can be corrected, and
-- `correct_payment_date` does it by moving `authorizations.paid_on` while the
-- payment row keeps the date it was given - so the two drift apart. Eleven
-- payments disagree with their authorization tonight. Amount, warrant number,
-- voucher and the claim letter cannot be corrected at all.
--
-- The column the brief assumed did not exist. `payments` carried no
-- `received_on`: `record_payment` writes the day the money arrived into
-- `warrant_date`, which is the State's date for its own warrant and not ours,
-- and into `authorizations.paid_on`, which belongs to the authorization rather
-- than to the payment. Ten authorizations carry more than one payment and one
-- carries four, so a single `paid_on` cannot be any one payment's date. Hence
-- a column of its own (owner, 16 December 2026).
--
-- **The backfill is inferred, not evidence.** Every existing row is given
-- `coalesce(warrant_date, created_at::date)`, which is right for the rows
-- `record_payment` wrote and a guess for any that were corrected afterwards -
-- the eleven are exactly the rows where it may be the old date rather than the
-- corrected one. Nothing in the database can tell them apart, so this is said
-- here rather than presented as a fact: a corrected payment should have its
-- received date confirmed by hand before anybody reports on it.
--
-- Tolerates the old code: the column is nullable and nothing live writes it,
-- so every screen that inserts or reads a payment goes on working unchanged.
-- `record_payment` fills it from the date it is already given, so no screen
-- has to send anything new. `correct_payment` is new, so nothing deployed
-- calls it yet, and the one gate that changes - `remove_payment` - gets
-- narrower rather than wider, in a way no screen reads.
--
-- What the correction log is NOT told: the warrant number and the voucher.
-- `authorization_corrections.was_value` and `new_value` are text columns a
-- Billing seat can read, and 0364 already took a bare warrant number out of
-- the sibling log for that reason. A correction that recorded the number would
-- be the leak `verify_no_warrant_in_prose` exists to find, so those two log
-- that they changed and whether there is now a number, never the number
-- itself. Admin, who may change them, still gets the values back from the
-- function.
--
-- The field keys are the column names rather than the brief's shorter words -
-- `warrant_no`, not `warrant`. The brief was written from the survey and the
-- column is what the function has to set; an alias either way is a trap for
-- whoever writes the screen.

-- 1. The column, and what every row already on file is given.
alter table public.payments add column if not exists received_on date;
comment on column public.payments.received_on is
  'The day the money arrived. Backfilled in 0444 from warrant_date, which had been carrying it; inferred for any row corrected since.';

update public.payments
   set received_on = coalesce(warrant_date, created_at::date)
 where received_on is null;

-- 2. Recording one fills it from the date it is already given.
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
  if v_auth.status not in ('Submitted', 'Due', 'Authorized') then
    raise exception 'That authorization is %, and a payment is recorded against one that is Authorized, Due or Submitted.',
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
   */
  perform set_config('zion.correction_reason',
    format('%s received %s.', to_char(v_amount, 'FM9999999.00'),
           to_char(v_when, 'FMDD FMMonth YYYY')), true);
  update public.authorizations
     set status      = 'Paid',
         paid_on     = v_when,
         paid_amount = v_amount,
         warrant     = case when v_warrant <> '' then v_warrant else warrant end
   where id = p_auth;
  perform set_config('zion.correction_reason', '', true);

  return v_pay;
end;
$function$
;

-- 3. The correction log has never carried a payment's own fields, and its
--    vocabulary is a check constraint rather than a convention. The 22 words
--    below are read off the live constraint rather than retyped; the 6 new
--    ones are the fields correct_payment can move. Widening an in-list never
--    refuses a write that already worked, so this tolerates the old code by
--    construction.
alter table public.authorization_corrections
  drop constraint authorization_corrections_field_check,
  add constraint authorization_corrections_field_check
    check (field = any (array[
      'Service', 'Client', 'Number',
      'Document', 'Funding source', 'Authorized hours',
      'Rate type', 'Rate', 'Amount paid',
      'Starts', 'Ends', 'Received',
      'Bill by', 'Paid on', 'Submitted on',
      'Warrant', 'Recipient', 'Forms required',
      'Closed reason', 'Note', 'Status',
      'Service delivered', 'Payment amount', 'Payment received',
      'Payment warrant', 'Payment warrant date', 'Payment voucher',
      'Payment claim letter'
    ]));

-- 4. Correcting one.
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
$function$;

revoke all on function public.correct_payment(uuid, jsonb, text) from public;
grant execute on function public.correct_payment(uuid, jsonb, text) to authenticated, service_role;

-- 5. And taking one back asks the gate the rest of the area asks.
CREATE OR REPLACE FUNCTION public.remove_payment(p_payment uuid, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  pay     public.payments;
  a       public.authorizations;
  v_me    uuid := public.current_staff_id();
  v_role  text := public.current_staff_role();
  v_name  text;
  v_total numeric;
begin
  -- coalesce, because `null not in (...)` is null rather than true and the
  -- guard would wave through a caller it could not identify at all. The first
  -- run of this file did exactly that: the correction landed with no staff id
  -- and no name on it, which is the fault CLAUDE.md names - not being able to
  -- get an answer is not the same as getting the answer "no".
  -- `billing_hands()` since 0444. This asked the role alone where everything
  -- else in the area asks the function, so the seat holding billing/edit could
  -- record a payment and could not take one back. The coalesce stays for the
  -- reason the comment above gives, and billing_hands() is also what refuses
  -- an automated seat (0443), which the role test on its own did not.
  if not coalesce(public.billing_hands(), false) then
    raise exception 'Taking a payment back is Billing''s, or an Admin''s.'
      using errcode = 'insufficient_privilege';
  end if;
  if v_me is null then
    raise exception 'A correction has to say who made it.'
      using errcode = 'insufficient_privilege';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'Say why this payment is being taken back.'
      using hint = 'It goes in the correction log, and the log is what somebody reads in a year.',
            errcode = 'check_violation';
  end if;

  select * into pay from public.payments where id = p_payment;
  if pay.id is null then
    raise exception 'That payment is not on file.' using errcode = 'no_data_found';
  end if;
  select * into a from public.authorizations where id = pay.auth_id;

  select name into v_name from public.staff where id = v_me;

  select coalesce(sum(amount), 0) - pay.amount into v_total
    from public.payments where auth_id = a.id;

  -- Logged as what it changes - the amount paid - in the vocabulary the
  -- correction log already has, with the payment itself named in the reason so
  -- somebody reading it in a year can find which one went.
  --
  -- The log first. If anything below refuses, the correction rolls back with
  -- it, and a log entry for a payment that is still there would be worse than
  -- none.
  insert into public.authorization_corrections
    (auth_id, auth_number, field, was_value, new_value, reason, staff_id, staff_name)
  values (a.id, coalesce(a.number, ''), 'Amount paid',
          to_char(coalesce(a.paid_amount, 0), 'FM9999999.00'),
          to_char(v_total, 'FM9999999.00'),
          -- No warrant and no voucher: this log is read by anybody who
          -- can open the authorization, and the amount, the day and the
          -- person already say which payment was taken back (0364).
          format('Took back %s recorded %s by %s. %s',
                 to_char(pay.amount, 'FM9999999.00'),
                 to_char(pay.created_at, 'FMDD FMMonth YYYY'),
                 coalesce(pay.recorded_by_name, '(nobody recorded)'),
                 btrim(p_reason)),
          v_me, coalesce(v_name, ''));

  -- A warrant line that pointed at this payment has nothing to point at. It
  -- goes back to needing review rather than silently keeping a dead pointer:
  -- the line is still on the warrant and still unaccounted for.
  update public.warrant_lines
     set payment_id = null,
         status = 'Needs review',
         problem = format('The payment this line was matched to was taken back on %s: %s',
                          to_char(public.practice_today(), 'FMDD FMMonth'), btrim(p_reason))
   where payment_id = p_payment;

  delete from public.payments where id = p_payment;

  -- And the authorization's own total, brought back to what its payments say.
  select coalesce(sum(amount), 0) into v_total from public.payments where auth_id = a.id;

  update public.authorizations
     set paid_amount = v_total,
         status = case when v_total = 0 and status = 'Paid' then 'Submitted' else status end,
         paid_on = case when v_total = 0 then null else paid_on end
   where id = a.id;

  return p_payment;
end $function$
;
