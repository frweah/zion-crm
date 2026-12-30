-- 0476 - a parent is recorded when its months are, not when any of them is
--
-- `delivery_not_recorded` asked "does an entry exist anywhere under this
-- parent". A Job Coaching authorization seven months long with one month
-- logged answered yes and left the list, taking six unrecorded months and the
-- whole of its amount with it. The owner ruled on 29 December that the test is
-- `months_unrecorded > 0`, which is what he had ruled on 28 December when he
-- asked for one row per parent saying how many of its months have no delivery
-- recorded. The view already counts them; nothing read the count.
--
-- THE AMOUNT IS NOT PRORATED. The parent's amount stands as the records have
-- it and the row says "6 of 7 months unrecorded" beside it. A prorated figure
-- would be a number the records do not contain, which is the whole of what
-- this property is for.
--
-- WHAT IT CHANGES TODAY: nothing. Measured before this was written - zero
-- parents are part-recorded, so zero rows appear and zero drop, and the list
-- stays at 35. It widens the test, and the widening is for the records the
-- practice is about to make rather than the ones it has.
--
-- Tolerates the old code: a view's shape does not change - the same twelve
-- columns, the same types - so every reader of it carries on unchanged, and
-- the one screen that reads it already draws months_unrecorded.
--
-- The clause this drops - an entry under any child counting for the parent -
-- is dead as well as wrong: no parent carrying months has an entry of its
-- own, because `route_entry_to_month` puts an entry on the month its date
-- falls in. Checked against the live records, not reasoned from the trigger.

begin;

create or replace view public.delivery_not_recorded as
with the_amounts as (
  select m.auth_id, m.amount
    from public.authorization_amount_for(array(select id from public.authorizations)) m
), delivery as (
  select a.id,
         -- A parent with months is recorded only when every month is. A parent
         -- with none is recorded on its own terms: a completion date where the
         -- money is a flat fee, an entry where it is hourly.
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
       coalesce(m.amount, 0::numeric) as amount,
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
-- go the same way: revoke all, then only what the object needs. A view arrives
-- writable and granted to every seat, and the migration's own text is not
-- evidence of what the catalog holds.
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

select public.claim_migration('0476_a_parent_is_recorded_when_its_months_are.sql', '65b0057276c0e23336152443210cb9bbcf7b8e8a87453adf98ff9481b80812c8');

commit;
