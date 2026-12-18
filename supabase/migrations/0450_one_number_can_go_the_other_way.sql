-- 0450  One number can go the other way
--
-- Item 1d. The practice has one carrier switch - `org_settings.sms_provider`,
-- read by `sms_provider()` - and it moves every number at once. That is the
-- right shape for a cutover and the wrong shape for proving one: 1e needs a
-- single number carried by Twilio while every client on the books keeps going
-- out through GoHighLevel, and the only way to do that today is to move the
-- whole practice for the length of the test. That was tried twice on 18
-- December. The first attempt went out through GoHighLevel because the switch
-- had not been thrown yet, and the second held the practice on Twilio for
-- nineteen minutes and proved nothing, because nobody sent anything.
--
-- So: an override, keyed by number. One row, one note saying why, and the
-- practice carries on as it was for every number not named.
--
-- WHAT THIS DOES NOT DO. It does not decide whether a message may go. Consent,
-- suppression, the quiet hours and the client's status are asked before any of
-- this is reached, in `sms_outgoing_requires_consent()`, and an override is
-- not permission to text anybody - it only answers *which company carries a
-- message that was already allowed*. Keeping those two apart is the reason a
-- second provider did not become a second set of rules, and this is the first
-- thing since that could have blurred it.
--
-- Tolerates the old code: nothing deployed calls `sms_provider_for`, so until
-- the code that passes it a number is live this migration is inert - the table
-- is empty, `sms_provider()` is untouched and answers exactly what it did, and
-- every send keeps reading the practice-wide switch. The check constraints can
-- refuse a write, but only a write to a table nothing writes to yet.

begin;

-- ── the override ─────────────────────────────────────────────
--
-- Keyed by the normalized number rather than by a client, deliberately. The
-- thing being routed is a number: a client with two numbers may want one of
-- them on the new carrier, a number may not be on a client's record at all
-- when it is being tested, and the practice's own test number belongs to
-- nobody. `normalize_phone` is immutable, so the key can be held to its own
-- normal form by a constraint rather than by whoever inserts the row.
create table if not exists public.sms_number_carrier (
  phone      text        primary key,
  provider   text        not null,
  note       text        not null,
  since      timestamptz not null default now(),
  staff_id   uuid        references public.staff(id),

  -- The two carriers the application knows. Spelled as `lib/carrier-switch.ts`
  -- spells them, because a row saying "Twilio" that the code reads as unknown
  -- would refuse the send rather than route it.
  constraint sms_number_carrier_is_a_carrier check (provider in ('ghl', 'twilio')),

  -- The key is the number as every other lookup will write it. Without this a
  -- row typed as 801-657-6671 would simply never match, and an override that
  -- silently does nothing is worse than no override: the test would read as a
  -- carrier failure.
  constraint sms_number_carrier_is_normalized check (phone = public.normalize_phone(phone)),

  -- Why this number is not going the usual way. A routing exception nobody
  -- wrote a reason for is one nobody can safely remove later.
  constraint sms_number_carrier_says_why check (length(btrim(note)) >= 10)
);

comment on table public.sms_number_carrier is
  'Numbers carried by a provider other than the practice-wide switch. Routing only - it says which company carries a message, never whether one may be sent.';
comment on column public.sms_number_carrier.provider is
  'ghl or twilio, spelled as the application spells them.';
comment on column public.sms_number_carrier.note is
  'Why this number is routed by hand. Written to be read by whoever is deciding whether to take the row out.';
comment on column public.sms_number_carrier.since is
  'When the override was put on. A row that has been here for months is a row somebody forgot.';

alter table public.sms_number_carrier enable row level security;

-- Admin's, to read as well as to write.
--
-- This is the opposite choice from `sms_number_suppressions`, and for the
-- opposite reason. A suppression has to answer the same for everybody, because
-- a view joins it as whoever is reading and a hidden suppression would read as
-- an open number. Nothing joins this table: the only thing that reads it is
-- the function below, which asks as its owner. So the routing answer does not
-- depend on who is asking, and the table itself need not be a new place where
-- every seat can read client phone numbers.
drop policy if exists sms_number_carrier_read on public.sms_number_carrier;
create policy sms_number_carrier_read on public.sms_number_carrier
  for select using ((select public.current_staff_role()) = 'Admin');

drop policy if exists sms_number_carrier_write on public.sms_number_carrier;
create policy sms_number_carrier_write on public.sms_number_carrier
  for insert with check ((select public.current_staff_role()) = 'Admin');

drop policy if exists sms_number_carrier_change on public.sms_number_carrier;
create policy sms_number_carrier_change on public.sms_number_carrier
  for update using ((select public.current_staff_role()) = 'Admin')
         with check ((select public.current_staff_role()) = 'Admin');

-- An override is meant to be taken off, so unlike a consent event this one is
-- deletable. What it records is a routing decision, not evidence of anything a
-- person said, and a row kept forever would be a number quietly pinned to a
-- carrier long after the reason went away.
drop policy if exists sms_number_carrier_remove on public.sms_number_carrier;
create policy sms_number_carrier_remove on public.sms_number_carrier
  for delete using ((select public.current_staff_role()) = 'Admin');

-- The house pattern: an automated seat reads and never writes.
drop policy if exists system_read_only_insert on public.sms_number_carrier;
create policy system_read_only_insert on public.sms_number_carrier
  for insert with check (not (select public.current_staff_is_system()));

drop policy if exists system_read_only_update on public.sms_number_carrier;
create policy system_read_only_update on public.sms_number_carrier
  for update using (not (select public.current_staff_is_system()))
         with check (not (select public.current_staff_is_system()));

drop policy if exists system_read_only_delete on public.sms_number_carrier;
create policy system_read_only_delete on public.sms_number_carrier
  for delete using (not (select public.current_staff_is_system()));

-- Grants, said out loud. 0444 added a column with no grant and closed it to
-- every signed-in seat however its policies read, and the verify script for
-- that migration was green while it was true.
revoke all on public.sms_number_carrier from public;
grant select, insert, update, delete on public.sms_number_carrier to authenticated;
grant select, insert, update, delete on public.sms_number_carrier to service_role;

-- ── which carrier carries this number ────────────────────────
--
-- A new name rather than a defaulted argument on `sms_provider()`. A default
-- would have made a second function with a second signature, and the practice
-- has been caught by that before: the new signature arrives with execute
-- granted to everybody, which is not what anybody reviewing the old one
-- agreed to. Two names, two grants, both visible.
--
-- SECURITY DEFINER, which is the whole reason the table above can be Admin's.
-- Routing must not depend on who is asking: a seat that could not read an
-- override would be told the practice-wide switch, and a client's text would
-- leave by the wrong company while the screen said it had gone. That is the
-- same fault `sms_consent_numbers` has to avoid, solved the other way round.
--
-- It answers the switch for every number with no row, so the practice's
-- behaviour is unchanged by an empty table. A number that cannot be
-- normalized has no row by construction, and falls through to the switch as
-- well - the send path refuses an unreadable number long before this.
create or replace function public.sms_provider_for(p_phone text)
returns text
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select coalesce(
    (select o.provider
       from public.sms_number_carrier o
      where o.phone = public.normalize_phone(p_phone)),
    (select s.sms_provider from public.org_settings s where s.id = true)
  );
$$;

comment on function public.sms_provider_for(text) is
  'Which carrier carries this number: its override if it has one, otherwise the practice-wide switch. Routing only.';

revoke all on function public.sms_provider_for(text) from public;
grant execute on function public.sms_provider_for(text) to authenticated, service_role;

commit;
