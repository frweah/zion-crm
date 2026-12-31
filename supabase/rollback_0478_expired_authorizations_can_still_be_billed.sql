-- Rollback for 0478 - expired authorizations can still be billed
--
-- Puts the date refusals, the Paid-on-any-payment status, and the stale
-- "cannot be submitted" flag back. Statuses the repair moved off Paid are
-- left where they are: putting them back to Paid would hide the remaining
-- balance again, which is the fault this migration exists to fix.
--
-- Only run this if 0478 broke something.

begin;

drop trigger if exists payments_settle_the_balance on public.payments;
drop trigger if exists authorizations_keep_paid_only_when_settled on public.authorizations;
drop function if exists public.payments_settle_the_balance();
drop function if exists public.keep_paid_only_when_settled();
drop function if exists public.settle_authorization_balance(uuid);
drop function if exists public.authorization_left_to_bill(uuid);
drop function if exists public.authorization_still_owed(uuid);
drop function if exists public.authorization_claimed_amount(uuid);
drop function if exists public.authorization_authorized_amount(uuid);
drop function if exists public.date_outside_authorization(uuid, date);

alter table public.service_entries drop column if exists outside_period;
alter table public.completions drop column if exists outside_period;
alter table public.authorizations drop column if exists billed_outside_period;

-- 0438
create or replace function public.check_entry_in_dates()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  a public.authorizations%rowtype;
begin
  if new.non_billable then
    return new;
  end if;
  select * into a from public.authorizations
   where id = (
     select coalesce(parent_id, id) from public.authorizations where id = new.auth_id
   );
  if not found then
    return new;
  end if;
  if (a.start_date is not null and new.date < a.start_date)
     or (a.end_date is not null and new.date > a.end_date) then
    raise exception '% runs % to %, and % is outside it. Log it as non-billable, or ask the counselor to extend the authorization.',
      coalesce(nullif(a.number, ''), a.service_type),
      coalesce(a.start_date::text, 'its start'), coalesce(a.end_date::text, 'its end'), new.date
      using errcode = 'check_violation';
  end if;
  if a.stale_date is not null and new.date > a.stale_date then
    raise exception '% went stale on %, and % is after it. A new authorization is needed before those hours can be billed, or log them as non-billable.',
      coalesce(nullif(a.number, ''), a.service_type), a.stale_date, new.date
      using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;

-- 0116
create or replace function public.check_completion_dates()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  a public.authorizations%rowtype;
begin
  if new.completion is null then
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
  if (a.start_date is not null and new.completion < a.start_date)
     or (a.end_date is not null and new.completion > a.end_date) then
    raise exception '% runs % to %, and % is outside it. Work outside the dates was not authorized - ask the counselor to extend the authorization first.',
      coalesce(nullif(a.number, ''), a.service_type),
      coalesce(a.start_date::text, 'its start'), coalesce(a.end_date::text, 'its end'), new.completion
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

commit;
