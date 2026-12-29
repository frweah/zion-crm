-- Dry run for 0475 — the money view is the caller's
--
-- Generated from the migration and its rollback, not written beside them, so
-- what is rehearsed here is what will be applied. Applies, rolls back, and
-- applies again, all inside one transaction that is rolled back at the end:
-- nothing of this reaches the database.

begin;

do $$ begin raise notice '--- pass 1: apply ---'; end $$;
drop table if exists zz_0475_before;

create temporary table zz_0475_before (
  label text primary key,
  rows  bigint,
  note  text
) on commit drop;

-- ── what the view says today ───────────────────────────────
do $before$
declare
  v_admin uuid; v_plain uuid; v_gone uuid; v_rand uuid := gen_random_uuid();
  r record; n bigint; v_cap bigint;
begin
  -- Read the ids as the owner, before any role switch: RLS hides `staff` from
  -- the seat being impersonated, so a probe that looks them up afterwards
  -- looks up nothing.
  select s.user_id into v_admin from public.staff s
   where s.active and s.role = 'Admin' and s.user_id is not null limit 1;
  select s.user_id into v_plain from public.staff s
   where s.active and s.role not in ('Admin', 'Billing') and s.user_id is not null limit 1;
  select u.id into v_gone from auth.users u
   where not exists (select 1 from public.staff s where s.user_id = u.id and s.active) limit 1;

  if v_admin is null or v_plain is null then
    raise exception 'no live Admin seat or no live non-billing staff seat to measure with';
  end if;

  for r in
    select * from (values
      ('a live Admin seat',                         v_admin, 'staff'),
      ('a live non-billing staff seat',             v_plain, 'staff'),
      ('a signed-in caller whose staff row is gone', v_gone,  'seatless'),
      ('a signed-in caller who was never staff',     v_rand,  'seatless')
    ) as t(label, uid, note)
  loop
    if r.uid is null then continue; end if;
    begin
      perform set_config('request.jwt.claims',
        json_build_object('sub', r.uid, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) into n from public.authorization_economics;
      perform set_config('role', 'postgres', true);
      insert into zz_0475_before values (r.label, n, r.note);
      raise notice 'before: % reads % row(s)', r.label, n;
    exception when others then
      perform set_config('role', 'postgres', true);
      insert into zz_0475_before values (r.label, -1, r.note);
      raise notice 'before: % is refused outright - %', r.label, sqlerrm;
    end;
  end loop;

  -- The two views that sit on this one, for the seats that use them.
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  select count(*) into n from public.billing_position;
  select count(*) into v_cap from public.staff_capacity;
  -- Back to the owner before writing: the scratch table is the owner's, and a
  -- seat cannot insert into it.
  perform set_config('role', 'postgres', true);
  insert into zz_0475_before values ('billing_position, Admin', n, 'staff');
  insert into zz_0475_before values ('staff_capacity, Admin', v_cap, 'staff');
  perform set_config('request.jwt.claims', null, true);
end $before$;

-- ── the change ─────────────────────────────────────────────
alter view public.authorization_economics set (security_invoker = true);

-- ── what it says now ───────────────────────────────────────
do $proof$
declare
  v_admin uuid; v_plain uuid; v_gone uuid; v_rand uuid := gen_random_uuid();
  r record; n bigint; v_before bigint; v_inv text; v_acl text;
  failures text[] := '{}';
begin
  select coalesce((select option_value from pg_options_to_table(c.reloptions)
                    where option_name = 'security_invoker'), 'not set'),
         array_to_string(c.relacl::text[], ' | ')
    into v_inv, v_acl
    from pg_class c
   where c.oid = 'public.authorization_economics'::regclass;

  -- Read back from the catalog, not from this file's own text.
  if v_inv is distinct from 'true' then
    failures := failures || format('FAILED: the view is not the caller''s - security_invoker is %s', v_inv)::text;
  else
    raise notice 'ok  the view is read with the caller''s own rights';
  end if;

  -- Asked of the catalog, one privilege at a time. The first version of this
  -- matched the ACL string with LIKE and called a correct grant wrong, because
  -- `_` in a LIKE pattern matches the slash before the grantor.
  declare
    v_priv text;
    v_held text[] := '{}';
  begin
    foreach v_priv in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']
    loop
      begin
        if has_table_privilege('authenticated', 'public.authorization_economics'::regclass, v_priv) then
          v_held := v_held || v_priv;
        end if;
      exception when others then
        null; -- a privilege name this server does not know is not one it holds
      end;
    end loop;
    if v_held = array['SELECT']::text[] then
      raise notice 'ok  a seat holds SELECT on it and nothing else';
    else
      failures := failures || format(
        'FAILED: a seat holds %s on the view, and should hold SELECT alone', array_to_string(v_held, ', '))::text;
    end if;
  end;

  select s.user_id into v_admin from public.staff s
   where s.active and s.role = 'Admin' and s.user_id is not null limit 1;
  select s.user_id into v_plain from public.staff s
   where s.active and s.role not in ('Admin', 'Billing') and s.user_id is not null limit 1;
  select u.id into v_gone from auth.users u
   where not exists (select 1 from public.staff s where s.user_id = u.id and s.active) limit 1;

  for r in
    select * from (values
      ('a live Admin seat',                         v_admin, 'staff'),
      ('a live non-billing staff seat',             v_plain, 'staff'),
      ('a signed-in caller whose staff row is gone', v_gone,  'seatless'),
      ('a signed-in caller who was never staff',     v_rand,  'seatless')
    ) as t(label, uid, note)
  loop
    if r.uid is null then continue; end if;
    begin
      perform set_config('request.jwt.claims',
        json_build_object('sub', r.uid, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) into n from public.authorization_economics;
      perform set_config('role', 'postgres', true);
    exception when others then
      perform set_config('role', 'postgres', true);
      n := -1;
      raise notice 'after: % is refused outright - %', r.label, sqlerrm;
    end;

    select b.rows into v_before from zz_0475_before b where b.label = r.label;

    if r.note = 'staff' then
      -- A staff count that moves is the thing that must not happen, and it is
      -- reported rather than accommodated.
      if n is distinct from v_before then
        failures := failures || format(
          'FAILED: %s read %s row(s) before and %s after - a staff seat lost or gained rows',
          r.label, v_before, n)::text;
      else
        raise notice 'ok  % reads the same % row(s) it read before', r.label, n;
      end if;
    else
      if n <> 0 then
        failures := failures || format(
          'FAILED: %s reads %s row(s) of the practice''s money', r.label, n)::text;
      else
        raise notice 'ok  % reads nothing', r.label;
      end if;
    end if;
  end loop;

  -- The two views on top of it answer their seat as they did.
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  select count(*) into n from public.billing_position;
  perform set_config('role', 'postgres', true);
  select b.rows into v_before from zz_0475_before b where b.label = 'billing_position, Admin';
  if n is distinct from v_before then
    failures := failures || format('FAILED: billing_position read %s before and %s after', v_before, n)::text;
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  select count(*) into n from public.staff_capacity;
  perform set_config('role', 'postgres', true);
  select b.rows into v_before from zz_0475_before b where b.label = 'staff_capacity, Admin';
  if n is distinct from v_before then
    failures := failures || format('FAILED: staff_capacity read %s before and %s after', v_before, n)::text;
  else
    raise notice 'ok  billing_position and staff_capacity answer their seat as they did';
  end if;

  -- And the wall is now a policy rather than a join. What the view returns is
  -- what `authorizations_read` returns, so this asks the table directly.
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_plain, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  select count(*) into n from public.authorizations;
  perform set_config('role', 'postgres', true);
  select b.rows into v_before from zz_0475_before b where b.label = 'a live non-billing staff seat';
  if n is distinct from v_before then
    failures := failures || format(
      'FAILED: the view returns %s rows to a staff seat but the table returns %s - something other than the policy is deciding',
      v_before, n)::text;
  end if;

  if v_gone is not null then
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_gone, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    select count(*) into n from public.authorizations;
    perform set_config('role', 'postgres', true);
    if n <> 0 then
      failures := failures || format('FAILED: a seatless seat reads %s row(s) of authorizations itself', n)::text;
    else
      raise notice 'ok  the view answers what authorizations_read answers, to both seats';
    end if;
  end if;

  perform set_config('request.jwt.claims', null, true);

  if array_length(failures, 1) > 0 then
    raise exception E'\n%', array_to_string(failures, E'\n');
  end if;
end $proof$;

select public.claim_migration('0475_the_money_view_is_the_callers.sql', 'cada6ef54bb538daea47daf2de5e370d941c62364185ec9e5195cfbaa7f2fc6f');

do $$ begin raise notice '--- rollback ---'; end $$;
alter view public.authorization_economics reset (security_invoker);

do $rollback$
declare
  v_inv text;
begin
  select coalesce((select option_value from pg_options_to_table(c.reloptions)
                    where option_name = 'security_invoker'), 'not set')
    into v_inv
    from pg_class c
   where c.oid = 'public.authorization_economics'::regclass;

  if v_inv <> 'not set' then
    raise exception 'the view still carries security_invoker = %', v_inv;
  end if;

  -- What this means, said plainly rather than measured: the view is read with
  -- its owner's rights again, so `authorizations_read` does not apply to it,
  -- and the only thing keeping a seatless caller out is the inner join to
  -- `authorization_amount_for` happening to return them nothing. Reading the
  -- view here would show that join still working and prove nothing.
  -- `verify_the_money_view_is_the_callers` is what fails from here.
  raise notice 'rolled back: the view runs as its owner again, and the wall is an inner join';
end $rollback$;

-- The ledger is forward-only, so the row has to be removed with the trigger
-- stood down, or this migration can never be applied again.
alter table public.migrations_applied disable trigger user;
delete from public.migrations_applied
 where name = '0475_the_money_view_is_the_callers.sql';
alter table public.migrations_applied enable trigger user;

do $$ begin raise notice '--- pass 2: apply again ---'; end $$;
drop table if exists zz_0475_before;

create temporary table zz_0475_before (
  label text primary key,
  rows  bigint,
  note  text
) on commit drop;

-- ── what the view says today ───────────────────────────────
do $before$
declare
  v_admin uuid; v_plain uuid; v_gone uuid; v_rand uuid := gen_random_uuid();
  r record; n bigint; v_cap bigint;
begin
  -- Read the ids as the owner, before any role switch: RLS hides `staff` from
  -- the seat being impersonated, so a probe that looks them up afterwards
  -- looks up nothing.
  select s.user_id into v_admin from public.staff s
   where s.active and s.role = 'Admin' and s.user_id is not null limit 1;
  select s.user_id into v_plain from public.staff s
   where s.active and s.role not in ('Admin', 'Billing') and s.user_id is not null limit 1;
  select u.id into v_gone from auth.users u
   where not exists (select 1 from public.staff s where s.user_id = u.id and s.active) limit 1;

  if v_admin is null or v_plain is null then
    raise exception 'no live Admin seat or no live non-billing staff seat to measure with';
  end if;

  for r in
    select * from (values
      ('a live Admin seat',                         v_admin, 'staff'),
      ('a live non-billing staff seat',             v_plain, 'staff'),
      ('a signed-in caller whose staff row is gone', v_gone,  'seatless'),
      ('a signed-in caller who was never staff',     v_rand,  'seatless')
    ) as t(label, uid, note)
  loop
    if r.uid is null then continue; end if;
    begin
      perform set_config('request.jwt.claims',
        json_build_object('sub', r.uid, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) into n from public.authorization_economics;
      perform set_config('role', 'postgres', true);
      insert into zz_0475_before values (r.label, n, r.note);
      raise notice 'before: % reads % row(s)', r.label, n;
    exception when others then
      perform set_config('role', 'postgres', true);
      insert into zz_0475_before values (r.label, -1, r.note);
      raise notice 'before: % is refused outright - %', r.label, sqlerrm;
    end;
  end loop;

  -- The two views that sit on this one, for the seats that use them.
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  select count(*) into n from public.billing_position;
  select count(*) into v_cap from public.staff_capacity;
  -- Back to the owner before writing: the scratch table is the owner's, and a
  -- seat cannot insert into it.
  perform set_config('role', 'postgres', true);
  insert into zz_0475_before values ('billing_position, Admin', n, 'staff');
  insert into zz_0475_before values ('staff_capacity, Admin', v_cap, 'staff');
  perform set_config('request.jwt.claims', null, true);
end $before$;

-- ── the change ─────────────────────────────────────────────
alter view public.authorization_economics set (security_invoker = true);

-- ── what it says now ───────────────────────────────────────
do $proof$
declare
  v_admin uuid; v_plain uuid; v_gone uuid; v_rand uuid := gen_random_uuid();
  r record; n bigint; v_before bigint; v_inv text; v_acl text;
  failures text[] := '{}';
begin
  select coalesce((select option_value from pg_options_to_table(c.reloptions)
                    where option_name = 'security_invoker'), 'not set'),
         array_to_string(c.relacl::text[], ' | ')
    into v_inv, v_acl
    from pg_class c
   where c.oid = 'public.authorization_economics'::regclass;

  -- Read back from the catalog, not from this file's own text.
  if v_inv is distinct from 'true' then
    failures := failures || format('FAILED: the view is not the caller''s - security_invoker is %s', v_inv)::text;
  else
    raise notice 'ok  the view is read with the caller''s own rights';
  end if;

  -- Asked of the catalog, one privilege at a time. The first version of this
  -- matched the ACL string with LIKE and called a correct grant wrong, because
  -- `_` in a LIKE pattern matches the slash before the grantor.
  declare
    v_priv text;
    v_held text[] := '{}';
  begin
    foreach v_priv in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']
    loop
      begin
        if has_table_privilege('authenticated', 'public.authorization_economics'::regclass, v_priv) then
          v_held := v_held || v_priv;
        end if;
      exception when others then
        null; -- a privilege name this server does not know is not one it holds
      end;
    end loop;
    if v_held = array['SELECT']::text[] then
      raise notice 'ok  a seat holds SELECT on it and nothing else';
    else
      failures := failures || format(
        'FAILED: a seat holds %s on the view, and should hold SELECT alone', array_to_string(v_held, ', '))::text;
    end if;
  end;

  select s.user_id into v_admin from public.staff s
   where s.active and s.role = 'Admin' and s.user_id is not null limit 1;
  select s.user_id into v_plain from public.staff s
   where s.active and s.role not in ('Admin', 'Billing') and s.user_id is not null limit 1;
  select u.id into v_gone from auth.users u
   where not exists (select 1 from public.staff s where s.user_id = u.id and s.active) limit 1;

  for r in
    select * from (values
      ('a live Admin seat',                         v_admin, 'staff'),
      ('a live non-billing staff seat',             v_plain, 'staff'),
      ('a signed-in caller whose staff row is gone', v_gone,  'seatless'),
      ('a signed-in caller who was never staff',     v_rand,  'seatless')
    ) as t(label, uid, note)
  loop
    if r.uid is null then continue; end if;
    begin
      perform set_config('request.jwt.claims',
        json_build_object('sub', r.uid, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) into n from public.authorization_economics;
      perform set_config('role', 'postgres', true);
    exception when others then
      perform set_config('role', 'postgres', true);
      n := -1;
      raise notice 'after: % is refused outright - %', r.label, sqlerrm;
    end;

    select b.rows into v_before from zz_0475_before b where b.label = r.label;

    if r.note = 'staff' then
      -- A staff count that moves is the thing that must not happen, and it is
      -- reported rather than accommodated.
      if n is distinct from v_before then
        failures := failures || format(
          'FAILED: %s read %s row(s) before and %s after - a staff seat lost or gained rows',
          r.label, v_before, n)::text;
      else
        raise notice 'ok  % reads the same % row(s) it read before', r.label, n;
      end if;
    else
      if n <> 0 then
        failures := failures || format(
          'FAILED: %s reads %s row(s) of the practice''s money', r.label, n)::text;
      else
        raise notice 'ok  % reads nothing', r.label;
      end if;
    end if;
  end loop;

  -- The two views on top of it answer their seat as they did.
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  select count(*) into n from public.billing_position;
  perform set_config('role', 'postgres', true);
  select b.rows into v_before from zz_0475_before b where b.label = 'billing_position, Admin';
  if n is distinct from v_before then
    failures := failures || format('FAILED: billing_position read %s before and %s after', v_before, n)::text;
  end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  select count(*) into n from public.staff_capacity;
  perform set_config('role', 'postgres', true);
  select b.rows into v_before from zz_0475_before b where b.label = 'staff_capacity, Admin';
  if n is distinct from v_before then
    failures := failures || format('FAILED: staff_capacity read %s before and %s after', v_before, n)::text;
  else
    raise notice 'ok  billing_position and staff_capacity answer their seat as they did';
  end if;

  -- And the wall is now a policy rather than a join. What the view returns is
  -- what `authorizations_read` returns, so this asks the table directly.
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_plain, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  select count(*) into n from public.authorizations;
  perform set_config('role', 'postgres', true);
  select b.rows into v_before from zz_0475_before b where b.label = 'a live non-billing staff seat';
  if n is distinct from v_before then
    failures := failures || format(
      'FAILED: the view returns %s rows to a staff seat but the table returns %s - something other than the policy is deciding',
      v_before, n)::text;
  end if;

  if v_gone is not null then
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_gone, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    select count(*) into n from public.authorizations;
    perform set_config('role', 'postgres', true);
    if n <> 0 then
      failures := failures || format('FAILED: a seatless seat reads %s row(s) of authorizations itself', n)::text;
    else
      raise notice 'ok  the view answers what authorizations_read answers, to both seats';
    end if;
  end if;

  perform set_config('request.jwt.claims', null, true);

  if array_length(failures, 1) > 0 then
    raise exception E'\n%', array_to_string(failures, E'\n');
  end if;
end $proof$;

select public.claim_migration('0475_the_money_view_is_the_callers.sql', 'cada6ef54bb538daea47daf2de5e370d941c62364185ec9e5195cfbaa7f2fc6f');

rollback;
