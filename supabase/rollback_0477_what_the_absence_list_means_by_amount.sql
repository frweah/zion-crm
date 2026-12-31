-- Rollback for 0477 - what the absence list means by amount
--
-- Puts the six hourly parents whose months carry their delivery back to $0 on
-- the absence list, and the money line back to $34,500. Only run this if 0477
-- broke something: what it restores is a screen understating by $8,100 the
-- money nobody has billed for, in the direction that hides work.

begin;

create or replace view public.delivery_not_recorded as
with the_amounts as (
  select m.auth_id, m.amount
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

savepoint rehearsal;

do $proof$
declare
  v_client uuid;
  v_parent uuid;
  v_seen   numeric;
begin
  insert into public.clients (name, stage)
       values ('ZQ0477 Fixture', 'Intake')
    returning id into v_client;

  insert into public.authorizations
         (client_id, number, service_type, rate_type, status, received_on, rate, total_hours)
       values (v_client, 'ZQ-0477-P', 'Job Coaching', 'Hourly', 'Authorized',
               public.practice_today() - 40, 45, 20)
    returning id into v_parent;

  insert into public.authorizations
         (client_id, parent_id, period, number, service_type, rate_type, status, received_on, rate, total_hours)
       values (v_client, v_parent, date_trunc('month', public.practice_today() - interval '1 month')::date,
               'ZQ-0477-M1', 'Job Coaching', 'Hourly', 'Authorized', public.practice_today() - 40, 45, null);

  -- Under 0477 this parent is worth 45 x 20. Under the restored view it is
  -- worth nothing, which is the whole of what the rollback puts back.
  select amount into v_seen from public.delivery_not_recorded where auth_id = v_parent;
  if v_seen is distinct from 0::numeric then
    raise exception 'the old amount is not back: the parent reads % rather than 0', v_seen;
  end if;

  raise notice 'rolled back: an hourly parent carrying months reads zero again';
end $proof$;

rollback to savepoint rehearsal;

commit;
