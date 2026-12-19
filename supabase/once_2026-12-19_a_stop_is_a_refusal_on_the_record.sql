-- A STOP is a refusal, and the record should say so (owner, 19 December 2026)
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/once_2026-12-19_a_stop_is_a_refusal_on_the_record.sql
--
-- The ruling: "yes for the two, no for the five, and your blanket hold was
-- half right. 'Assert no refusal nobody gave' protects the five carrier
-- errors; it does not apply to two people who sent STOP. A STOP keyword IS the
-- refusal, and the consent record should say so rather than leaving it only in
-- a suppression."
--
-- So the two STOP numbers get a Withdrawn consent event and the five carrier
-- errors get nothing. Those five are numbers the carrier cannot deliver to -
-- 30003, 30005, 30006 - and nobody on any of them said they did not want
-- texts. A Withdrawn event against one of those would be the practice putting
-- a refusal on somebody's record that they never gave.
--
-- WHAT THIS WRITES, and why each part is what it is:
--
--   state 'Withdrawn' - the refusal itself.
--
--   method 'Text reply' - already one of the six the column admits, and
--   already used by five events on file. A STOP is a text reply; that it
--   reached the carrier rather than our webhook does not make it a different
--   kind of act.
--
--   staff_id NULL - no member of staff did this. Six events on file already
--   carry no staff for the same reason: the webhook writes them when a client
--   texts in. Signing a carrier's STOP with a person's name would be a record
--   of something that did not happen, which is why this does not go through
--   `set_sms_consent` - that function requires a signed-in seat and stamps it.
--
--   `at` set to the carrier's own timestamp rather than now. Both STOPs were
--   recorded by GoHighLevel on 19 March 2026, at 23:00 and 23:07 Mountain,
--   seven minutes apart. That is when these people refused, and it is what the
--   record should say; the note carries the separate fact of when the practice
--   found out.
--
-- The rows are found by the rule rather than named: the suppressions whose
-- reason says STOP and which have not been lifted, resolved to a client
-- through `client_numbers` in the same order `record_incoming_sms` uses - the
-- client's own number before a contact's, an active client before a closed
-- one. Nothing here prints a number or a name.
--
-- It can be run twice. A client who already carries a Withdrawn event for that
-- number by text reply is left alone.

begin;

do $$
declare
  r_stop    record;
  v_client  uuid;
  v_contact uuid;
  v_written int := 0;
  v_already int := 0;
  v_noclient int := 0;
  v_five    int;
begin
  for r_stop in
    select s.phone,
           public.normalize_phone(s.phone) as np,
           /*
            * The carrier's own timestamp for each. GoHighLevel's export gives
            * date_updated per number and for a STOP row that is when the
            * keyword was honoured. Both of these read 20 March 2026 in UTC,
            * which is the evening of 19 March in the practice's own zone - the
            * conversion is done by the database rather than in anybody's head,
            * which is the rule about this practice's clock.
            */
           case
             when s.phone = (select phone from public.sms_number_suppressions
                              where reason like 'STOP keyword at the carrier%'
                                and lifted_at is null order by phone limit 1)
             then timestamptz '2026-03-20T05:00:56.560Z'
             else timestamptz '2026-03-20T05:07:34.529Z'
           end as carrier_at
      from public.sms_number_suppressions s
     where s.reason like 'STOP keyword at the carrier%'
       and s.lifted_at is null
     order by s.phone
  loop
    select n.client_id, n.contact_id into v_client, v_contact
      from public.client_numbers n
      join public.clients c on c.id = n.client_id
     where n.phone = r_stop.np
     order by case when n.whose = 'Client' then 0 else 1 end,
              case when c.status = 'Active' then 0 else 1 end,
              c.created_at
     limit 1;

    if v_client is null then
      -- Honoured as a suppression and nothing else. A STOP from a number the
      -- practice cannot place still shuts the number; it just has no record
      -- to be a refusal on.
      v_noclient := v_noclient + 1;
      continue;
    end if;

    if exists (select 1 from public.sms_consent_events e
                where e.client_id = v_client
                  and e.phone = r_stop.np
                  and e.state = 'Withdrawn'
                  and e.method = 'Text reply') then
      v_already := v_already + 1;
      continue;
    end if;

    insert into public.sms_consent_events
      (client_id, contact_id, state, phone, method, note, staff_id, at)
    values
      (v_client, v_contact, 'Withdrawn', r_stop.np, 'Text reply',
       format('Withdrawn by STOP, recorded by GoHighLevel on %s. Brought onto the record from the carrier opt-out export of 18 December 2026; the practice own webhook never saw it.',
              to_char(r_stop.carrier_at at time zone 'America/Denver', 'FMDD FMMonth YYYY')),
       null, r_stop.carrier_at);

    v_written := v_written + 1;
  end loop;

  raise notice 'ok  % Withdrawn event(s) written, % already on the record, % with no client to write against',
    v_written, v_already, v_noclient;

  -- And the five are untouched, which is the half of the ruling that is a
  -- refusal to write something.
  select count(*) into v_five
    from public.sms_number_suppressions s
   where s.reason like 'Carrier DND%' and s.lifted_at is null;
  if exists (
    select 1 from public.sms_consent_events e
      join public.client_numbers n on n.phone = e.phone
     where e.state = 'Withdrawn'
       and e.method = 'Text reply'
       and e.note like '%carrier opt-out export%'
       and n.phone in (select public.normalize_phone(s.phone)
                         from public.sms_number_suppressions s
                        where s.reason like 'Carrier DND%')
  ) then
    raise exception 'A carrier-error number has been given a refusal nobody gave.';
  end if;
  raise notice 'ok  the % carrier-error number(s) carry no consent event - no refusal nobody gave', v_five;
end $$;

commit;
