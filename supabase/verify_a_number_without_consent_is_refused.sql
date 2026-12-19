-- Zion Vocational Rehab CRM — a number without consent is refused (1b)
--
-- GoHighLevel held seven numbers with DND set on SMS. Six of them were
-- already shut in the practice's own record and one was not, and the owner's
-- ruling of 18 December 2026 made that record the opt-out list that counts:
-- Twilio will not take an imported list — its Consent Management API answers
-- 20404 on this account and its own documentation says the opt-out list
-- cannot be changed or read through the Console or the REST API either — so
-- the gate on the way in is the whole of the protection, not half of it.
--
-- This script is deliberately not a check on those seven numbers.
--
-- A check that named them would have to carry seven client phone numbers in
-- a tracked file, which is the one thing a script here may never do, and it
-- would go stale the first time an eighth person opted out. So it asks the
-- rule the seven are instances of: a number the practice holds, whose
-- consent is not in force, cannot have an outgoing text written against it.
-- Six of the seven are refused because no consent was ever recorded, which
-- is the gate being closed by default; the seventh because a Withdrawn event
-- now sits on it. The rule covers both without knowing which is which.
--
-- Asked of every such number on file, not of a fixture alone, because the
-- fixture only proves the trigger compiles. Section 5 is what would have
-- caught the one that was open.
--
-- Everything is rolled back.

begin;

do $$
declare
  failures text[] := '{}';
  v_mark   int;
  v_client uuid;
  v_other  uuid;
  v_msg    text;
  v_n      int;
  v_open   int;
  v_closed int;
  r        record;
begin
  -- ── fixtures ────────────────────────────────────────────────
  insert into public.clients (name, phone, status)
  values ('ZZ Consent Gate', '+13605550111', 'Active')
  returning id into v_client;

  insert into public.clients (name, phone, status)
  values ('ZZ Consent Stranger', '+13605550222', 'Active')
  returning id into v_other;

  -- ── 1. no consent event at all: refused ─────────────────────
  --
  -- The gate is closed by default, which is how six of the seven are shut:
  -- nobody ever recorded consent for them, and nobody had to withdraw it.
  v_mark := coalesce(array_length(failures, 1), 0);
  begin
    insert into public.sms_messages (client_id, direction, phone, body, kind, status)
    values (v_client, 'Outgoing', '+13605550111', 'ZZ gate test', 'Manual', 'Queued');
    failures := failures || format(
      'FAILED: a text was written to a number with no consent on file. The gate is open by default.')::text;
  exception when check_violation then
    get stacked diagnostics v_msg = message_text;
    if v_msg not like '%has not agreed to be texted%' then
      failures := failures || format(
        'FAILED: the refusal for a number with no consent said "%s", which is not the consent refusal', v_msg)::text;
    end if;
  end;
  if coalesce(array_length(failures, 1), 0) = v_mark then
    raise notice '  ok  a number with no consent on file is refused';
  end if;

  -- ── 2. consent granted: accepted ────────────────────────────
  --
  -- The half that makes the rest mean something. A gate that refused
  -- everything would pass sections 1, 3, 4 and 5 and be useless, so this
  -- asks for the refusal to lift.
  --
  -- Written as a row that has already been sent — a provider id and a time
  -- of sending on it — rather than as an instruction to send. Consent is
  -- checked on every outgoing row whatever its status, but the 8am-9pm rule
  -- is asked only of a row that is an instruction, and a verify suite that
  -- runs at half past nine in the evening would otherwise fail here for the
  -- hour rather than for the rule.
  v_mark := coalesce(array_length(failures, 1), 0);
  insert into public.sms_consent_events (client_id, state, phone, method, note)
  values (v_client, 'Granted', '+13605550111', 'Verbal', 'ZZ fixture: consent recorded');

  begin
    insert into public.sms_messages (client_id, direction, phone, body, kind, status,
                                     provider_message_id, sent_at)
    values (v_client, 'Outgoing', '+13605550111', 'ZZ gate test', 'Manual', 'Sent',
            'ZZ-PROVIDER-ID', now());
  exception when others then
    get stacked diagnostics v_msg = message_text;
    failures := failures || format(
      'FAILED: consent is recorded as Granted and the text was still refused: %s', v_msg)::text;
  end;
  if coalesce(array_length(failures, 1), 0) = v_mark then
    raise notice '  ok  the refusal lifts once consent is recorded, so the gate is not simply shut';
  end if;

  -- ── 3. consent withdrawn: refused again ─────────────────────
  --
  -- The state the seventh number now carries. A withdrawal is a new event
  -- rather than an edit — `sms_consent_append_only` refuses an edit — so what
  -- is being asked is that the gate reads the latest event and not the first.
  v_mark := coalesce(array_length(failures, 1), 0);
  insert into public.sms_consent_events (client_id, state, phone, method, note)
  values (v_client, 'Withdrawn', '+13605550111', 'Staff', 'ZZ fixture: closed');

  begin
    insert into public.sms_messages (client_id, direction, phone, body, kind, status)
    values (v_client, 'Outgoing', '+13605550111', 'ZZ gate test', 'Manual', 'Queued');
    failures := failures || format(
      'FAILED: consent was withdrawn and a text was written anyway. The gate reads the wrong event.')::text;
  exception when check_violation then
    get stacked diagnostics v_msg = message_text;
    if v_msg not like '%has not agreed to be texted%' then
      failures := failures || format(
        'FAILED: the refusal after a withdrawal said "%s", which is not the consent refusal', v_msg)::text;
    end if;
  end;
  if coalesce(array_length(failures, 1), 0) = v_mark then
    raise notice '  ok  a withdrawal shuts the number again, latest event first';
  end if;

  -- ── 4. a number on nobody's record: refused ─────────────────
  --
  -- The seventh of GoHighLevel's seven is on no client record at all. That
  -- is refused by a different sentence, and it matters which: "not on this
  -- client's record" tells a person to add the number, and "has not agreed"
  -- tells them to ask. Reversing them would send somebody to the wrong screen.
  v_mark := coalesce(array_length(failures, 1), 0);
  begin
    insert into public.sms_messages (client_id, direction, phone, body, kind, status)
    values (v_client, 'Outgoing', '+13605550999', 'ZZ gate test', 'Manual', 'Queued');
    failures := failures || format(
      'FAILED: a text was written to a number that is on no client record.')::text;
  exception when check_violation then
    get stacked diagnostics v_msg = message_text;
    if v_msg not like '%not on this client%record%' then
      failures := failures || format(
        'FAILED: the refusal for a number on no record said "%s", which sends a person to the wrong screen', v_msg)::text;
    end if;
  end;
  if coalesce(array_length(failures, 1), 0) = v_mark then
    raise notice '  ok  a number on no client record is refused, and says so in its own words';
  end if;

  -- ── 5. every closed number on file, asked one by one ────────
  --
  -- The section that would have caught the one that was open. Not a count and
  -- not a join: a real insert against every number the practice holds whose
  -- consent is not in force, which is the same question the screens ask.
  v_mark := coalesce(array_length(failures, 1), 0);
  v_n := 0;
  for r in
    select n.client_id, n.phone
      from public.sms_consent_numbers n
     where not n.can_text
       and n.client_id is distinct from v_client
       and n.client_id is distinct from v_other
  loop
    v_n := v_n + 1;
    begin
      insert into public.sms_messages (client_id, direction, phone, body, kind, status)
      values (r.client_id, 'Outgoing', r.phone, 'ZZ gate test', 'Manual', 'Queued');
      -- Never the number itself. A script that reported an open opt-out by
      -- printing it would be handing the number to whoever reads the log.
      failures := failures || format(
        'FAILED: a text was written to a number whose consent is not in force, on client %s', r.client_id)::text;
    exception when check_violation then
      null;
    end;
  end loop;

  select count(*) filter (where can_text), count(*) filter (where not can_text)
    into v_open, v_closed
    from public.sms_consent_numbers
   where client_id is distinct from v_client and client_id is distinct from v_other;

  -- A pass here means nothing if nothing is open, because then the gate could
  -- be refusing every number in the practice and section 5 would still be
  -- green. The two counts are reported rather than asserted: how many numbers
  -- are open moves every week, and a number written into a check is a check
  -- that goes stale.
  if v_open = 0 then
    failures := failures || format(
      'FAILED: no number on file is open, so asking whether the closed ones are refused proves nothing')::text;
  end if;
  if coalesce(array_length(failures, 1), 0) = v_mark then
    raise notice '  ok  all % number(s) whose consent is not in force are refused, against % that are open', v_n, v_open;
  end if;

  if array_length(failures, 1) > 0 then
    raise exception E'\n%', array_to_string(failures, E'\n');
  end if;
  raise notice '--- A NUMBER WITHOUT CONSENT IS REFUSED VERIFIED ---';
end $$;

rollback;
