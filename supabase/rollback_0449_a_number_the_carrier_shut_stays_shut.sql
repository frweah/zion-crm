-- Rollback of 0449 — a number the carrier shut stays shut
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/rollback_0449_a_number_the_carrier_shut_stays_shut.sql
--
-- GENERATED from the live database before 0449 was applied, so the two views
-- and the gate below are what was actually there - pg_get_viewdef and
-- pg_get_functiondef output - rather than this file's account of them. Their
-- security_invoker setting was read from the catalog too, not assumed.
--
-- What rolling this back costs, and it is the part to read before running it:
-- the suppression table goes, and with it every row in it. Those rows are the
-- record that seven numbers are shut at the carrier - five of them because
-- the carrier cannot deliver to them at all, two because somebody sent STOP.
-- Dropping the table does not reopen consent, because consent was never what
-- closed them; it means the gate stops knowing they are shut, and a text to
-- one of them would be accepted by the practice and dropped by the carrier.
--
-- If the table has rows in it, EXPORT THEM FIRST. They came from a carrier
-- export in the cutover folder and that folder is outside the repository; it
-- is the only other copy.

begin;

do $$
declare v_rows integer;
begin
  select count(*) into v_rows from public.sms_number_suppressions where lifted_at is null;
  if v_rows > 0 then
    raise warning 'ROLLING BACK WITH % SUPPRESSION(S) STANDING — those rows are about to be deleted', v_rows;
  end if;
end $$;

-- The gate first: while it still refers to the table, the table cannot go.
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

  select n.whose, n.whose_name, n.contact_id, n.can_text
    into v_who, v_name, v_contact, v_ok
    from public.sms_consent_numbers n
   where n.client_id = new.client_id and n.phone = v_phone
   limit 1;

  if v_who is null then
    raise exception 'That number is not on this client''s record, so nothing can be sent to it.'
      using errcode = 'check_violation',
            hint = 'Add the number, or the contact it belongs to, first.';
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

revoke all on function public.sms_outgoing_requires_consent() from public;
revoke execute on function public.sms_outgoing_requires_consent() from anon, authenticated;

-- Then the views, back to the definitions that do not join the suppressions.
create or replace view public.sms_consent_numbers
with (security_invoker = on) as
SELECT n.client_id,
    n.contact_id,
    n.phone,
    n.label,
    n.whose,
    n.whose_name,
    n.relationship,
    n.texts_here,
    e.state,
    e.at AS since,
    e.method,
    e.note,
    COALESCE(e.state, ''::text) = 'Granted'::text AS can_text
   FROM client_numbers n
     LEFT JOIN LATERAL ( SELECT x.state,
            x.at,
            x.method,
            x.note
           FROM sms_consent_events x
          WHERE x.client_id = n.client_id AND x.phone = n.phone
          ORDER BY x.at DESC, x.seq DESC
         LIMIT 1) e ON true;;

create or replace view public.client_sms_consent
with (security_invoker = on) as
SELECT c.id AS client_id,
    normalize_phone(c.phone) AS client_phone,
    e.state,
    e.phone AS consented_phone,
    e.method,
    e.at AS since,
    e.staff_id,
    e.state = 'Granted'::text AND e.phone = normalize_phone(c.phone) AND normalize_phone(c.phone) IS NOT NULL AS can_text
   FROM clients c
     LEFT JOIN LATERAL ( SELECT x.id,
            x.seq,
            x.client_id,
            x.state,
            x.phone,
            x.method,
            x.note,
            x.at,
            x.staff_id
           FROM sms_consent_events x
          WHERE x.client_id = c.id AND x.phone = normalize_phone(c.phone)
          ORDER BY x.at DESC, x.seq DESC
         LIMIT 1) e ON true;;

grant select on public.sms_consent_numbers to authenticated, service_role;
grant select on public.client_sms_consent  to authenticated, service_role;

drop table if exists public.sms_number_suppressions;

do $$
begin
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
              where n.nspname = 'public' and c.relname = 'sms_number_suppressions') then
    raise exception 'the suppression table is still here';
  end if;
  if pg_get_functiondef((select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'sms_outgoing_requires_consent'))
     like '%sms_number_suppressions%' then
    raise exception 'the gate still looks for a table that is gone';
  end if;
  raise notice 'ROLLBACK OF 0449 COMPLETE — consent is the only gate again, and nothing knows the seven are shut';
end $$;

commit;
