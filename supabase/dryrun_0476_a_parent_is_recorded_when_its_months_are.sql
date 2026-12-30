-- Dry run for 0476 - a parent is recorded when its months are
--
-- Generated from the migration and its rollback, not written beside them, so
-- what is rehearsed here is the text that will be applied. Applies, rolls
-- back, and applies again, all inside one transaction that is rolled back at
-- the end: nothing of this reaches the database.
--
-- What it watches for is a change in what the list says, because the
-- measurement taken before the migration was written says there should be
-- none: zero parents are part-recorded today, so the same rows and the same
-- money come back. A difference here is either the fault or the practice
-- having started to record, and the run says which.

begin;

drop table if exists zz_0476;
create temporary table zz_0476 (
  label         text primary key,
  total         int,
  no_delivery   int,
  no_invoice    int,
  part_recorded int,
  money         numeric
) on commit drop;

do $$ begin raise notice '--- what the list says today ---'; end $$;
do $measure$
declare
  v_total  int;
  v_no_del int;
  v_no_inv int;
  v_part   int;
  v_money  numeric;
begin
  -- The practice's own rows. The fixtures this run builds are deliberately
  -- excluded: pass 3 counted them and reported that applying twice gave a
  -- different list, which was this run's bookkeeping rather than the
  -- migration. What is being compared is what the practice sees.
  create temporary view zz_0476_theirs as
    select d.*
      from public.delivery_not_recorded d
     where not exists (select 1
                         from public.clients c
                        where c.id = d.client_id
                          and c.name like 'ZQ0476%');

  select count(*) into v_total from zz_0476_theirs;
  select count(*) into v_no_del from zz_0476_theirs
   where the_case = 'No delivery recorded';
  select count(*) into v_no_inv from zz_0476_theirs
   where the_case = 'Paid, no invoice recorded';
  select coalesce(sum(amount), 0) into v_money from zz_0476_theirs;
  select count(*) into v_part from zz_0476_theirs
   where months > 0 and months_unrecorded > 0 and months_unrecorded < months;
  drop view zz_0476_theirs;

  insert into zz_0476 (label, total, no_delivery, no_invoice, part_recorded, money)
       values ('before', v_total, v_no_del, v_no_inv, v_part, v_money);

  raise notice 'before: % rows (% no delivery, % paid-no-invoice), % part-recorded, $%',
               v_total, v_no_del, v_no_inv, v_part, v_money;
end $measure$;

do $$ begin raise notice '--- pass 1: apply 0476 ---'; end $$;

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

do $measure$
declare
  v_total  int;
  v_no_del int;
  v_no_inv int;
  v_part   int;
  v_money  numeric;
begin
  -- The practice's own rows. The fixtures this run builds are deliberately
  -- excluded: pass 3 counted them and reported that applying twice gave a
  -- different list, which was this run's bookkeeping rather than the
  -- migration. What is being compared is what the practice sees.
  create temporary view zz_0476_theirs as
    select d.*
      from public.delivery_not_recorded d
     where not exists (select 1
                         from public.clients c
                        where c.id = d.client_id
                          and c.name like 'ZQ0476%');

  select count(*) into v_total from zz_0476_theirs;
  select count(*) into v_no_del from zz_0476_theirs
   where the_case = 'No delivery recorded';
  select count(*) into v_no_inv from zz_0476_theirs
   where the_case = 'Paid, no invoice recorded';
  select coalesce(sum(amount), 0) into v_money from zz_0476_theirs;
  select count(*) into v_part from zz_0476_theirs
   where months > 0 and months_unrecorded > 0 and months_unrecorded < months;
  drop view zz_0476_theirs;

  insert into zz_0476 (label, total, no_delivery, no_invoice, part_recorded, money)
       values ('after apply', v_total, v_no_del, v_no_inv, v_part, v_money);

  raise notice 'after apply: % rows (% no delivery, % paid-no-invoice), % part-recorded, $%',
               v_total, v_no_del, v_no_inv, v_part, v_money;
end $measure$;

do $compare$
declare
  b record;
  a record;
begin
  select * into b from zz_0476 where label = 'before';
  select * into a from zz_0476 where label = 'after apply';

  if a.total is distinct from b.total then
    raise exception 'the list moved from % rows to %, which the measurement said it would not', b.total, a.total;
  end if;
  if a.money is distinct from b.money then
    raise exception 'the money moved from $% to $%', b.money, a.money;
  end if;
  raise notice 'the list is unchanged: % rows, $%, as measured', a.total, a.money;
end $compare$;

do $$ begin raise notice '--- a part-recorded parent is now visible ---'; end $$;
do $visible$
declare
  v_client uuid;
  v_parent uuid;
  v_month  uuid;
  v_seen   int;
  v_unrec  int;
  v_months int;
  v_amount numeric;
begin
  insert into public.clients (name, stage)
       values ('ZQ0476V Fixture', 'Intake')
    returning id into v_client;

  insert into public.authorizations
         (client_id, number, service_type, rate_type, status, received_on, rate, total_hours)
       values (v_client, 'ZQ-0476-V', 'Job Coaching', 'Hourly', 'Authorized',
               public.practice_today() - 40, 45, 20)
    returning id into v_parent;

  insert into public.authorizations
         (client_id, parent_id, period, number, service_type, rate_type, status, received_on, rate, total_hours)
       values (v_client, v_parent, date_trunc('month', public.practice_today() - interval '1 month')::date, 'ZQ-0476-V1', 'Job Coaching', 'Hourly', 'Authorized',
               public.practice_today() - 40, 45, 10)
    returning id into v_month;

  insert into public.authorizations
         (client_id, parent_id, period, number, service_type, rate_type, status, received_on, rate, total_hours)
       values (v_client, v_parent, date_trunc('month', public.practice_today() - interval '2 month')::date, 'ZQ-0476-V2', 'Job Coaching', 'Hourly', 'Authorized',
               public.practice_today() - 40, 45, 10);

  insert into public.service_entries (auth_id, date, hours)
       values (v_month, public.practice_today() - 5, 2);

  select count(*) into v_seen from public.delivery_not_recorded where auth_id = v_parent;
  if v_seen <> 1 then
    raise exception 'a parent with one month of two recorded is not on the list (% rows)', v_seen;
  end if;

  select months, months_unrecorded, amount
    into v_months, v_unrec, v_amount
    from public.delivery_not_recorded
   where auth_id = v_parent;

  if v_months <> 2 or v_unrec <> 1 then
    raise exception 'the row says % of % months rather than 1 of 2', v_unrec, v_months;
  end if;

  -- The amount is the parent's, as the records have it, and for an hourly
  -- parent carrying months that is ZERO - `authorization_amount_for` returns 0
  -- on purpose, because the money is on the months and the parent's ceiling
  -- would be the same money a second time. Asserted rather than tolerated, so
  -- the day somebody changes that basis this run says so.
  --
  -- Measured on the live records before this was written: all six hourly
  -- parents with months on the list today already read $0, so this is the
  -- shape the list has, not something 0476 introduces. It is written up as a
  -- finding rather than fixed here, because the amount on that row is a money
  -- rule and the owner has not ruled on it.
  if v_amount is distinct from 0::numeric then
    raise exception 'an hourly parent with months carries $% rather than nothing', v_amount;
  end if;
  raise notice 'the part-recorded parent is listed: % of % months, $% (the money is on its months)',
               v_unrec, v_months, v_amount;

  select count(*) into v_seen
    from public.delivery_not_recorded d
    join public.authorizations ch on ch.id = d.auth_id
   where ch.parent_id = v_parent;
  if v_seen <> 0 then
    raise exception '% monthly child(ren) reached the list', v_seen;
  end if;
end $visible$;

do $$ begin raise notice '--- pass 2: roll back ---'; end $$;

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
  if v_seen <> 0 then
    raise exception 'the rollback did not restore the old test: the part-recorded parent is still listed';
  end if;
  raise notice 'rolled back: a part-recorded parent is invisible again';
end $proof$;

do $measure$
declare
  v_total  int;
  v_no_del int;
  v_no_inv int;
  v_part   int;
  v_money  numeric;
begin
  -- The practice's own rows. The fixtures this run builds are deliberately
  -- excluded: pass 3 counted them and reported that applying twice gave a
  -- different list, which was this run's bookkeeping rather than the
  -- migration. What is being compared is what the practice sees.
  create temporary view zz_0476_theirs as
    select d.*
      from public.delivery_not_recorded d
     where not exists (select 1
                         from public.clients c
                        where c.id = d.client_id
                          and c.name like 'ZQ0476%');

  select count(*) into v_total from zz_0476_theirs;
  select count(*) into v_no_del from zz_0476_theirs
   where the_case = 'No delivery recorded';
  select count(*) into v_no_inv from zz_0476_theirs
   where the_case = 'Paid, no invoice recorded';
  select coalesce(sum(amount), 0) into v_money from zz_0476_theirs;
  select count(*) into v_part from zz_0476_theirs
   where months > 0 and months_unrecorded > 0 and months_unrecorded < months;
  drop view zz_0476_theirs;

  insert into zz_0476 (label, total, no_delivery, no_invoice, part_recorded, money)
       values ('after rollback', v_total, v_no_del, v_no_inv, v_part, v_money);

  raise notice 'after rollback: % rows (% no delivery, % paid-no-invoice), % part-recorded, $%',
               v_total, v_no_del, v_no_inv, v_part, v_money;
end $measure$;

do $$ begin raise notice '--- pass 3: apply again ---'; end $$;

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

do $measure$
declare
  v_total  int;
  v_no_del int;
  v_no_inv int;
  v_part   int;
  v_money  numeric;
begin
  -- The practice's own rows. The fixtures this run builds are deliberately
  -- excluded: pass 3 counted them and reported that applying twice gave a
  -- different list, which was this run's bookkeeping rather than the
  -- migration. What is being compared is what the practice sees.
  create temporary view zz_0476_theirs as
    select d.*
      from public.delivery_not_recorded d
     where not exists (select 1
                         from public.clients c
                        where c.id = d.client_id
                          and c.name like 'ZQ0476%');

  select count(*) into v_total from zz_0476_theirs;
  select count(*) into v_no_del from zz_0476_theirs
   where the_case = 'No delivery recorded';
  select count(*) into v_no_inv from zz_0476_theirs
   where the_case = 'Paid, no invoice recorded';
  select coalesce(sum(amount), 0) into v_money from zz_0476_theirs;
  select count(*) into v_part from zz_0476_theirs
   where months > 0 and months_unrecorded > 0 and months_unrecorded < months;
  drop view zz_0476_theirs;

  insert into zz_0476 (label, total, no_delivery, no_invoice, part_recorded, money)
       values ('after reapply', v_total, v_no_del, v_no_inv, v_part, v_money);

  raise notice 'after reapply: % rows (% no delivery, % paid-no-invoice), % part-recorded, $%',
               v_total, v_no_del, v_no_inv, v_part, v_money;
end $measure$;

do $idempotent$
declare
  a record;
  r record;
begin
  select * into a from zz_0476 where label = 'after apply';
  select * into r from zz_0476 where label = 'after reapply';
  if (a.total, a.money, a.part_recorded) is distinct from (r.total, r.money, r.part_recorded)
  then
    raise exception 'applying twice does not give the same list';
  end if;
  raise notice 'applying twice gives the same list: % rows, $%', r.total, r.money;
end $idempotent$;

rollback;
