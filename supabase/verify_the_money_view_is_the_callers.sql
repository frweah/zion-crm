-- Zion Vocational Rehab CRM — the money view is the caller's (0475)
--
-- `authorization_economics` grants SELECT to `authenticated`, which is what a
-- portal client is, and it reads `authorizations`, whose read policy is
-- `is_active_staff()`. A view that runs as its owner does not apply that
-- policy at all, so the only question is what else in the query happens to
-- filter.
--
-- Until 0475 the answer was an inner join: the `billed` CTE cross-joins
-- laterally to `authorization_amount_for`, a SECURITY INVOKER function that
-- reads `authorizations` under the caller's own rights, so a seatless caller
-- got no rows from it and the join dropped everything. That is a filter in
-- the way, not a wall, and any rewrite that stops calling that function opens
-- the view to every signed-in caller.
--
-- WHICH ASSERTION BELOW IS LIVE TODAY, said plainly rather than discovered
-- later: the behaviour assertions cannot fail while that join is still in the
-- query - take `security_invoker` off and a seatless caller still reads zero,
-- because the join still empties it. The catalog assertion is the one holding
-- the line, and it is the one the fault was put back against. Once the money
-- figures are read from the records and that call goes, the behaviour
-- assertions become the live ones and this paragraph can go with it.
--
-- Read-only: rolled back, builds nothing, and reads live seats rather than a
-- fixture, because what it is asking about is who the practice's seats are.

begin;

do $$
declare
  v_admin uuid;
  v_plain uuid;
  v_gone  uuid;
  v_rand  uuid := gen_random_uuid();
  v_inv   text;
  v_priv  text;
  v_held  text[] := '{}';
  r       record;
  n       bigint;
  n_table bigint;
  failures text[] := '{}';
begin
  -- ── the view is read with the caller's rights ────────────
  select coalesce((select option_value from pg_options_to_table(c.reloptions)
                    where option_name = 'security_invoker'), 'not set')
    into v_inv
    from pg_class c
   where c.oid = 'public.authorization_economics'::regclass;

  if v_inv is distinct from 'true' then
    failures := failures || format(
      'FAILED: authorization_economics is read with its owner''s rights (security_invoker is %s), so authorizations_read does not apply to it and what a seat sees is whatever the query happens to filter',
      v_inv)::text;
  else
    raise notice 'ok  the money view is read with the caller''s own rights';
  end if;

  -- ── and it is read-only to a seat ────────────────────────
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
  if v_held is distinct from array['SELECT']::text[] then
    failures := failures || format(
      'FAILED: a seat holds %s on authorization_economics, and should hold SELECT alone',
      array_to_string(v_held, ', '))::text;
  end if;

  -- ── what each kind of seat reads ─────────────────────────
  -- Read the ids as the owner, before any role switch: RLS hides `staff` from
  -- the seat being impersonated.
  select s.user_id into v_admin from public.staff s
   where s.active and s.role = 'Admin' and s.user_id is not null limit 1;
  select s.user_id into v_plain from public.staff s
   where s.active and s.role not in ('Admin', 'Billing') and s.user_id is not null limit 1;
  select u.id into v_gone from auth.users u
   where not exists (select 1 from public.staff s where s.user_id = u.id and s.active) limit 1;

  if v_admin is null or v_plain is null then
    failures := failures || 'FAILED: no live Admin seat or no live non-billing staff seat, so nothing here was asked of a staff seat'::text;
  end if;

  for r in
    select * from (values
      ('a live Admin seat',                          v_admin, 'staff'),
      ('a live non-billing staff seat',              v_plain, 'staff'),
      ('a signed-in caller whose staff row is gone',  v_gone,  'seatless'),
      ('a signed-in caller who was never staff',      v_rand,  'seatless')
    ) as t(label, uid, note)
  loop
    if r.uid is null then continue; end if;

    begin
      perform set_config('request.jwt.claims',
        json_build_object('sub', r.uid, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      select count(*) into n       from public.authorization_economics;
      select count(*) into n_table from public.authorizations;
      perform set_config('role', 'postgres', true);
    exception when others then
      perform set_config('role', 'postgres', true);
      -- Refused is not the same as empty. A seat that can select from the
      -- view and is refused anyway is being kept out by an accident, which is
      -- the whole subject of this script.
      failures := failures || format(
        'FAILED: %s holds SELECT on the money view and is refused anyway - %s',
        r.label, sqlerrm)::text;
      continue;
    end;

    -- The view answers what the policy answers. Any other number means
    -- something besides `authorizations_read` is deciding who sees the
    -- practice's money.
    if n is distinct from n_table then
      failures := failures || format(
        'FAILED: %s reads %s row(s) of the money view and %s row(s) of authorizations itself - the view is not answering what the policy answers',
        r.label, n, n_table)::text;
    end if;

    if r.note = 'seatless' and n <> 0 then
      failures := failures || format(
        'FAILED: %s reads %s row(s) of the practice''s money', r.label, n)::text;
    end if;

    if r.note = 'staff' and n = 0 then
      failures := failures || format(
        'FAILED: %s reads no money at all, and the screens that read this view are blank for them', r.label)::text;
    end if;
  end loop;

  perform set_config('request.jwt.claims', null, true);

  if array_length(failures, 1) > 0 then
    raise exception E'\n%', array_to_string(failures, E'\n');
  end if;
  raise notice 'ok  a staff seat reads what the policy allows and a seatless seat reads nothing';
  raise notice '--- THE MONEY VIEW IS THE CALLERS VERIFIED ---';
end $$;

rollback;
