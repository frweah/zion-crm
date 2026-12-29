-- Rollback of 0474_a_verdict_says_which_database_it_was_about.sql
--
-- Puts `practice_health_summary` back to the body it had before 0474, drops
-- the column the verdict carried, and removes the ledger row so the migration
-- can be applied again.
--
-- The old body is one the object has already moved on from, so 0464's event
-- trigger refuses it unless it is told the return is deliberate. The function
-- is dropped and created rather than replaced, because the return type is what
-- changes, and the privileges are granted again afterwards.

begin;

set local zion.definition_return = 'public.practice_health_summary()';

drop function if exists public.practice_health_summary();

-- The summary as it stood before 0474, with no word on which database the
-- verdict was about.
CREATE OR REPLACE FUNCTION public.practice_health_summary()
 RETURNS TABLE(verify_at timestamp with time zone, verify_ok boolean, verify_detail text, backup_at timestamp with time zone, backup_ok boolean, backup_detail text, graph_total integer, graph_expiring integer, graph_soonest timestamp with time zone, graph_failing integer, stale_count integer, billing_over_90 integer, billing_over_90_amount numeric, billing_oldest date, reports_due integer, reports_sent integer, reports_overdue integer, reports_oldest_unsent date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    (select h.at from public.practice_health h where h.kind = 'verify'),
    (select h.ok from public.practice_health h where h.kind = 'verify'),
    (select coalesce(h.detail, '') from public.practice_health h where h.kind = 'verify'),
    (select h.at from public.practice_health h where h.kind = 'backup'),
    (select h.ok from public.practice_health h where h.kind = 'backup'),
    (select coalesce(h.detail, '') from public.practice_health h where h.kind = 'backup'),

    -- Graph: how many subscriptions, how many are stuck, the soonest to go,
    -- and how many last reported an error.
    --
    -- Six hours, not three days: the maximum lifetime Microsoft gives a mail
    -- subscription is 70 hours, so a three-day threshold is above the longest
    -- a healthy one can live and flags all of them, always. The renewer runs
    -- every quarter hour, so six hours left means twenty-four passes have gone
    -- by without it being renewed.
    (select count(*)::integer from public.microsoft_subscriptions),
    (select count(*)::integer from public.microsoft_subscriptions
      where expires_at < now() + interval '6 hours'),
    (select min(expires_at) from public.microsoft_subscriptions),
    (select count(*)::integer from public.microsoft_subscriptions
      where coalesce(last_error, '') <> ''),

    -- The Stale view's own count, from the same function the screen reads, so
    -- the email and the screen cannot disagree.
    (select count(*)::integer from public.billing_worklist() w where w.blocked),

    -- Submitted and not paid for more than ninety days: money the practice
    -- thinks it is owed and has heard nothing about.
    (select count(*)::integer from public.authorization_record a
      where a.submitted_on is not null and a.paid_on is null
        and a.submitted_on < public.practice_today() - 90),
    (select coalesce(sum(a.amount), 0) from public.authorization_record a
      where a.submitted_on is not null and a.paid_on is null
        and a.submitted_on < public.practice_today() - 90),
    (select min(a.submitted_on) from public.authorization_record a
      where a.submitted_on is not null and a.paid_on is null),

    -- Reports: waiting to go, gone, past their due date and not gone, and the
    -- period of the oldest that has not gone.
    (select count(*)::integer from public.client_reports r
      where r.status in ('Draft', 'Reviewed', 'Signed')),
    (select count(*)::integer from public.client_reports r where r.status = 'Sent'),
    (select count(*)::integer from public.client_reports r
      where r.status <> 'Sent' and r.due_on < public.practice_today()),
    (select min(r.period) from public.client_reports r where r.status <> 'Sent');
$function$
;

revoke all on function public.practice_health_summary() from anon, authenticated;
grant execute on function public.practice_health_summary() to service_role;

alter table public.practice_health drop column if exists at_migration;

alter table public.migrations_applied disable trigger user;
delete from public.migrations_applied
 where name = '0474_a_verdict_says_which_database_it_was_about.sql';
alter table public.migrations_applied enable trigger user;

do $back$
declare v_n int;
begin
  select count(*) into v_n from information_schema.columns
   where table_schema = 'public' and table_name = 'practice_health' and column_name = 'at_migration';
  if v_n <> 0 then
    raise exception 'the column is still there after the rollback';
  end if;
  perform public.practice_health_summary();
  raise notice 'rolled back: a verdict says nothing about which database it was about again';
end $back$;

commit;
