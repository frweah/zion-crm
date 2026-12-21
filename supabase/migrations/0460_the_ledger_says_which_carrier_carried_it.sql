-- The ledger says which carrier carried it
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/migrations/0460_the_ledger_says_which_carrier_carried_it.sql
--
-- Reported 21 December 2026, after the live telephony test: every one of the
-- test's messages recorded `provider = 'GoHighLevel'` while carrying Twilio's
-- account, Twilio's messaging service and Twilio `SM…` message ids.
--
-- THE CAUSE IS ONE LINE AND IT IS NOT IN EITHER ROUTE. `sms_messages.provider`
-- is `not null` with a column DEFAULT of `sms_provider_name()`, which reads the
-- practice-wide switch in `org_settings`. No writer on either path passes a
-- value, so every row - inbound and outbound - took the switch's reading
-- instead of the carrier's. That is why it was wrong in both directions at
-- once: there was never a line to get wrong.
--
-- WHAT THE CATALOG SAYS, read before this was written:
--
--   * 481 messages. 14 of them carry a Twilio `AccountSid` in their own
--     `provider_payload`, and all 14 say GoHighLevel.
--   * 13 are inbound and the first is **27 November**, not today - replies
--     from real clients have been arriving through Twilio's webhook for three
--     and a half weeks and the ledger called every one of them GoHighLevel.
--   * 1 is the outbound from the test at 13:30 today.
--   * The routing function `sms_provider_for(phone)` has consulted the
--     per-number override table all along. Only the column default did not.
--
-- So "zero of 471 messages have ever gone through Twilio" was the column
-- talking, and the true figure for the rows that carry their own evidence is
-- 14 of 481.
--
-- WHAT THIS CHANGES. Both writers gain a carrier argument, each defaulted, so
-- that the code live right now keeps working unchanged until its own push
-- lands. `record_incoming_sms` also reads the payload when the route says
-- nothing, because a Twilio webhook body carries `AccountSid` and a
-- GoHighLevel one never does - that is the same evidence the backfill uses,
-- and keeping it in the function means a third route added later cannot
-- mislabel a message merely by forgetting an argument.
--
-- Both are DROPPED and recreated rather than replaced, because a defaulted
-- parameter added to an existing signature creates a SECOND function rather
-- than widening the first - leaving two functions under one name, the old one
-- still taking every two-argument call and the new one arriving open to every
-- seat. The grants are therefore rewritten and read back from the catalog:
-- `record_incoming_sms` to service_role only, `record_text_sent` to
-- service_role and authenticated, which is what the catalog held before.
--
-- THE SCREENS THIS COULD BREAK, named before it was applied: none read this
-- column. `sms_messages.provider` is written on both paths and read in exactly
-- one place - `askCarrierStatus` in `lib/sms.ts`, which passes it as
-- `carriedBy` when asking a carrier what became of a message. The Admin →
-- System carrier panel reads `sms_number_carrier` and `org_settings`, which are
-- different tables and untouched. The two webhook routes
-- (`app/api/sms/inbound/route.ts`, `app/api/twilio/sms/route.ts`) and
-- `lib/sms.ts` all call these functions with their current argument lists and
-- keep resolving, which the dry run proves by calling the old shapes.
--
-- Tolerates the old code: every new parameter is defaulted and every old call
-- shape still resolves, with the same behaviour it had. The backfill only
-- relabels rows whose own payload contradicts their label.

begin;

/**
 * One carrier vocabulary, in one place.
 *
 * `lib/text-provider.ts` says 'twilio' and 'ghl'; the column says 'Twilio' and
 * 'GoHighLevel'; `org_settings.sms_provider` says 'twilio' and 'ghl' again.
 * Three spellings of two carriers, and the translation was written out by hand
 * in `number-carrier-actions.ts`, in `number-carrier.tsx` and in
 * `sms_provider_name()`. This is the database's copy, so the two functions
 * below cannot drift apart from each other.
 *
 * Null for anything it does not recognise, deliberately: the callers coalesce
 * past it to the payload and then to the switch, so an unknown carrier name
 * falls through to the evidence rather than writing a guess into the ledger.
 */
create or replace function public.carrier_display_name(p_carrier text)
returns text
language sql
immutable
set search_path to 'public', 'pg_temp'
as $fn$
  select case lower(btrim(coalesce(p_carrier, '')))
           when 'twilio'       then 'Twilio'
           when 'ghl'          then 'GoHighLevel'
           when 'gohighlevel'  then 'GoHighLevel'
           else null
         end;
$fn$;

revoke execute on function public.carrier_display_name(text) from anon, authenticated;
grant  execute on function public.carrier_display_name(text) to authenticated, service_role;

drop function public.record_incoming_sms(text, text, text, jsonb, text, text);
drop function public.record_text_sent(uuid, text);

CREATE OR REPLACE FUNCTION public.record_incoming_sms(p_phone text, p_body text, p_provider_id text DEFAULT NULL::text, p_payload jsonb DEFAULT NULL::jsonb, p_media text DEFAULT NULL::text, p_media_type text DEFAULT NULL::text, p_carrier text DEFAULT NULL::text)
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
  /*
   * Which carrier actually carried it, rather than which one the switch was
   * set to.
   *
   * `sms_messages.provider` defaults to `sms_provider_name()`, which reads the
   * practice-wide switch in `org_settings`. Neither webhook route passed a
   * value, so every row took that default - and thirteen replies that arrived
   * through Twilio's webhook, the first on 27 November, were all filed as
   * GoHighLevel. The column could not answer the one question it exists for.
   *
   * Three sources, in order of how much they know:
   *
   *   1. `p_carrier`, passed by the route. The route is the only thing that
   *      knows for certain which webhook it is, because it IS that webhook.
   *   2. the payload, when the route did not say. A Twilio webhook body
   *      carries `AccountSid`; a GoHighLevel one never does. This is the
   *      evidence the backfill below runs on, and it is kept here so a third
   *      route added later cannot file a Twilio message as anything else
   *      merely by forgetting an argument.
   *   3. the switch, as before, when the row carries no evidence either way.
   */
  insert into public.sms_messages (client_id, contact_id, direction, phone, body, kind,
                                   provider_message_id, provider_payload, status, sent_at,
                                   media_url, media_type, provider)
  values (v_client, v_contact, 'Incoming', v_phone, coalesce(p_body, ''), 'Reply',
          p_provider_id, p_payload, 'Received', now(),
          nullif(btrim(coalesce(p_media, '')), ''),
          nullif(btrim(coalesce(p_media_type, '')), ''),
          coalesce(
            public.carrier_display_name(p_carrier),
            case when p_payload ? 'AccountSid' then 'Twilio' end,
            public.sms_provider_name()
          ))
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

CREATE OR REPLACE FUNCTION public.record_text_sent(p_id uuid, p_provider_id text DEFAULT NULL::text, p_carrier text DEFAULT NULL::text)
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
         provider_message_id = coalesce(nullif(btrim(coalesce(p_provider_id, '')), ''), provider_message_id),
         /*
          * The carrier that took it, recorded at the moment it is known.
          *
          * The row is written before the carrier is chosen - that is the whole
          * design of `sendClientText`, where the record IS the permission
          * check - so the insert cannot know, and the practice-wide default it
          * fell back to is wrong for any number with an override. By the time
          * this function runs, `sendThroughCarrier` has returned and the
          * answer is certain. Left alone when the caller does not say, so the
          * code live before this migration keeps behaving exactly as it did.
          */
         provider = coalesce(public.carrier_display_name(p_carrier), provider)
   where id = p_id;

  return p_id;
end $function$
;

-- Supabase's default privileges hand every new function in `public` to `anon`
-- and `authenticated`, and a drop took the real grants with it, so both are
-- written out and then read back from the catalog rather than inferred from
-- these lines.
revoke execute on function public.record_incoming_sms(text, text, text, jsonb, text, text, text) from anon, authenticated;
grant  execute on function public.record_incoming_sms(text, text, text, jsonb, text, text, text) to service_role;

revoke execute on function public.record_text_sent(uuid, text, text) from anon;
grant  execute on function public.record_text_sent(uuid, text, text) to service_role, authenticated;

/*
 * The backfill, by the rule that finds the rows rather than by their ids.
 *
 * A row whose own `provider_payload` carries a Twilio `AccountSid` was carried
 * by Twilio, whatever the switch said when it was written. Nothing is relabelled
 * the other way: a GoHighLevel payload is not evidence that the switch was
 * wrong, and an outbound row with no payload at all says nothing about who
 * carried it, so those are left exactly as they are rather than guessed at.
 */
do $$
declare
  v_fixed int;
  v_left  int;
begin
  update public.sms_messages
     set provider = 'Twilio'
   where provider_payload ? 'AccountSid'
     and provider is distinct from 'Twilio';
  get diagnostics v_fixed = row_count;

  select count(*) into v_left
    from public.sms_messages
   where provider_payload ? 'AccountSid' and provider is distinct from 'Twilio';
  if v_left <> 0 then
    raise exception '% row(s) still carry a Twilio account and another carrier''s name.', v_left;
  end if;

  raise notice 'ok  % row(s) relabelled Twilio from the evidence in their own payload', v_fixed;
end $$;

do $$
declare
  v_sms_new  boolean := to_regprocedure('public.record_incoming_sms(text,text,text,jsonb,text,text,text)') is not null;
  v_snt_new  boolean := to_regprocedure('public.record_text_sent(uuid,text,text)') is not null;
  v_sms_old  boolean := to_regprocedure('public.record_incoming_sms(text,text,text,jsonb,text,text)') is not null;
  v_snt_old  boolean := to_regprocedure('public.record_text_sent(uuid,text)') is not null;
begin
  if not v_sms_new or not v_snt_new then
    raise exception 'A widened function is missing.';
  end if;
  -- One function per name. Two would mean the old one still answers every call
  -- the live code makes, which is the failure this shape exists to avoid.
  if v_sms_old or v_snt_old then
    raise exception 'A previous signature survived, so two functions answer one name.';
  end if;

  if has_function_privilege('anon', 'public.record_incoming_sms(text,text,text,jsonb,text,text,text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.record_incoming_sms(text,text,text,jsonb,text,text,text)', 'EXECUTE') then
    raise exception 'record_incoming_sms is open to a seat - a webhook writer must be service_role only.';
  end if;
  if not has_function_privilege('service_role', 'public.record_incoming_sms(text,text,text,jsonb,text,text,text)', 'EXECUTE') then
    raise exception 'service_role cannot execute record_incoming_sms, so no reply can be filed.';
  end if;

  if has_function_privilege('anon', 'public.record_text_sent(uuid,text,text)', 'EXECUTE') then
    raise exception 'record_text_sent is open to anon.';
  end if;
  if not has_function_privilege('service_role', 'public.record_text_sent(uuid,text,text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.record_text_sent(uuid,text,text)', 'EXECUTE') then
    raise exception 'record_text_sent lost a grant the catalog held before this migration.';
  end if;

  if has_function_privilege('anon', 'public.carrier_display_name(text)', 'EXECUTE') then
    raise exception 'anon can execute carrier_display_name.';
  end if;

  raise notice 'ok  one function per name, and the grants the catalog held before - read from the catalog';
end $$;

commit;
