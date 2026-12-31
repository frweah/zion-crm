-- 0478 - an expired authorization can still be billed, and a payment can still
-- be recorded against it
--
-- Owner ruling, 31 December 2026: an expired authorization can still be billed
-- against, and payments must be recorded against the original authorization.
-- Payments often arrive months after billing. Staff must never have to change
-- an authorization's end date to make this work.
--
-- What the live rules actually did, read from the functions rather than from
-- the screens:
--
--   `check_entry_in_dates` refused a billable hour dated outside the
--   authorization's start, end or stale date. That is the sentence billing
--   staff met on the October coaching hours.
--
--   `check_completion_dates` refused a flat-fee completion outside the same
--   dates.
--
--   `authorization_transition` refused a submission whose service dates, or
--   whose coaching month, sat outside the authorized period, and refused one
--   more than the grace past the stale date. The checklist's two date lines
--   were blocking, so `authorization_can_submit` agreed.
--
--   `record_payment` marked the authorization Paid on any payment, including
--   a partial one. A Life Skills authorization then read Paid with money
--   still left to bill, the Record a payment form hid because Paid is
--   settled, and Log hours dropped it because `takesHours` only offers
--   Authorized, Due and Submitted. The list was never filtered by end date.
--
--   A coaching parent is still not a bill. Its months are. The parent refusal
--   stays. What was missing was a way to open the October month at all.
--
-- Hour caps, dollar overpayment flags, and the duplicate-payment refusal are
-- unchanged. A cap that would be exceeded still refuses, which is a warning
-- that stops rather than a silent allow.
--
-- Tolerates the old code: every change here lifts a refusal or widens a
-- status the live screens already send. Nothing new has to be filled in
-- before a payment or an hour can be saved. The new columns default false
-- and the live insert does not name them.
--
-- The screens this could break, named before it is applied:
--   * Billing -> Hours, and Log hours on the client record
--   * Billing -> Authorizations -> (one authorization) - Record a payment,
--     Submit, When the work happened
--   * the client's Billing tab, Record payment on a row
--   * Billing -> Authorizations, the Stale view
--   * the Monday weekly report and the monthly counselor report
--
-- Needs the new code live first: none. The date warning on the hours form is
-- an offer; the database no longer refuses without it.

begin;

-- ── a record that the date sat outside the authorized period ─
alter table public.service_entries
  add column if not exists outside_period boolean not null default false;
alter table public.completions
  add column if not exists outside_period boolean not null default false;
alter table public.authorizations
  add column if not exists billed_outside_period boolean not null default false;

comment on column public.service_entries.outside_period is
  'True when this billable hour is dated outside the authorization''s start, end or stale date (0478). The hour is still logged.';
comment on column public.completions.outside_period is
  'True when the completion date sits outside the authorization''s dates (0478). The completion is still recorded.';
comment on column public.authorizations.billed_outside_period is
  'True when this authorization was submitted with work dated outside its authorized period (0478).';

-- ── whether a date sits outside the authorization the practice manages ─
create or replace function public.date_outside_authorization(p_auth uuid, p_on date)
returns boolean
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  a public.authorizations%rowtype;
begin
  if p_auth is null or p_on is null then
    return false;
  end if;
  select * into a from public.authorizations
   where id = (select coalesce(parent_id, id) from public.authorizations where id = p_auth);
  if not found then
    return false;
  end if;
  return (a.start_date is not null and p_on < a.start_date)
      or (a.end_date is not null and p_on > a.end_date)
      or (a.stale_date is not null and p_on > a.stale_date);
end;
$$;

comment on function public.date_outside_authorization(uuid, date) is
  'True when the day sits outside the root authorization''s start, end or stale date. A warning, never a refusal (0478).';

revoke all on function public.date_outside_authorization(uuid, date) from anon, authenticated;
grant execute on function public.date_outside_authorization(uuid, date) to authenticated, service_role;

-- ── hours outside the dates are logged, and the row says so ─
create or replace function public.check_entry_in_dates()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  a public.authorizations%rowtype;
  v_root uuid;
begin
  select coalesce(parent_id, id) into v_root
    from public.authorizations where id = new.auth_id;
  select * into a from public.authorizations where id = v_root;
  if not found then
    new.outside_period := false;
    return new;
  end if;

  new.outside_period := (not coalesce(new.non_billable, false))
    and public.date_outside_authorization(new.auth_id, new.date);

  if new.outside_period then
    insert into public.authorization_events (auth_id, staff_id, staff_name, was, became, note)
    values (
      v_root,
      public.current_staff_id(),
      coalesce((select name from public.staff where id = public.current_staff_id()), ''),
      'dates',
      'outside',
      format('%s hours on %s sit outside %s, which runs %s to %s. Logged and billable.',
             trim(to_char(new.hours, 'FM999990.00')),
             new.date,
             coalesce(nullif(a.number, ''), a.service_type),
             coalesce(a.start_date::text, 'its start'),
             coalesce(a.end_date::text, 'its end'))
    );
  end if;

  return new;
end;
$function$;

comment on function public.check_entry_in_dates() is
  'Marks a billable service entry dated outside the authorization''s start, end or stale date, and lets it through (0478). Hour caps are check_entry_hours, unchanged.';

revoke all on function public.check_entry_in_dates() from anon, authenticated;

-- ── a completion outside the dates is recorded, and the row says so ─
create or replace function public.check_completion_dates()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  a public.authorizations%rowtype;
begin
  if new.completion is null then
    new.outside_period := false;
    return new;
  end if;
  select * into a from public.authorizations where id = new.auth_id;

  if new.completion > public.practice_today() then
    raise exception 'A completion on % has not happened yet.', new.completion
      using errcode = 'check_violation';
  end if;
  if new.start_date is not null and new.completion < new.start_date then
    raise exception 'The completion (%) is before the work started (%).', new.completion, new.start_date
      using errcode = 'check_violation';
  end if;

  new.outside_period := (a.start_date is not null and new.completion < a.start_date)
                     or (a.end_date is not null and new.completion > a.end_date)
                     or (a.stale_date is not null and new.completion > a.stale_date);

  if new.outside_period then
    insert into public.authorization_events (auth_id, staff_id, staff_name, was, became, note)
    values (
      a.id,
      public.current_staff_id(),
      coalesce((select name from public.staff where id = public.current_staff_id()), ''),
      'dates',
      'outside',
      format('Completion %s sits outside %s, which runs %s to %s. Recorded and billable.',
             new.completion,
             coalesce(nullif(a.number, ''), a.service_type),
             coalesce(a.start_date::text, 'its start'),
             coalesce(a.end_date::text, 'its end'))
    );
  end if;

  return new;
end;
$function$;

revoke all on function public.check_completion_dates() from anon, authenticated;

-- ── Paid means the balance is settled ───────────────────────
create or replace function public.authorization_claimed_amount(p_auth uuid)
returns numeric
language sql
stable
security definer
set search_path to 'public'
as $$
  select greatest(
           coalesce((select invoiced from public.authorization_economics where auth_id = p_auth), 0),
           coalesce((select earned from public.authorization_economics where auth_id = p_auth), 0),
           coalesce(public.authorization_amount(p_auth), 0)
         );
$$;

create or replace function public.authorization_authorized_amount(p_auth uuid)
returns numeric
language sql
stable
security definer
set search_path to 'public'
as $$
  select greatest(
           coalesce((select authorized from public.authorization_economics where auth_id = p_auth), 0),
           coalesce(public.authorization_amount(p_auth), 0)
         );
$$;

create or replace function public.authorization_left_to_bill(p_auth uuid)
returns numeric
language sql
stable
security definer
set search_path to 'public'
as $$
  select greatest(
           public.authorization_authorized_amount(p_auth)
             - public.authorization_claimed_amount(p_auth),
           0
         );
$$;

create or replace function public.authorization_still_owed(p_auth uuid)
returns numeric
language sql
stable
security definer
set search_path to 'public'
as $$
  select greatest(
           public.authorization_claimed_amount(p_auth)
             - coalesce((select received from public.authorization_economics where auth_id = p_auth), 0),
           0
         );
$$;

comment on function public.authorization_left_to_bill(uuid) is
  'Authorized less what has been earned or invoiced. Paid is refused as a status while this is above zero (0478).';
comment on function public.authorization_still_owed(uuid) is
  'What has been claimed and not yet received (0478).';

revoke all on function public.authorization_claimed_amount(uuid) from anon, authenticated;
revoke all on function public.authorization_authorized_amount(uuid) from anon, authenticated;
revoke all on function public.authorization_left_to_bill(uuid) from anon, authenticated;
revoke all on function public.authorization_still_owed(uuid) from anon, authenticated;
grant execute on function public.authorization_claimed_amount(uuid) to authenticated, service_role;
grant execute on function public.authorization_authorized_amount(uuid) to authenticated, service_role;
grant execute on function public.authorization_left_to_bill(uuid) to authenticated, service_role;
grant execute on function public.authorization_still_owed(uuid) to authenticated, service_role;

create or replace function public.settle_authorization_balance(p_auth uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_status text;
  v_left   numeric;
  v_owed   numeric;
  v_next   text;
begin
  select status into v_status from public.authorizations where id = p_auth;
  if not found then
    return;
  end if;
  -- Closed stays Closed until a payment is recorded against a remaining
  -- balance. settle is then the reopen: the money is the fact.
  if v_status = 'Closed'
     and coalesce((select received from public.authorization_economics where auth_id = p_auth), 0) <= 0 then
    return;
  end if;
  -- A coaching parent is not a bill. Its months settle themselves.
  if exists (select 1 from public.authorizations c where c.parent_id = p_auth) then
    return;
  end if;

  v_left := public.authorization_left_to_bill(p_auth);
  v_owed := public.authorization_still_owed(p_auth);

  if v_owed > 0.005 then
    v_next := 'Submitted';
  elsif v_left > 0.005 then
    v_next := 'Due';
  else
    v_next := 'Paid';
  end if;

  if v_next is distinct from v_status then
    perform set_config('zion.correction_reason',
      case
        when v_next = 'Paid' then 'Paid: nothing left to bill and nothing still owed.'
        when v_next = 'Due' then 'Not Paid: money is still left to bill on this authorization.'
        else 'Not Paid: a claimed amount is still unpaid.'
      end, true);
    update public.authorizations set status = v_next where id = p_auth;
    perform set_config('zion.correction_reason', '', true);
  end if;
end;
$$;

comment on function public.settle_authorization_balance(uuid) is
  'Sets Paid only when nothing is left to bill and nothing claimed is unpaid. Otherwise Due or Submitted (0478).';

revoke all on function public.settle_authorization_balance(uuid) from anon, authenticated;
grant execute on function public.settle_authorization_balance(uuid) to authenticated, service_role;

create or replace function public.payments_settle_the_balance()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  perform public.settle_authorization_balance(coalesce(new.auth_id, old.auth_id));
  return coalesce(new, old);
end;
$$;

revoke all on function public.payments_settle_the_balance() from anon, authenticated;

drop trigger if exists payments_settle_the_balance on public.payments;
create trigger payments_settle_the_balance
  after insert or update or delete on public.payments
  for each row execute function public.payments_settle_the_balance();

-- ── Paid is a legal move back to Due when money is still to bill ─
CREATE OR REPLACE FUNCTION public.authorization_transition()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_staff   uuid := public.current_staff_id();
  v_name    text;
  v_legal   boolean;
  v_missing text;
  v_root    public.authorizations%rowtype;
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    v_legal := case
      when new.status = 'Closed' then true
      when old.status = 'Authorized' and new.status = 'Due' then true
      when old.status = 'Due' and new.status = 'Submitted' then true
      when old.status = 'Submitted' and new.status = 'Paid' then true
      when old.status in ('Due', 'Authorized') and new.status = 'Paid' then true
      when old.status = 'Submitted' and new.status = 'Due' then true
      when old.status = 'Paid' and new.status = 'Submitted' then true
      -- 0478: Paid is not the end while money is still left to bill.
      when old.status = 'Paid' and new.status = 'Due' then true
      when old.status = 'Paid' and new.status = 'Authorized' then true
      when old.status = 'Closed' then true
      when old.status = 'Due' and new.status = 'Authorized' then true
      -- A payment recorded against Closed, which 0478 allows when a balance remains.
      when old.status = 'Closed' and new.status in ('Authorized', 'Due', 'Submitted', 'Paid') then true
      else false
    end;

    if not v_legal then
      raise exception 'An authorization does not go from % to %', old.status, new.status
        using hint = 'Authorized, Due, Submitted, Paid, and Closed from any of them.',
              errcode = 'check_violation';
    end if;

    if old.status = 'Closed' and not public.billing_hands() then
      raise exception 'Reopening a closed authorization is Billing''s, or an Admin''s.'
        using errcode = 'check_violation';
    end if;

    /**
     * Dates outside the authorized period warn. They do not stop a submission
     * (owner, 31 December 2026). Hour caps still do, on the checklist.
     *
     * The USOR forms still refuse only when the practice has asked for that.
     */
    if new.status = 'Submitted' then
      if (select require_forms_to_submit from public.org_settings where id) then
        v_missing := public.authorization_missing_forms(new.id);
        if v_missing is not null then
          raise exception 'Not ready to send: % still outstanding for %',
            v_missing, coalesce(nullif(new.number, ''), new.service_type)
            using hint = 'Finish and sign the USOR forms, then submit.',
                  errcode = 'check_violation';
        end if;
      end if;

      select * into v_root from public.authorizations
       where id = coalesce(new.parent_id, new.id);
      if (v_root.start_date is not null and new.service_start is not null
            and new.service_start < v_root.start_date)
         or (v_root.end_date is not null and new.service_end is not null
            and new.service_end > v_root.end_date)
         or (new.period is not null and v_root.end_date is not null
            and new.period > date_trunc('month', v_root.end_date)::date)
         or (public.authorization_blocked_from(v_root.stale_date) is not null
            and public.authorization_blocked_from(v_root.stale_date) < public.practice_today()) then
        new.billed_outside_period := true;
      end if;
    end if;

    if new.status = 'Submitted' and new.submitted_on is null then
      new.submitted_on := public.practice_today();
    end if;
    if new.status = 'Submitted' then
      new.submitted_by := coalesce(new.submitted_by, v_staff);
      new.followup_due := coalesce(new.followup_due, public.practice_today() + 14);
    end if;
    if new.status = 'Paid' then
      new.paid_on := coalesce(new.paid_on, public.practice_today());
      new.followup_due := null;
    end if;
    if new.status = 'Closed' then
      new.closed_at := coalesce(new.closed_at, now());
      new.closed_by := coalesce(new.closed_by, v_staff);
      new.followup_due := null;
    end if;

    if new.status <> 'Closed' then
      new.closed_reason := '';
    end if;

    select name into v_name from public.staff where id = v_staff;
    insert into public.authorization_events (auth_id, staff_id, staff_name, was, became, note)
    values (new.id, v_staff, v_name, old.status, new.status,
            case when new.status = 'Closed' then new.closed_reason
                 else nullif(new.correction_note, '') end);
  end if;

  if tg_op = 'UPDATE'
     and new.status is not distinct from old.status
     and new.status <> 'Closed'
     and coalesce(btrim(new.closed_reason), '') <> '' then
    raise exception 'That authorization is %, so there is no reason it is closed', lower(new.status)
      using hint = 'Close it, and say why as you do.',
            errcode = 'check_violation';
  end if;

  if tg_op = 'UPDATE' and new.stale_date is distinct from old.stale_date then
    if coalesce(btrim(new.stale_reason), '') = '' then
      raise exception 'Moving the stale date needs a reason'
        using hint = 'Somebody will ask why this was billed after it expired.',
              errcode = 'check_violation';
    end if;
    new.stale_changed_by := coalesce(v_staff, new.stale_changed_by);
    new.stale_changed_at := now();
    select name into v_name from public.staff where id = v_staff;
    insert into public.authorization_events (auth_id, staff_id, staff_name, was, became, note)
    values (new.id, v_staff, v_name, 'stale ' || coalesce(old.stale_date::text, 'none'),
            'stale ' || coalesce(new.stale_date::text, 'none'), new.stale_reason);
  end if;

  return new;
end;
$function$;

-- ── the checklist still reports the dates, and no longer stops on them ─
CREATE OR REPLACE FUNCTION public.authorization_gate(p_auth uuid)
 RETURNS TABLE(line text, passed boolean, detail text, blocking boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a        public.authorizations;
  parent   public.authorizations;
  rule     public.billing_service_rules;
  cl       record;
  v_amount numeric;
  v_hours  numeric;
  v_auth_h numeric;
  v_missing text;
  v_recip  text;
  v_blocked date;
  v_done   date;
  v_forms_block boolean := coalesce((select require_forms_to_submit from public.org_settings where id), false);
begin
  select * into a from public.authorizations where id = p_auth;
  if not found then return; end if;
  if a.parent_id is not null then
    select * into parent from public.authorizations where id = a.parent_id;
  end if;
  select * into rule from public.billing_service_rules where service = a.service_type;
  select c.id, c.name, c.counselor_id, bo.billing_office_id, co.name as counselor
    into cl
    from public.clients c
    left join public.counselors co on co.id = c.counselor_id
    left join public.client_billing_office bo on bo.client_id = c.id
   where c.id = a.client_id;

  line := 'Client, counselor and billing office';
  passed := cl.id is not null and cl.counselor_id is not null and cl.billing_office_id is not null;
  detail := coalesce(cl.name, 'no client') || ' · ' || coalesce(cl.counselor, 'no counselor on the record')
            || case when cl.billing_office_id is null then ' · no billing office' else '' end;
  blocking := false;
  return next;

  line := 'Service and period';
  passed := a.service_type is not null
            and (coalesce(rule.recurrence, 'One-time') <> 'Monthly' or a.period is not null);
  detail := a.service_type
            || case when a.period is null then '' else ', ' || to_char(a.period, 'FMMonth YYYY') end;
  blocking := false;
  return next;

  line := 'Service finished';
  if a.rate_type = 'Flat Fee' then
    select max(co.completion) into v_done
      from public.completions co where co.auth_id = a.id and co.completion is not null;
    passed := v_done is not null;
    detail := case
      when v_done is not null then 'completed ' || to_char(v_done, 'FMDD Mon YYYY')
      when coalesce(rule.ready_rule, '') = 'weeks after first work day' and a.first_work_day is not null
        then 'no completion recorded - first day of work ' || to_char(a.first_work_day, 'FMDD Mon')
             || ', billable from '
             || to_char(a.first_work_day + (coalesce(rule.ready_weeks, 4) * 7), 'FMDD Mon')
      else 'no completion recorded for this flat fee' end;
  elsif coalesce(rule.ready_rule, '') = 'weeks after first work day' then
    passed := a.first_work_day is not null
      and a.first_work_day + (coalesce(rule.ready_weeks, 4) * 7) <= public.practice_today();
    detail := case
      when a.first_work_day is null then 'no first day of work recorded'
      else 'first day ' || to_char(a.first_work_day, 'FMDD Mon') || ', billable from '
           || to_char(a.first_work_day + (coalesce(rule.ready_weeks, 4) * 7), 'FMDD Mon') end;
  elsif a.period is not null then
    passed := (a.period + interval '1 month')::date <= public.practice_today();
    detail := case when (a.period + interval '1 month')::date <= public.practice_today()
                   then to_char(a.period, 'FMMonth') || ' has finished'
                   else to_char(a.period, 'FMMonth') || ' is still running' end;
  else
    passed := a.service_end is not null;
    detail := case when a.service_end is null then 'no end date recorded'
                   else 'ended ' || to_char(a.service_end, 'FMDD Mon') end;
  end if;
  blocking := false;
  return next;

  line := 'Signed authorization attached';
  passed := exists (
    select 1 from public.attachments t
     where t.auth_id = p_auth and t.category = 'Authorization');
  detail := case when passed then 'on file' else 'not attached' end;
  blocking := false;
  return next;

  line := 'Authorization dates recorded';
  passed := a.start_date is not null and a.end_date is not null;
  detail := case
    when a.start_date is null and a.end_date is null then 'neither recorded'
    when a.end_date is null then 'starts ' || to_char(a.start_date, 'FMDD Mon YYYY') || ', no end date'
    when a.start_date is null then 'ends ' || to_char(a.end_date, 'FMDD Mon YYYY') || ', no start date'
    else to_char(a.start_date, 'FMDD Mon') || ' to ' || to_char(a.end_date, 'FMDD Mon YYYY') end;
  blocking := false;
  return next;

  line := 'Work inside the authorized period';
  passed := (coalesce(parent.start_date, a.start_date) is null or a.service_start is null
             or a.service_start >= coalesce(parent.start_date, a.start_date))
        and (coalesce(parent.end_date, a.end_date) is null or a.service_end is null
             or a.service_end <= coalesce(parent.end_date, a.end_date))
        and (a.period is null or coalesce(parent.end_date, a.end_date) is null
             or a.period <= date_trunc('month', coalesce(parent.end_date, a.end_date))::date);
  detail := case
    when a.service_start is null and a.service_end is null and a.period is null
      then 'no service dates recorded yet'
    when passed then 'inside the authorization'
    when coalesce(parent.start_date, a.start_date) is not null and a.service_start is not null
         and a.service_start < coalesce(parent.start_date, a.start_date)
      then 'the work started ' || to_char(a.service_start, 'FMDD Mon')
           || ' and the authorization starts ' || to_char(coalesce(parent.start_date, a.start_date), 'FMDD Mon')
           || ' - it can still be billed'
    when coalesce(parent.end_date, a.end_date) is not null and a.service_end is not null
         and a.service_end > coalesce(parent.end_date, a.end_date)
      then 'the work ran to ' || to_char(a.service_end, 'FMDD Mon')
           || ' and the authorization ends ' || to_char(coalesce(parent.end_date, a.end_date), 'FMDD Mon')
           || ' - it can still be billed'
    else to_char(a.period, 'FMMonth') || ' is after the authorization ends - it can still be billed' end;
  blocking := false;
  return next;

  line := 'Service dates are the work''s own';
  passed := a.service_start is null
    or a.service_start is distinct from a.start_date
    or a.service_end is distinct from a.end_date;
  detail := case
    when a.service_start is null then 'no service dates recorded yet'
    when passed then to_char(a.service_start, 'FMDD Mon')
                     || coalesce(' to ' || to_char(a.service_end, 'FMDD Mon'), '')
    else 'these are the authorization''s own dates - record when the work happened' end;
  blocking := false;
  return next;

  v_auth_h := coalesce(parent.total_hours, a.total_hours);
  select coalesce(sum(e.hours), 0) into v_hours
    from public.authorization_entries(coalesce(a.parent_id, a.id)) e
   where not e.non_billable;
  line := 'Hours within what was authorized';
  passed := v_auth_h is null or v_hours <= v_auth_h;
  detail := case when v_auth_h is null then 'a flat fee, so no hours to check'
                 else trim(to_char(v_hours, 'FM999990.00')) || ' of '
                      || trim(to_char(v_auth_h, 'FM999990.00')) || ' authorized' end;
  blocking := true;
  return next;

  v_missing := public.authorization_missing_forms(p_auth);
  line := 'USOR forms complete and signed';
  passed := v_missing is null;
  detail := coalesce('still outstanding: ' || v_missing, 'all on file')
            || case when v_missing is not null and not v_forms_block
                    then ' (does not stop a submission)' else '' end;
  blocking := v_forms_block;
  return next;

  v_blocked := public.authorization_blocked_from(coalesce(parent.stale_date, a.stale_date));
  line := 'Still submittable';
  passed := v_blocked is null or v_blocked >= public.practice_today();
  detail := case
    when coalesce(parent.stale_date, a.stale_date) is null then 'no end date, so nothing to run out'
    when coalesce(parent.stale_date, a.stale_date) >= public.practice_today()
      then 'ends ' || to_char(coalesce(parent.stale_date, a.stale_date), 'FMDD Mon YYYY')
    when passed then 'ended ' || to_char(coalesce(parent.stale_date, a.stale_date), 'FMDD Mon')
                     || ', submittable until ' || to_char(v_blocked, 'FMDD Mon YYYY')
    else 'ended ' || to_char(coalesce(parent.stale_date, a.stale_date), 'FMDD Mon YYYY')
         || ' and past the grace - it can still be billed' end;
  blocking := false;
  return next;

  v_amount := public.authorization_amount(p_auth);
  line := 'Amount';
  passed := coalesce(v_amount, 0) > 0;
  detail := case when coalesce(v_amount, 0) = 0
                 then case when a.rate_type = 'Hourly' then 'no billable hours logged yet'
                           else 'no rate on the authorization' end
                 else trim(to_char(v_amount, 'FM999999990.00'))
                      || case when a.rate_type = 'Hourly'
                              then ' (' || trim(to_char(
                                     coalesce((select sum(e.hours) from public.service_entries e
                                                where e.auth_id = p_auth and not e.non_billable), 0),
                                     'FM999990.00')) || ' hours at '
                                   || trim(to_char(coalesce(a.rate, 0), 'FM999990.00')) || ')'
                              else ' flat fee' end end;
  blocking := false;
  return next;

  select o.billing_email into v_recip
    from public.billing_offices o where o.id = cl.billing_office_id;
  line := 'Billing recipient';
  passed := coalesce(coalesce(v_recip, nullif(a.recipient, '')) like '%@%', false);
  detail := coalesce(v_recip, nullif(a.recipient, ''), 'no billing office on the client');
  blocking := false;
  return next;
end;
$function$;

-- ── a payment on anything with a remaining balance ───────────
CREATE OR REPLACE FUNCTION public.record_payment(p_auth uuid, p_received date DEFAULT NULL::date, p_amount numeric DEFAULT NULL::numeric, p_warrant text DEFAULT NULL::text, p_voucher text DEFAULT NULL::text, p_claim text DEFAULT NULL::text, p_invoice uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_auth    public.authorizations%rowtype;
  v_amount  numeric;
  v_when    date := coalesce(p_received, public.practice_today());
  v_warrant text := coalesce(btrim(p_warrant), '');
  v_staff   uuid := public.current_staff_id();
  v_claim   text := nullif(upper(btrim(coalesce(p_claim, ''))), '');
  v_name    text;
  v_pay     uuid;
  v_month   text;
begin
  if not public.billing_hands() then
    raise exception 'Recording a payment is Billing''s, or an Admin''s.'
      using errcode = 'insufficient_privilege';
  end if;

  if (coalesce(btrim(p_warrant), '') <> '' or coalesce(btrim(p_voucher), '') <> '')
     and not public.warrant_hands() then
    raise exception 'A warrant number goes on in Admin -> Warrants, not here.'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_auth from public.authorizations where id = p_auth for update;
  if not found then
    raise exception 'That authorization does not exist.' using errcode = 'no_data_found';
  end if;

  -- Closed is allowed when a balance remains (owner, 31 December 2026).
  -- The settle step below puts the status back to what the balance says.
  if v_auth.status not in ('Submitted', 'Due', 'Authorized', 'Paid', 'Closed') then
    raise exception 'That authorization is %, and a payment is recorded against one that still has a balance.',
      lower(v_auth.status)
      using errcode = 'check_violation';
  end if;

  if exists (select 1 from public.authorizations c where c.parent_id = p_auth) then
    select string_agg(to_char(c.period, 'FMMonth YYYY'), ', ' order by c.period)
      into v_month
      from public.authorizations c
     where c.parent_id = p_auth
       and c.status <> 'Closed'
       and (public.authorization_left_to_bill(c.id) > 0.005
            or public.authorization_still_owed(c.id) > 0.005
            or c.status <> 'Paid');
    raise exception 'That is the coaching authorization itself. Its months are what get paid%.',
      case when v_month is null then '' else ': ' || v_month end
      using errcode = 'check_violation';
  end if;

  if v_when > public.practice_today() then
    raise exception 'A payment cannot have arrived on %, which has not happened yet.', v_when
      using errcode = 'invalid_parameter_value';
  end if;

  v_amount := coalesce(nullif(p_amount, 0), public.authorization_amount(p_auth));
  if coalesce(v_amount, 0) <= 0 then
    raise exception '% comes to nothing, so there is no amount to record.',
      coalesce(nullif(v_auth.number, ''), v_auth.service_type)
      using hint = 'Type the amount received, or put the rate and hours on the record first.',
            errcode = 'invalid_parameter_value';
  end if;

  if v_claim is not null then
    if v_claim !~ '^[A-Z]$' then
      raise exception 'A billing letter is one letter, A to Z, and this is %.', p_claim
        using errcode = 'invalid_parameter_value';
    end if;
    if exists (select 1 from public.payments
                where auth_id = p_auth and upper(btrim(coalesce(claim, ''))) = v_claim) then
      raise exception 'Claim % is already recorded on this authorization.', v_claim
        using hint = 'Use the next letter, or correct the payment that already has it.',
              errcode = 'unique_violation';
    end if;
  end if;

  if exists (
    select 1
      from public.payments p
     where p.auth_id = p_auth
       and p.amount  = v_amount
       and (
             (v_warrant <> '' and nullif(btrim(coalesce(p.warrant_no, '')), '') = v_warrant)
          or (v_warrant =  '' and nullif(btrim(coalesce(p.warrant_no, '')), '') is null
                             and p.received_on = v_when)
           )
       and (v_claim is null or nullif(btrim(coalesce(p.claim, '')), '') is null)
  ) then
    raise exception '% is already recorded against this authorization - if USOR paid this claim twice, give each payment its billing letter.',
      to_char(v_amount, 'FM9999999.00')
      using hint = 'The letters are A, B, C and so on, in the order the remittances arrived.',
            errcode = 'unique_violation';
  end if;

  if p_invoice is not null
     and not exists (select 1 from public.invoices
                      where id = p_invoice and auth_id = p_auth) then
    raise exception 'That invoice is not on this authorization.'
      using errcode = 'invalid_parameter_value';
  end if;

  select name into v_name from public.staff where id = v_staff;

  insert into public.payments
    (auth_id, amount, warrant_no, warrant_date, received_on, voucher, source, recorded_by, recorded_by_name,
     claim, invoice_id)
  values
    (p_auth, v_amount, v_warrant, v_when, v_when, coalesce(btrim(p_voucher), ''), 'By hand',
     v_staff, coalesce(v_name, ''), v_claim, p_invoice)
  returning id into v_pay;

  if v_auth.status = 'Authorized' and v_auth.submitted_on is null then
    perform set_config('zion.correction_reason',
      'Submitted on payment: the money arrived before anybody marked the packet sent.', true);
    update public.authorizations
       set submitted_on = v_when,
           submitted_by = coalesce(submitted_by, v_staff)
     where id = p_auth;
    perform set_config('zion.correction_reason', '', true);
  end if;

  perform set_config('zion.correction_reason',
    format('%s received %s.', to_char(v_amount, 'FM9999999.00'),
           to_char(v_when, 'FMDD FMMonth YYYY')), true);
  update public.authorizations
     set paid_on     = v_when,
         warrant     = case when v_warrant <> '' then v_warrant else warrant end
   where id = p_auth;
  perform set_config('zion.correction_reason', '', true);

  -- The payment trigger settles Paid / Due / Submitted from the balance.
  perform public.settle_authorization_balance(p_auth);

  return v_pay;
end;
$function$;

-- ── overdue is about unpaid work, not about the end date ────
CREATE OR REPLACE FUNCTION public.authorization_attention_for(p_auths uuid[], p_today date DEFAULT NULL::date)
 RETURNS TABLE(auth_id uuid, attention text, urgency integer, blocked boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select * from (
    with me as (select coalesce(p_today, public.practice_today()) as today),
      settings as (
        select stale_grace_days, stale_soon_days from public.org_settings where id
      ),
      r as (
        select a.id,
               a.status, a.bill_by, a.stale_date, a.submitted_on, a.followup_due,
               a.delivered_on,
               coalesce(p.total_hours, a.total_hours) as authorized,
               u.used,
               exists (select 1 from public.invoices i where i.auth_id = a.id) as invoiced,
               -- Past the grace is a fact about the date. It is no longer a
               -- reason the row cannot be billed (0478).
               false as is_blocked,
               a.stale_date is not null and a.stale_date < (select today from me)
                 and a.status not in ('Submitted', 'Paid') as is_expired,
               a.stale_date is null and a.status not in ('Submitted', 'Paid') as no_end_date,
               a.status = 'Submitted'
                 and ((a.followup_due is not null and a.followup_due <= (select today from me))
                      or (a.submitted_on is not null
                          and (select today from me) - a.submitted_on >= 14)) as needs_chasing,
               a.stale_date is not null and a.status not in ('Submitted', 'Paid')
                 and a.stale_date >= (select today from me)
                 and a.stale_date <= (select today from me) + (select stale_soon_days from settings)
                 as stale_soon
          from public.authorizations a
          left join public.authorizations p on p.id = a.parent_id
          left join public.authorization_hours_used(p_auths) u on u.auth_id = a.id
         where a.id = any(p_auths)
      ),
      h as (
        select r.*,
               public.authorization_paid_total(r.id) >
                 public.authorization_amount(r.id) + 0.005
                 and public.authorization_amount(r.id) > 0 as paid_over,
               r.authorized is not null and r.authorized - r.used <= 0
                 and r.status not in ('Paid', 'Closed') as out_of_hours,
               r.authorized is not null and r.authorized - r.used > 0
                 and r.authorized - r.used <= r.authorized * 0.1
                 and r.status not in ('Paid', 'Closed') as hours_low,
               r.delivered_on is not null and not r.invoiced
                 and r.status in ('Authorized', 'Due') as needs_billing,
               r.delivered_on is not null and not r.invoiced
                 and r.status in ('Authorized', 'Due')
                 and (select today from me) - r.delivered_on >= 14 as billing_late,
               r.delivered_on is null and r.status in ('Authorized', 'Due') as waiting_for_service
          from r
      )
      select h.id,
             case
               when h.paid_over then 'Paid more than authorized - '
                 || to_char(public.authorization_paid_total(h.id), 'FM999999.00')
                 || ' against ' || to_char(public.authorization_amount(h.id), 'FM999999.00')
                 || '. Raise it with USOR.'
               when h.out_of_hours then 'No hours left - request more before any further service'
               when h.needs_chasing then 'Submitted ' || h.submitted_on || ', no payment after 14 days'
               when h.billing_late then 'Delivered ' || h.delivered_on || ', still not invoiced after 14 days'
               when h.hours_low then 'Under a tenth of the hours left ('
                                      || public.fmt_hours(h.authorized - h.used) || ' of '
                                      || public.fmt_hours(h.authorized) || ')'
               when h.is_expired then 'Past its end date (' || h.stale_date || ') - it can still be billed'
               when h.needs_billing then 'Delivered ' || h.delivered_on || ', not invoiced'
               when h.stale_soon then 'Ends ' || h.stale_date
               when h.no_end_date then 'No end date on the authorization'
               when h.waiting_for_service then 'Waiting for service'
               else ''
             end,
             case
               when h.paid_over then 0
               when h.out_of_hours then 1
               when h.needs_chasing then 2
               when h.billing_late then 3
               when h.hours_low then 4
               when h.is_expired then 5
               when h.needs_billing then 6
               when h.stale_soon then 6
               when h.no_end_date then 7
               when h.waiting_for_service then 9
               else 10
             end,
             coalesce(h.is_blocked, false)
        from h
  ) as rows_for_staff
   where public.reader_may_answer();
$function$;

-- Warrant matching still writes Paid on a Submitted row. If the balance is
-- not settled, this puts the status back to what the money says.
create or replace function public.keep_paid_only_when_settled()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.status = 'Paid'
     and not exists (select 1 from public.authorizations c where c.parent_id = new.id)
     and (public.authorization_left_to_bill(new.id) > 0.005
          or public.authorization_still_owed(new.id) > 0.005) then
    new.status := case
      when public.authorization_still_owed(new.id) > 0.005 then 'Submitted'
      else 'Due'
    end;
  end if;
  return new;
end;
$$;

revoke all on function public.keep_paid_only_when_settled() from anon, authenticated;

drop trigger if exists authorizations_keep_paid_only_when_settled on public.authorizations;
create trigger authorizations_keep_paid_only_when_settled
  before update of status on public.authorizations
  for each row execute function public.keep_paid_only_when_settled();

-- ── records already marked Paid with money still to bill ────
do $$
declare
  r record;
begin
  for r in
    select a.id
      from public.authorizations a
     where a.status = 'Paid'
       and not exists (select 1 from public.authorizations c where c.parent_id = a.id)
  loop
    perform public.settle_authorization_balance(r.id);
  end loop;
end $$;

-- ── catalog: the new functions, and anon holds nothing ──────
do $$
declare
  v_bad text;
begin
  if has_function_privilege('anon', 'public.date_outside_authorization(uuid, date)', 'execute')
     or has_function_privilege('anon', 'public.authorization_left_to_bill(uuid)', 'execute')
     or has_function_privilege('anon', 'public.settle_authorization_balance(uuid)', 'execute')
     or has_function_privilege('anon', 'public.record_payment(uuid, date, numeric, text, text, text, uuid)', 'execute') then
    raise exception 'anon can execute a 0478 function';
  end if;
  if not has_function_privilege('authenticated', 'public.record_payment(uuid, date, numeric, text, text, text, uuid)', 'execute') then
    raise exception 'authenticated cannot execute record_payment';
  end if;
  select p.proname into v_bad
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('check_entry_in_dates', 'check_completion_dates', 'payments_settle_the_balance', 'keep_paid_only_when_settled')
     and has_function_privilege('authenticated', p.oid, 'execute');
  if v_bad is not null then
    raise exception 'authenticated can execute trigger function %', v_bad;
  end if;
  raise notice 'ok  0478 functions: seats where they need them, anon nowhere, read from the catalog';
end $$;

select public.claim_migration('0478_expired_authorizations_can_still_be_billed.sql', 'de5a181f3306325640d55951232f14505a371d07a4d2f4a22790928cb87f63d2');

commit;
