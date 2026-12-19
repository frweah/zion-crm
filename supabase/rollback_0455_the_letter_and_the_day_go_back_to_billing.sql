-- Rollback of 0455 — the claim letter and the day go back to Billing
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/rollback_0455_the_letter_and_the_day_go_back_to_billing.sql
--
-- GENERATED from the live database before 0455 was applied, by
-- gen-rollback-0455.mjs: both the definition and the grants are read from the
-- catalog, not written from the migration's account of them.
--
-- The grants are spelled out because this function is DROPPED rather than
-- replaced - adding a column to a returns-table function changes its return
-- type, and a changed return type needs a drop. A drop takes the ACL with it,
-- so a rollback that only restored the body would leave the reader closed to
-- every seat and the payment list on every authorization empty.
--
-- What rolling this back costs: Billing stops seeing the billing letter and
-- the day the money arrived on the payments list, so the correction screen's
-- two new fields have nothing to show the current value of. The correction
-- function itself is untouched by this file and goes on accepting both.

begin;

drop function if exists public.payments_for_billing(uuid[]);

CREATE OR REPLACE FUNCTION public.payments_for_billing(p_auths uuid[])
 RETURNS TABLE(id uuid, auth_id uuid, amount numeric, paid_on date, source text, recorded_by_name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select y.id, y.auth_id, y.amount, y.warrant_date, y.source,
         coalesce(y.recorded_by_name, '')
    from public.payments y
   where y.auth_id = any (coalesce(p_auths, '{}'::uuid[]))
     and (select public.is_active_staff())
   order by y.warrant_date desc nulls last, y.created_at desc;
$function$
;

revoke execute on function public.payments_for_billing(uuid[]) from anon, authenticated;
grant execute on function public.payments_for_billing(uuid[]) to service_role;
grant execute on function public.payments_for_billing(uuid[]) to authenticated;

commit;
