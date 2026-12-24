-- Zion Vocational Rehab CRM — a gate answers false, never null (0468)
--
-- `not null` is null, which is not true, so `if not <gate>() then raise` does
-- not fire when the gate returns null, and the caller is waved through. On 22
-- December 2026 three gates did exactly that - warrant_hands, billing_hands and
-- keeps_client_records, all three built on current_staff_role(), which selects
-- a bare s.role and is null for a caller with no active row in staff. Twenty
-- eight functions a seat can call were guarded through them, twenty five of
-- those writers, across warrants, payments, authorizations, invoices, client
-- contact details and SMS consent.
--
-- This asks the question of every gate rather than of those three, because the
-- three were not a coincidence and a list of today's names is a list that goes
-- stale. A gate is found by its shape: in public, returns boolean, takes no
-- arguments, and decides from who is calling.
--
-- Everything here runs in a transaction that rolls back.

begin;

do $$
declare
  v_seatless uuid;
  v_admin boolean;
  v_refused boolean;
  v_said boolean;
  outstanding text[];
  still_open integer := 0;
  r        record;
  v_answer boolean;
  v_found  integer := 0;
  failures text[] := '{}';
begin
  -- ── 1. every gate answers false or true, never null ───────────
  --
  -- Asked as the caller the hole was reachable by: nobody signed in, so
  -- auth.uid() is null, which is exactly what current_staff_role() sees for a
  -- deactivated staff member who still holds a login.
  for r in
    select p.oid, p.proname
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
      join pg_language l on l.oid = p.prolang
     where p.prokind = 'f'
       and l.lanname <> 'internal'
       and p.prorettype = 'boolean'::regtype
       and p.pronargs = 0
       and p.prosrc ~ 'auth\.uid|auth\.role|current_staff_role|current_staff_id'
       and not exists (select 1 from pg_depend d
                        where d.objid = p.oid and d.classid = 'pg_proc'::regclass
                          and d.deptype = 'e')
     order by p.proname
  loop
    v_found := v_found + 1;
    execute format('select %I.%I()', 'public', r.proname) into v_answer;
    if v_answer is null then
      failures := failures || format(
        'FAILED: %s() answers null for a caller with no seat - "if not %s() then raise" will not fire',
        r.proname, r.proname)::text;
    end if;
  end loop;

  -- The control. A count of zero null answers is only evidence if the search
  -- found gates to ask. Ten stood on 22 December 2026; the floor is lower than
  -- that on purpose, so deleting one gate does not fail this, but deleting the
  -- search does.
  if v_found < 6 then
    failures := failures || format(
      'FAILED: only %s gate-shaped function(s) found - the search is not finding them, so a clean result means nothing',
      v_found)::text;
  end if;

  if array_length(failures, 1) is null then
    raise notice 'ok  all % gates answer true or false, never null', v_found;
  end if;

  -- ── 2. and no guard decides from a value that can be null ─────
  --
  -- A gate is not the only way a function decides, and `if not <gate>` is not
  -- the only shape the fault takes. Three shapes have now been found here, and
  -- a check that asks for one of them manufactures confidence about the other
  -- two (owner, 23 December 2026):
  --
  --   if not <gate>                      -- 0468's three gates
  --   if not (<gate> or <other>)         -- add_authorization's own first guard
  --   v := <gate>; if v not in (...)     -- the three texting functions, 0469
  --   v := <gate>; if v <> '...'         -- the same, by comparison
  --
  -- So this asks the SHAPE: which functions take a value that is null for a
  -- caller with no active row in `staff`, and then decide from it without
  -- holding that null down. The nullable values are the ones that answer *who*
  -- rather than *may* - `current_staff_role()`, `filing_caller_role()` and
  -- `current_staff_id()` - whether the decision reads them inline or through a
  -- variable.
  --
  -- Holding the null down is `coalesce(...)` around it, or an explicit
  -- `is null` / `is not null` test of the same thing. Either is deliberate;
  -- neither is an accident. Six functions deciding from `filing_caller_role()`
  -- do one or the other and are excluded by the test rather than by name.
  -- Two functions carry this shape and are deliberately NOT fixed: each
  -- refuses a caller with no staff seat for a reason that does not depend on
  -- the comparison this test flags, and section 4 below proves that rather
  -- than asserting it in prose. 0470 fixed the other ten.
  --
  -- The list is not an exemption. Both are still found by the test above and
  -- named below every run, and anything NOT on this list fails. The day one is
  -- fixed its name comes off, and the day a third is written the suite goes red.
  outstanding := array['offboard_staff', 'note_staff_personal_access'];

  for r in
    with candidate as (
      select p.oid, p.proname, p.prosrc
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
        join pg_language l on l.oid = p.prolang
       where p.prokind = 'f' and l.lanname <> 'internal'
         and has_function_privilege('authenticated', p.oid, 'EXECUTE')
         and p.prosrc ~ '(current_staff_role|filing_caller_role|current_staff_id)\s*\('
         and not exists (select 1 from pg_depend d
                          where d.objid = p.oid and d.classid = 'pg_proc'::regclass
                            and d.deptype = 'e')
    ),
    -- Which local variables the function fills from one of those values.
    held as (
      select c.oid,
             coalesce(array_agg(distinct m[1]) filter (where m[1] is not null), '{}'::text[]) as vars
        from candidate c
        left join lateral regexp_matches(
               c.prosrc,
               '([a-z_][a-z0-9_]*)\s*(?:[a-z_][a-z0-9_.]*\s*)?:=\s*(?:public\.)?'
               || '(?:current_staff_role|filing_caller_role|current_staff_id)\s*\(',
               'gi') as m on true
       group by c.oid
    ),
    -- Every line that decides, and what it decides from.
    decides as (
      select c.oid, c.proname, h.vars, trim(l) as line
        from candidate c
        join held h on h.oid = c.oid
        cross join lateral unnest(string_to_array(c.prosrc, chr(10))) as l
       where trim(l) ~* '^\s*(if|elsif)\y'
         and (
           -- read inline
           trim(l) ~ '(public\.)?(current_staff_role|filing_caller_role|current_staff_id)\s*\('
           -- or through one of the variables it filled from one
           or exists (select 1 from unnest(h.vars) v
                       where v <> '' and trim(l) ~ ('\y' || v || '\y'))
         )
    )
    select d.proname, d.line
      from decides d
     where
       -- the decision itself holds the null down
       d.line !~* '\ycoalesce\s*\(' and d.line !~* '\yis\s+(not\s+)?null\y'
       -- `is distinct from` is null-safe by construction: `x is distinct from
       -- null` is true, so the guard fires rather than being skipped. It is the
       -- idiom for exactly this, and a check that flagged it would be telling
       -- people to stop using the remedy.
       and d.line !~* '\yis\s+(not\s+)?distinct\s+from\y'
       -- and nowhere does the function test that value for null either
       and not exists (
         select 1 from candidate c2
          where c2.oid = d.oid
            and (
              c2.prosrc ~* 'coalesce\s*\(\s*(public\.)?(current_staff_role|filing_caller_role|current_staff_id)\s*\('
              or exists (select 1 from unnest(d.vars) v
                          where v <> ''
                            and (c2.prosrc ~* ('coalesce\s*\(\s*' || v || '\y')
                                 or c2.prosrc ~* ('\y' || v || '\s+is\s+(not\s+)?null\y')))
            )
       )
     order by d.proname, d.line
  loop
    if r.proname = any (outstanding) then
      still_open := still_open + 1;
      raise notice 'OUTSTANDING  % : %', r.proname, r.line;
    else
      failures := failures || format(
        'FAILED: %s decides from a value that is null for a caller with no staff seat, '
        || 'and does not hold the null down: %s', r.proname, r.line)::text;
    end if;
  end loop;

  raise notice 'ok  % known function(s) still carry the shape, each named above and under review',
    still_open;
  if still_open = 0 then
    raise notice 'ok  the outstanding list is empty - take it out of this script';
  end if;

  -- ── 3. the three that were wrong, by name ─────────────────────
  --
  -- The general rule above covers these, and they are named here as well
  -- because a regression in one of them is the specific thing this was written
  -- for, and a named failure says which.
  if public.warrant_hands() is not false then
    failures := failures || 'FAILED: warrant_hands() does not answer false for a caller with no seat'::text;
  end if;
  if public.billing_hands() is not false then
    failures := failures || 'FAILED: billing_hands() does not answer false for a caller with no seat'::text;
  end if;
  if public.keeps_client_records() is not false then
    failures := failures || 'FAILED: keeps_client_records() does not answer false for a caller with no seat'::text;
  end if;

  -- And the end of the chain, not only the middle of it. A gate that answers
  -- false is worth nothing if the function that calls it still writes.
  -- unseated: asserting the refusal, which is the point of this call
  begin
    perform public.add_authorization(
      '00000000-0000-0000-0000-000000000000'::uuid, 'ZZ-VERIFY', 'Job Coaching', 'Hourly', 1);
    failures := failures || 'FAILED: add_authorization accepted a caller with no seat'::text;
  exception
    when insufficient_privilege then null;
    when others then
      failures := failures || format(
        'FAILED: add_authorization refused a caller with no seat for the wrong reason (%s) - it should be insufficient_privilege',
        sqlstate)::text;
  end;

  if array_length(failures, 1) is null then
    raise notice 'ok  the three gates answer false, and add_authorization refuses';
  end if;


  -- ── 4. the two left alone, asserted rather than described ─────
  --
  -- Two functions carry the shape and are deliberately not fixed. "I read them
  -- as benign" is not a standing this project accepts, and a comment is not a
  -- check (owner, 23 December 2026), so each reading is proved here. A third
  -- was left alone on the same reading and the proof falsified it:
  -- `note_staff_file_access` answered true to a seatless caller and logged
  -- nothing, and 0470 fixed it.
  select u.id into v_seatless
    from auth.users u
   where not exists (select 1 from public.staff s where s.user_id = u.id and s.active)
   order by u.created_at limit 1;

  if v_seatless is null then
    raise notice 'ok  no login without a staff seat exists, so the two have no caller to admit';
  else
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims',
                       json_build_object('sub', v_seatless, 'role', 'authenticated')::text, true);

    -- `is_admin()` answers false rather than null, which is why the guards that
    -- put it first are safe however the comparison beside it behaves.
    v_admin := public.is_admin();

    -- offboard_staff: refused by `if not is_admin()`, its first statement, so
    -- `p_staff_id = v_me` below it is only ever reached by an Admin - who has a
    -- staff seat by construction, making v_me not null there.
    v_refused := false;
    begin
      perform public.offboard_staff(
        (select id from public.staff order by id limit 1),
        public.practice_today(), 'ZZ probe', null, 'ZZ probe');
    exception
      when insufficient_privilege then v_refused := true;
      when others then v_refused := false;
    end;

    -- note_staff_personal_access: falls past `p_staff = current_staff_id()`,
    -- which is null for this caller, into `if not is_admin()`, which refuses.
    v_said := public.note_staff_personal_access((select id from public.staff order by id limit 1));

    perform set_config('role', 'postgres', true);
    perform set_config('request.jwt.claims', '', true);

    if v_admin is distinct from false then
      failures := failures || format(
        'FAILED: is_admin() answers %s for a caller with no staff seat - every guard that '
        || 'relies on it refusing first is now unsound', coalesce(v_admin::text, 'null'))::text;
    end if;
    if not v_refused then
      failures := failures || ('FAILED: offboard_staff did not refuse a caller with no staff seat, '
        || 'so it is not safe for the reason recorded and belongs with the others')::text;
    end if;
    if v_said is distinct from false then
      failures := failures || format(
        'FAILED: note_staff_personal_access answered %s to a caller with no staff seat',
        coalesce(v_said::text, 'null'))::text;
    end if;
    if v_admin is false and v_refused and v_said is false then
      raise notice 'ok  the two left alone refuse a caller with no staff seat, for the reasons recorded';
    end if;
  end if;

  if array_length(failures, 1) is not null then
    raise exception '%', array_to_string(failures, E'\n');
  end if;
  raise notice '--- A GATE ANSWERS FALSE, NEVER NULL VERIFIED ---';
end $$;

rollback;
