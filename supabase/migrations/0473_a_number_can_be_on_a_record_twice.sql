-- 0473 — a number can be on a record twice
--
-- `message_inbox` asked `sms_consent_numbers` for the consent on a thread's
-- number with a bare scalar subquery — one row or nothing. That view sits on
-- `client_numbers`, which is a three-way union: the client's own number, their
-- extra numbers, and their contacts' numbers. Nothing stops one number being in
-- two of them, and on 23 December a contact was saved carrying the client's own
-- mobile. It stayed harmless until 28 December at 14:46 Mountain, when a text
-- thread was opened to that number and the subquery finally had a row to
-- evaluate. From that minute every call raised:
--
--     more than one row returned by a subquery used as an expression
--
-- Four callers read it — the dashboard, the sidebar badge, Messages -> Texts and
-- the notification feed — and all four take `data ?? []`. So nothing broke on
-- screen. The inbox drew empty, the badge read zero, and the dashboard said
-- nothing was waiting, for every seat, with a thread that had a message on it
-- five minutes later. A screen that answers 200 and draws nothing has failed,
-- and a reader that cannot get an answer is not the same as one that got "no".
--
-- The fix is not to this call. It is to the class: a view that can yield two
-- rows, read by three functions as if it yields one.
--
--   * `message_inbox` raised.
--   * `sms_outgoing_requires_consent` did not raise — it took `limit 1` with no
--     order, so the planner chose, and the same text could be filed against the
--     client or against their sister on different days, with a refusal naming
--     either. That is the same defect in a second reader, and filing it as a
--     finding would have left a known reader guessing behind a green check.
--   * `client_threads_board` was already right: it aggregates, and orders the
--     client's own number first.
--
-- So both readers now choose, by the order the board already used: the client's
-- own number row wins over a contact's, with the rest of the order leaving
-- nothing to the planner. All three answer the same way about the same number.
--
-- What the preference does not decide is consent. `sms_consent_events` is keyed
-- on (client, number), so every row of a repeated number carries the same
-- `can_text`, `state` and `suppressed` whichever is picked — proved below
-- against the whole live file, which is what makes this behaviour-preserving
-- rather than a silent change of answer.
--
-- The data is not touched. Whether that contact should carry the client's own
-- mobile is the practice's call, and correcting one row while the next repeated
-- number breaks the same way is fixing records instead of the system.
--
-- Tolerates the old code: nothing here changes what a screen must send. No
-- trigger is added, no constraint, no column stops being nullable. Two
-- functions change which row they read and both are read by code that is
-- already live — and the live code is currently getting nothing at all.
--
-- The screens it could break: Dashboard, Messages -> Texts, the sidebar waiting
-- count, the notification feed, and every outgoing text, which passes the gate.

begin;

-- The inbox, now choosing a row rather than demanding there be one.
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
         --
         -- One number can be on a client's record more than once: their own
         -- number, one of their extra numbers, and a contact's number are
         -- three rows of `client_numbers`, and nothing stops the same number
         -- being in two of them. This asked for one row and got two, and a
         -- scalar subquery raises rather than choosing - which is what emptied
         -- the inbox, the badge and the dashboard for every seat on 28
         -- December without saying a word, because all three read `data ?? []`.
         --
         -- So it chooses, by the same rule the gate and the threads board use:
         -- the client's own number row wins over a contact's. Consent itself
         -- cannot differ between them - `sms_consent_events` is keyed on
         -- (client, number), so every row of a repeated number carries the
         -- same answer - so the preference decides whose number it is, never
         -- whether it may be texted.
         coalesce((select n.can_text from public.sms_consent_numbers n
                    where n.client_id = c.client_id and n.phone = c.external_address
                    order by case when n.whose = 'Client' then 0 else 1 end,
                             n.texts_here desc,
                             n.contact_id nulls first,
                             coalesce(n.whose_name, ''), coalesce(n.label, '')
                    limit 1), false),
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

-- The sending gate, now choosing the same row the inbox and the board do.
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

  -- One number can be on a client's record more than once - their own
  -- number and a contact's are separate rows of `client_numbers` and nothing
  -- stops them holding the same number. `limit 1` with no order left the
  -- planner to choose, so the same text could be filed against the client or
  -- against their sister on different days, and a refusal could name either.
  --
  -- The client's own number row wins, which is the order `client_threads_board`
  -- already uses and the one `message_inbox` now uses, so all three readers
  -- answer the same way about the same number. The rest of the order is there
  -- to leave nothing to the planner: within a contact's rows `contact_id` is
  -- unique, and any rows still tied after it are identical in every field
  -- read here.
  --
  -- Consent is not what the preference decides. `sms_consent_events` is keyed
  -- on (client, number), so `can_text` and `suppressed` are the same on every
  -- row of a repeated number whichever one is picked.
  select n.whose, n.whose_name, n.contact_id, n.can_text, n.suppressed
    into v_who, v_name, v_contact, v_ok, v_shut
    from public.sms_consent_numbers n
   where n.client_id = new.client_id and n.phone = v_phone
   order by case when n.whose = 'Client' then 0 else 1 end,
            n.texts_here desc,
            n.contact_id nulls first,
            coalesce(n.whose_name, ''), coalesce(n.label, '')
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

-- ── proofs ──────────────────────────────────────────────────────────────────
do $proof$
declare
  v_uid uuid; v_role text; v_n int; v_pairs int; v_disagree int;
  v_whose text; v_contact uuid;
begin
  -- 1. The preference decides whose number it is, never whether it may be
  --    texted. Asked of the whole live file, not of the one number that broke.
  select count(*) into v_disagree from (
    select client_id, phone
      from public.sms_consent_numbers
     group by client_id, phone
    having count(distinct coalesce(can_text::text, '~')) > 1
        or count(distinct coalesce(state, '~')) > 1
        or count(distinct coalesce(suppressed::text, '~')) > 1) q;
  if v_disagree <> 0 then
    raise exception
      'consent differs between the rows of one number on % client+number pair(s), so choosing a row would be choosing an answer',
      v_disagree;
  end if;
  select count(*) into v_pairs from (
    select client_id, phone from public.sms_consent_numbers
     group by client_id, phone having count(*) > 1) q;
  raise notice 'ok  % number(s) are on one record twice, and consent disagrees on none of them', v_pairs;

  -- 2. The expression the inbox now evaluates, over every conversation there
  --    is. If one of them still yielded two rows this would raise.
  select count(*) into v_n
    from public.conversations c
   where coalesce((select n.can_text from public.sms_consent_numbers n
                    where n.client_id = c.client_id and n.phone = c.external_address
                    order by case when n.whose = 'Client' then 0 else 1 end,
                             n.texts_here desc,
                             n.contact_id nulls first,
                             coalesce(n.whose_name, ''), coalesce(n.label, '')
                    limit 1), false);
  raise notice 'ok  every conversation gets one consent answer; % of them may be texted', v_n;

  -- 3. The repeated number resolves to the client's own row, which is what
  --    decides who an outgoing text is filed against.
  if v_pairs > 0 then
    select n.whose, n.contact_id into v_whose, v_contact
      from public.sms_consent_numbers n
     where (n.client_id, n.phone) in (
        select client_id, phone from public.sms_consent_numbers
         group by client_id, phone having count(*) > 1)
     order by case when n.whose = 'Client' then 0 else 1 end,
              n.texts_here desc,
              n.contact_id nulls first,
              coalesce(n.whose_name, ''), coalesce(n.label, '')
     limit 1;
    if v_whose is distinct from 'Client' or v_contact is not null then
      raise exception 'a repeated number resolved to a contact rather than the client: whose=%, contact set=%',
        v_whose, v_contact is not null;
    end if;
    raise notice 'ok  a repeated number resolves to the client''s own row, so a text to it is filed against the client';
  end if;

  -- 4. The screen itself, asked as a live seat rather than as the owner.
  --    This is the one that was raising.
  select s.user_id, s.role into v_uid, v_role
    from public.staff s
   where s.active and s.user_id is not null and not s.is_system
   order by case s.role when 'Admin' then 0 else 1 end
   limit 1;
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  select count(*) into v_n from public.message_inbox('open');
  perform set_config('role', 'postgres', true);
  if v_n = 0 then
    raise exception 'the inbox answered a live % seat with nothing at all', v_role;
  end if;
  raise notice 'ok  the inbox answers a live % seat with % waiting conversation(s)', v_role, v_n;
end $proof$;

select public.claim_migration('0473_a_number_can_be_on_a_record_twice.sql', 'b62a5825cf5afcdbbf7871d1ad71f79477afe5eaedb40025f31b8fb14d460623');

commit;
