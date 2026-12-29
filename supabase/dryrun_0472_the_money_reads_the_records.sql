-- Dry run for 0472 — the money reads the records
--
-- Generated from the migration and its rollback. Applies, rolls back, applies
-- again, inside one transaction that is rolled back at the end.

begin;

do $$ begin raise notice '--- pass 1: apply ---'; end $$;
-- Every invoice carries an `auth_id` and nothing indexed it, which is the join
-- the rewrite below leans on.
create index if not exists invoices_auth_id_idx on public.invoices (auth_id);

/*
 * The amount an authorization is worth, and where that figure came from.
 *
 * One branch moves. It returned nothing for a parent that has monthly children,
 * on the reasoning that "a coaching authorization is not a bill; its months
 * are" — and the records say the opposite, for the whole life of the data. Of
 * the parents carrying months, nine carry invoices and payments and not one
 * child carries either: no invoice, no payment, no warrant, no paid amount.
 * Confirmed from the month records rather than assumed, with one correction to
 * the reasoning as it was stated: the per-month hours ceiling is not on the
 * months either. `total_hours` is null on every child, and `check_entry_hours`
 * reads the ceiling from the root for exactly that reason. What the children
 * carry is the grouping — which month an entry belongs to — and nothing else.
 *
 * MOVED RATHER THAN DELETED, and the owner ruled on the deviation (28 December
 * 2026). Deleting it outright is right about today's file and wrong about the
 * file the practice is building: `verify_worklist_counts_once` puts four hours
 * at 50 on a month of a parent whose ceiling is ten, and with the branch gone
 * the month reads 200 and the parent reads its full 500 — seven hundred for two
 * hundred of work. It cannot show today because no hours are logged anywhere,
 * which is precisely the state being left behind, so it would start lying in
 * the week recording starts.
 *
 * So the branch sits BELOW the records instead of above them: invoices, then
 * hours, then a flat fee, and only a parent with months and none of those three
 * reads nothing. The nine parents get the real invoiced figure, which is the
 * correction that was wanted; what stops is a parent claiming a ceiling its own
 * months are drawing down.
 *
 * `create or replace` so the grants survive.
 */
create or replace function public.authorization_amount_for(p_auths uuid[])
 returns table(auth_id uuid, amount numeric, basis text)
 language sql
 stable
 set search_path to 'public'
as $function$
  with invoiced as (
    -- Every claim raised against it. USOR takes one authorization as several
    -- claims often enough - one has gone out as four - and what the practice
    -- billed is all of them, not the last one.
    select i.auth_id, sum(i.amount) as amount
      from public.invoices i
     where i.auth_id = any(p_auths) and i.amount is not null
     group by i.auth_id
  ),
  logged as (
    select e.auth_id, sum(e.hours) as hours
      from public.service_entries e
     where e.auth_id = any(p_auths)
       and e.non_billable = false
     group by e.auth_id
  ),
  months as (
    select ch.parent_id as auth_id
      from public.authorizations ch
     where ch.parent_id = any(p_auths)
     group by ch.parent_id
  )
  select a.id,
         case
           when v.amount is not null then round(v.amount, 2)
           when l.hours is not null then round(l.hours * coalesce(a.rate, 0), 2)
           when a.rate_type = 'Flat Fee' then round(coalesce(a.rate, 0), 2)
           -- Nothing invoiced, nothing logged, no flat fee, and its months are
           -- where the work is recorded: the ceiling below would be the same
           -- money a second time.
           when m.auth_id is not null then 0
           -- Nothing invoiced, nothing logged, and paid by the hour: what the
           -- authorization allows. It is the only figure there is, and
           -- `basis` says so rather than letting it pass as work done.
           --
           -- A coaching month has no hours of its own - the hours are on the
           -- authorization above it, drawn down month by month - so the
           -- ceiling is the parent's. It overstates a month where the
           -- authorization runs over several, which is why it is never shown
           -- without "no work logged yet" beside it. Reading 0.00 there was
           -- worse: it said a month was worth nothing.
           else round(coalesce(a.rate, 0) * coalesce(a.total_hours, p.total_hours, 0), 2)
         end,
         case
           when v.amount is not null then 'Invoiced'
           when l.hours is not null then 'Logged'
           when a.rate_type = 'Flat Fee' then 'Flat fee'
           when m.auth_id is not null then 'Not a bill'
           else 'Authorized'
         end
    from public.authorizations a
    left join public.authorizations p on p.id = a.parent_id
    left join invoiced v on v.auth_id = a.id
    left join logged l on l.auth_id = a.id
    left join months m on m.auth_id = a.id
   where a.id = any(p_auths);
$function$;

/*
 * What each authorization is worth, billed, received and owed.
 *
 * The same twenty-eight columns in the same order. Three things change.
 *
 * The money comes from the money records. `received` is the sum of the payments
 * filed against it, `invoiced` the sum of the invoices, and `outstanding` the
 * difference rather than a status word. `status` is out of the arithmetic
 * entirely and is reported rather than consulted.
 *
 * `last_invoice_on` reads the invoices too. It had been `authorizations.submitted_on`
 * — the authorization's own date, under a name that says invoice.
 *
 * And it is one pass. `authorization_amount_for` takes an array, deliberately,
 * and the view had been calling it through a `cross join lateral` one row at a
 * time, which defeats the design it was given; four correlated subqueries over
 * `service_entries` and one over `completions` did the same. Everything is
 * grouped once and joined.
 *
 * The status gate stays on `unbilled` and `committed`. There it scopes the
 * question to live work rather than standing in for a record: nothing paid or
 * closed is at risk of going unbilled, and removing the gate would report the
 * practice's whole history as exposed.
 */
create or replace view public.authorization_economics as
with the_entries as (
  select e.auth_id,
         sum(e.hours) filter (where not e.non_billable) as hours,
         min(e.date) as first_on,
         max(e.date) as last_on,
         count(*) as n
    from public.service_entries e
   group by e.auth_id
),
the_month_entries as (
  select ch.parent_id,
         sum(e.hours) filter (where not e.non_billable) as hours
    from public.service_entries e
    join public.authorizations ch on ch.id = e.auth_id
   where ch.parent_id is not null
   group by ch.parent_id
),
the_invoices as (
  select i.auth_id,
         sum(i.amount) filter (where i.amount is not null) as amount,
         max(i.submitted_on) as last_on
    from public.invoices i
   group by i.auth_id
),
the_payments as (
  select p.auth_id, sum(p.amount) as amount
    from public.payments p
   group by p.auth_id
),
the_completions as (
  select c.auth_id, max(c.completion) as completed_on
    from public.completions c
   where c.completion is not null
   group by c.auth_id
),
the_amounts as (
  select m.auth_id, m.amount, m.basis
    from public.authorization_amount_for(array(select id from public.authorizations)) m
),
the_parents as (
  select distinct ch.parent_id as id
    from public.authorizations ch
   where ch.parent_id is not null
),
base as (
  select a.id,
         a.client_id,
         a.number,
         a.service_type,
         a.funding_source,
         a.status,
         a.rate_type,
         a.rate,
         a.total_hours,
         a.start_date,
         a.end_date,
         coalesce(a.carried_used, 0::numeric) + coalesce(en.hours, 0::numeric) as hours_used,
         coalesce(me.hours, 0::numeric) as month_hours,
         en.first_on,
         en.last_on,
         coalesce(en.n, 0::bigint) as entry_count,
         co.completed_on,
         coalesce(iv.amount, 0::numeric) as invoiced,
         iv.last_on as last_invoice_on,
         coalesce(pm.amount, 0::numeric) as received,
         (pa.id is not null) as has_months,
         cl.status as client_status
    from public.authorizations a
    left join the_entries en on en.auth_id = a.id
    left join the_month_entries me on me.parent_id = a.id
    left join the_invoices iv on iv.auth_id = a.id
    left join the_payments pm on pm.auth_id = a.id
    left join the_completions co on co.auth_id = a.id
    left join the_parents pa on pa.id = a.id
    left join public.clients cl on cl.id = a.client_id
),
figures as (
  select b.*,
         case
           when b.rate_type = 'Hourly' then coalesce(b.total_hours, 0::numeric) * b.rate
           else b.rate
         end as authorized,
         case
           when b.rate_type = 'Hourly' then b.hours_used * b.rate
           when b.completed_on is not null then b.rate
           else 0::numeric
         end as earned
    from base b
)
select f.id as auth_id,
       f.client_id,
       f.number as auth_number,
       f.service_type,
       f.funding_source,
       f.status,
       f.rate_type,
       f.rate,
       f.total_hours,
       f.start_date,
       f.end_date,
       f.hours_used,
       case
         when f.total_hours is null then null::numeric
         else greatest(f.total_hours - (f.hours_used + f.month_hours), 0::numeric)
       end as hours_left,
       f.first_on as first_entry_on,
       f.last_on as last_entry_on,
       f.entry_count,
       f.completed_on,
       f.authorized,
       f.earned,
       f.invoiced,
       f.received,
       -- What is still owed on it: raised, less taken. Floored, because an
       -- overpayment is a question for Billing and not a negative debt.
       greatest(f.invoiced - f.received, 0::numeric) as outstanding,
       f.last_invoice_on,
       case
         when f.status <> all (array['Authorized', 'Due', 'Submitted']) then 0::numeric
         else greatest(f.earned - f.invoiced, 0::numeric)
       end as unbilled,
       case
         when f.status <> all (array['Authorized', 'Due', 'Submitted']) then 0::numeric
         else greatest(f.authorized - (f.earned + f.month_hours * coalesce(f.rate, 0::numeric)), 0::numeric)
       end as committed,
       -- What the practice billed. The invoices where there are any; where
       -- there are none but money arrived, the money, and `billed_from_payment`
       -- says so rather than letting a payment pass as a claim.
       case when f.invoiced > 0::numeric then f.invoiced else f.received end as billed,
       (f.invoiced = 0::numeric and f.received > 0::numeric) as billed_from_payment,
       f.status <> all (array['Paid', 'Closed'])
         and not f.has_months
         and coalesce(f.client_status, '') <> 'Closed' as is_open
  from figures f;

-- 0475 made this view the caller's, and that is the whole of what keeps a
-- signed-in caller with no staff row out of the practice's money once the
-- rewrite above stops calling `authorization_amount_for` per row. Whether
-- `create or replace view` carries a reloption forward is not something to
-- assume, so it is set again here and read back from the catalog in the proofs.
alter view public.authorization_economics set (security_invoker = true);

/*
 * What has been authorized and has no delivery recorded against it.
 *
 * Nobody fixes a gap they cannot see, and the practice's delivery records are
 * very nearly empty: of the live authorizations, almost every one has nothing
 * recorded. Telling people to record delivery does not work; putting the
 * un-recorded in front of the person whose job is billing does.
 *
 * Two things make this a list somebody reads rather than wallpaper.
 *
 * It is ordered by age and the tail leads. Most of the list is a fortnight old,
 * which is ordinary working stock and not a fault; a handful are months old, and
 * those are the whole product. A list that showed all of them as equally wrong
 * would be ignored inside a week.
 *
 * And a monthly child does not get a row of its own. One row per thing somebody
 * must act on: for coaching that is the parent, which carries the money, saying
 * how many of its months have nothing recorded. Months carry no money of their
 * own, and `authorization_amount_for` overstates one by lending it the parent's
 * ceiling, so a row per month would bury the aged few under invented figures.
 *
 * `security_invoker`, so a seat sees the authorizations its own policies admit
 * rather than everything the owner can see.
 */
create view public.delivery_not_recorded as
with the_amounts as (
  select m.auth_id, m.amount
    from public.authorization_amount_for(array(select id from public.authorizations)) m
),
delivery as (
  select a.id,
         -- An hourly authorization is delivered by its entries, its months'
         -- entries included; a flat fee by a completion date.
         case
           when a.rate_type = 'Flat Fee'
             then exists (select 1 from public.completions c
                           where c.auth_id = a.id and c.completion is not null)
           else exists (select 1 from public.service_entries e where e.auth_id = a.id)
             or exists (select 1 from public.service_entries e
                          join public.authorizations ch on ch.id = e.auth_id
                         where ch.parent_id = a.id)
         end as recorded,
         (select count(*) from public.authorizations ch
           where ch.parent_id = a.id) as months,
         (select count(*) from public.authorizations ch
           where ch.parent_id = a.id
             and not exists (select 1 from public.service_entries e
                              where e.auth_id = ch.id)) as months_unrecorded
    from public.authorizations a
   where a.parent_id is null
)
select a.id as auth_id,
       a.client_id,
       a.number as auth_number,
       a.service_type,
       a.rate_type,
       a.status,
       case
         when a.status = 'Paid' then 'Paid, no invoice recorded'
         else 'No delivery recorded'
       end as the_case,
       coalesce(m.amount, 0::numeric) as amount,
       coalesce(a.received_on, a.start_date) as since,
       public.practice_today() - coalesce(a.received_on, a.start_date) as days_waiting,
       d.months,
       d.months_unrecorded
  from public.authorizations a
  join delivery d on d.id = a.id
  left join the_amounts m on m.auth_id = a.id
 where
   -- Live and nothing recorded against it.
   (a.status in ('Authorized', 'Due', 'Submitted') and not d.recorded)
   -- Or paid with no invoice on file. Three of these were reading a figure the
   -- flat-fee fallback invented, which is exactly what hid them.
   or (a.status = 'Paid'
       and exists (select 1 from public.payments p where p.auth_id = a.id)
       and not exists (select 1 from public.invoices i where i.auth_id = a.id))
 order by days_waiting desc;

revoke all on public.delivery_not_recorded from anon, authenticated;
grant select on public.delivery_not_recorded to authenticated;
alter view public.delivery_not_recorded set (security_invoker = true);

/*
 * The proofs. Each asks the records or the catalog, never the thing it checks.
 */
do $proof$
declare
  v_bad     bigint;
  v_auth    uuid;
  v_records numeric;
  v_view    numeric;
  v_first   integer;
  v_last    integer;
  v_privs   text;
begin
  -- 1. The copy agreed, which is what makes dropping it behaviour-preserving.
  --    Asked of `paid_amount` against the payments, so it is the old stored
  --    value being held to the records and not the new view agreeing with
  --    itself.
  select count(*) into v_bad
    from public.authorizations a
   where coalesce(a.paid_amount, 0::numeric)
         is distinct from coalesce((select sum(p.amount) from public.payments p
                                     where p.auth_id = a.id), 0::numeric);
  if v_bad <> 0 then
    raise exception 'received is not behaviour-preserving: % authorizations where paid_amount and the payments disagree', v_bad;
  end if;
  raise notice 'received: the stored copy agreed with the payments on every authorization';

  -- 2. Every row's money now comes from the money records.
  select count(*) into v_bad
    from public.authorization_economics e
   where e.received is distinct from coalesce((select sum(p.amount) from public.payments p
                                                where p.auth_id = e.auth_id), 0::numeric)
      or e.invoiced is distinct from coalesce((select sum(i.amount) from public.invoices i
                                                where i.auth_id = e.auth_id and i.amount is not null), 0::numeric)
      or e.outstanding is distinct from greatest(
           coalesce((select sum(i.amount) from public.invoices i
                      where i.auth_id = e.auth_id and i.amount is not null), 0::numeric)
           - coalesce((select sum(p.amount) from public.payments p
                        where p.auth_id = e.auth_id), 0::numeric), 0::numeric);
  if v_bad <> 0 then
    raise exception '% rows where the view and the money records disagree', v_bad;
  end if;
  raise notice 'the view and the money records agree on every authorization';

  -- 3. Status is out of the arithmetic, and the records come first.
  --
  --    The "not a bill" branch is kept and moved below them rather than
  --    deleted (owner, 28 December 2026): deleting it hands a coaching parent
  --    its whole ceiling the week its months start carrying logged hours, and
  --    bills seven hundred for two hundred of work. What this asks is the
  --    thing that was actually wanted - that no parent carrying invoices is
  --    reported as not a bill.
  select count(*) into v_bad
    from public.authorization_amount_for(array(select id from public.authorizations)) m
    join public.invoices i on i.auth_id = m.auth_id and i.amount is not null
   where m.basis = 'Not a bill';
  if v_bad <> 0 then
    raise exception '% parent(s) carrying invoices are still reported as not a bill', v_bad;
  end if;

  --    And a parent reads nothing only when there is nothing on it to read:
  --    no invoice, no logged hours, no flat fee.
  select count(*) into v_bad
    from public.authorization_amount_for(array(select id from public.authorizations)) m
    join public.authorizations a on a.id = m.auth_id
   where m.basis = 'Not a bill'
     and (exists (select 1 from public.invoices i where i.auth_id = a.id and i.amount is not null)
          or exists (select 1 from public.service_entries e where e.auth_id = a.id and not e.non_billable)
          or a.rate_type = 'Flat Fee');
  if v_bad <> 0 then
    raise exception '% parent(s) read nothing while carrying a record that says otherwise', v_bad;
  end if;

  select a.id into v_auth
    from public.authorizations a
   where exists (select 1 from public.authorizations c where c.parent_id = a.id)
     and exists (select 1 from public.invoices i where i.auth_id = a.id and i.amount is not null)
   limit 1;
  if v_auth is null then
    raise exception 'no coaching parent carrying invoices to ask with';
  end if;

  select sum(i.amount) into v_records
    from public.invoices i where i.auth_id = v_auth and i.amount is not null;
  select e.invoiced into v_view
    from public.authorization_economics e where e.auth_id = v_auth;
  if v_view is distinct from round(v_records, 2) then
    raise exception 'a coaching parent reports % invoiced against % on file', v_view, v_records;
  end if;
  raise notice 'a coaching parent carrying invoices now reports them: %', v_view;

  -- 4. The standing list. One row per thing to act on, the tail leading, and
  --    the paid-with-no-invoice case present.
  select count(*) into v_bad
    from public.delivery_not_recorded d
    join public.authorizations a on a.id = d.auth_id
   where a.parent_id is not null;
  if v_bad <> 0 then
    raise exception '% monthly children have their own row on the list', v_bad;
  end if;

  select count(*) into v_bad
    from public.delivery_not_recorded d where d.the_case = 'Paid, no invoice recorded';
  if v_bad = 0 then
    raise exception 'the paid-with-no-invoice case is on the list and found nothing';
  end if;
  raise notice 'the list surfaces % paid with no invoice recorded', v_bad;

  select d.days_waiting into v_first from public.delivery_not_recorded d limit 1;
  select min(d.days_waiting) into v_last from public.delivery_not_recorded d;
  if v_first is distinct from (select max(d2.days_waiting) from public.delivery_not_recorded d2) then
    raise exception 'the list does not lead with its tail: first row waits % days, the oldest %',
      v_first, (select max(d2.days_waiting) from public.delivery_not_recorded d2);
  end if;
  raise notice 'the list leads with the oldest: % days, shortest wait % days', v_first, v_last;

  -- 5. The new view's privileges, read back from the catalog rather than
  --    inferred from the grants above.
  select coalesce(string_agg(g.grantee || ':' || g.privilege_type, ' ' order by g.grantee, g.privilege_type), 'none')
    into v_privs
    from information_schema.role_table_grants g
   where g.table_schema = 'public' and g.table_name = 'delivery_not_recorded'
     and g.grantee in ('anon', 'authenticated');
  if v_privs is distinct from 'authenticated:SELECT' then
    raise exception 'the standing list is not closed as asked: %', v_privs;
  end if;

  if coalesce((select option_value from pg_options_to_table(c.reloptions)
                where option_name = 'security_invoker'), '') <> 'true'
     from pg_class c
     join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
    where c.relname = 'delivery_not_recorded' then
    raise exception 'the standing list does not run as its caller';
  end if;
  raise notice 'the standing list: authenticated reads it, anon cannot, and it runs as its caller';

  -- 6. The money view is still the caller's, and still answers nothing to a
  --    caller with no staff row.
  --
  --    This is the half of 0475 that this migration could undo without saying
  --    so: the rewrite above stops calling `authorization_amount_for` per row,
  --    and that call was what emptied the view for a seatless caller before
  --    the option went on. If `create or replace view` dropped the option, the
  --    whole of the practice's money would be readable by anybody signed in,
  --    and nothing else here would notice.
  declare
    v_inv  text;
    v_gone uuid;
    v_rand uuid := gen_random_uuid();
    v_seat uuid;
    n      bigint;
    n_seat bigint;
  begin
    select coalesce((select option_value from pg_options_to_table(c.reloptions)
                      where option_name = 'security_invoker'), 'not set')
      into v_inv
      from pg_class c
     where c.oid = 'public.authorization_economics'::regclass;
    if v_inv is distinct from 'true' then
      raise exception 'the money view is not the caller''s any more - security_invoker is %', v_inv;
    end if;

    select s.user_id into v_seat from public.staff s
     where s.active and s.role not in ('Admin', 'Billing') and s.user_id is not null limit 1;
    select u.id into v_gone from auth.users u
     where not exists (select 1 from public.staff s where s.user_id = u.id and s.active) limit 1;

    foreach v_rand in array array_remove(array[v_gone, v_rand], null)
    loop
      perform set_config('request.jwt.claims',
        json_build_object('sub', v_rand, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) into n from public.authorization_economics;
      perform set_config('role', 'postgres', true);
      if n <> 0 then
        raise exception 'a signed-in caller with no staff row reads % row(s) of the practice''s money', n;
      end if;
    end loop;

    if v_seat is not null then
      perform set_config('request.jwt.claims',
        json_build_object('sub', v_seat, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) into n_seat from public.authorization_economics;
      select count(*) into n from public.authorizations;
      perform set_config('role', 'postgres', true);
      if n_seat is distinct from n then
        raise exception 'the money view returns % rows to a staff seat and authorizations returns % - the rewrite changed who sees what', n_seat, n;
      end if;
    end if;
    perform set_config('request.jwt.claims', null, true);
    raise notice 'the money view is still the caller''s: a staff seat reads % row(s) and a seatless caller reads none', n_seat;
  end;
end
$proof$;

select public.claim_migration('0472_the_money_reads_the_records.sql', '4c44960e9bddea76b6a69d61e1e8adf75a3bf3f311444908cc0873d78bf58749');

do $$ begin raise notice '--- rollback ---'; end $$;
set local zion.definition_return = 'public.authorization_amount_for(pg_catalog.uuid[])';

-- The amount function as it stood before 0472, with the branch that returned
-- nothing for a parent carrying months.
CREATE OR REPLACE FUNCTION public.authorization_amount_for(p_auths uuid[])
 RETURNS TABLE(auth_id uuid, amount numeric, basis text)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with invoiced as (
    -- Every claim raised against it. USOR takes one authorization as several
    -- claims often enough - V1002111 went out as four - and what the practice
    -- billed is all of them, not the last one.
    select i.auth_id, sum(i.amount) as amount
      from public.invoices i
     where i.auth_id = any(p_auths) and i.amount is not null
     group by i.auth_id
  ),
  logged as (
    select e.auth_id, sum(e.hours) as hours
      from public.service_entries e
     where e.auth_id = any(p_auths)
       and e.non_billable = false
     group by e.auth_id
  ),
  months as (
    select ch.parent_id as auth_id
      from public.authorizations ch
     where ch.parent_id = any(p_auths)
     group by ch.parent_id
  )
  select a.id,
         case
           -- A coaching authorization is not a bill; its months are
           -- (section 5). The hours, the rate and the ceiling are all on this
           -- row and all of them are counted on the months, so anything other
           -- than nothing here is the same money twice.
           when m.auth_id is not null then 0
           when v.amount is not null then round(v.amount, 2)
           when l.hours is not null then round(l.hours * coalesce(a.rate, 0), 2)
           when a.rate_type = 'Flat Fee' then round(coalesce(a.rate, 0), 2)
           -- Nothing invoiced, nothing logged, and paid by the hour: what the
           -- authorization allows. It is the only figure there is, and
           -- `basis` says so rather than letting it pass as work done.
           --
           -- A coaching month has no hours of its own - the hours are on the
           -- authorization above it, drawn down month by month - so the
           -- ceiling is the parent's. It overstates a month where the
           -- authorization runs over several, which is why it is never shown
           -- without "no work logged yet" beside it. Reading 0.00 there was
           -- worse: it said a month was worth nothing.
           else round(coalesce(a.rate, 0) * coalesce(a.total_hours, p.total_hours, 0), 2)
         end,
         case
           when m.auth_id is not null then 'Not a bill'
           when v.amount is not null then 'Invoiced'
           when l.hours is not null then 'Logged'
           when a.rate_type = 'Flat Fee' then 'Flat fee'
           else 'Authorized'
         end
    from public.authorizations a
    left join public.authorizations p on p.id = a.parent_id
    left join invoiced v on v.auth_id = a.id
    left join logged l on l.auth_id = a.id
    left join months m on m.auth_id = a.id
   where a.id = any(p_auths);
$function$
;

-- The view as it stood before 0472: status in the arithmetic, paid_amount for
-- what was received, and the amount function called once per row.
create or replace view public.authorization_economics as
 WITH used AS (
         SELECT a_1.id,
            COALESCE(a_1.carried_used, 0::numeric) + COALESCE(( SELECT sum(se.hours) AS sum
                   FROM service_entries se
                  WHERE se.auth_id = a_1.id AND NOT se.non_billable), 0::numeric) AS hours_used,
            ( SELECT min(se.date) AS min
                   FROM service_entries se
                  WHERE se.auth_id = a_1.id) AS first_entry_on,
            ( SELECT max(se.date) AS max
                   FROM service_entries se
                  WHERE se.auth_id = a_1.id) AS last_entry_on,
            ( SELECT count(*) AS count
                   FROM service_entries se
                  WHERE se.auth_id = a_1.id) AS entry_count
           FROM authorizations a_1
        ), billed AS (
         SELECT a_1.id,
                CASE
                    WHEN a_1.status = ANY (ARRAY['Submitted'::text, 'Paid'::text]) THEN m.amount
                    ELSE 0::numeric
                END AS invoiced,
                CASE
                    WHEN a_1.status = ANY (ARRAY['Submitted'::text, 'Paid'::text, 'Closed'::text]) THEN
                    CASE
                        WHEN m.basis <> 'Authorized'::text THEN m.amount
                        WHEN COALESCE(a_1.paid_amount, 0::numeric) > 0::numeric THEN a_1.paid_amount
                        ELSE m.amount
                    END
                    ELSE 0::numeric
                END AS billed,
            (a_1.status = ANY (ARRAY['Submitted'::text, 'Paid'::text, 'Closed'::text])) AND m.basis = 'Authorized'::text AND COALESCE(a_1.paid_amount, 0::numeric) > 0::numeric AS billed_from_payment,
            COALESCE(a_1.paid_amount, 0::numeric) AS received,
                CASE
                    WHEN a_1.status = 'Submitted'::text THEN m.amount
                    ELSE 0::numeric
                END AS outstanding,
            a_1.submitted_on AS last_invoice_on
           FROM authorizations a_1
             CROSS JOIN LATERAL authorization_amount_for(ARRAY[a_1.id]) m(auth_id, amount, basis)
        ), done AS (
         SELECT a_1.id,
            ( SELECT max(c.completion) AS max
                   FROM completions c
                  WHERE c.auth_id = a_1.id AND c.completion IS NOT NULL) AS completed_on
           FROM authorizations a_1
        )
 SELECT a.id AS auth_id,
    a.client_id,
    a.number AS auth_number,
    a.service_type,
    a.funding_source,
    a.status,
    a.rate_type,
    a.rate,
    a.total_hours,
    a.start_date,
    a.end_date,
    u.hours_used,
        CASE
            WHEN a.total_hours IS NULL THEN NULL::numeric
            ELSE GREATEST(a.total_hours - (u.hours_used + COALESCE(( SELECT sum(e.hours) AS sum
               FROM service_entries e
                 JOIN authorizations ch ON ch.id = e.auth_id
              WHERE ch.parent_id = a.id AND NOT e.non_billable), 0::numeric)), 0::numeric)
        END AS hours_left,
    u.first_entry_on,
    u.last_entry_on,
    u.entry_count,
    d.completed_on,
        CASE
            WHEN a.rate_type = 'Hourly'::text THEN COALESCE(a.total_hours, 0::numeric) * a.rate
            ELSE a.rate
        END AS authorized,
        CASE
            WHEN a.rate_type = 'Hourly'::text THEN u.hours_used * a.rate
            WHEN d.completed_on IS NOT NULL THEN a.rate
            ELSE 0::numeric
        END AS earned,
    b.invoiced,
    b.received,
    b.outstanding,
    b.last_invoice_on,
        CASE
            WHEN a.status <> ALL (ARRAY['Authorized'::text, 'Due'::text, 'Submitted'::text]) THEN 0::numeric
            ELSE GREATEST(
            CASE
                WHEN a.rate_type = 'Hourly'::text THEN u.hours_used * a.rate
                WHEN d.completed_on IS NOT NULL THEN a.rate
                ELSE 0::numeric
            END - b.invoiced, 0::numeric)
        END AS unbilled,
        CASE
            WHEN a.status <> ALL (ARRAY['Authorized'::text, 'Due'::text, 'Submitted'::text]) THEN 0::numeric
            ELSE GREATEST(
            CASE
                WHEN a.rate_type = 'Hourly'::text THEN COALESCE(a.total_hours, 0::numeric) * a.rate
                ELSE a.rate
            END - (
            CASE
                WHEN a.rate_type = 'Hourly'::text THEN u.hours_used * a.rate
                WHEN d.completed_on IS NOT NULL THEN a.rate
                ELSE 0::numeric
            END + COALESCE(( SELECT sum(e.hours) AS sum
               FROM service_entries e
                 JOIN authorizations ch ON ch.id = e.auth_id
              WHERE ch.parent_id = a.id AND NOT e.non_billable), 0::numeric) * COALESCE(a.rate, 0::numeric)), 0::numeric)
        END AS committed,
    b.billed,
    b.billed_from_payment,
    (a.status <> ALL (ARRAY['Paid'::text, 'Closed'::text])) AND NOT (EXISTS ( SELECT 1
           FROM authorizations ch
          WHERE ch.parent_id = a.id)) AND (( SELECT c2.status
           FROM clients c2
          WHERE c2.id = a.client_id)) <> 'Closed'::text AS is_open
   FROM authorizations a
     JOIN used u ON u.id = a.id
     JOIN billed b ON b.id = a.id
     JOIN done d ON d.id = a.id;
-- 0475 is not being rolled back here, and `create or replace view` above must
-- not be trusted to have carried its reloption. The view goes back to its old
-- body and stays the caller's.
alter view public.authorization_economics set (security_invoker = true);

drop view if exists public.delivery_not_recorded;
drop index if exists public.invoices_auth_id_idx;

alter table public.migrations_applied disable trigger user;
delete from public.migrations_applied
 where name = '0472_the_money_reads_the_records.sql';
alter table public.migrations_applied enable trigger user;

-- The fault is back: a coaching parent that carries real invoices reads nothing
-- invoiced. Asked of the records rather than of the view's own arithmetic, so
-- the assertion cannot pass by agreeing with the thing it is checking.
do $rb$
declare
  v_auth uuid;
  v_invoiced numeric;
  v_view numeric;
begin
  select a.id into v_auth
    from public.authorizations a
   where exists (select 1 from public.authorizations c where c.parent_id = a.id)
     and exists (select 1 from public.invoices i
                  where i.auth_id = a.id and i.amount is not null)
   limit 1;

  if v_auth is null then
    raise exception 'no coaching parent carrying invoices to ask with';
  end if;

  select sum(i.amount) into v_invoiced
    from public.invoices i where i.auth_id = v_auth and i.amount is not null;

  select e.invoiced into v_view
    from public.authorization_economics e where e.auth_id = v_auth;

  if v_view is distinct from 0::numeric then
    raise exception 'rollback did not restore the fault: the view reports % invoiced, expected 0', v_view;
  end if;

  if coalesce(v_invoiced, 0) <= 0 then
    raise exception 'the fixture carries no invoice, so the assertion proves nothing';
  end if;

  raise notice 'rolled back: a parent carrying invoices reads 0 invoiced again';
end
$rb$;

do $$ begin raise notice '--- pass 2: apply again ---'; end $$;
-- Every invoice carries an `auth_id` and nothing indexed it, which is the join
-- the rewrite below leans on.
create index if not exists invoices_auth_id_idx on public.invoices (auth_id);

/*
 * The amount an authorization is worth, and where that figure came from.
 *
 * One branch moves. It returned nothing for a parent that has monthly children,
 * on the reasoning that "a coaching authorization is not a bill; its months
 * are" — and the records say the opposite, for the whole life of the data. Of
 * the parents carrying months, nine carry invoices and payments and not one
 * child carries either: no invoice, no payment, no warrant, no paid amount.
 * Confirmed from the month records rather than assumed, with one correction to
 * the reasoning as it was stated: the per-month hours ceiling is not on the
 * months either. `total_hours` is null on every child, and `check_entry_hours`
 * reads the ceiling from the root for exactly that reason. What the children
 * carry is the grouping — which month an entry belongs to — and nothing else.
 *
 * MOVED RATHER THAN DELETED, and the owner ruled on the deviation (28 December
 * 2026). Deleting it outright is right about today's file and wrong about the
 * file the practice is building: `verify_worklist_counts_once` puts four hours
 * at 50 on a month of a parent whose ceiling is ten, and with the branch gone
 * the month reads 200 and the parent reads its full 500 — seven hundred for two
 * hundred of work. It cannot show today because no hours are logged anywhere,
 * which is precisely the state being left behind, so it would start lying in
 * the week recording starts.
 *
 * So the branch sits BELOW the records instead of above them: invoices, then
 * hours, then a flat fee, and only a parent with months and none of those three
 * reads nothing. The nine parents get the real invoiced figure, which is the
 * correction that was wanted; what stops is a parent claiming a ceiling its own
 * months are drawing down.
 *
 * `create or replace` so the grants survive.
 */
create or replace function public.authorization_amount_for(p_auths uuid[])
 returns table(auth_id uuid, amount numeric, basis text)
 language sql
 stable
 set search_path to 'public'
as $function$
  with invoiced as (
    -- Every claim raised against it. USOR takes one authorization as several
    -- claims often enough - one has gone out as four - and what the practice
    -- billed is all of them, not the last one.
    select i.auth_id, sum(i.amount) as amount
      from public.invoices i
     where i.auth_id = any(p_auths) and i.amount is not null
     group by i.auth_id
  ),
  logged as (
    select e.auth_id, sum(e.hours) as hours
      from public.service_entries e
     where e.auth_id = any(p_auths)
       and e.non_billable = false
     group by e.auth_id
  ),
  months as (
    select ch.parent_id as auth_id
      from public.authorizations ch
     where ch.parent_id = any(p_auths)
     group by ch.parent_id
  )
  select a.id,
         case
           when v.amount is not null then round(v.amount, 2)
           when l.hours is not null then round(l.hours * coalesce(a.rate, 0), 2)
           when a.rate_type = 'Flat Fee' then round(coalesce(a.rate, 0), 2)
           -- Nothing invoiced, nothing logged, no flat fee, and its months are
           -- where the work is recorded: the ceiling below would be the same
           -- money a second time.
           when m.auth_id is not null then 0
           -- Nothing invoiced, nothing logged, and paid by the hour: what the
           -- authorization allows. It is the only figure there is, and
           -- `basis` says so rather than letting it pass as work done.
           --
           -- A coaching month has no hours of its own - the hours are on the
           -- authorization above it, drawn down month by month - so the
           -- ceiling is the parent's. It overstates a month where the
           -- authorization runs over several, which is why it is never shown
           -- without "no work logged yet" beside it. Reading 0.00 there was
           -- worse: it said a month was worth nothing.
           else round(coalesce(a.rate, 0) * coalesce(a.total_hours, p.total_hours, 0), 2)
         end,
         case
           when v.amount is not null then 'Invoiced'
           when l.hours is not null then 'Logged'
           when a.rate_type = 'Flat Fee' then 'Flat fee'
           when m.auth_id is not null then 'Not a bill'
           else 'Authorized'
         end
    from public.authorizations a
    left join public.authorizations p on p.id = a.parent_id
    left join invoiced v on v.auth_id = a.id
    left join logged l on l.auth_id = a.id
    left join months m on m.auth_id = a.id
   where a.id = any(p_auths);
$function$;

/*
 * What each authorization is worth, billed, received and owed.
 *
 * The same twenty-eight columns in the same order. Three things change.
 *
 * The money comes from the money records. `received` is the sum of the payments
 * filed against it, `invoiced` the sum of the invoices, and `outstanding` the
 * difference rather than a status word. `status` is out of the arithmetic
 * entirely and is reported rather than consulted.
 *
 * `last_invoice_on` reads the invoices too. It had been `authorizations.submitted_on`
 * — the authorization's own date, under a name that says invoice.
 *
 * And it is one pass. `authorization_amount_for` takes an array, deliberately,
 * and the view had been calling it through a `cross join lateral` one row at a
 * time, which defeats the design it was given; four correlated subqueries over
 * `service_entries` and one over `completions` did the same. Everything is
 * grouped once and joined.
 *
 * The status gate stays on `unbilled` and `committed`. There it scopes the
 * question to live work rather than standing in for a record: nothing paid or
 * closed is at risk of going unbilled, and removing the gate would report the
 * practice's whole history as exposed.
 */
create or replace view public.authorization_economics as
with the_entries as (
  select e.auth_id,
         sum(e.hours) filter (where not e.non_billable) as hours,
         min(e.date) as first_on,
         max(e.date) as last_on,
         count(*) as n
    from public.service_entries e
   group by e.auth_id
),
the_month_entries as (
  select ch.parent_id,
         sum(e.hours) filter (where not e.non_billable) as hours
    from public.service_entries e
    join public.authorizations ch on ch.id = e.auth_id
   where ch.parent_id is not null
   group by ch.parent_id
),
the_invoices as (
  select i.auth_id,
         sum(i.amount) filter (where i.amount is not null) as amount,
         max(i.submitted_on) as last_on
    from public.invoices i
   group by i.auth_id
),
the_payments as (
  select p.auth_id, sum(p.amount) as amount
    from public.payments p
   group by p.auth_id
),
the_completions as (
  select c.auth_id, max(c.completion) as completed_on
    from public.completions c
   where c.completion is not null
   group by c.auth_id
),
the_amounts as (
  select m.auth_id, m.amount, m.basis
    from public.authorization_amount_for(array(select id from public.authorizations)) m
),
the_parents as (
  select distinct ch.parent_id as id
    from public.authorizations ch
   where ch.parent_id is not null
),
base as (
  select a.id,
         a.client_id,
         a.number,
         a.service_type,
         a.funding_source,
         a.status,
         a.rate_type,
         a.rate,
         a.total_hours,
         a.start_date,
         a.end_date,
         coalesce(a.carried_used, 0::numeric) + coalesce(en.hours, 0::numeric) as hours_used,
         coalesce(me.hours, 0::numeric) as month_hours,
         en.first_on,
         en.last_on,
         coalesce(en.n, 0::bigint) as entry_count,
         co.completed_on,
         coalesce(iv.amount, 0::numeric) as invoiced,
         iv.last_on as last_invoice_on,
         coalesce(pm.amount, 0::numeric) as received,
         (pa.id is not null) as has_months,
         cl.status as client_status
    from public.authorizations a
    left join the_entries en on en.auth_id = a.id
    left join the_month_entries me on me.parent_id = a.id
    left join the_invoices iv on iv.auth_id = a.id
    left join the_payments pm on pm.auth_id = a.id
    left join the_completions co on co.auth_id = a.id
    left join the_parents pa on pa.id = a.id
    left join public.clients cl on cl.id = a.client_id
),
figures as (
  select b.*,
         case
           when b.rate_type = 'Hourly' then coalesce(b.total_hours, 0::numeric) * b.rate
           else b.rate
         end as authorized,
         case
           when b.rate_type = 'Hourly' then b.hours_used * b.rate
           when b.completed_on is not null then b.rate
           else 0::numeric
         end as earned
    from base b
)
select f.id as auth_id,
       f.client_id,
       f.number as auth_number,
       f.service_type,
       f.funding_source,
       f.status,
       f.rate_type,
       f.rate,
       f.total_hours,
       f.start_date,
       f.end_date,
       f.hours_used,
       case
         when f.total_hours is null then null::numeric
         else greatest(f.total_hours - (f.hours_used + f.month_hours), 0::numeric)
       end as hours_left,
       f.first_on as first_entry_on,
       f.last_on as last_entry_on,
       f.entry_count,
       f.completed_on,
       f.authorized,
       f.earned,
       f.invoiced,
       f.received,
       -- What is still owed on it: raised, less taken. Floored, because an
       -- overpayment is a question for Billing and not a negative debt.
       greatest(f.invoiced - f.received, 0::numeric) as outstanding,
       f.last_invoice_on,
       case
         when f.status <> all (array['Authorized', 'Due', 'Submitted']) then 0::numeric
         else greatest(f.earned - f.invoiced, 0::numeric)
       end as unbilled,
       case
         when f.status <> all (array['Authorized', 'Due', 'Submitted']) then 0::numeric
         else greatest(f.authorized - (f.earned + f.month_hours * coalesce(f.rate, 0::numeric)), 0::numeric)
       end as committed,
       -- What the practice billed. The invoices where there are any; where
       -- there are none but money arrived, the money, and `billed_from_payment`
       -- says so rather than letting a payment pass as a claim.
       case when f.invoiced > 0::numeric then f.invoiced else f.received end as billed,
       (f.invoiced = 0::numeric and f.received > 0::numeric) as billed_from_payment,
       f.status <> all (array['Paid', 'Closed'])
         and not f.has_months
         and coalesce(f.client_status, '') <> 'Closed' as is_open
  from figures f;

-- 0475 made this view the caller's, and that is the whole of what keeps a
-- signed-in caller with no staff row out of the practice's money once the
-- rewrite above stops calling `authorization_amount_for` per row. Whether
-- `create or replace view` carries a reloption forward is not something to
-- assume, so it is set again here and read back from the catalog in the proofs.
alter view public.authorization_economics set (security_invoker = true);

/*
 * What has been authorized and has no delivery recorded against it.
 *
 * Nobody fixes a gap they cannot see, and the practice's delivery records are
 * very nearly empty: of the live authorizations, almost every one has nothing
 * recorded. Telling people to record delivery does not work; putting the
 * un-recorded in front of the person whose job is billing does.
 *
 * Two things make this a list somebody reads rather than wallpaper.
 *
 * It is ordered by age and the tail leads. Most of the list is a fortnight old,
 * which is ordinary working stock and not a fault; a handful are months old, and
 * those are the whole product. A list that showed all of them as equally wrong
 * would be ignored inside a week.
 *
 * And a monthly child does not get a row of its own. One row per thing somebody
 * must act on: for coaching that is the parent, which carries the money, saying
 * how many of its months have nothing recorded. Months carry no money of their
 * own, and `authorization_amount_for` overstates one by lending it the parent's
 * ceiling, so a row per month would bury the aged few under invented figures.
 *
 * `security_invoker`, so a seat sees the authorizations its own policies admit
 * rather than everything the owner can see.
 */
create view public.delivery_not_recorded as
with the_amounts as (
  select m.auth_id, m.amount
    from public.authorization_amount_for(array(select id from public.authorizations)) m
),
delivery as (
  select a.id,
         -- An hourly authorization is delivered by its entries, its months'
         -- entries included; a flat fee by a completion date.
         case
           when a.rate_type = 'Flat Fee'
             then exists (select 1 from public.completions c
                           where c.auth_id = a.id and c.completion is not null)
           else exists (select 1 from public.service_entries e where e.auth_id = a.id)
             or exists (select 1 from public.service_entries e
                          join public.authorizations ch on ch.id = e.auth_id
                         where ch.parent_id = a.id)
         end as recorded,
         (select count(*) from public.authorizations ch
           where ch.parent_id = a.id) as months,
         (select count(*) from public.authorizations ch
           where ch.parent_id = a.id
             and not exists (select 1 from public.service_entries e
                              where e.auth_id = ch.id)) as months_unrecorded
    from public.authorizations a
   where a.parent_id is null
)
select a.id as auth_id,
       a.client_id,
       a.number as auth_number,
       a.service_type,
       a.rate_type,
       a.status,
       case
         when a.status = 'Paid' then 'Paid, no invoice recorded'
         else 'No delivery recorded'
       end as the_case,
       coalesce(m.amount, 0::numeric) as amount,
       coalesce(a.received_on, a.start_date) as since,
       public.practice_today() - coalesce(a.received_on, a.start_date) as days_waiting,
       d.months,
       d.months_unrecorded
  from public.authorizations a
  join delivery d on d.id = a.id
  left join the_amounts m on m.auth_id = a.id
 where
   -- Live and nothing recorded against it.
   (a.status in ('Authorized', 'Due', 'Submitted') and not d.recorded)
   -- Or paid with no invoice on file. Three of these were reading a figure the
   -- flat-fee fallback invented, which is exactly what hid them.
   or (a.status = 'Paid'
       and exists (select 1 from public.payments p where p.auth_id = a.id)
       and not exists (select 1 from public.invoices i where i.auth_id = a.id))
 order by days_waiting desc;

revoke all on public.delivery_not_recorded from anon, authenticated;
grant select on public.delivery_not_recorded to authenticated;
alter view public.delivery_not_recorded set (security_invoker = true);

/*
 * The proofs. Each asks the records or the catalog, never the thing it checks.
 */
do $proof$
declare
  v_bad     bigint;
  v_auth    uuid;
  v_records numeric;
  v_view    numeric;
  v_first   integer;
  v_last    integer;
  v_privs   text;
begin
  -- 1. The copy agreed, which is what makes dropping it behaviour-preserving.
  --    Asked of `paid_amount` against the payments, so it is the old stored
  --    value being held to the records and not the new view agreeing with
  --    itself.
  select count(*) into v_bad
    from public.authorizations a
   where coalesce(a.paid_amount, 0::numeric)
         is distinct from coalesce((select sum(p.amount) from public.payments p
                                     where p.auth_id = a.id), 0::numeric);
  if v_bad <> 0 then
    raise exception 'received is not behaviour-preserving: % authorizations where paid_amount and the payments disagree', v_bad;
  end if;
  raise notice 'received: the stored copy agreed with the payments on every authorization';

  -- 2. Every row's money now comes from the money records.
  select count(*) into v_bad
    from public.authorization_economics e
   where e.received is distinct from coalesce((select sum(p.amount) from public.payments p
                                                where p.auth_id = e.auth_id), 0::numeric)
      or e.invoiced is distinct from coalesce((select sum(i.amount) from public.invoices i
                                                where i.auth_id = e.auth_id and i.amount is not null), 0::numeric)
      or e.outstanding is distinct from greatest(
           coalesce((select sum(i.amount) from public.invoices i
                      where i.auth_id = e.auth_id and i.amount is not null), 0::numeric)
           - coalesce((select sum(p.amount) from public.payments p
                        where p.auth_id = e.auth_id), 0::numeric), 0::numeric);
  if v_bad <> 0 then
    raise exception '% rows where the view and the money records disagree', v_bad;
  end if;
  raise notice 'the view and the money records agree on every authorization';

  -- 3. Status is out of the arithmetic, and the records come first.
  --
  --    The "not a bill" branch is kept and moved below them rather than
  --    deleted (owner, 28 December 2026): deleting it hands a coaching parent
  --    its whole ceiling the week its months start carrying logged hours, and
  --    bills seven hundred for two hundred of work. What this asks is the
  --    thing that was actually wanted - that no parent carrying invoices is
  --    reported as not a bill.
  select count(*) into v_bad
    from public.authorization_amount_for(array(select id from public.authorizations)) m
    join public.invoices i on i.auth_id = m.auth_id and i.amount is not null
   where m.basis = 'Not a bill';
  if v_bad <> 0 then
    raise exception '% parent(s) carrying invoices are still reported as not a bill', v_bad;
  end if;

  --    And a parent reads nothing only when there is nothing on it to read:
  --    no invoice, no logged hours, no flat fee.
  select count(*) into v_bad
    from public.authorization_amount_for(array(select id from public.authorizations)) m
    join public.authorizations a on a.id = m.auth_id
   where m.basis = 'Not a bill'
     and (exists (select 1 from public.invoices i where i.auth_id = a.id and i.amount is not null)
          or exists (select 1 from public.service_entries e where e.auth_id = a.id and not e.non_billable)
          or a.rate_type = 'Flat Fee');
  if v_bad <> 0 then
    raise exception '% parent(s) read nothing while carrying a record that says otherwise', v_bad;
  end if;

  select a.id into v_auth
    from public.authorizations a
   where exists (select 1 from public.authorizations c where c.parent_id = a.id)
     and exists (select 1 from public.invoices i where i.auth_id = a.id and i.amount is not null)
   limit 1;
  if v_auth is null then
    raise exception 'no coaching parent carrying invoices to ask with';
  end if;

  select sum(i.amount) into v_records
    from public.invoices i where i.auth_id = v_auth and i.amount is not null;
  select e.invoiced into v_view
    from public.authorization_economics e where e.auth_id = v_auth;
  if v_view is distinct from round(v_records, 2) then
    raise exception 'a coaching parent reports % invoiced against % on file', v_view, v_records;
  end if;
  raise notice 'a coaching parent carrying invoices now reports them: %', v_view;

  -- 4. The standing list. One row per thing to act on, the tail leading, and
  --    the paid-with-no-invoice case present.
  select count(*) into v_bad
    from public.delivery_not_recorded d
    join public.authorizations a on a.id = d.auth_id
   where a.parent_id is not null;
  if v_bad <> 0 then
    raise exception '% monthly children have their own row on the list', v_bad;
  end if;

  select count(*) into v_bad
    from public.delivery_not_recorded d where d.the_case = 'Paid, no invoice recorded';
  if v_bad = 0 then
    raise exception 'the paid-with-no-invoice case is on the list and found nothing';
  end if;
  raise notice 'the list surfaces % paid with no invoice recorded', v_bad;

  select d.days_waiting into v_first from public.delivery_not_recorded d limit 1;
  select min(d.days_waiting) into v_last from public.delivery_not_recorded d;
  if v_first is distinct from (select max(d2.days_waiting) from public.delivery_not_recorded d2) then
    raise exception 'the list does not lead with its tail: first row waits % days, the oldest %',
      v_first, (select max(d2.days_waiting) from public.delivery_not_recorded d2);
  end if;
  raise notice 'the list leads with the oldest: % days, shortest wait % days', v_first, v_last;

  -- 5. The new view's privileges, read back from the catalog rather than
  --    inferred from the grants above.
  select coalesce(string_agg(g.grantee || ':' || g.privilege_type, ' ' order by g.grantee, g.privilege_type), 'none')
    into v_privs
    from information_schema.role_table_grants g
   where g.table_schema = 'public' and g.table_name = 'delivery_not_recorded'
     and g.grantee in ('anon', 'authenticated');
  if v_privs is distinct from 'authenticated:SELECT' then
    raise exception 'the standing list is not closed as asked: %', v_privs;
  end if;

  if coalesce((select option_value from pg_options_to_table(c.reloptions)
                where option_name = 'security_invoker'), '') <> 'true'
     from pg_class c
     join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
    where c.relname = 'delivery_not_recorded' then
    raise exception 'the standing list does not run as its caller';
  end if;
  raise notice 'the standing list: authenticated reads it, anon cannot, and it runs as its caller';

  -- 6. The money view is still the caller's, and still answers nothing to a
  --    caller with no staff row.
  --
  --    This is the half of 0475 that this migration could undo without saying
  --    so: the rewrite above stops calling `authorization_amount_for` per row,
  --    and that call was what emptied the view for a seatless caller before
  --    the option went on. If `create or replace view` dropped the option, the
  --    whole of the practice's money would be readable by anybody signed in,
  --    and nothing else here would notice.
  declare
    v_inv  text;
    v_gone uuid;
    v_rand uuid := gen_random_uuid();
    v_seat uuid;
    n      bigint;
    n_seat bigint;
  begin
    select coalesce((select option_value from pg_options_to_table(c.reloptions)
                      where option_name = 'security_invoker'), 'not set')
      into v_inv
      from pg_class c
     where c.oid = 'public.authorization_economics'::regclass;
    if v_inv is distinct from 'true' then
      raise exception 'the money view is not the caller''s any more - security_invoker is %', v_inv;
    end if;

    select s.user_id into v_seat from public.staff s
     where s.active and s.role not in ('Admin', 'Billing') and s.user_id is not null limit 1;
    select u.id into v_gone from auth.users u
     where not exists (select 1 from public.staff s where s.user_id = u.id and s.active) limit 1;

    foreach v_rand in array array_remove(array[v_gone, v_rand], null)
    loop
      perform set_config('request.jwt.claims',
        json_build_object('sub', v_rand, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) into n from public.authorization_economics;
      perform set_config('role', 'postgres', true);
      if n <> 0 then
        raise exception 'a signed-in caller with no staff row reads % row(s) of the practice''s money', n;
      end if;
    end loop;

    if v_seat is not null then
      perform set_config('request.jwt.claims',
        json_build_object('sub', v_seat, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) into n_seat from public.authorization_economics;
      select count(*) into n from public.authorizations;
      perform set_config('role', 'postgres', true);
      if n_seat is distinct from n then
        raise exception 'the money view returns % rows to a staff seat and authorizations returns % - the rewrite changed who sees what', n_seat, n;
      end if;
    end if;
    perform set_config('request.jwt.claims', null, true);
    raise notice 'the money view is still the caller''s: a staff seat reads % row(s) and a seatless caller reads none', n_seat;
  end;
end
$proof$;

select public.claim_migration('0472_the_money_reads_the_records.sql', '4c44960e9bddea76b6a69d61e1e8adf75a3bf3f311444908cc0873d78bf58749');

rollback;
