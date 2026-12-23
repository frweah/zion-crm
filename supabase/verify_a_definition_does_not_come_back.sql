-- Zion Vocational Rehab CRM — a function body the practice moved on from does
-- not come back
--
-- What has to hold: `definition_history` records every body each function in
-- `public` has had; nothing live is recorded as superseded; every function has
-- a newest row; the ledger is append-only and shut to every seat; and the
-- `a_definition_does_not_come_back` event trigger refuses a body the ledger has
-- already moved on from.
--
-- 0462 made a migration file apply once. This is the other half: the same body
-- re-sent in any other shape, by any client, from any machine. On 17 December
-- 2026 the whole text of 0323 and 0324 was sent to this database and
-- `create or replace` quietly reverted five things for two and a half hours.
-- The guard is keyed on what is being sent, never on who is sending it,
-- because the channel that evening was this repository's own migration runner.
--
-- Three assertions are not obvious and are here because they were the faults:
--
--   * The identity is `pg_identify_object`'s, the same one an event trigger
--     reports. 0464's first dry run was green on a synthetic probe and let the
--     real 17 December statement straight through, because the seed said
--     `invoice_number_from_the_ledger()` and the trigger asked about
--     `public.invoice_number_from_the_ledger()`.
--
--   * The two bodies of 17 December are named here by hash. The seed is what
--     makes the guard bite on day one, and a seed that quietly emptied would
--     leave a green check over a guard with nothing to refuse.
--
--   * The fault is put back: a function is created, moved on from, and sent
--     back, inside this transaction.
--
-- Rolled back, fixtures and all.

begin;

do $$
declare
  v_n       integer;
  v_caught  boolean := false;
  failures  text[] := '{}';
begin
  -- ── the ledger is there, and is a record rather than a draft ──
  if to_regclass('public.definition_history') is null then
    raise exception 'FAILED: there is no definition ledger, so nothing records what a function used to be';
  end if;

  if not exists (select 1 from pg_trigger t
                  where t.tgrelid = 'public.definition_history'::regclass
                    and t.tgname = 'definition_history_is_forward_only'
                    and not t.tgisinternal
                    and t.tgenabled <> 'D') then
    failures := failures || 'FAILED: the ledger is not append-only, so a row recording an old body can be deleted before it is re-sent'::text;
  end if;

  if has_table_privilege('anon', 'public.definition_history', 'SELECT')
     or has_table_privilege('authenticated', 'public.definition_history', 'SELECT')
     or has_table_privilege('authenticated', 'public.definition_history', 'INSERT')
     or has_table_privilege('authenticated', 'public.definition_history', 'UPDATE')
     or has_table_privilege('authenticated', 'public.definition_history', 'DELETE')
     or has_table_privilege('authenticated', 'public.definition_history', 'TRUNCATE') then
    failures := failures || 'FAILED: a signed-in seat holds a privilege on the definition ledger'::text;
  end if;

  -- Asked of the catalogue rather than of a list of two function names, which
  -- is why this changed on 22 December 2026. 0464 defines three functions and
  -- revoked two, and this assertion named the two - so it was green while
  -- `definition_history_is_forward_only` stayed executable by every seat, and
  -- the sentence it printed said "neither new function". A fourth function
  -- added next month would have had the same free pass. The rule is that
  -- nothing which touches the ledger is callable by a seat, and the catalogue
  -- knows which functions those are.
  select count(*) into v_n
    from pg_proc pr
    join pg_namespace ns on ns.oid = pr.pronamespace and ns.nspname = 'public'
   where (pr.prosrc ~ 'definition_history' or pr.prosrc ~ 'definition_hash'
          or pr.proname ~ '^(definition_|a_definition_)')
     and (has_function_privilege('anon', pr.oid, 'EXECUTE')
          or has_function_privilege('authenticated', pr.oid, 'EXECUTE'));
  if v_n > 0 then
    failures := failures || format('FAILED: %s function(s) that touch the definition ledger are callable by a seat', v_n)::text;
  end if;
  -- The control, because a count of zero is only evidence if it can be more.
  select count(*) into v_n
    from pg_proc pr
    join pg_namespace ns on ns.oid = pr.pronamespace and ns.nspname = 'public'
   where pr.prosrc ~ 'definition_history' or pr.prosrc ~ 'definition_hash'
      or pr.proname ~ '^(definition_|a_definition_)';
  if v_n < 3 then
    failures := failures || format('FAILED: only %s function(s) of the ledger found - the search is not reading bodies', v_n)::text;
  end if;

  -- A table's identity sequence is its own object and `revoke all on table`
  -- does not reach it. 0464 left this one holding USAGE, SELECT and UPDATE for
  -- both seats; 0466 closed it. Seventeen older sequences in this schema are
  -- open for the same reason and are a separate question, under review.
  select count(*) into v_n
    from (values ('USAGE'), ('SELECT'), ('UPDATE')) as p(priv)
   cross join (values ('anon'), ('authenticated')) as r(who)
   where has_sequence_privilege(r.who, 'public.definition_history_id_seq', p.priv);
  if v_n > 0 then
    failures := failures || format('FAILED: a seat holds %s privilege(s) on the ledger''s identity sequence', v_n)::text;
  end if;

  -- ── the guard is registered and on ────────────────────────────
  if not exists (select 1 from pg_event_trigger
                  where evtname = 'a_definition_does_not_come_back'
                    and evtenabled <> 'D') then
    failures := failures || 'FAILED: nothing refuses an old function body - the event trigger is gone or disabled'::text;
  end if;

  -- ── every function has a newest body ──────────────────────────
  select count(*) into v_n
    from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
    join pg_language l on l.oid = p.prolang
   where ns.nspname = 'public' and p.prokind = 'f' and l.lanname <> 'internal'
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
     and not exists (select 1 from public.definition_history h
                      where h.object_identity = (pg_identify_object('pg_proc'::regclass, p.oid, 0)).identity);
  if v_n > 0 then
    failures := failures || format('FAILED: %s function(s) in public have no row in the ledger, so the guard has nothing to compare their next body against', v_n)::text;
  end if;

  -- ── nothing live is recorded as superseded ────────────────────
  select count(*) into v_n
    from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
    join pg_language l on l.oid = p.prolang
   where ns.nspname = 'public' and p.prokind = 'f' and l.lanname <> 'internal'
     and exists (
       select 1 from public.definition_history h
        where h.object_identity = (pg_identify_object('pg_proc'::regclass, p.oid, 0)).identity
          and h.definition_hash = public.definition_hash(p.oid)
          and h.definition_hash is distinct from (
            select h2.definition_hash from public.definition_history h2
             where h2.object_identity = h.object_identity order by h2.id desc limit 1));
  if v_n > 0 then
    failures := failures || format('FAILED: %s live definition(s) are recorded as a body the practice moved on from', v_n)::text;
  end if;

  -- ── the two statements of 17 December are still refusable ─────
  -- Named by hash rather than by counting rows: a seed that emptied would leave
  -- every other assertion here green over a guard with nothing to refuse.
  if not exists (select 1 from public.definition_history
                  where object_identity = 'public.invoice_number_from_the_ledger()'
                    and definition_hash = 'eb9cf681717b430c8129b2003a2d39d8eb1a900a6f77926d9aa27cd3ee893c33') then
    failures := failures || 'FAILED: 0323''s invoice-numbering body is no longer recorded, so re-sending it would be allowed'::text;
  end if;
  if not exists (select 1 from public.definition_history
                  where object_identity = 'public.authorization_transition()'
                    and definition_hash = '97916dd6960271d2a086a4e8503fb3bd800b8c011f441b6e088b6ee5dec9cafd') then
    failures := failures || 'FAILED: 0324''s authorization-transition body is no longer recorded, so re-sending it would be allowed'::text;
  end if;

  if array_length(failures, 1) > 0 then
    raise exception '%', array_to_string(failures, E'\n');
  end if;
  raise notice 'ok  the ledger is append-only, shut to every seat, and knows a body for every function in public';
  raise notice 'ok  both bodies of 17 December 2026 are still recorded as superseded';

  -- ── and it actually refuses ───────────────────────────────────
  execute 'create or replace function public.zz_verify_defhist() returns integer language sql as $q$ select 1 $q$';
  execute 'create or replace function public.zz_verify_defhist() returns integer language sql as $q$ select 2 $q$';
  begin
    execute 'create or replace function public.zz_verify_defhist() returns integer language sql as $q$ select 1 $q$';
  exception when restrict_violation then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'FAILED: a body the ledger had moved on from was let back in';
  end if;
  raise notice 'ok  a body the ledger had moved on from was refused';

  -- A body never seen is allowed, so the guard is not simply refusing every
  -- definition - which would pass the assertion above and break every
  -- migration.
  execute 'create or replace function public.zz_verify_defhist() returns integer language sql as $q$ select 3 $q$';
  if not exists (select 1 from public.definition_history
                  where object_identity = 'public.zz_verify_defhist()'
                    and source = 'applied') then
    raise exception 'FAILED: a body never seen before was not recorded as applied';
  end if;
  raise notice 'ok  a body never seen before is allowed and recorded';

  execute 'drop function if exists public.zz_verify_defhist()';
  raise notice '--- A DEFINITION DOES NOT COME BACK VERIFIED ---';
end $$;

rollback;
