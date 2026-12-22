-- Zion Vocational Rehab CRM — the schema exists in a second place, this week
--
-- What has to hold: `scripts/dump-schema.mjs` has run in the last eight days.
--
-- Until 21 December 2026 the schema of this database existed in exactly one
-- place and had never been proven reproducible. The dump taken that evening is
-- the first file anywhere that can rebuild it - the 472 migration files cannot,
-- which the replay proved rather than assumed: thirteen of them assert the
-- practice's own reference data is on file, so no ordering of them reconstructs
-- an empty database.
--
-- The owner's ruling the same evening: one dump on one evening is a snapshot,
-- not a practice. So the job runs weekly, and this is the check that notices it
-- stopping. Eight days rather than seven, so a run that slips a day is not a
-- failure and a week that is genuinely missed is.
--
-- Why it asks the database rather than the folder: the dated files are outside
-- the repository, on the machine that takes them, and no builder and no other
-- seat can see them. `job_runs` is the register 0093 built for exactly this
-- question, the dump writes to it only once the file is written and read back,
-- and the evening suite is the one instrument that asks every night.
--
-- What it does not prove: that the file is still on the disk, or still
-- readable. It proves the job ran and said what it wrote. The folder's README
-- is where a person is told to try restoring one.
--
-- Read-only.

begin;

do $$
declare
  v_at     timestamptz;
  v_days   numeric;
  v_limit  integer := 8;
begin
  select last_run_at into v_at from public.job_runs where job = 'schema dump';

  if v_at is null then
    raise exception 'FAILED: no schema dump has ever been recorded. Run: node --env-file=.env.local scripts/dump-schema.mjs';
  end if;

  v_days := round(extract(epoch from (now() - v_at)) / 86400.0, 1);

  if v_days > v_limit then
    raise exception 'FAILED: the newest schema dump is % days old, over the % day limit. Run: node --env-file=.env.local scripts/dump-schema.mjs',
      v_days, v_limit;
  end if;

  raise notice 'ok  the schema was dumped % days ago, inside the % day limit', v_days, v_limit;
  raise notice '--- SCHEMA DUMP VERIFIED ---';
end $$;

rollback;
