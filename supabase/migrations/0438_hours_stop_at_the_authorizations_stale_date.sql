-- Billable hours stop at the authorization's stale date.
--
-- Ruled 9 December 2026, with step 3 of the forms brief: nobody logs hours on
-- an authorization past its stale date. `stale_date` is the authorization's
-- end date as §2 means it - "past it nothing is submitted without a new
-- authorization" - and the dates guard had only ever read `start_date` and
-- `end_date`.
--
-- Measured before writing this, on the 190 open authorizations: 119 carry
-- both dates and they are **the same date on every one of them**, 3 carry an
-- end date alone, none carries a stale date alone, and 68 carry neither. So
-- this refuses nothing today that was not already refused. It makes the rule
-- say what was ruled, and it covers the case the data does not yet hold - an
-- authorization whose stale date is moved without its end date following,
-- which the Billing screen's "move stale" can do in one field.
--
-- The date it judges is the **service date**, not today. A month of coaching
-- is logged after the month ends - USOR 95 is due on the 15th of the
-- following month - so a rule that refused the act of logging after the stale
-- date would make the last month of every authorization unbillable. Hours
-- worked inside the period stay loggable; hours dated outside it do not.
--
-- Non-billable is exempt, as it already is for the start and end dates. Time
-- the practice records without claiming for it is a record of what somebody
-- did, and the refusal says so in the same sentence it always has.
--
-- One thing this found rather than fixed: a monthly child authorization is
-- created without its parent's stale date, so anything else that reads a
-- child's dates is reading a row that has one date missing. Nothing does
-- today. It is in the brief rather than widened into here.
--
-- Tolerates the old code: the refusal is the dates guard's own, raised by the
-- same trigger on the same insert, and both hours doors already print its
-- message unchanged - `logVisit`'s `friendly()` passes anything it does not
-- recognise straight through, and `logServiceEntry` does the same.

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

  /*
   * The authorization the practice manages, which is the root.
   *
   * `route_entry_to_month` fires before this one - triggers run in name order
   * and `service_entries_a_month` sorts first - and re-points the entry at the
   * month's child authorization. A child is created by that trigger with the
   * parent's start and end dates copied across and **no stale date at all**,
   * so a guard that read `new.auth_id` could never refuse a stale coaching
   * authorization: coaching is the only monthly service, which is to say the
   * only service this door logs hours against. The first version of this
   * migration did exactly that, and the verify script allowed an entry three
   * weeks past the stale date with the rule sitting right there in the
   * function.
   *
   * So the dates are read from the root, which `check_entry_hours` already
   * does for the hours cap. It is also the more correct answer for the start
   * and end dates: a child keeps whatever dates it was created with, so an
   * authorization extended by the counselor would still refuse the month it
   * was extended into.
   */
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

  -- The stale date, which is the end date the practice moves by hand and the
  -- one it bills against. Said separately from the sentence above because it
  -- is a different thing to fix: an authorization past its end date can be
  -- extended, and one past its stale date needs a new authorization.
  if a.stale_date is not null and new.date > a.stale_date then
    raise exception '% went stale on %, and % is after it. A new authorization is needed before those hours can be billed, or log them as non-billable.',
      coalesce(nullif(a.number, ''), a.service_type), a.stale_date, new.date
      using errcode = 'check_violation';
  end if;

  return new;
end;
$function$;

comment on function public.check_entry_in_dates() is
  'Refuses a billable service entry dated outside the authorization''s start and end dates, or after its stale date (0438). Non-billable is exempt. The service date is judged, never today.';
