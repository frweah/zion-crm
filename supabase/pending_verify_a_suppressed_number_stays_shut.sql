-- Does a number the carrier shut stay shut, even once consent is granted?
--
-- 0449 put the suppression beside consent rather than inside it, so there are
-- two facts and the gate needs both. The question this asks is the one a
-- withdrawal could not have answered: somebody records consent tomorrow on a
-- number GoHighLevel had blocked, and the gate has to stay closed anyway.
--
-- It faults both ways, because each half on its own passes for the wrong
-- reason. A script that only proves the refusal would pass if the gate
-- refused everything, so the first and last sections prove the same number is
-- accepted with no suppression standing and accepted again once the
-- suppression is lifted. A script that only proved consent opens the gate
-- would pass with no suppression logic at all.
--
-- No real number is in here. The fixture is a ZZ client with a number in the
-- 360-555 range, and every row is rolled back.

begin;

do $$
declare
  v_client   uuid;
  v_phone    text := public.normalize_phone('+13605550222');
  v_staff    uuid;
  failures   text := '';
  v_msg      text;
  v_can      boolean;
  v_state    text;
  v_shut     boolean;
  v_rows     int;
begin
  -- ---------------------------------------------------------------------
  -- The fixture
  -- ---------------------------------------------------------------------
  select id into v_staff from public.staff where active and not is_system order by created_at limit 1;

  insert into public.clients (name, status, phone)
  values ('ZZ Carrier Shut', 'Active', v_phone)
  returning id into v_client;

  -- ---------------------------------------------------------------------
  -- 1. Consent granted, nothing suppressed: the text is accepted.
  --    Without this the whole script would pass on a gate that refused
  --    everything.
  -- ---------------------------------------------------------------------
  insert into public.sms_consent_events (client_id, phone, state, method, note, staff_id)
  values (v_client, v_phone, 'Granted', 'Verbal', 'Fixture: said yes on the phone.', v_staff);

  select can_text, state, suppressed into v_can, v_state, v_shut
    from public.sms_consent_numbers where client_id = v_client and phone = v_phone;
  if v_can is distinct from true then
    failures := failures || format('  consent granted and nothing suppressed, but can_text reads %s%s',
                                   coalesce(v_can::text, 'null'), E'\n');
  end if;
  if v_shut is distinct from false then
    failures := failures || format('  nothing suppressed, but the view says suppressed = %s%s',
                                   coalesce(v_shut::text, 'null'), E'\n');
  end if;

  begin
    insert into public.sms_messages (client_id, phone, direction, body, status, kind,
                                     provider_message_id, sent_at)
    values (v_client, v_phone, 'Outgoing', 'Fixture: should be accepted.', 'Sent', 'Manual',
            'ZZ-SHUT-1', now());
  exception when others then
    failures := failures || format('  a consented, unsuppressed number was refused: %s%s',
                                   sqlerrm, E'\n');
  end;

  -- ---------------------------------------------------------------------
  -- 2. The carrier shuts it. The same text is now refused, and refused with
  --    the sentence about the carrier rather than the one about consent.
  -- ---------------------------------------------------------------------
  insert into public.sms_number_suppressions (phone, reason, source, staff_id)
  values (v_phone,
          'Fixture: carrier DND recorded against this number. No consent event explains it.',
          'Fixture carrier', v_staff);

  select can_text, state, suppressed into v_can, v_state, v_shut
    from public.sms_consent_numbers where client_id = v_client and phone = v_phone;
  if v_can is distinct from false then
    failures := failures || format('  the number is suppressed, but can_text still reads %s%s',
                                   coalesce(v_can::text, 'null'), E'\n');
  end if;
  if v_shut is distinct from true then
    failures := failures || '  the number is suppressed, but the view does not say so' || E'\n';
  end if;
  -- The screen has to be able to tell the two apart: consent still reads
  -- Granted while the number is shut. A view that overwrote the consent state
  -- would leave a staff member unable to see that the person had agreed.
  if v_state is distinct from 'Granted' then
    failures := failures || format('  the consent state was lost behind the suppression: %s%s',
                                   coalesce(v_state, 'null'), E'\n');
  end if;

  v_msg := null;
  begin
    insert into public.sms_messages (client_id, phone, direction, body, status, kind,
                                     provider_message_id, sent_at)
    values (v_client, v_phone, 'Outgoing', 'Fixture: should be refused.', 'Sent', 'Manual',
            'ZZ-SHUT-2', now());
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg is null then
    failures := failures || '  a text to a suppressed number was accepted' || E'\n';
  elsif v_msg not like '%shut at the carrier%' then
    failures := failures || format('  refused, but not as a carrier block: %s%s', v_msg, E'\n');
  end if;

  -- ---------------------------------------------------------------------
  -- 3. The ruling's own question. Consent is granted again, on top of the
  --    suppression, exactly as a staff member would record it. Under a
  --    withdrawal this would have reopened the number.
  -- ---------------------------------------------------------------------
  insert into public.sms_consent_events (client_id, phone, state, method, note, staff_id)
  values (v_client, v_phone, 'Granted', 'Verbal', 'Fixture: granted again, after the block.', v_staff);

  select can_text, state into v_can, v_state
    from public.sms_consent_numbers where client_id = v_client and phone = v_phone;
  if v_can is distinct from false then
    failures := failures || '  consent was granted again and that reopened a suppressed number' || E'\n';
  end if;
  if v_state is distinct from 'Granted' then
    failures := failures || '  the second grant did not become the latest consent event' || E'\n';
  end if;

  v_msg := null;
  begin
    insert into public.sms_messages (client_id, phone, direction, body, status, kind,
                                     provider_message_id, sent_at)
    values (v_client, v_phone, 'Outgoing', 'Fixture: refused after a fresh grant.', 'Sent', 'Manual',
            'ZZ-SHUT-3', now());
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg is null then
    failures := failures || '  granting consent on a suppressed number was enough to open the gate' || E'\n';
  elsif v_msg not like '%shut at the carrier%' then
    failures := failures || format('  refused after the fresh grant, but not as a carrier block: %s%s',
                                   v_msg, E'\n');
  end if;

  -- ---------------------------------------------------------------------
  -- 4. A lift has to say why. An unexplained one is refused, which is what
  --    stops a suppression being cleared by a stray update.
  -- ---------------------------------------------------------------------
  v_msg := null;
  begin
    update public.sms_number_suppressions
       set lifted_at = now(), lifted_reason = 'ok'
     where phone = v_phone;
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg is null then
    failures := failures || '  a suppression was lifted with no reason worth reading' || E'\n';
  end if;

  -- ---------------------------------------------------------------------
  -- 5. Lifted properly, the number opens again. Without this the script
  --    would pass on a suppression nothing could ever undo, which is the
  --    trap this design exists to avoid.
  -- ---------------------------------------------------------------------
  update public.sms_number_suppressions
     set lifted_at = now(),
         lifted_reason = 'Fixture: the carrier confirmed the block was removed.',
         lifted_by = v_staff
   where phone = v_phone;

  select can_text, suppressed into v_can, v_shut
    from public.sms_consent_numbers where client_id = v_client and phone = v_phone;
  if v_can is distinct from true then
    failures := failures || format('  the suppression was lifted but can_text still reads %s%s',
                                   coalesce(v_can::text, 'null'), E'\n');
  end if;
  if v_shut is distinct from false then
    failures := failures || '  the suppression was lifted but the view still calls it suppressed' || E'\n';
  end if;

  begin
    insert into public.sms_messages (client_id, phone, direction, body, status, kind,
                                     provider_message_id, sent_at)
    values (v_client, v_phone, 'Outgoing', 'Fixture: accepted again.', 'Sent', 'Manual',
            'ZZ-SHUT-4', now());
  exception when others then
    failures := failures || format('  a lifted number was still refused: %s%s', sqlerrm, E'\n');
  end;

  -- ---------------------------------------------------------------------
  -- 6. The other view answers the same way. `sms_due_reminders` joins
  --    `client_sms_consent`, not `sms_consent_numbers`, so a suppression the
  --    second view honoured and the first did not would leave the day-before
  --    reminder picking the number up and failing at the door instead of
  --    leaving it alone.
  -- ---------------------------------------------------------------------
  insert into public.sms_number_suppressions (phone, reason, source, staff_id)
  values (v_phone, 'Fixture: shut again, to ask the per-client view.', 'Fixture carrier', v_staff)
  on conflict (phone) do update
     set lifted_at = null, lifted_by = null, lifted_reason = null,
         reason = excluded.reason, since = now();

  select can_text into v_can from public.client_sms_consent where client_id = v_client;
  if v_can is distinct from false then
    failures := failures || format('  client_sms_consent still says the client may be texted: %s%s',
                                   coalesce(v_can::text, 'null'), E'\n');
  end if;

  select count(*) into v_rows from public.sms_due_reminders where client_id = v_client;
  if v_rows <> 0 then
    failures := failures || format('  a suppressed number is still due %s reminder(s)%s', v_rows, E'\n');
  end if;

  -- ---------------------------------------------------------------------
  if failures <> '' then
    raise exception E'A NUMBER THE CARRIER SHUT DID NOT STAY SHUT:\n%', failures;
  end if;

  raise notice '  ok  a consented number with no block is accepted';
  raise notice '  ok  a suppressed number is refused, and refused as a carrier block';
  raise notice '  ok  granting consent again does not reopen it';
  raise notice '  ok  the consent state is still readable behind the suppression';
  raise notice '  ok  a lift with no reason is refused';
  raise notice '  ok  a lift with a reason opens the number again';
  raise notice '  ok  the per-client view and the reminder list agree with the gate';
end $$;

select 'A SUPPRESSED NUMBER STAYS SHUT VERIFIED' as verified;

rollback;

-- Named `pending_` rather than `verify_` on 18 December 2026, deliberately.
--
-- The suite globs `supabase/verify_*.sql` and asks every one of them of the
-- live database. This script asks about 0449, which is written and NOT
-- applied, so it cannot pass - and a suite that is permanently red for a rule
-- nobody has enforced yet is a suite whose red stops meaning anything. That is
-- the expensive failure: the next real fault arrives in a run that was already
-- failing and nobody looks twice.
--
-- Rename it back to `verify_` in the same commit that applies 0449.
