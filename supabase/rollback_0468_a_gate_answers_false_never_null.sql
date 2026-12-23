-- Rollback for 0468 — a gate answers false, never null
--
-- Puts the three gates back to the bare comparison and add_authorization back
-- to its bare guard, then takes 0468 out of the ledger. Authored before the
-- migration was applied, and exercised by the dry run.
--
-- This restores a live hole. It exists because the rule says a migration has a
-- rollback, and because the dry run uses it to prove the fix is what closed
-- the hole rather than something else in the transaction.
--
-- Every restoration here is a definition coming back, which 0464's event
-- trigger refuses by default. zion.definition_return is its escape, and it
-- takes one object identity at a time, so it is set before each one.

begin;

-- 0464 refuses a body a function has already moved on from. A rollback is the
-- one case where that is meant, so it says so, by name, and the return is
-- recorded in definition_history as deliberate rather than slipped past.
set local zion.definition_return = 'public.warrant_hands()';
create or replace function public.warrant_hands()
returns boolean
language sql
stable
set search_path to 'public'
as $fn$
  select public.current_staff_role() = 'Admin';
$fn$;

-- 0464 refuses a body a function has already moved on from. A rollback is the
-- one case where that is meant, so it says so, by name, and the return is
-- recorded in definition_history as deliberate rather than slipped past.
set local zion.definition_return = 'public.billing_hands()';
create or replace function public.billing_hands()
returns boolean
language sql
stable
set search_path to 'public'
as $fn$
  select (public.current_staff_role() in ('Admin', 'Billing')
          or public.staff_has_area('billing', 'edit'))
     and not public.current_staff_is_system();
$fn$;

-- 0464 refuses a body a function has already moved on from. A rollback is the
-- one case where that is meant, so it says so, by name, and the return is
-- recorded in definition_history as deliberate rather than slipped past.
set local zion.definition_return = 'public.keeps_client_records()';
create or replace function public.keeps_client_records()
returns boolean
language sql
stable
set search_path to 'public'
as $fn$
  select public.current_staff_role() in ('Admin', 'Job Search', 'Reports');
$fn$;

-- 0464 refuses a body a function has already moved on from. A rollback is the
-- one case where that is meant, so it says so, by name, and the return is
-- recorded in definition_history as deliberate rather than slipped past.
set local zion.definition_return = 'public.add_authorization(pg_catalog.uuid,pg_catalog.text,pg_catalog.text,pg_catalog.text,numeric,numeric,pg_catalog.date,pg_catalog.date,pg_catalog.text,pg_catalog.text,pg_catalog.text,pg_catalog.date,pg_catalog.date,numeric,pg_catalog.text)';
CREATE OR REPLACE FUNCTION public.add_authorization(p_client uuid, p_number text, p_service_type text, p_rate_type text, p_rate numeric, p_total_hours numeric DEFAULT NULL::numeric, p_start date DEFAULT NULL::date, p_end date DEFAULT NULL::date, p_requires_forms text DEFAULT ''::text, p_funding_source text DEFAULT 'Utah VR'::text, p_note text DEFAULT NULL::text, p_received_on date DEFAULT NULL::date, p_paid_on date DEFAULT NULL::date, p_paid_amount numeric DEFAULT NULL::numeric, p_warrant text DEFAULT ''::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid;
begin
  if not (public.current_staff_role() in ('Admin', 'Billing')
          or public.staff_has_area('billing', 'edit')
          -- The intake, which runs as the service role with nobody signed in
          -- (0182). What it creates is unconfirmed; a person still confirms it.
          or coalesce(public.filing_caller_role(), '') = 'service_role') then
    raise exception 'Only Admin and Billing add authorizations.'
      using errcode = 'insufficient_privilege';
  end if;
  -- Said here as well as in `record_payment`, which this calls with the
  -- warrant: a form that offered the field would otherwise write the client
  -- and the authorization before refusing the warrant at the end.
  if coalesce(btrim(p_warrant), '') <> '' and not public.warrant_hands() then
    raise exception 'A warrant number goes on in Admin -> Warrants, not here.'
      using errcode = 'insufficient_privilege';
  end if;
  if p_client is null then
    raise exception 'Choose a client.' using errcode = 'check_violation';
  end if;

  -- Said before anything is written, because "it is already paid" and "it has
  -- no payment date" together is somebody half way through the form.
  if p_paid_on is not null and p_paid_on > public.practice_today() then
    raise exception 'A payment cannot have been received in the future.'
      using errcode = 'check_violation';
  end if;

  -- `p_requires_forms` is still in the signature and is now ignored. The
  -- column it wrote went with this migration: which forms a service asks for is
  -- `form_templates.services`, Admin's to edit. The parameter stays because
  -- taking a defaulted parameter out does not change this function, it
  -- creates a second one beside it with default grants (0361).
  insert into public.authorizations
    (client_id, number, service_type, funding_source, rate_type, rate, total_hours,
     start_date, end_date, note, received_on)
  values
    (p_client, coalesce(p_number, ''), p_service_type,
     coalesce(nullif(p_funding_source, ''), 'Utah VR'),
     p_rate_type, p_rate,
     case when p_rate_type = 'Hourly' then p_total_hours end,
     p_start, p_end, btrim(coalesce(p_note, '')),
     p_received_on)
  returning id into v_id;

  -- ── already paid ──────────────────────────────────────────
  if p_paid_on is not null then
    -- Due first: `record_payment` records against something that is Submitted
    -- or Due, which is the rule for a payment arriving at any other time and
    -- there is no reason for this to be the exception.
    update public.authorizations set status = 'Due' where id = v_id;

    perform public.record_payment(v_id, p_paid_on, p_paid_amount, p_warrant, null);
  end if;

  return v_id;
end;
$function$;

reset zion.definition_return;

alter table public.migrations_applied disable trigger migrations_applied_is_forward_only;
delete from public.migrations_applied where name = '0468_a_gate_answers_false_never_null.sql';
alter table public.migrations_applied enable trigger migrations_applied_is_forward_only;

do $$
begin
  if public.warrant_hands() is not null then
    raise exception 'the rollback did not restore the bare warrant gate';
  end if;
  if public.billing_hands() is not null then
    raise exception 'the rollback did not restore the bare billing gate';
  end if;
  if public.keeps_client_records() is not null then
    raise exception 'the rollback did not restore the bare client-records gate';
  end if;
  if exists (select 1 from public.migrations_applied
              where name = '0468_a_gate_answers_false_never_null.sql') then
    raise exception 'the rollback left 0468 in the ledger';
  end if;
  raise notice 'ok  all three gates answer null again, and the ledger row is gone';
  raise notice '--- 0468 ROLLED BACK ---';
end $$;

commit;
