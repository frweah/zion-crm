-- 0455 — the claim letter and the day go back to Billing
--
-- Owner's ruling, 19 December 2026: "Claim letter and received date are
-- Billing's work. Return them to Billing through the existing view. No
-- widening question: Billing already records both when creating a payment, so
-- reading them back is not new sight."
--
-- One correction to the premise, and it is the reason this file is shaped the
-- way it is. The reader is not a view scoped to Billing: it is
-- `payments_for_billing(uuid[])`, SECURITY DEFINER, gated on
-- `is_active_staff()` - every active seat in the practice, Job Coach and Case
-- Manager included. Adding two columns to it plainly would have returned them
-- to everybody rather than to Billing, which is a widening nobody asked for
-- and the one thing that stops and asks.
--
-- So the columns are gated on `billing_hands()` inside the function. A Billing
-- seat or an Admin sees the letter and the day; every other seat sees null,
-- which is exactly what it sees today. That is narrower than the ruling, not
-- wider, which is the direction a judgement call is allowed to go on its own.
--
-- Why a drop rather than a replace: adding a column to a returns-table
-- function changes its return type, and a changed return type needs a drop.
-- The drop takes the ACL with it, so the grants are written again below and
-- then read back from the catalog - a new function in `public` is granted to
-- anon and authenticated by Supabase's defaults whatever this file intends.
--
-- Tolerates the old code: the live screens select named fields from this
-- function and simply do not ask for the two new ones. Nothing is refused and
-- no caller has to change. The drop and the create are in one transaction, so
-- there is no moment at which the function is missing.
--
-- The screens this could break, named before it was applied:
--   * Billing -> Authorizations -> (one authorization) - the payments list
--   * app/(app)/billing/authorizations/[id]/page.tsx
--   * app/(app)/clients/[id]/client-authorizations.tsx
--   * Clients -> (one client) -> Billing tab, which renders the same list

begin;

drop function if exists public.payments_for_billing(uuid[]);

create function public.payments_for_billing(p_auths uuid[])
returns table (
  id               uuid,
  auth_id          uuid,
  amount           numeric,
  paid_on          date,
  source           text,
  recorded_by_name text,
  -- The two new ones go last. Nothing here reads this function positionally,
  -- but a reader whose columns move is a reader that breaks quietly, and
  -- adding at the end costs nothing.
  claim            text,
  received_on      date
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select y.id, y.auth_id, y.amount, y.warrant_date, y.source,
         coalesce(y.recorded_by_name, ''),
         /*
          * `paid_on` above is `warrant_date` underneath, and has been since
          * this function was written: on a payment recorded by hand they are
          * the same day, and a correction is what moves them apart. That is
          * why `received_on` is worth returning separately rather than being
          * the same number twice - once the two differ, only this column says
          * when the money actually came.
          */
         case when public.billing_hands()
              then nullif(btrim(coalesce(y.claim, '')), '') end,
         case when public.billing_hands() then y.received_on end
    from public.payments y
   where y.auth_id = any (coalesce(p_auths, '{}'::uuid[]))
     and (select public.is_active_staff())
   order by y.warrant_date desc nulls last, y.created_at desc;
$function$;

revoke execute on function public.payments_for_billing(uuid[]) from anon, authenticated;
grant  execute on function public.payments_for_billing(uuid[]) to authenticated;
grant  execute on function public.payments_for_billing(uuid[]) to service_role;

/*
 * Read back from the catalog, never from this file's own text.
 *
 * The migration says what was asked for; `has_function_privilege` says what
 * happened. Three migrations in one evening read as though they had closed a
 * new object and had not.
 */
do $$
declare
  v_oid  oid := 'public.payments_for_billing(uuid[])'::regprocedure;
  v_cols int;
begin
  if has_function_privilege('anon', v_oid, 'EXECUTE') then
    raise exception 'anon can execute payments_for_billing.';
  end if;
  if not has_function_privilege('authenticated', v_oid, 'EXECUTE') then
    raise exception 'authenticated cannot execute payments_for_billing, so no payment list draws.';
  end if;
  if not has_function_privilege('service_role', v_oid, 'EXECUTE') then
    raise exception 'service_role cannot execute payments_for_billing.';
  end if;

  select count(*) into v_cols
    from unnest(string_to_array(pg_get_function_result(v_oid), ',')) c;
  if v_cols <> 8 then
    raise exception 'payments_for_billing returns % columns, expected 8.', v_cols;
  end if;

  raise notice 'ok  payments_for_billing: 8 columns, anon cannot execute it, authenticated and service_role can - read from the catalog';
end $$;

commit;
