-- 0449  A number the carrier shut stays shut
--
-- Seven numbers came across from GoHighLevel with SMS DND set on them. Six
-- carried no consent event at all, so the gate was already closed on them by
-- default, and one carried a Granted event and was open. Closing that one was
-- the first half of the job; this is the second, and it answers a question the
-- first half could not: what happens when somebody grants consent on one of
-- the seven tomorrow.
--
-- Under consent alone the answer is that the gate opens. `can_text` reads the
-- latest event on the number, so a Granted event written above a withdrawal
-- reopens it, and a Granted event written on a number that never had one
-- opens it for the first time. Neither of those is wrong as a reading of
-- consent. The problem is that consent is not the only fact about these
-- numbers: the carrier has them blocked, and a text sent to one does not
-- arrive whatever the person has since said.
--
-- So this is deliberately NOT another consent event.
--
-- A `Withdrawn` event would have been the smaller change, and it was the wrong
-- one twice over. It cannot do the job: a withdrawal is the latest event only
-- until the next one, so granting consent would step over it and the gate
-- would open, which is exactly what must not happen. And it says something
-- untrue: six of these people never withdrew anything, and writing a
-- withdrawal under their name asserts a refusal nobody witnessed. The
-- practice does not record a decision somebody did not make.
--
-- A suppression is a different kind of fact, so it gets a different place to
-- live. Consent is what the person said. A suppression is what the carrier
-- is doing. The two are recorded separately, both are true at once, and the
-- gate requires both: consent in force AND no suppression standing. That also
-- gives the honest shape for the sentence a staff member reads, which is not
-- "they have not agreed" - they may well have - but "that number is shut".
--
-- It is liftable, by Admin, and the lift has to be explained. A number closed
-- for ever with no route back is the same trap as a carrier-side opt-out list
-- that cannot be read or written, and the practice has just declined one of
-- those. The route back is a row update under the Admin policy, with a reason
-- recorded beside it; no new function is invented for it here.
--
-- The seven numbers themselves are not in this file and will not be. They are
-- client data, and nothing in the repository identifies which numbers they
-- are. The mechanism is tracked; the seven rows go in from the cutover
-- working folder, where the carrier's own export of them lives.
--
-- Tolerates the old code: the only thing this adds to the write path is one
-- more reason an insert into `sms_messages` can be refused, delivered the way
-- every other refusal here is - a sentence in `error.message`, which every
-- screen that sends a text already passes through unchanged. No screen has to
-- send a new field, and no screen has to be changed for the refusal to read
-- properly. The table also starts empty, so until the seven rows are put in
-- nothing is refused that was not already refused.

begin;

-- ---------------------------------------------------------------------------
-- The suppression itself
-- ---------------------------------------------------------------------------

create table if not exists public.sms_number_suppressions (
  phone           text        primary key,
  reason          text        not null,
  source          text        not null,
  since           timestamptz not null default now(),
  staff_id        uuid        references public.staff(id),
  lifted_at       timestamptz,
  lifted_by       uuid        references public.staff(id),
  lifted_reason   text,

  -- A number is shut or it is open, and the open case has to say why it was
  -- opened. `lifted_by` is deliberately not required: an event written
  -- directly against the database has no seat behind it, the same way three
  -- of the consent events already on file have none, and refusing those would
  -- mean the honest route is the one the database will not take.
  constraint sms_suppression_lift_is_explained check (
    (lifted_at is null and lifted_by is null and lifted_reason is null)
    or (lifted_at is not null and length(btrim(coalesce(lifted_reason, ''))) >= 10)
  ),

  -- The reason it was shut is not optional either. A row with no evidence on
  -- it is a row nobody can argue with later.
  constraint sms_suppression_says_why check (length(btrim(reason)) >= 10),
  constraint sms_suppression_says_where check (length(btrim(source)) >= 3)
);

comment on table public.sms_number_suppressions is
  'Numbers a carrier is blocking. Separate from consent on purpose: consent is what the person said, this is what the carrier is doing, and a text needs both to be clear.';
comment on column public.sms_number_suppressions.reason is
  'The evidence this was shut on. Written to be read by somebody deciding whether to lift it.';
comment on column public.sms_number_suppressions.source is
  'Where the block is - which carrier or list it came from.';
comment on column public.sms_number_suppressions.lifted_at is
  'Set when Admin opens the number again. A lifted row stays, so the history reads in order.';

alter table public.sms_number_suppressions enable row level security;

-- Every member of staff reads it, and that is not a courtesy - it is load
-- bearing. `sms_consent_numbers` is a security_invoker view, so it joins this
-- table as whoever is reading it. A policy that hid a suppression from some
-- seat would not hide a row from that seat; it would make `can_text` read
-- TRUE for them, and a screen would show a shut number as open. The one thing
-- this table must never do is answer differently depending on who is asking.
drop policy if exists sms_suppression_read on public.sms_number_suppressions;
create policy sms_suppression_read on public.sms_number_suppressions
  for select using ((select public.is_active_staff()));

-- Shutting a number and opening it again are both Admin's.
drop policy if exists sms_suppression_write on public.sms_number_suppressions;
create policy sms_suppression_write on public.sms_number_suppressions
  for insert with check ((select public.current_staff_role()) = 'Admin');

drop policy if exists sms_suppression_lift on public.sms_number_suppressions;
create policy sms_suppression_lift on public.sms_number_suppressions
  for update using ((select public.current_staff_role()) = 'Admin')
         with check ((select public.current_staff_role()) = 'Admin');

-- The house pattern: an automated seat reads and never writes.
drop policy if exists system_read_only_insert on public.sms_number_suppressions;
create policy system_read_only_insert on public.sms_number_suppressions
  for insert with check (not (select public.current_staff_is_system()));

drop policy if exists system_read_only_update on public.sms_number_suppressions;
create policy system_read_only_update on public.sms_number_suppressions
  for update using (not (select public.current_staff_is_system()))
         with check (not (select public.current_staff_is_system()));

drop policy if exists system_read_only_delete on public.sms_number_suppressions;
create policy system_read_only_delete on public.sms_number_suppressions
  for delete using (not (select public.current_staff_is_system()));

-- Grants, said out loud. A table that arrives with no grant is closed to every
-- signed-in seat however its policies read, and that has happened here before.
-- The grants, named rather than inherited (owner, 18 December 2026).
--
-- `revoke … from public` leaves a grant made to a named role untouched, and
-- Supabase's default privileges hand new objects in `public` to `anon` and
-- `authenticated`. 0451 proved that the hard way the same evening: it granted
-- SELECT on a new table and `authenticated` came out holding INSERT, UPDATE
-- and DELETE as well. So `anon` is named here, and DELETE is taken away from
-- `authenticated` rather than merely not granted - a suppression is lifted by
-- setting `lifted_at`, never by deleting the row, which is the whole point of
-- keeping the history.
revoke all on public.sms_number_suppressions from public;
revoke all on public.sms_number_suppressions from anon;
revoke delete on public.sms_number_suppressions from authenticated;
grant select, insert, update on public.sms_number_suppressions to authenticated;
grant select, insert, update, delete on public.sms_number_suppressions to service_role;

-- ---------------------------------------------------------------------------
-- The two views that answer "may this be texted"
-- ---------------------------------------------------------------------------

-- Both of them carried `can_text` meaning "the latest consent event says
-- Granted". Every caller already read it as "may this number be texted",
-- which is the question they were actually asking, so the definition moves to
-- match the callers rather than the callers moving to match the definition.
-- The consent state stays beside it under its own name, so a screen can still
-- say that somebody agreed and the number is shut anyway.

create or replace view public.sms_consent_numbers
with (security_invoker = on) as
  select
    n.client_id,
    n.contact_id,
    n.phone,
    n.label,
    n.whose,
    n.whose_name,
    n.relationship,
    n.texts_here,
    e.state,
    e.at   as since,
    e.method,
    e.note,
    coalesce(e.state, '') = 'Granted'
      and s.phone is null                    as can_text,
    -- The new columns go on the END, every one of them.
    --
    -- `create or replace view` will add columns to a view and will not move
    -- the ones already there: putting `suppressed` where `can_text` used to
    -- sit is read as renaming that column, and Postgres refuses with "cannot
    -- change name of view column can_text to suppressed". The alternative is
    -- dropping and recreating the view, which would take the gate function
    -- and every other dependent with it. So the order of the existing columns
    -- is not ours to tidy.
    (s.phone is not null)                    as suppressed,
    s.reason                                 as suppression_reason,
    s.source                                 as suppression_source,
    s.since                                  as suppressed_since
  from public.client_numbers n
  left join lateral (
    select x.state, x.at, x.method, x.note
      from public.sms_consent_events x
     where x.client_id = n.client_id and x.phone = n.phone
     order by x.at desc, x.seq desc
     limit 1
  ) e on true
  left join public.sms_number_suppressions s
    on s.phone = n.phone and s.lifted_at is null;

create or replace view public.client_sms_consent
with (security_invoker = on) as
  select
    c.id                        as client_id,
    public.normalize_phone(c.phone) as client_phone,
    e.state,
    e.phone                     as consented_phone,
    e.method,
    e.at                        as since,
    e.staff_id,
    e.state = 'Granted'
      and e.phone = public.normalize_phone(c.phone)
      and public.normalize_phone(c.phone) is not null
      and s.phone is null       as can_text,
    -- On the end here too, and for the same reason.
    (s.phone is not null)       as suppressed
  from public.clients c
  left join lateral (
    select x.id, x.seq, x.client_id, x.state, x.phone, x.method, x.note, x.at, x.staff_id
      from public.sms_consent_events x
     where x.client_id = c.id and x.phone = public.normalize_phone(c.phone)
     order by x.at desc, x.seq desc
     limit 1
  ) e on true
  left join public.sms_number_suppressions s
    on s.phone = public.normalize_phone(c.phone) and s.lifted_at is null;

-- A view replaced is a view whose grants are worth saying again - and whose
-- write grants are worth taking away by name. A view arrives writable in this
-- database; `security_invoker` above decides whose rights a read runs under,
-- and it says nothing about whether somebody may write through it.
grant select on public.sms_consent_numbers to authenticated, service_role;
grant select on public.client_sms_consent  to authenticated, service_role;
revoke insert, update, delete on public.sms_consent_numbers from anon, authenticated;
revoke insert, update, delete on public.client_sms_consent  from anon, authenticated;
revoke all on public.sms_consent_numbers from anon;
revoke all on public.client_sms_consent  from anon;

-- ---------------------------------------------------------------------------
-- The gate, which now has two reasons to refuse rather than one
-- ---------------------------------------------------------------------------

create or replace function public.sms_outgoing_requires_consent()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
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
$function$;

-- And the catalog is asked what happened, rather than this file re-read as
-- though it were the answer.
do $$
declare r record;
begin
  if has_table_privilege('anon', 'public.sms_number_suppressions', 'select') then
    raise exception 'anon can read the suppressions';
  end if;
  if has_table_privilege('authenticated', 'public.sms_number_suppressions', 'delete') then
    raise exception 'a seat can delete a suppression instead of lifting it';
  end if;
  if not has_table_privilege('authenticated', 'public.sms_number_suppressions', 'select') then
    raise exception 'no seat can read the suppressions, so no screen can say a number is shut';
  end if;
  for r in select unnest(array['sms_consent_numbers', 'client_sms_consent']) as v loop
    if has_table_privilege('authenticated', 'public.' || r.v, 'insert')
       or has_table_privilege('authenticated', 'public.' || r.v, 'update')
       or has_table_privilege('authenticated', 'public.' || r.v, 'delete') then
      raise exception 'a seat can write through the view %', r.v;
    end if;
    if not (select c.reloptions::text like '%security_invoker=on%'
              from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public' and c.relname = r.v) then
      raise exception 'the view % is not security_invoker, so it reads as its owner', r.v;
    end if;
  end loop;
  raise notice 'the catalog says: seats read, nobody writes through the views, both are security_invoker';
end $$;

commit;
