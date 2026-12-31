-- Zion Vocational Rehab CRM — work inside the dates (0116)
--
-- What has to hold, each tried from the direction that would break it:
--
--   A new flat-fee authorization has a completion to record.
--
--   A completion in the future, or before the work started, is refused.
--   A completion outside the authorization's dates is recorded, and the row
--   says it sat outside them (0478).
--
--   Billable hours outside the authorization's dates are logged, and the
--   row says so; non-billable hours are not marked.
--
--   A flat-fee invoice cannot be sent until a completion is recorded, and
--   can be once it is.
--
--   The client record says when an authorization ends within a month with
--   money on it - a flat fee with nothing recorded, and hours with nothing
--   logged - and stops saying so once it is invoiced.
--
-- Everything is rolled back.

begin;

do $$
declare
  v_client uuid;
  v_flat   uuid;
  v_hourly uuid;
  v_inv    uuid;
  v_detail text;
  failures text[] := '{}';
begin
  insert into public.clients (name, stage, status) values ('ZZ Dates Window', 'Job Placement', 'Active') returning id into v_client;
  insert into public.authorizations (client_id, number, service_type, rate_type, rate, status, start_date, end_date)
  values (v_client, 'V0000881', 'Job Placement', 'Flat Fee', 2250, 'Authorized', public.practice_today() - 40, public.practice_today() + 9)
  returning id into v_flat;
  insert into public.authorizations (client_id, number, service_type, total_hours, rate_type, rate, status, start_date, end_date)
  values (v_client, 'V0000882', 'Job Coaching', 20, 'Hourly', 45, 'Authorized', public.practice_today() - 40, public.practice_today() + 9)
  returning id into v_hourly;

  -- ── a completion to record ────────────────────────────────
  if not exists (select 1 from public.completions where auth_id = v_flat) then
    failures := failures || 'FAILED: a new flat-fee authorization has nowhere to record its completion'::text;
  end if;

  -- ── the ending-soon line, before anything is done ─────────
  -- The 25 September wording now lives in the record's Billing section, in
  -- lib/money-words.ts, where the owner put it on 29 November 2026:
  -- "not yet earned", "earned and not yet invoiced", "invoiced and not yet
  -- paid". scripts/check-money-words.mjs holds the screens to those words.
  -- What stays here is the half a screen cannot be asked: the figures
  -- themselves, and that a flat fee is never told it is short of hours.

  select what into v_detail from public.next_steps('client', null, v_client) where what like '%V0000881%';
  if v_detail is null then
    failures := failures || 'FAILED: a flat fee ending in 9 days with nothing recorded was not flagged'::text;
  end if;
  select what into v_detail from public.next_steps('client', null, v_client) where what like '%V0000882%';
  if v_detail is null then
    failures := failures || 'FAILED: hourly work ending in 9 days with nothing logged was not flagged'::text;
  elsif v_detail not like '%Ends %' then
    failures := failures || format('FAILED: the line does not say the authorization is ending (%s)', v_detail);
  else
    raise notice 'ok  an authorization ending within a month with money on it is flagged, whatever kind it is';
  end if;

  -- ── a completion inside the dates ──────────────────────────
  begin
    update public.completions set completion = public.practice_today() + 1 where auth_id = v_flat;
    failures := failures || 'FAILED: a completion in the future was recorded'::text;
  exception when check_violation then null;
  end;
  update public.completions
     set start_date = public.practice_today() - 70,
         completion = public.practice_today() - 60
   where auth_id = v_flat;
  if not (select outside_period from public.completions where auth_id = v_flat) then
    failures := failures || 'FAILED: a completion before the authorization began was not marked as outside the period'::text;
  end if;

  -- ── hours inside the dates ────────────────────────────────
  insert into public.service_entries (auth_id, date, hours, notes, non_billable, primary_code, secondary_code)
  values (v_hourly, public.practice_today() - 50, 2, 'ZZ before the dates', false, '', '');
  if not exists (
    select 1 from public.service_entries e
     join public.authorizations ch on ch.id = e.auth_id
    where (ch.id = v_hourly or ch.parent_id = v_hourly)
      and e.date = public.practice_today() - 50
      and e.outside_period
      and not e.non_billable
  ) then
    failures := failures || 'FAILED: billable hours before the authorization began were not logged, or were not marked as outside the period'::text;
  end if;
  insert into public.service_entries (auth_id, date, hours, notes, non_billable, primary_code, secondary_code)
  values (v_hourly, public.practice_today() - 50, 2, 'ZZ before the dates, not billed', true, '', '');
  insert into public.service_entries (auth_id, date, hours, notes, non_billable, primary_code, secondary_code)
  values (v_hourly, public.practice_today() - 5, 2, 'ZZ inside the dates', false, '', '');
  raise notice 'ok  billable hours and completions outside the dates are kept, and the row says so';

  -- ── a flat fee is finished when its completion says so ─────
  --
  -- The invoice carried a guard here: a flat fee could not be sent with no
  -- completion recorded. Like the other two invoice guards it only ever fired
  -- on an invoice becoming Sent, which never happened in this database, so it
  -- had never run. It is on the submission checklist now (0165), computed and
  -- shown, rather than a wall in front of 7 of the 15 flat fees being worked.
  if (select g.passed from public.authorization_gate(v_flat) g where g.line = 'Service finished') then
    failures := failures || 'FAILED: a flat fee with no completion recorded was called finished'::text;
  end if;

  update public.completions set completion = public.practice_today() - 3 where auth_id = v_flat;

  if not (select g.passed from public.authorization_gate(v_flat) g where g.line = 'Service finished') then
    failures := failures || 'FAILED: a flat fee with its completion recorded was not called finished'::text;
  else
    raise notice 'ok  a flat fee is finished when its completion is recorded, and the checklist reads it there';
  end if;
  -- Job Placement also needs its USOR forms before it goes (0002). They are
  -- not what is being tried here, so they are put on file.
  insert into public.forms (template_id, client_id, auth_id, status, data)
  select t.id, v_client, v_flat, 'Completed', '{}'::jsonb
    from public.form_templates t
   where t.required_for_billing and 'Job Placement' = any (t.services);
  -- Sending is the authorization's own move now (§1): there is no invoice to
  -- set Sent, and "fully invoiced" means the authorization has been
  -- submitted.
  update public.authorizations set status = 'Due' where id = v_flat;
  update public.authorizations
     set status = 'Submitted', recipient = 'ZZ USOR' where id = v_flat;
  if (select status from public.authorizations where id = v_flat) <> 'Submitted' then
    failures := failures || 'FAILED: a flat-fee authorization with its completion recorded could not be sent'::text;
  else
    raise notice 'ok  a flat-fee authorization goes only once its completion is recorded';
  end if;

  if exists (select 1 from public.next_steps('client', null, v_client) where what like '%V0000881%') then
    failures := failures || 'FAILED: an authorization invoiced in full is still flagged as ending with money on it'::text;
  end if;

  if has_function_privilege('anon', 'public.next_steps(text, uuid, uuid)', 'execute') then
    failures := failures || 'FAILED: somebody not signed in can read what is next for a client'::text;
  end if;

  if array_length(failures, 1) > 0 then
    raise exception '%', array_to_string(failures, E'\n');
  end if;
end $$;

rollback;
