-- Zion Vocational Rehab CRM — the billing letter and the invoice go on the payment (0448)
--
-- Step 1 of the by-hand brief, the half 0447 did not do. `record_payment`
-- grows two arguments it should always have had, and the no-op constraint
-- trigger on `payments` starts asking its question of the right row.
--
-- `payments.claim` has existed since 0299 and no function has ever set one.
-- 31 of 166 payments carry a letter and every one of them came in through
-- the workbook import, so a payment recorded by hand has never had the one
-- thing that says which claim it is. `payments.invoice_id` is the same
-- story: 163 of 166 are linked and this function could not link them, so a
-- hand-recorded payment arrived unlinked and somebody joined it up later.
--
-- Both arguments default to null, so every call that exists today resolves
-- unchanged - including `bulk_mark_paid`, which passes five positional
-- arguments. The old signature is dropped rather than left beside the new
-- one: `create or replace` with a longer argument list makes a second
-- function, and a five-argument call would then be ambiguous between the two.
-- Dropping takes the grants with it, so they are put back here (0442's
-- lesson, and 0444's: a column that arrives with no grant is closed to every
-- seat).
--
-- The no-op trigger: `payments_agree_with_the_total` has been a constraint
-- trigger on `payments` running `paid_amount_is_the_sum`, which reads
-- `coalesce(new.id, old.id)` as an authorization id. On the authorizations
-- side that is right. On payments it is a payment id, the lookup finds no
-- authorization, `found` is false and it returns without checking anything.
-- The invariant has been held all along by the authorizations-side trigger,
-- so this was duplication rather than a hole - but a trigger that reads as
-- protection and is not is worse than none, so it now asks about
-- `auth_id`. The brief said drop it or fix it, not both; this fixes it,
-- because a payment inserted directly - which is how the workbook import
-- works - then has a check of its own at commit.
--
-- Tolerates the old code: both arguments are optional and nothing deployed
-- sends either, so the two refusals they bring - a billing letter already
-- used on that authorization, and an invoice belonging to another
-- authorization - cannot fire from a live screen. The duplicate-payment
-- guard, which refuses a repeat unless a letter is given, is deliberately
-- NOT in this migration: it would refuse with a question no screen can yet
-- answer, which is the 23 November fault. It follows once the screen that
-- sends the letter is live.
--
-- Proved before and after on 17 December 2026, rolled back each time.
--   node --env-file=.env.local scripts/run-sql.mjs \
--     supabase/verify_a_claim_can_be_paid_twice.sql

begin;

drop function if exists public.record_payment(uuid, date, numeric, text, text);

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

-- The grants, named rather than inherited (owner, 18 December 2026).
--
-- `revoke … from public` does not touch a grant made to a named role, and
-- Supabase's default privileges hand EXECUTE on every new function in
-- `public` to `anon` and `authenticated`. Dropping and recreating this one
-- makes it a new function, so it arrives with those defaults however the old
-- one was granted - and the old one was correctly closed to `anon`, which is
-- exactly the kind of thing that is quietly lost in a rename or a re-create.
-- `authenticated` is wanted here: recording a payment is a seat's job, gated
-- inside the function by `billing_hands()`.
revoke all on function public.record_payment(uuid, date, numeric, text, text, text, uuid) from public;
revoke execute on function public.record_payment(uuid, date, numeric, text, text, text, uuid) from anon;
grant execute on function public.record_payment(uuid, date, numeric, text, text, text, uuid)
  to authenticated, service_role;

-- ── the no-op trigger starts asking about the right row ───────
create or replace function public.payments_agree_with_the_total()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_auth  uuid := coalesce(new.auth_id, old.auth_id);
  v_total numeric;
  v_said  numeric;
begin
  select coalesce(sum(amount), 0) into v_total from public.payments where auth_id = v_auth;
  select coalesce(paid_amount, 0) into v_said from public.authorizations where id = v_auth;

  -- The authorization may be gone: a deleted client takes its authorizations
  -- and their payments with them, and there is nothing left to be consistent
  -- about.
  if not found then
    return null;
  end if;

  if v_said <> v_total then
    raise exception 'The amount paid on % says % and its payments come to %.',
      coalesce((select nullif(number, '') from public.authorizations where id = v_auth), v_auth::text),
      to_char(v_said, 'FM9999999.00'), to_char(v_total, 'FM9999999.00')
      using hint = 'The total is the sum of the payment rows. Record or remove a payment rather than typing the figure.',
            errcode = 'check_violation';
  end if;
  return null;
end
$function$;

revoke all on function public.payments_agree_with_the_total() from public;
revoke execute on function public.payments_agree_with_the_total() from anon, authenticated;

drop trigger if exists payments_agree_with_the_total on public.payments;
create constraint trigger payments_agree_with_the_total
  after insert or update or delete on public.payments
  deferrable initially deferred
  for each row execute function public.payments_agree_with_the_total();

-- And the catalog is asked what actually happened, rather than this file
-- being re-read as though it were the answer.
do $$
begin
  if has_function_privilege('anon',
       'public.record_payment(uuid, date, numeric, text, text, text, uuid)', 'execute') then
    raise exception 'anon can call record_payment';
  end if;
  if not has_function_privilege('authenticated',
       'public.record_payment(uuid, date, numeric, text, text, text, uuid)', 'execute') then
    raise exception 'no seat can call record_payment, so Billing cannot record one';
  end if;
  if has_function_privilege('anon', 'public.payments_agree_with_the_total()', 'execute')
     or has_function_privilege('authenticated', 'public.payments_agree_with_the_total()', 'execute') then
    raise exception 'a seat can call the trigger function directly';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'record_payment'
                and pg_get_function_identity_arguments(p.oid) =
                    'p_auth uuid, p_received date, p_amount numeric, p_warrant text, p_voucher text') then
    raise exception 'the five-argument record_payment is still here, so a five-argument call is ambiguous';
  end if;
  raise notice 'the catalog says: seats yes, anon no, one record_payment only';
end $$;

commit;
