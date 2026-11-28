-- Zion Vocational Rehab CRM — Medicaid is one rule, read from the payer
--
-- The owner's ruling of 28 November 2026, settling what 0410 left open.
--
-- Tolerates the old code: it refuses exactly what was already refused.
-- `medicaid_payers` defaults to off, and with it off a Medicaid payer and an
-- HCBS Medicaid funding source are both refused - the second with the same
-- SQLSTATE the dropped check constraints raised, so every script and screen
-- that catches that refusal catches this one unchanged. Nothing deployed
-- sends either, and the only new thing the code must have is a column it
-- reads.
--
-- ── what was decided ────────────────────────────────────────
--
-- 0410 left a gap and said so: the owner's four payer types include Medicaid,
-- while 0226 refuses an HCBS Medicaid *funding source*, reading
-- `funding_source` and not the payer. So a Medicaid payer could have been
-- written and an authorization under it would not have been refused.
--
-- The ruling: **the payer is the truth, not `funding_source`.** There is one
-- rule - no Medicaid work in this CRM - it is written once, and it is read
-- from the payer. Until Medicaid is deliberately switched on, a payer of type
-- Medicaid is refused exactly as 0226 refused the funding source. When it is
-- switched on, that refusal retires and the payer-type rule is the only gate.
--
-- ── why it is a switch and not a deploy ─────────────────────
--
-- 0226 is not a tidiness rule. Zion Healing Academy LLC is a Medicaid / DSPD
-- waiver provider and therefore a HIPAA covered entity; it is a hybrid
-- entity, the waiver work is the covered component, and that component's
-- records live in CareSmartz360 under a business associate agreement. This
-- CRM is the USOR side, outside the component - which holds only while no
-- waiver client's record is kept here.
--
-- So the day that changes is a decision about what this database is, and it
-- is the owner's to take deliberately, on a screen, with the sentence in
-- front of him. Not a migration somebody runs.
--
-- ── and why the refusal moves off the check constraints ─────
--
-- A check constraint cannot read a setting, so three constraints that refuse
-- a word could never retire on a switch. They are replaced by one trigger
-- function, which every one of the four tables calls with the column and the
-- word it is to look for - so the rule exists once and switching the setting
-- retires all four together, which is what "written once" has to mean to be
-- worth saying.
--
-- The vocabulary stays closed. The constraints are not simply dropped:
-- 'HCBS Medicaid' is added back to the list of words each column may hold,
-- and the trigger is what refuses it. A column that would accept any string
-- at all would be a looser rule than the one being replaced.

begin;

-- ── the switch ───────────────────────────────────────────────

alter table public.org_settings
  add column if not exists medicaid_payers boolean not null default false;

comment on column public.org_settings.medicaid_payers is
  'Whether this CRM may hold a client paid for by Medicaid. Off by default, '
  'and off is what keeps the practice a hybrid entity with this database '
  'outside the covered component (0226). Turning it on is the owner''s '
  'decision, taken on Admin → System.';

-- Closing one column on this table means granting the rest by name: SELECT
-- here is column-level, so a column added later is readable by nobody until
-- somebody says otherwise.
grant select (medicaid_payers), update (medicaid_payers) on public.org_settings to authenticated;

-- ── the one rule ─────────────────────────────────────────────

create or replace function public.medicaid_payers_allowed()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  -- A row that cannot be read answers false, which is the same way round as
  -- every other setting here: the safe answer is the one that keeps Medicaid
  -- out, and a read that fails is not the same as an answer of yes.
  select coalesce((select s.medicaid_payers from public.org_settings s where s.id), false);
$$;

comment on function public.medicaid_payers_allowed is
  'Whether Medicaid work may be recorded in this CRM. The only gate; the '
  'payer-type rule and the funding-source rule both read it.';

/*
 * Granted to nobody with a session.
 *
 * It is a definer, because the triggers that read it must see the row
 * whatever the person asking may see. A definer granted to `authenticated`
 * has to check who is calling, and this one cannot: the check it would make
 * is `is_active_staff()`, and inside a trigger there is no session to pass
 * it, so the gate would answer no to everybody and refuse every write.
 *
 * Nothing with a session needs to call it. The triggers are definers
 * themselves and call with the owner's rights; the screen reads the column.
 * `verify_portal_rls` asked this of the catalogue the moment the function
 * existed and was right to.
 */
revoke all on function public.medicaid_payers_allowed() from public, anon, authenticated;
grant execute on function public.medicaid_payers_allowed() to service_role;

create or replace function public.medicaid_stays_out()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if (to_jsonb(new) ->> tg_argv[0]) = tg_argv[1]
     and not public.medicaid_payers_allowed() then
    raise exception '%', tg_argv[2] using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

comment on function public.medicaid_stays_out is
  'Refuses the one word that would put Medicaid work in this CRM, in '
  'whichever column a table holds it, while the switch is off. Raises a '
  'check violation, which is the SQLSTATE the constraints it replaced used, '
  'so nothing that already catches that refusal had to change.';

revoke all on function public.medicaid_stays_out() from public, anon, authenticated;

-- ── read from the payer ──────────────────────────────────────

drop trigger if exists medicaid_stays_out on public.payers;
create trigger medicaid_stays_out
  before insert or update of payer_type on public.payers
  for each row execute function public.medicaid_stays_out(
    'payer_type', 'Medicaid',
    'Medicaid payers are off — turn them on in Admin → System before recording one');

-- ── and from the word 0226 refused, by the same gate ─────────

alter table public.clients drop constraint if exists clients_funding_source_check;
alter table public.clients add constraint clients_funding_source_check
  check (funding_source in ('Utah VR', 'Private Pay', 'Other', 'HCBS Medicaid'));

alter table public.authorizations drop constraint if exists authorizations_funding_source_check;
alter table public.authorizations add constraint authorizations_funding_source_check
  check (funding_source in ('Utah VR', 'Private Pay', 'Other', 'HCBS Medicaid'));

alter table public.rate_schedule drop constraint if exists rate_schedule_funding_source_check;
alter table public.rate_schedule add constraint rate_schedule_funding_source_check
  check (funding_source in ('Utah VR', 'Private Pay', 'Other', 'HCBS Medicaid'));

drop trigger if exists medicaid_stays_out on public.clients;
create trigger medicaid_stays_out
  before insert or update of funding_source on public.clients
  for each row execute function public.medicaid_stays_out(
    'funding_source', 'HCBS Medicaid',
    'Medicaid is off — turn Medicaid payers on in Admin → System before funding work that way');

drop trigger if exists medicaid_stays_out on public.authorizations;
create trigger medicaid_stays_out
  before insert or update of funding_source on public.authorizations
  for each row execute function public.medicaid_stays_out(
    'funding_source', 'HCBS Medicaid',
    'Medicaid is off — turn Medicaid payers on in Admin → System before funding work that way');

drop trigger if exists medicaid_stays_out on public.rate_schedule;
create trigger medicaid_stays_out
  before insert or update of funding_source on public.rate_schedule
  for each row execute function public.medicaid_stays_out(
    'funding_source', 'HCBS Medicaid',
    'Medicaid is off — turn Medicaid payers on in Admin → System before funding work that way');

commit;
