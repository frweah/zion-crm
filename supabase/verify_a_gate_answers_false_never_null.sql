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

  -- ── 2. and no guard compares the role directly without coalesce ──
  --
  -- A gate is not the only way a function decides. add_authorization had its
  -- own first guard - `if not (current_staff_role() in ('Admin','Billing')
  -- or ...)` - which no amount of fixing a gate would have reached, because it
  -- does not go through one. The shape is: the role compared, inside a `not`,
  -- with no coalesce holding the null down.
  --
  -- Four functions compare the role directly and are safe, each for its own
  -- reason, and each is excluded by the test rather than by name: a comparison
  -- inside a `where` or an `exists` is a filter, where null is simply not a
  -- match, and `false and null` is false.
  for r in
    select p.proname, p.prosrc
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
      join pg_language l on l.oid = p.prolang
     where p.prokind = 'f' and l.lanname <> 'internal'
       and has_function_privilege('authenticated', p.oid, 'EXECUTE')
       -- `\M` and not `\b`. Postgres regular expressions are not Perl's: `\b`
       -- is a backspace character, so `in\b` matched nothing and this whole
       -- assertion was decoration. Found by putting the fault back - a
       -- function with exactly this guard passed the check - which is the only
       -- way a pattern that cannot match is ever distinguished from a database
       -- that is clean.
       and p.prosrc ~ 'if\s+not\s*\(?\s*(public\.)?current_staff_role\s*\(\s*\)\s*(=|<>|!=|in\M|=\s*any\M)'
       and not p.prosrc ~ 'if\s+not\s+coalesce\s*\('
       and not exists (select 1 from pg_depend d
                        where d.objid = p.oid and d.classid = 'pg_proc'::regclass
                          and d.deptype = 'e')
     order by p.proname
  loop
    failures := failures || format(
      'FAILED: %s negates a bare current_staff_role() comparison - null there does not refuse, it waves through',
      r.proname)::text;
  end loop;

  if array_length(failures, 1) is null then
    raise notice 'ok  no guard negates a bare current_staff_role() comparison';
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

  if array_length(failures, 1) is not null then
    raise exception '%', array_to_string(failures, E'\n');
  end if;
  raise notice '--- A GATE ANSWERS FALSE, NEVER NULL VERIFIED ---';
end $$;

rollback;
