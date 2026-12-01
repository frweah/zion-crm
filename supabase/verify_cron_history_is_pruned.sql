-- Zion Vocational Rehab CRM — the cron history stops growing (0415)
--
-- pg_cron writes a row for every run of every job and removes none. Eight
-- jobs since 6 September came to 26,815 rows and 13 MB by 1 December 2026,
-- and nothing had ever analyzed the table. Nobody reads it further back than
-- a week; it keeps 30 days.
--
-- Read-only, so there is nothing to roll back. What it asserts:
--
--   The prune is scheduled and active, so the backlog cleared by 0415 does
--   not simply build up again.
--
--   Nothing older than 31 days is still there. 31 rather than 30 because the
--   prune runs once a day: a row that turned 30 days old an hour after it ran
--   is not a fault, it is tomorrow's work.
--
--   The job runs off the quarter hour. The practice's eight jobs all fire on
--   it, and a prune holding a lock on the history table while eight jobs try
--   to write their rows to it is the jam this exists to prevent, in miniature.

do $$
declare
  failures text[] := '{}';
  v_sched   text;
  v_active  boolean;
  v_old     bigint;
  v_rows    bigint;
  v_minute  int;
begin
  -- ── the prune is scheduled ────────────────────────────────
  select schedule, active into v_sched, v_active
    from cron.job where jobname = 'zion-prune-cron-history';

  if v_sched is null then
    failures := failures || 'the prune is not scheduled, so the history grows forever again'::text;
  else
    if not v_active then
      failures := failures || 'the prune is scheduled but not active'::text;
    else
      raise notice 'ok  the prune runs at %', v_sched;
    end if;

    v_minute := split_part(v_sched, ' ', 1)::int;
    if v_minute % 15 = 0 then
      failures := failures ||
        format('the prune runs at minute %s, on the quarter hour with the eight jobs that write to the table it locks', v_minute);
    else
      raise notice 'ok  it runs at minute %, off the quarter hour', v_minute;
    end if;
  end if;

  -- ── and nothing old is left ───────────────────────────────
  select count(*), count(*) filter (where end_time < now() - interval '31 days')
    into v_rows, v_old
    from cron.job_run_details;

  if v_old > 0 then
    failures := failures ||
      format('%s run records are over 31 days old, so the prune is scheduled and not working', v_old);
  else
    raise notice 'ok  % run records, none over 31 days old', v_rows;
  end if;

  if array_length(failures, 1) > 0 then
    raise exception '%', array_to_string(failures, E'\n');
  end if;
  raise notice '--- CRON HISTORY VERIFIED ---';
end $$;
