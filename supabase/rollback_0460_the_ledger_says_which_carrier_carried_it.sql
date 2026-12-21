-- Rollback of 0460. Authored from the live catalog before 0460 was applied.
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/rollback_0460_the_ledger_says_which_carrier_carried_it.sql
--
-- 0460 drops two functions to give each a carrier argument, so this drops the
-- widened ones and puts the originals back, bodies read off
-- `pg_get_functiondef` rather than off an older migration. The ACLs are
-- written out explicitly because a drop takes them with it, and these are the
-- grants the catalog actually held: `record_incoming_sms` to service_role
-- only, `record_text_sent` to service_role and authenticated.
--
-- It deliberately does NOT undo the backfill. Those rows were relabelled from
-- the evidence in their own `provider_payload` - a Twilio AccountSid and a
-- Twilio MessageSid - and putting "GoHighLevel" back on a message Twilio
-- carried would be restoring a falsehood. If the functions have to come out,
-- the ledger's record of who carried what is still the truer of the two.

begin;

drop function if exists public.record_incoming_sms(text, text, text, jsonb, text, text, text);
drop function if exists public.record_text_sent(uuid, text, text);
drop function if exists public.carrier_display_name(text);

CREATE OR REPLACE FUNCTION public.record_incoming_sms(p_phone text, p_body text, p_provider_id text DEFAULT NULL::text, p_payload jsonb DEFAULT NULL::jsonb, p_media text DEFAULT NULL::text, p_media_type text DEFAULT NULL::text)
 RETURNS TABLE(client_id uuid, contact_id uuid, action text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_phone   text := public.normalize_phone(p_phone);
  v_client  uuid;
  v_contact uuid;
  /**
   * Punctuation and spaces come out; digits stay.
   *
   * This stripped every non-letter until 24 November 2026, which meant
   * "3 YES" reduced to "YES" and was recorded as consent given by text - the
   * exact reply the Friday update now asks for. A bare YES still reads as
   * YES, which is what the carrier rules are about. "YES 3" no longer does,
   * and that is the point.
   */
  v_word    text := upper(regexp_replace(coalesce(p_body, ''), '[^A-Za-z0-9]', '', 'g'));
  v_action  text := 'logged';
  v_sms     uuid;
  v_rated   integer := 0;
begin
  if v_phone is null then
    raise exception 'That is not a phone number we can match: %', p_phone
      using errcode = 'check_violation';
  end if;

  /*
   * The client's own numbers first, their contacts' second.
   *
   * The owner's order, and the only one that cannot mislabel a client as
   * their own daughter-in-law. Within each, an active client before a closed
   * one, and the oldest record before a newer duplicate - which is what the
   * version before this did when `clients.phone` was the only number there
   * was.
   */
  select n.client_id, n.contact_id into v_client, v_contact
    from public.client_numbers n
    join public.clients c on c.id = n.client_id
   where n.phone = v_phone
   order by case when n.whose = 'Client' then 0 else 1 end,
            case when c.status = 'Active' then 0 else 1 end,
            c.created_at
   limit 1;

  -- The message is written down whether or not we know whose it is. A STOP
  -- from a number we cannot place still has to be honoured, and an unmatched
  -- reply is a thing somebody should see rather than lose.
  insert into public.sms_messages (client_id, contact_id, direction, phone, body, kind,
                                   provider_message_id, provider_payload, status, sent_at,
                                   media_url, media_type)
  values (v_client, v_contact, 'Incoming', v_phone, coalesce(p_body, ''), 'Reply',
          p_provider_id, p_payload, 'Received', now(),
          nullif(btrim(coalesce(p_media, '')), ''),
          nullif(btrim(coalesce(p_media_type, '')), ''))
  returning id into v_sms;

  /**
   * An answer to the Friday text, before anything else is considered.
   *
   * A rating is not a consent decision and must never be read as one. It
   * stays on the thread exactly as it is - this adds a row of its own and
   * changes nothing about the message.
   */
  if v_client is not null and v_contact is null then
    v_rated := public.rate_applications_from_text(v_sms);
    if v_rated > 0 then
      v_action := 'rated';
    end if;
  end if;

  -- The keywords carriers require, plus the ones people actually send.
  --
  -- A picture with no words in it must not read as a keyword. `v_word` strips
  -- punctuation and spaces, so a text whose body is empty gives an empty
  -- string, which matches none of the lists below - but it is worth saying
  -- out loud, because a picture message is the commonest way a body arrives
  -- empty and "withdrew consent by sending a photograph" would be a bad
  -- afternoon.
  --
  -- And it applies to the number it came from. A daughter-in-law who stops
  -- hearing about appointments has not withdrawn the client's consent, and
  -- the row says whose number it was.
  if v_rated = 0 then
    if v_word in ('STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'REVOKE', 'OPTOUT') then
      if v_client is not null then
        insert into public.sms_consent_events (client_id, contact_id, state, phone, method, note)
        values (v_client, v_contact, 'Withdrawn', v_phone, 'Text reply',
                'Replied ' || v_word || ' — consent withdrawn automatically');
      end if;
      v_action := 'withdrawn';

    elsif v_word in ('START', 'UNSTOP', 'YES', 'OPTIN') then
      -- A person can put themselves back on, and only for the number they sent
      -- from. Anything less would mean a withdrawal that cannot be undone
      -- without ringing the office.
      if v_client is not null then
        insert into public.sms_consent_events (client_id, contact_id, state, phone, method, note)
        values (v_client, v_contact, 'Granted', v_phone, 'Text reply',
                'Replied ' || v_word || ' — consent given by text');
      end if;
      v_action := 'granted';
    end if;
  end if;

  return query select v_client, v_contact, v_action;
end $function$
;

CREATE OR REPLACE FUNCTION public.record_text_sent(p_id uuid, p_provider_id text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare m public.sms_messages; v_who text := public.filing_caller_role();
begin
  if v_who not in ('service_role', 'Admin', 'Job Search', 'Reports') then
    raise exception 'Your role does not send texts.' using errcode = 'insufficient_privilege';
  end if;

  select * into m from public.sms_messages where id = p_id;
  if m.id is null then
    raise exception 'That text is not there.' using errcode = 'no_data_found';
  end if;
  if m.direction <> 'Outgoing' then
    raise exception 'That is a text that came in.' using errcode = 'check_violation';
  end if;

  -- Said once. A second call with the same id is the same text, not a second
  -- send, and the first answer is the one the provider gave.
  if m.status = 'Sent' then
    return p_id;
  end if;

  update public.sms_messages
     set status = 'Sent',
         sent_at = coalesce(sent_at, now()),
         error = '',
         provider_message_id = coalesce(nullif(btrim(coalesce(p_provider_id, '')), ''), provider_message_id)
   where id = p_id;

  return p_id;
end $function$
;

revoke execute on function public.record_incoming_sms(text, text, text, jsonb, text, text) from anon, authenticated;
grant  execute on function public.record_incoming_sms(text, text, text, jsonb, text, text) to service_role;

revoke execute on function public.record_text_sent(uuid, text) from anon;
grant  execute on function public.record_text_sent(uuid, text) to service_role, authenticated;

do $$
begin
  if to_regprocedure('public.record_incoming_sms(text,text,text,jsonb,text,text)') is null
     or to_regprocedure('public.record_text_sent(uuid,text)') is null then
    raise exception 'A previous signature is missing after the rollback.';
  end if;
  if to_regprocedure('public.record_incoming_sms(text,text,text,jsonb,text,text,text)') is not null
     or to_regprocedure('public.record_text_sent(uuid,text,text)') is not null then
    raise exception 'A widened signature survived the rollback, so two functions answer one name.';
  end if;
  if has_function_privilege('anon', 'public.record_incoming_sms(text,text,text,jsonb,text,text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.record_incoming_sms(text,text,text,jsonb,text,text)', 'EXECUTE') then
    raise exception 'record_incoming_sms is open to a seat after the rollback.';
  end if;
  if has_function_privilege('anon', 'public.record_text_sent(uuid,text)', 'EXECUTE') then
    raise exception 'record_text_sent is open to anon after the rollback.';
  end if;
  if not has_function_privilege('service_role', 'public.record_incoming_sms(text,text,text,jsonb,text,text)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.record_text_sent(uuid,text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.record_text_sent(uuid,text)', 'EXECUTE') then
    raise exception 'A grant the catalog held before 0460 is missing after the rollback.';
  end if;
  raise notice 'ok  both previous signatures are back, alone, with the grants the catalog held';
end $$;

commit;
