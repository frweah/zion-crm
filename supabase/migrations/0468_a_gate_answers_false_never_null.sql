-- Zion Vocational Rehab CRM — 0468: a gate answers false, never null
--
-- `not null` is null, which is not true, so `if not <gate>() then raise` does
-- not fire when the gate returns null. The caller is waved through and the
-- function carries on as though the gate had said yes.
--
-- `current_staff_role()` selects a bare `s.role` and is null for any caller
-- with no active row in `staff`. Three gates are built on it by comparison
-- rather than by `exists`, so all three are null for such a caller:
--
--     warrant_hands()        = current_staff_role() = 'Admin'
--     billing_hands()        = current_staff_role() in (...) or ... and not ...
--     keeps_client_records() = current_staff_role() in (...)
--
-- Proved against production before this was written, read-only:
--
--     current_staff_role() = NULL   warrant_hands() = NULL   billing_hands() = NULL
--     keeps_client_records() = NULL
--     guard "if not warrant_hands() then raise"        fired: f
--     guard "if not billing_hands()  then raise"       fired: f
--     guard "if not keeps_client_records() then raise" fired: f
--     guard "if not coalesce(billing_hands(), false)"  fired: t
--
-- Seventeen functions a seat can call are guarded through the first two, and
-- fourteen of those write — authorizations, payments, warrant lines, invoices.
-- Eleven more are guarded through `keeps_client_records`, and every one of
-- those writes: client phone numbers, contacts, the texting number, SMS
-- consent, and the weekly updates. A definer function runs as the owner, so
-- row-level security is no backstop inside one.
--
-- It was reachable. Two logins existed with no active staff row, and
-- `warrant_lines.decided_by` is nullable, so the insert survives. Warrants are
-- Admin's alone (owner, 14 November 2026); this defeated that ruling.
--
-- ## Why the gates and not current_staff_role()
--
-- Null there is true and useful — it genuinely means "no seat" — and 173
-- functions depend on it, some testing `is null` to detect exactly that.
-- Changing what it returns would change every one of them. The gates are where
-- null stops being information and starts being a hole.
--
-- ## Why four changes and not two
--
-- The ruling asked for `warrant_hands` and `billing_hands`, and asked that the
-- claim be proved before it was relied on: that all seventeen are guarded
-- through those two. They are. The class is not. Asking the catalogue for every
-- no-argument boolean function that decides from the caller's identity found
-- `keeps_client_records`, which nothing in the warrant or billing search would
-- ever have returned; and asking which functions compare
-- `current_staff_role()` directly rather than through a gate found
-- `add_authorization`, whose own first guard is such a comparison and is not
-- covered by fixing any gate.
--
-- Four others compare it directly and are safe, each for a reason worth
-- recording rather than rediscovering: `days_to_account_for` and
-- `to_file_is_mine` compare inside a `where` and an `exists`, where null is
-- simply not a match; `can_record_job_search` puts `is_active_staff()` first,
-- and `false and null` is false; `request_hours_correction` refuses a null
-- `current_staff_id()` three guards earlier, and that function filters on
-- `s.active`.
--
-- Tolerates the old code: nothing the application sends changes. Every one of
-- these refuses strictly more than it did, and only a caller with no active
-- staff row — who could never legitimately pass any of these guards — is
-- affected. No screen sends anything new. The screens it could break: none.

begin;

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

commit;
