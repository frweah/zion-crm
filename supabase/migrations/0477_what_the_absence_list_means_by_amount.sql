-- 0477 - what the absence list means by amount
--
-- Six authorizations on the absence list read $0. Each is an hourly Job
-- Coaching parent whose delivery is carried by its months, and
-- `authorization_amount_for` answers 0 for exactly that shape - deliberately,
-- so that a parent and its children are never counted twice in one total.
--
-- On this list they cannot be counted twice. Every row is a parent; a month
-- has never appeared on it; the months are carried as two counts beside the
-- row. So the 0 is not a safeguard here, it is a wrong number on a screen a
-- person reads to find money nobody has billed for - and it is wrong in the
-- direction that hides work.
--
-- MEASURED BEFORE IT WAS WRITTEN, not reasoned from the schema. All six
-- parents carry both their own rate and their own total_hours - 180 hours
-- between them - and all twelve of their month rows carry a rate and no hours
-- at all. The owner checked the same records himself before ruling. So the
-- figure is the parent's own, the second branch below is for records the
-- practice has not made yet, and nothing is prorated.
--
-- WHAT IT CHANGES: the six rows total $8,100, and the money line under the
-- list goes from $34,500 to $42,600. The row count does not move: these rows
-- were already on the list, saying zero.
--
-- WHY HERE AND NOT IN THE FUNCTION: four other functions and two other views
-- read `authorization_amount_for`, and in a total its 0 is right. What this
-- list means by "amount" is its own question, and the answer belongs where the
-- question is asked.
--
-- Tolerates the old code: a view's shape does not change - the same twelve
-- columns, the same types - and the screen already draws this column. A value
-- changing is not a refusal; nothing can fail against it.

begin;

create or replace view public.delivery_not_recorded as
with the_amounts as (
  -- `basis` comes with the amount now, because one of its five answers is the
  -- reason this list reported zero for six real authorizations.
  select m.auth_id, m.amount, m.basis
    from public.authorization_amount_for(array(select id from public.authorizations)) m
), delivery as (
  select a.id,
         case
           when (select count(*) from public.authorizations ch where ch.parent_id = a.id) > 0
             then not exists (select 1
                                from public.authorizations ch
                               where ch.parent_id = a.id
                                 and not exists (select 1
                                                   from public.service_entries e
                                                  where e.auth_id = ch.id))
           when a.rate_type = 'Flat Fee'
             then exists (select 1
                            from public.completions c
                           where c.auth_id = a.id
                             and c.completion is not null)
           else exists (select 1
                          from public.service_entries e
                         where e.auth_id = a.id)
         end as recorded,
         (select count(*) from public.authorizations ch where ch.parent_id = a.id) as months,
         (select count(*)
            from public.authorizations ch
           where ch.parent_id = a.id
             and not exists (select 1 from public.service_entries e where e.auth_id = ch.id)) as months_unrecorded
    from public.authorizations a
   where a.parent_id is null
)
select a.id as auth_id,
       a.client_id,
       a.number as auth_number,
       a.service_type,
       a.rate_type,
       a.status,
       case when a.status = 'Paid' then 'Paid, no invoice recorded'
            else 'No delivery recorded' end as the_case,
       -- What AMOUNT means on this list, and it is not what it means in a
       -- total: the money this authorization represents that has no delivery
       -- recorded behind it.
       --
       -- `authorization_amount_for` answers 0, basis 'Not a bill', for an
       -- hourly parent whose months carry the delivery. That is right wherever
       -- a parent and its children can both appear in one sum - it stops the
       -- same money being counted twice. On THIS list the children never
       -- appear: every row is a parent, and the months are carried as a count
       -- beside it. So there is no double count to avoid and the 0 is simply
       -- wrong, which is why the fix is here and not in the function - four
       -- other functions and two other views read it.
       --
       -- Which figure, asked of the records rather than chosen: if the parent
       -- carries its own hours, the parent's own authorized figure is the
       -- amount. If it carries none, the amount is the sum of the ceilings of
       -- the months with nothing recorded against them. Nothing prorated and
       -- nothing inferred from a ratio - a part-recorded parent stands at its
       -- whole figure with "4 of 7 months unrecorded" beside it.
       case
         when m.basis = 'Not a bill'
           then case
                  when coalesce(a.total_hours, 0) > 0
                    then round(coalesce(a.rate, 0) * a.total_hours, 2)
                  else coalesce((select round(sum(coalesce(ch.rate, a.rate, 0) * coalesce(ch.total_hours, 0)), 2)
                                   from public.authorizations ch
                                  where ch.parent_id = a.id
                                    and not exists (select 1
                                                      from public.service_entries e
                                                     where e.auth_id = ch.id)), 0)
                end
         else coalesce(m.amount, 0::numeric)
       end as amount,
       coalesce(a.received_on, a.start_date) as since,
       public.practice_today() - coalesce(a.received_on, a.start_date) as days_waiting,
       d.months,
       d.months_unrecorded
  from public.authorizations a
  join delivery d on d.id = a.id
  left join the_amounts m on m.auth_id = a.id
 where (a.status = any (array['Authorized', 'Due', 'Submitted'])) and not d.recorded
    or a.status = 'Paid'
       and exists (select 1 from public.payments p where p.auth_id = a.id)
       and not exists (select 1 from public.invoices i where i.auth_id = a.id)
 order by public.practice_today() - coalesce(a.received_on, a.start_date) desc;

-- A replace is not promised to carry a reloption, so security_invoker is set
-- again rather than assumed, and read back from the catalog below. The grants
-- go the same way: revoke all, then only what the object needs.
alter view public.delivery_not_recorded set (security_invoker = true);

revoke all on public.delivery_not_recorded from anon, authenticated;
grant select on public.delivery_not_recorded to authenticated;

do $catalog$
declare
  v_inv text;
  v_bad text;
begin
  select coalesce((select option_value from pg_options_to_table(c.reloptions)
                    where option_name = 'security_invoker'), 'not set')
    into v_inv
    from pg_class c
   where c.oid = 'public.delivery_not_recorded'::regclass;
  if v_inv is distinct from 'true' then
    raise exception 'the view runs as its owner: security_invoker = %', v_inv;
  end if;

  select string_agg(p, ', ')
    into v_bad
    from unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
   where has_table_privilege('authenticated', 'public.delivery_not_recorded', p);
  if v_bad is not null then
    raise exception 'authenticated holds % on a list it only reads', v_bad;
  end if;
  if not has_table_privilege('authenticated', 'public.delivery_not_recorded', 'SELECT') then
    raise exception 'authenticated cannot read the list the screen draws';
  end if;
  if has_table_privilege('anon', 'public.delivery_not_recorded', 'SELECT') then
    raise exception 'anon can read the list';
  end if;

  raise notice 'the view is the caller''s, a seat holds SELECT alone, and anon holds nothing';
end $catalog$;

do $proof$
declare
  v_zero   int;
  v_total  numeric;
begin
  select count(*) into v_zero
    from public.delivery_not_recorded
   where amount = 0 and months > 0 and rate_type is distinct from 'Flat Fee';
  if v_zero <> 0 then
    raise exception '% hourly parent(s) with months still read zero', v_zero;
  end if;

  select coalesce(sum(amount), 0) into v_total from public.delivery_not_recorded;
  raise notice 'the list totals % across % row(s)', v_total, (select count(*) from public.delivery_not_recorded);
end $proof$;

select public.claim_migration('0477_what_the_absence_list_means_by_amount.sql', '789f2e0c1480663a02c3845b1090ed9356a2cf9e50c1f03c6601885308e4b35f');

commit;
