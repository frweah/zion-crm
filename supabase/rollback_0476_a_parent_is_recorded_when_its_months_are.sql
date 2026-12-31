-- Rollback for 0476 - a parent is recorded when its months are
--
-- Returns `delivery_not_recorded` to the test it carried before: "an entry
-- exists anywhere under this parent". Under that test a seven-month parent
-- with one month logged leaves the list entirely, and six-sevenths of what it
-- is worth goes invisible. Only run this if 0476 broke something; what the old
-- test hides is real.

begin;

create or replace view public.delivery_not_recorded as
with the_amounts as (
  select m.auth_id, m.amount
    from public.authorization_amount_for(array(select id from public.authorizations)) m
), delivery as (
  select a.id,
         case
           when a.rate_type = 'Flat Fee'
             then exists (select 1
                            from public.completions c
                           where c.auth_id = a.id
                             and c.completion is not null)
           else exists (select 1
                          from public.service_entries e
                         where e.auth_id = a.id)
             or exists (select 1
                          from public.service_entries e
                          join public.authorizations ch on ch.id = e.auth_id
                         where ch.parent_id = a.id)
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

-- A replace is not promised to carry a reloption, so it is set again rather
-- than assumed, and read back from the catalog below rather than from this
-- file. The grants go back the same way: revoke all, then only what it needs.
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
    raise exception 'the view came back with security_invoker = %', v_inv;
  end if;

  select string_agg(p, ', ')
    into v_bad
    from unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
   where has_table_privilege('authenticated', 'public.delivery_not_recorded', p);
  if v_bad is not null then
    raise exception 'authenticated came back holding % on the view', v_bad;
  end if;
  if not has_table_privilege('authenticated', 'public.delivery_not_recorded', 'SELECT') then
    raise exception 'authenticated cannot read the view it is meant to read';
  end if;

  raise notice 'the old test is back, security_invoker is true, and a seat holds SELECT alone';
end $catalog$;

alter table public.migrations_applied disable trigger user;
delete from public.migrations_applied
 where name = '0476_a_parent_is_recorded_when_its_months_are.sql';
alter table public.migrations_applied enable trigger user;

commit;

-- Proves the fault is back rather than announcing it, in its own transaction so
-- the fixture never reaches the practice's records. A catalog read says the
-- view was replaced; only this says what it now answers.
begin;

-- The rehearsal, and only the rehearsal, is thrown away.
--
-- This file ended `rollback;` when it was written, which discarded the restore
-- above along with the fixtures below and left a file named "rollback_0476"
-- that rolls nothing back - and says `rolled back:` on its way out, which is
-- the half that would have cost an evening. A savepoint taken here undoes the
-- fixtures and nothing before them, so the proof runs against the restored
-- view and the restore is what commits.
savepoint rehearsal;

do $proof$
declare
  v_client uuid;
  v_parent uuid;
  v_month  uuid;
  v_seen   int;
begin
  insert into public.clients (name, stage)
       values ('ZQ0476 Fixture', 'Intake')
    returning id into v_client;

  insert into public.authorizations
         (client_id, number, service_type, rate_type, status, received_on, rate, total_hours)
       values (v_client, 'ZQ-0476-P', 'Job Coaching', 'Hourly', 'Authorized',
               public.practice_today() - 40, 45, 20)
    returning id into v_parent;

  insert into public.authorizations
         (client_id, parent_id, period, number, service_type, rate_type, status, received_on, rate, total_hours)
       values (v_client, v_parent, date_trunc('month', public.practice_today() - interval '1 month')::date, 'ZQ-0476-M1', 'Job Coaching', 'Hourly', 'Authorized',
               public.practice_today() - 40, 45, 10)
    returning id into v_month;

  insert into public.authorizations
         (client_id, parent_id, period, number, service_type, rate_type, status, received_on, rate, total_hours)
       values (v_client, v_parent, date_trunc('month', public.practice_today() - interval '2 month')::date, 'ZQ-0476-M2', 'Job Coaching', 'Hourly', 'Authorized',
               public.practice_today() - 40, 45, 10);

  -- One month of two recorded. Under the old test this parent leaves the list;
  -- under 0476 it stays on it saying "1 of 2 months".
  insert into public.service_entries (auth_id, date, hours)
       values (v_month, public.practice_today() - 5, 2);

  select count(*) into v_seen
    from public.delivery_not_recorded
   where auth_id = v_parent;

  if v_seen <> 0 then
    raise exception 'the old test is not back: the part-recorded parent is still on the list';
  end if;

  raise notice 'rolled back: a parent with one month of two recorded is invisible again';
end $proof$;

rollback to savepoint rehearsal;

commit;
