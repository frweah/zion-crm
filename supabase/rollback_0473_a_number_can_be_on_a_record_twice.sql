-- Rollback of 0473_a_number_can_be_on_a_record_twice.sql
--
-- Puts `message_inbox` and `sms_outgoing_requires_consent` back to the bodies
-- they had before 0473 and removes the ledger row so it can be applied again.
--
-- Both bodies are ones these objects have already moved on from, so 0464's
-- event trigger refuses each unless it is told the return is deliberate. It
-- matches one object identity at a time, so the setting is made twice.
--
-- Putting this back puts the fault back: the inbox raises for every seat and
-- draws nothing, and the gate goes back to letting the planner decide whose
-- number a repeated one is. That is what the last block says out loud.

begin;

set local zion.definition_return = 'public.message_inbox(pg_catalog.text)';

-- The inbox as it stood before 0473, asking for one row and raising on two.
CREATE OR REPLACE FUNCTION public.message_inbox(p_show text DEFAULT 'open'::text)
 RETURNS TABLE(conversation_id uuid, kind text, client_id uuid, client_name text, who text, assigned_staff_id uuid, assigned_name text, last_message_at timestamp with time zone, last_body text, unread integer, unmatched boolean, spam boolean, can_text boolean, last_sender_kind text, last_sender text, last_status text, last_media_url text, last_media_type text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select c.id, c.kind, c.client_id, cl.name,
         case when c.kind = 'portal' then pa.name || case when pa.kind = 'Guardian' then ' · guardian' else '' end
              else coalesce(w.visitor_name || ' · ' || c.external_address, c.external_address) end,
         c.assigned_staff_id, st.name, c.last_message_at,
         lm.body,
         (select count(*)::integer from public.messages m
           left join public.read_receipts r on r.conversation_id = c.id and r.staff_id = public.current_staff_id()
          where m.conversation_id = c.id and m.seq > coalesce(r.last_read_seq, 0)
            and m.sender_kind in ('client', 'visitor')),
         c.client_id is null, c.spam,
         -- The number, not the client (ruling 6b). A thread is one number
         -- since 0332, and this is the view the sending gate itself reads,
         -- so a chip on a row and a refusal on the send cannot disagree.
         -- A website chat has no number and so answers false, which is the
         -- honest answer: there is nothing to text.
         coalesce((select n.can_text from public.sms_consent_numbers n
                    where n.client_id = c.client_id and n.phone = c.external_address), false),
         -- Who said the last thing, and whether it went (1a, 1b, 1c). The
         -- inbox used to show the words alone, so a line could be read as the
         -- client asking or as the practice answering, and a picture message
         -- with no words in it showed as an empty row.
         lm.sender_kind, lm.sender_label, lm.status, lm.media_url, lm.media_type
    from public.conversations c
    left join lateral (
      select m.sender_kind, m.sender_label, m.body, m.status, m.media_url, m.media_type
        from public.messages m
       where m.conversation_id = c.id and m.hidden_at is null
       order by m.seq desc limit 1
    ) lm on true
    left join public.clients cl on cl.id = c.client_id
    left join public.staff st on st.id = c.assigned_staff_id
    left join public.web_chats w on w.conversation_id = c.id
    left join public.portal_accounts pa on pa.id = c.portal_account_id
   where c.kind in ('sms', 'web', 'portal')
     and public.is_active_staff()
     and (c.kind <> 'portal' or public.can_manage_portal(c.client_id))
     and case p_show
           when 'spam' then c.spam
           when 'mine' then not c.spam and c.assigned_staff_id = public.current_staff_id()
           when 'unmatched' then not c.spam and c.client_id is null
           when 'web' then not c.spam and c.kind = 'web'
           when 'texts' then not c.spam and c.kind = 'sms'
           when 'portal' then not c.spam and c.kind = 'portal'
           else not c.spam
         end
   order by c.last_message_at desc nulls last;
$function$
;

set local zion.definition_return = 'public.sms_outgoing_requires_consent()';

-- The sending gate as it stood before 0473, with limit 1 and no order.
CREATE OR REPLACE FUNCTION public.sms_outgoing_requires_consent()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_phone text := public.normalize_phone(new.phone);
  v_who   text;
  v_name  text;
  v_contact uuid;
  v_ok    boolean;
  v_shut  boolean;
begin
  if new.direction <> 'Outgoing' then
    return new;
  end if;

  if new.client_id is null then
    raise exception 'A text has to be to somebody: no client on this message.'
      using errcode = 'check_violation';
  end if;
  if v_phone is null then
    raise exception 'That is not a number we can text: %', coalesce(new.phone, 'nothing')
      using errcode = 'check_violation';
  end if;

  select n.whose, n.whose_name, n.contact_id, n.can_text, n.suppressed
    into v_who, v_name, v_contact, v_ok, v_shut
    from public.sms_consent_numbers n
   where n.client_id = new.client_id and n.phone = v_phone
   limit 1;

  if v_who is null then
    raise exception 'That number is not on this client''s record, so nothing can be sent to it.'
      using errcode = 'check_violation',
            hint = 'Add the number, or the contact it belongs to, first.';
  end if;

  -- Asked before consent, because it is the truer sentence when both are
  -- against the message. Telling somebody their client has not agreed, when
  -- the client agreed and the carrier is the one refusing, sends them to the
  -- wrong screen to fix the wrong thing.
  if coalesce(v_shut, false) then
    raise exception
      'That number is shut at the carrier, so nothing sent to it arrives - Admin has to open it again before anything can go.'
      using errcode = 'check_violation';
  end if;

  if not coalesce(v_ok, false) then
    raise exception
      '% has not agreed to be texted at that number, so nothing can be sent to it. Record their consent first.',
      coalesce(nullif(v_name, ''), 'That person')
      using errcode = 'check_violation';
  end if;

  new.phone := v_phone;
  -- Whose number it is, written on the message rather than worked out again
  -- by every screen that shows it.
  new.contact_id := v_contact;

  -- Scheduled for the next window: written now, sent then, by the cron.
  if new.status = 'Scheduled' then
    if new.send_after is null or not public.sms_within_sending_hours(new.send_after) then
      raise exception 'A scheduled text goes out between 8am and 9pm - % is outside that.',
        coalesce(to_char(new.send_after at time zone 'America/Denver', 'HH12:MIam'), 'no time')
        using errcode = 'check_violation';
    end if;
    if new.send_after < now() - interval '1 minute' then
      raise exception 'That time has passed.' using errcode = 'check_violation';
    end if;
    return new;
  end if;

  -- A reminder is not urgent enough to be worth waking somebody up for -
  -- which is a rule about a text that is going out, and this is where it was
  -- being asked of every row.
  --
  -- What the window judges is a row that is an instruction to send: queued,
  -- with nothing back from the provider and no time of sending on it.
  -- 'Scheduled' is the other instruction and is handled above, by its own
  -- time rather than by the clock.
  --
  -- Any of the other three says the text has already gone - a status the
  -- provider reported ('Sent', 'Not delivered'), an id the provider gave it,
  -- a time it was sent - and the hour such a row is written down is not the
  -- hour it went out. Nothing sends one either: lib/sms.ts inserts 'Queued'
  -- with no provider id and calls the provider in the same request, and
  -- sendScheduledTexts only ever picks up 'Scheduled'. So refusing these
  -- after 9pm never stopped a text; it stopped the practice writing down one
  -- it had already sent, and stopped three verify scripts running in the
  -- evening.
  if coalesce(new.status, 'Queued') in ('Queued', 'Sending')
     and new.provider_message_id is null
     and new.sent_at is null then
    if not public.sms_within_sending_hours(now()) then
      raise exception
        'It is % in Utah. Texts go out between 8am and 9pm.',
        to_char(now() at time zone 'America/Denver', 'HH12:MIam')
        using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$function$
;

-- The ledger is forward-only, so the row is removed with the trigger stood
-- down rather than by asking it nicely.
alter table public.migrations_applied disable trigger user;
delete from public.migrations_applied
 where name = '0473_a_number_can_be_on_a_record_twice.sql';
alter table public.migrations_applied enable trigger user;

do $back$
declare v_uid uuid; v_n int; v_raised boolean := false;
begin
  select s.user_id into v_uid
    from public.staff s
   where s.active and s.user_id is not null and not s.is_system
   order by case s.role when 'Admin' then 0 else 1 end
   limit 1;
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    select count(*) into v_n from public.message_inbox('open');
  exception when others then v_raised := true;
  end;
  perform set_config('role', 'postgres', true);
  if v_raised then
    raise notice 'rolled back: the inbox raises for a live seat again, and draws nothing';
  else
    raise notice 'rolled back, but the inbox still answers - no number is on a record twice just now';
  end if;
end $back$;

commit;
