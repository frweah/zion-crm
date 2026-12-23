-- Dry run for 0468 — a gate answers false, never null
--
-- Generated from supabase/migrations/0468_a_gate_answers_false_never_null.sql
-- and supabase/rollback_0468_a_gate_answers_false_never_null.sql, by taking the
-- text of each between its begin and its commit unchanged.
--
-- The point of this one is the last block. The ruling asked that the fault be
-- put back and watched to wave the caller through again, and the rollback is
-- exactly that restoration — so running it here proves the fix is what closed
-- the hole and not something else in the transaction. Nothing escapes: the
-- whole thing rolls back, so the bare gates the rollback restores never reach
-- the live database.

begin;

do $dry$
declare v_fired boolean := false;
begin
  if public.warrant_hands() is not null then
    raise exception 'before: warrant_hands() is already not null - 0468 may be applied';
  end if;
  if not public.warrant_hands() then v_fired := true; end if;
  if v_fired then
    raise exception 'before: the warrant guard already fires, so this proves nothing';
  end if;
  raise notice 'before  all three gates answer null, and the guard does not fire';
end $dry$;

-- ---- 0468, verbatim ----
create or replace function public.warrant_hands()
returns boolean
language sql
stable
set search_path to 'public'
as $fn$
  -- coalesce, because a gate must answer false and never null. See the header.
  select coalesce(public.current_staff_role() = 'Admin', false);
$fn$;

create or replace function public.billing_hands()
returns boolean
language sql
stable
set search_path to 'public'
as $fn$
  -- coalesce, because a gate must answer false and never null. See the header.
  select coalesce(
           (public.current_staff_role() in ('Admin', 'Billing')
            or public.staff_has_area('billing', 'edit'))
           and not public.current_staff_is_system(),
         false);
$fn$;

create or replace function public.keeps_client_records()
returns boolean
language sql
stable
set search_path to 'public'
as $fn$
  -- coalesce, because a gate must answer false and never null. See the header.
  select coalesce(public.current_staff_role() in ('Admin', 'Job Search', 'Reports'), false);
$fn$;

-- Replaced, not created. `create or replace` keeps a function's privileges, so
-- the grants on all four are untouched and asserted below rather than restated.
CREATE OR REPLACE FUNCTION public.add_authorization(p_client uuid, p_number text, p_service_type text, p_rate_type text, p_rate numeric, p_total_hours numeric DEFAULT NULL::numeric, p_start date DEFAULT NULL::date, p_end date DEFAULT NULL::date, p_requires_forms text DEFAULT ''::text, p_funding_source text DEFAULT 'Utah VR'::text, p_note text DEFAULT NULL::text, p_received_on date DEFAULT NULL::date, p_paid_on date DEFAULT NULL::date, p_paid_amount numeric DEFAULT NULL::numeric, p_warrant text DEFAULT ''::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid;
begin
  -- coalesce, because a null gate does not refuse: `not null` is null, which
  -- is not true. `current_staff_role()` is null for a caller with no active
  -- row in `staff`, so without this the whole disjunction is null and the
  -- raise below is skipped. Said here as well as inside the gates, because
  -- this guard does not go through one.
  if not coalesce(public.current_staff_role() in ('Admin', 'Billing')
          or public.staff_has_area('billing', 'edit')
          -- The intake, which runs as the service role with nobody signed in
          -- (0182). What it creates is unconfirmed; a person still confirms it.
          or coalesce(public.filing_caller_role(), '') = 'service_role', false) then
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

do $$
declare
  v_fired boolean;
  v_open  text;
begin
  -- The gates themselves. Not null, and false, for a caller with no seat:
  -- auth.uid() is null here, which is exactly what current_staff_role() sees.
  if public.warrant_hands() is not false then
    raise exception 'warrant_hands() answers % rather than false', coalesce(public.warrant_hands()::text, 'null');
  end if;
  if public.billing_hands() is not false then
    raise exception 'billing_hands() answers % rather than false', coalesce(public.billing_hands()::text, 'null');
  end if;
  if public.keeps_client_records() is not false then
    raise exception 'keeps_client_records() answers % rather than false', coalesce(public.keeps_client_records()::text, 'null');
  end if;
  raise notice 'ok  all three gates answer false, not null, for a caller with no seat';

  -- The real shape, which is the half that matters: the guard as the seventeen
  -- write it must now fire.
  v_fired := false;
  if not public.warrant_hands() then v_fired := true; end if;
  if not v_fired then raise exception 'the warrant guard still does not fire'; end if;

  v_fired := false;
  if not public.billing_hands() then v_fired := true; end if;
  if not v_fired then raise exception 'the billing guard still does not fire'; end if;

  v_fired := false;
  if not public.keeps_client_records() then v_fired := true; end if;
  if not v_fired then raise exception 'the client-records guard still does not fire'; end if;

  v_fired := false;
  if not coalesce(public.current_staff_role() in ('Admin', 'Billing')
          or public.staff_has_area('billing', 'edit')
          or coalesce(public.filing_caller_role(), '') = 'service_role', false) then v_fired := true; end if;
  if not v_fired then raise exception 'add_authorization''s own guard still does not fire'; end if;
  raise notice 'ok  every guard written as the callers write it now fires';

  -- And add_authorization itself refuses, which is the end of the chain the
  -- gates are only the middle of.
  begin
    perform public.add_authorization(
      '00000000-0000-0000-0000-000000000000'::uuid, 'ZZ-0468', 'Job Coaching', 'Hourly', 1);
    raise exception 'add_authorization accepted a caller with no seat';
  exception
    when insufficient_privilege then null;
  end;
  raise notice 'ok  add_authorization refuses a caller with no seat';

  -- The grants are unchanged. create or replace keeps them; this proves it
  -- rather than trusting it, and would catch a future drop-and-create.
  select string_agg(what, ', ') into v_open from (
    select format('%s is no longer executable by authenticated', f.fn) as what
      from (values ('public.warrant_hands()'), ('public.billing_hands()'),
                   ('public.keeps_client_records()')) f(fn)
     where not has_function_privilege('authenticated', f.fn, 'EXECUTE')
    union all
    select format('%s became executable by anon', f.fn)
      from (values ('public.warrant_hands()'), ('public.billing_hands()'),
                   ('public.keeps_client_records()')) f(fn)
     where has_function_privilege('anon', f.fn, 'EXECUTE')
  ) changed;
  if v_open is not null then
    raise exception 'the grants moved: %', v_open;
  end if;
  raise notice 'ok  the grants are where they were - authenticated yes, anon no';

  raise notice '--- A GATE ANSWERS FALSE, NEVER NULL ---';
end $$;

select public.claim_migration('0468_a_gate_answers_false_never_null.sql', '76a650e29dd4ebb48c4d86dd16bd032f06ccee9559c770248a90fe7a089d4a70');
-- ---- end of 0468 ----

-- ---- the rollback, verbatim: the fault put back ----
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
-- ---- end of the rollback ----

do $dry$
declare v_fired boolean := false;
begin
  -- The fault is back. If the guard still fired here, the fix was not what
  -- closed the hole and the whole exercise would have proved nothing.
  if not public.warrant_hands() then v_fired := true; end if;
  if v_fired then
    raise exception 'after the rollback the guard still fires - the coalesce was not what closed it';
  end if;
  raise notice 'after   the fault is back: warrant_hands() is % and the guard does not fire',
    coalesce(public.warrant_hands()::text, 'null');
  raise notice 'ok  the coalesce is what closed it, and nothing else in the transaction';
  raise notice '--- 0468 DRY RUN ---';
end $dry$;

rollback;
