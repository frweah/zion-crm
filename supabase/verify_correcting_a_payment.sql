-- Zion Vocational Rehab CRM — a payment is corrected, not removed and put back (0444)
--
-- What has to hold, each tried from the direction that would break it:
--
--   Every payment says what day the money arrived. The column was added in
--   0444 and backfilled; a row written since with nothing in it would mean
--   record_payment stopped filling it.
--
--   A Billing seat can correct the fields that are theirs - the amount, the
--   dates, the claim letter - and every field that moves writes its own line
--   in the correction log, naming the person and carrying the reason.
--
--   The same seat cannot touch the warrant number or the voucher. Those are
--   Admin's, and the refusal is the one record_payment already gives.
--
--   The correction log never carries a warrant or voucher value. It is read
--   by anybody who can open the authorization, which is the whole reason
--   warrants are not prose. This script checks that without ever selecting
--   one: a script that reported a leak by quoting it would be the leak.
--
--   A correction says why. An empty reason is refused.
--
--   An automated seat does neither, and cannot take a payment back either -
--   the gate remove_payment asks is billing_hands() since 0444, where it had
--   been the role alone.
--
--   The amount paid stays the sum of the payments after one is corrected. It
--   is never typed, and three triggers keep it true.
--
-- Run: node --env-file=.env.local scripts/run-sql.mjs supabase/verify_correcting_a_payment.sql

begin;

do $$
declare
  failures  text[] := '{}';
  v_billing uuid;
  v_sys     uuid;
  v_pay     uuid;
  v_auth    uuid;
  v_before  numeric;
  v_after   numeric;
  v_amount  numeric;
  v_n       int;
  v_logged  int;
  v_named   int;
  v_leak    int;
  v_msg     text;
  v_seats   int := 0;
begin
  -- 1. Every payment says when the money arrived.
  select count(*) into v_n from public.payments where received_on is null;
  if v_n > 0 then
    failures := failures || format('%s payment(s) carry no received_on - record_payment has stopped filling it', v_n);
  end if;

  -- The seats, by the rule that finds them rather than by name.
  select s.id into v_billing from public.staff s
   where s.role = 'Billing' and s.active and not coalesce(s.is_system, false)
   order by s.id limit 1;
  select s.id into v_sys from public.staff s
   where s.active and coalesce(s.is_system, false) order by s.id limit 1;
  select p.id, p.auth_id, p.amount into v_pay, v_auth, v_amount
    from public.payments p order by p.id limit 1;

  if v_pay is null then
    raise notice 'note  no payment on file to correct - the rest of this script had nothing to ask';
  elsif v_billing is null then
    raise notice 'note  no human Billing seat on file - the rest of this script had nothing to ask';
  else
    select coalesce(a.paid_amount, 0) into v_before from public.authorizations a where a.id = v_auth;

    perform set_config('request.jwt.claims',
      json_build_object('sub', (select user_id from public.staff where id = v_billing),
                        'role', 'authenticated')::text, true);

    -- 2. A Billing seat corrects what is theirs, and it is logged.
    select count(*) into v_n from public.correct_payment(
      v_pay,
      jsonb_build_object('claim', 'B', 'amount', (v_amount + 1)::text),
      'Verify script, rolled back');
    if v_n <> 2 then
      failures := failures || format('a correction of two fields reported %s moved', v_n);
    end if;

    select count(*), count(*) filter (where staff_id is not null and coalesce(staff_name, '') <> '')
      into v_logged, v_named
      from public.authorization_corrections
     where auth_id = v_auth and field in ('Payment amount', 'Payment claim letter')
       and reason = 'Verify script, rolled back';
    if v_logged <> 2 then
      failures := failures || format('two fields moved and %s correction row(s) were written', v_logged);
    end if;
    if v_named <> v_logged then
      failures := failures || format('%s of %s correction row(s) do not say who made them', v_logged - v_named, v_logged);
    end if;

    /*
     * 2b. And the day, which is the field the screen actually offers.
     *
     * `warrant_date` is two facts in one column: the day a warrant was issued
     * on a payment read off a stub, and the day the money arrived on one
     * recorded by hand. `correct_payment` gates `warrant_no` and `voucher`
     * behind `warrant_hands()` and deliberately does not gate this one, and
     * three payments on file carry a December date against work delivered
     * months earlier - so a Billing seat moving it is the whole point of the
     * correction screen, and until this was written nothing asked whether it
     * worked. It is asked as the Billing seat set above, not as the owner.
     */
    select count(*) into v_n from public.correct_payment(
      v_pay, jsonb_build_object('warrant_date', '2026-09-30'), 'Verify script, the day was wrong');
    if v_n <> 1 then
      failures := failures || format('a Billing seat moving the day reported %s field(s) moved', v_n);
    end if;
    if not exists (select 1 from public.authorization_corrections
                    where auth_id = v_auth and field = 'Payment warrant date'
                      and new_value = '2026-09-30') then
      failures := failures || 'the day moved and the correction log does not say so'::text;
    end if;

    /*
     * 2c. And clearing it is refused where the payment settles an invoice -
     * in the database's own words, which is why the screen does not offer it.
     *
     * `payment_settles_the_invoice` copies the day onto the invoice, and
     * `invoices_paid_says_so` requires a Paid invoice to have one, so clearing
     * the day comes back as "new row for relation invoices violates check
     * constraint invoices_paid_says_so" - a sentence nobody can act on, which
     * is the thing the practice does not pass through to a screen. The
     * correction form refuses it first, in a sentence, and this asserts the
     * refusal underneath so that nobody later decides the screen is being
     * over-careful. Clearing it on a payment with no invoice behind it is
     * allowed and left alone; the screen does not offer that either, because
     * one box cannot tell the person which of the two they have.
     */
    begin
      perform public.correct_payment(
        v_pay, jsonb_build_object('warrant_date', ''), 'Verify script, clearing the day');
      failures := failures || 'clearing the day on a payment that settles an invoice was allowed'::text;
    exception when check_violation or others then
      if sqlerrm not like '%invoices_paid_says_so%' then
        failures := failures || format('clearing the day was refused for the wrong reason: %s', sqlerrm);
      end if;
    end;

    -- 3. The amount paid followed the payment rather than being typed.
    select coalesce(a.paid_amount, 0) into v_after from public.authorizations a where a.id = v_auth;
    if v_after is distinct from v_before + 1 then
      failures := failures || array['the amount paid did not follow the corrected payment'];
    end if;

    -- 4. The warrant and the voucher are not this seat's to change.
    begin
      perform public.correct_payment(v_pay, jsonb_build_object('warrant_no', 'ZZ-TEST'), 'Verify script');
      failures := failures || array['a Billing seat changed a warrant number through correct_payment'];
    exception
      when insufficient_privilege then null;
      when others then
        get stacked diagnostics v_msg = message_text;
        failures := failures || format('the warrant refusal came back for the wrong reason: %s', v_msg);
    end;
    begin
      perform public.correct_payment(v_pay, jsonb_build_object('voucher', 'ZZ-TEST'), 'Verify script');
      failures := failures || array['a Billing seat changed a voucher through correct_payment'];
    exception
      when insufficient_privilege then null;
      when others then
        get stacked diagnostics v_msg = message_text;
        failures := failures || format('the voucher refusal came back for the wrong reason: %s', v_msg);
    end;

    -- 5. A correction says why.
    begin
      perform public.correct_payment(v_pay, jsonb_build_object('claim', 'C'), '   ');
      failures := failures || array['a correction went in with no reason'];
    exception
      when check_violation then null;
      when others then
        get stacked diagnostics v_msg = message_text;
        failures := failures || format('the empty reason was refused for the wrong reason: %s', v_msg);
    end;

    -- 6. And money does not arrive in the future.
    begin
      perform public.correct_payment(
        v_pay, jsonb_build_object('received_on', to_char(public.practice_today() + 7, 'YYYY-MM-DD')),
        'Verify script');
      failures := failures || array['a payment was dated in the future'];
    exception
      when check_violation then null;
      when others then
        get stacked diagnostics v_msg = message_text;
        failures := failures || format('the future date was refused for the wrong reason: %s', v_msg);
    end;
  end if;

  -- 7. The log carries no warrant or voucher value, ever. Asked of every row
  --    the table holds, and never printed: the count is the whole answer.
  select count(*) into v_leak
    from public.authorization_corrections
   where field in ('Payment warrant', 'Payment voucher')
     and (was_value not in ('(none)', '(recorded)') or new_value not in ('(none)', '(recorded)'));
  if v_leak > 0 then
    failures := failures || format('%s correction row(s) record a warrant or voucher value rather than whether there is one', v_leak);
  end if;

  /*
   * 8. No automated seat does either of them - every one of them, not the
   *    first one found. There are two active system seats and they do not
   *    hold the same role, so a script that asked one asked whichever sorted
   *    first and called the answer the rule. That is how this check was
   *    written, and injecting the fault into remove_payment's gate is what
   *    showed it: the assertion passed with the gate removed, because the
   *    seat it happened to pick was refused for a different reason.
   */
  if v_pay is not null then
    for v_sys in select s.id from public.staff s
                  where s.active and coalesce(s.is_system, false) and s.user_id is not null
                  order by s.id
    loop
      v_seats := v_seats + 1;
      perform set_config('request.jwt.claims',
        json_build_object('sub', (select user_id from public.staff where id = v_sys),
                          'role', 'authenticated')::text, true);
      begin
        perform public.correct_payment(v_pay, jsonb_build_object('claim', 'D'), 'Verify script');
        failures := failures || format('an automated %s seat corrected a payment',
                                       (select role from public.staff where id = v_sys));
      exception
        when insufficient_privilege then null;
        when others then
          get stacked diagnostics v_msg = message_text;
          failures := failures || format('correct_payment refused an automated seat for the wrong reason: %s', v_msg);
      end;
      begin
        perform public.remove_payment(v_pay, 'Verify script');
        failures := failures || format('an automated %s seat took a payment back',
                                       (select role from public.staff where id = v_sys));
      exception
        when insufficient_privilege then null;
        when others then
          get stacked diagnostics v_msg = message_text;
          failures := failures || format('remove_payment refused an automated seat for the wrong reason: %s', v_msg);
      end;
    end loop;
    if v_seats = 0 then
      raise notice 'note  no automated seat with a login - the automated half of this script had nothing to ask';
    end if;
  end if;

  perform set_config('request.jwt.claims', '', true);

  if array_length(failures, 1) > 0 then
    raise exception '%', array_to_string(failures, E'\n');
  end if;

  raise notice 'ok  every payment says what day the money arrived';
  raise notice 'ok  a Billing seat corrects what is theirs, and every field that moves is logged with a person and a reason';
  raise notice 'ok  the warrant and the voucher stay Admin''s, and the log never carries either value';
  raise notice 'ok  neither of the % automated seats corrects a payment or takes one back', v_seats;
end $$;

rollback;

-- --- CORRECTING A PAYMENT VERIFIED ---
