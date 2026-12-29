-- Zion Vocational Rehab CRM — a verdict says which database it was about (0474)
--
-- On 24 December 2026 the verify suite was recorded FAILING, naming four
-- scripts. The migration that made those four fail was rolled back half an
-- hour later; nothing wrote the record again, and `practice_health` went on
-- saying those four were failing for four days. It was read as current, and
-- acted on, and by then the four that were actually red were four others.
--
-- So a verdict carries the content hash of the newest applied migration at the
-- moment it was written, and the summary compares it with the ledger. What
-- this asks is the rule, from both sides:
--
--   A verdict that matches the ledger's newest reads as current.
--   A verdict that does not — including one carrying nothing at all — reads
--   as stale, whichever way the run itself went.
--
-- Runs inside a transaction that is rolled back, so the practice's own verdict
-- is put back exactly as it was found.

begin;

do $$
declare
  v_newest text;
  v_stale  boolean;
  v_ok     boolean;
  failures text[] := '{}';
begin
  select m.content_hash into v_newest
    from public.migrations_applied m
   order by m.recorded_at desc, m.name desc
   limit 1;
  if v_newest is null then
    failures := failures || 'FAILED: the ledger holds no migration, so a verdict has nothing to be about'::text;
  end if;

  -- There has to be a verdict to judge. If the suite has never recorded one,
  -- this script has nothing to say and says that rather than passing.
  if not exists (select 1 from public.practice_health where kind = 'verify') then
    failures := failures || 'FAILED: no verify verdict on file, so the staleness rule was asked of nothing'::text;
  end if;

  -- ── it matches the ledger: current ─────────────────────────
  update public.practice_health set at_migration = v_newest, ok = true where kind = 'verify';
  select verify_stale into v_stale from public.practice_health_summary();
  if v_stale is distinct from false then
    failures := failures || 'FAILED: a verdict carrying the ledger''s newest migration did not read as current'::text;
  else
    raise notice 'ok  a verdict carrying the ledger''s newest migration reads as current';
  end if;

  -- ── it names something the ledger does not hold: stale ─────
  update public.practice_health set at_migration = 'zz' || v_newest where kind = 'verify';
  select verify_stale into v_stale from public.practice_health_summary();
  if v_stale is distinct from true then
    failures := failures || 'FAILED: a verdict naming a migration the ledger does not hold read as current'::text;
  end if;

  -- ── it names nothing: stale, for the same reason ───────────
  -- Every verdict written before 0474 is this one. Nothing about it says which
  -- database it was about, so nothing about it can say it still applies.
  update public.practice_health set at_migration = null where kind = 'verify';
  select verify_stale into v_stale from public.practice_health_summary();
  if v_stale is distinct from true then
    failures := failures || 'FAILED: a verdict carrying no migration at all read as current'::text;
  else
    raise notice 'ok  a verdict that does not match the ledger reads as stale, and so does one that names nothing';
  end if;

  -- ── and it is stale whichever way the run went ─────────────
  -- The dangerous half. A FAILING verdict that is also stale is not a failure
  -- to act on, it is a verdict about something else - which is exactly what
  -- was read as current for four days.
  update public.practice_health set at_migration = 'zz' || v_newest, ok = false where kind = 'verify';
  select verify_stale, verify_ok into v_stale, v_ok from public.practice_health_summary();
  if v_stale is distinct from true or v_ok is distinct from false then
    failures := failures || format(
      'FAILED: a failing verdict about a database that has moved on read stale=%s ok=%s', v_stale, v_ok)::text;
  else
    raise notice 'ok  a failing verdict about a database that has moved on is still stale';
  end if;

  if array_length(failures, 1) > 0 then
    raise exception E'\n%', array_to_string(failures, E'\n');
  end if;
  raise notice '--- A VERDICT KNOWS ITS MIGRATION VERIFIED ---';
end $$;

rollback;
