-- Zion Vocational Rehab CRM — the ledger says which carrier carried it (0460)
--
-- `sms_messages.provider` is the only record of which company carried a
-- message. Until 0460 it was wrong in both directions at once, from one cause:
-- the column defaults to `sms_provider_name()`, which reads the practice-wide
-- switch, and no writer on either path passed a value. So a message sent
-- through a per-number override to Twilio was filed as GoHighLevel, and so was
-- every reply that arrived through Twilio's webhook - thirteen of them, the
-- first on 27 November.
--
-- EACH DIRECTION IS ASKED AGAINST A SWITCH SET THE OTHER WAY, and that is the
-- whole design of this script. The first version asked all six questions on
-- whatever the practice's switch happened to say, and when the fault was put
-- back only two of the six failed: with the switch reading GoHighLevel, a
-- GoHighLevel assertion passes whether the code works or not, because the
-- wrong answer and the right answer are the same word. So the switch is set
-- deliberately before each group - to GoHighLevel for the Twilio questions and
-- to Twilio for the GoHighLevel ones - and a passing answer can then only have
-- come from what the writer was told or from the evidence on the row. It also
-- means this script keeps its meaning after the cutover flips the switch for
-- real, rather than quietly going blind on the day it matters most.
--
-- The payloads are chosen the same way. Question 1 names Twilio on a body that
-- carries no Twilio marker, so only the route's own word can produce the
-- answer; question 3 names nothing on a body that does, so only the payload
-- can. Together they prove the two sources work separately rather than one
-- covering for the other.
--
-- Question 6 is the one the other five cannot ask: whatever any writer does
-- from now on, no row on the practice's record may contradict the evidence in
-- its own payload. It prints a count and never a number or a message id.
--
-- The switch is changed inside a transaction that rolls back, which is also
-- how every fixture here is built. A rollback genuinely undoes an update -
-- unlike a sequence, which is why invoice numbers are taken differently.

begin;

do $$
declare
  failures text[] := '{}';
  v_client uuid;
  v_prov   text;
  v_sms    uuid;
  v_n      int;
  v_phone  text := '+13855550148';
  v_ghl    jsonb := jsonb_build_object('contact_id', 'zz', 'workflow', 'zz');
  v_twilio jsonb := jsonb_build_object('AccountSid', 'ACzz', 'MessageSid', 'SMzzv2');
begin
  -- The number goes on the client row: `client_numbers` is a view, and a
  -- client's own number is `clients.phone` in the first branch of it.
  insert into public.clients (name, stage, status, phone)
  values ('ZZ Carrier Ledger', 'Job Placement', 'Active', v_phone)
  returning id into v_client;

  -- Consent, built properly rather than worked around: the trigger that
  -- demands it before an outgoing row is not the one under test here.
  insert into public.sms_consent_events (client_id, state, phone, method, note, staff_id)
  values (v_client, 'Granted', public.normalize_phone(v_phone), 'Staff', 'Verify fixture', null);

  -- ── the Twilio questions, asked while the switch says GoHighLevel ──
  update public.org_settings set sms_provider = 'ghl' where id = true;
  if public.sms_provider_name() <> 'GoHighLevel' then
    failures := failures || 'the switch would not read GoHighLevel, so the Twilio questions prove nothing'::text;
  end if;

  -- 1. A reply the Twilio route files, on a body carrying no Twilio marker.
  --    Only the route's own word can produce this answer.
  perform public.record_incoming_sms(
    v_phone, 'in twilio', 'zzv-1', v_ghl, null, null, 'twilio');
  select provider into v_prov from public.sms_messages where provider_message_id = 'zzv-1';
  if v_prov is distinct from 'Twilio' then
    failures := failures || format('1: a reply the Twilio route filed is recorded as %s', coalesce(v_prov, 'nothing'));
  end if;

  -- 3. No carrier named, but the body carries Twilio's account. Only the
  --    payload can produce this answer - the path that stops a route added
  --    later mislabelling a message merely by forgetting an argument, and the
  --    same evidence 0460's backfill ran on.
  perform public.record_incoming_sms(
    v_phone, 'in silent', 'SMzzv2', v_twilio, null, null);
  select provider into v_prov from public.sms_messages where provider_message_id = 'SMzzv2';
  if v_prov is distinct from 'Twilio' then
    failures := failures || format('3: an unnamed reply carrying Twilio''s account is recorded as %s', coalesce(v_prov, 'nothing'));
  end if;

  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);

  -- 4. The outbound door, told Twilio. `sent_at` is set on the insert because
  --    the trigger reads a row with no provider id and no time of sending as
  --    an instruction to send, and refuses it outside 8am-9pm - which would
  --    make this script pass in the afternoon and fail at night.
  insert into public.sms_messages (client_id, direction, phone, body, kind, status, sent_at)
  values (v_client, 'Outgoing', v_phone, 'out twilio', 'Reply', 'Queued', now())
  returning id into v_sms;
  perform public.record_text_sent(v_sms, 'zzv-out-1', 'twilio');
  select provider into v_prov from public.sms_messages where id = v_sms;
  if v_prov is distinct from 'Twilio' then
    failures := failures || format('4: an outbound sent through Twilio is recorded as %s', coalesce(v_prov, 'nothing'));
  end if;

  -- ── the GoHighLevel questions, asked while the switch says Twilio ──
  --
  -- This is most of the practice's traffic, and it is the half a fix that
  -- hard-coded Twilio would silently break.
  update public.org_settings set sms_provider = 'twilio' where id = true;
  if public.sms_provider_name() <> 'Twilio' then
    failures := failures || 'the switch would not read Twilio, so the GoHighLevel questions prove nothing'::text;
  end if;

  -- 5. The outbound door, told GoHighLevel.
  insert into public.sms_messages (client_id, direction, phone, body, kind, status, sent_at)
  values (v_client, 'Outgoing', v_phone, 'out ghl', 'Reply', 'Queued', now())
  returning id into v_sms;
  perform public.record_text_sent(v_sms, 'zzv-out-2', 'ghl');
  select provider into v_prov from public.sms_messages where id = v_sms;
  if v_prov is distinct from 'GoHighLevel' then
    failures := failures || format('5: an outbound sent through GoHighLevel is recorded as %s', coalesce(v_prov, 'nothing'));
  end if;

  perform set_config('request.jwt.claims', '', true);

  -- 2. A reply the GoHighLevel route files.
  perform public.record_incoming_sms(
    v_phone, 'in ghl', 'zzv-2', v_ghl, null, null, 'ghl');
  select provider into v_prov from public.sms_messages where provider_message_id = 'zzv-2';
  if v_prov is distinct from 'GoHighLevel' then
    failures := failures || format('2: a reply the GoHighLevel route filed is recorded as %s', coalesce(v_prov, 'nothing'));
  end if;

  -- 6. The practice's own record, whatever wrote it. A Twilio AccountSid in a
  --    row's own payload is the carrier's word for who carried it.
  select count(*) into v_n
    from public.sms_messages m
   where m.provider_payload ? 'AccountSid'
     and m.provider is distinct from 'Twilio';
  if v_n <> 0 then
    failures := failures || format('6: %s message(s) carry a Twilio account under another carrier''s name', v_n);
  end if;

  if array_length(failures, 1) > 0 then
    raise exception '%', array_to_string(failures, E'\n');
  end if;
  raise notice 'ok  each carrier records itself from both doors, asked against a switch set the other way, and no row contradicts its own payload';
end $$;

rollback;
