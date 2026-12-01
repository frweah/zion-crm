-- ─────────────────────────────────────────────────────────────
-- The cron history stops growing
--
-- pg_cron writes a row to cron.job_run_details for every run of every job
-- and never removes one. Eight jobs, between four and ninety-six runs a day
-- each, since 6 September: 26,815 rows and 13 MB on 1 December 2026, and the
-- table had never been analyzed. Nothing reads it but a person looking into
-- why a job failed, and nobody has ever looked further back than a week.
--
-- So it keeps 30 days. The owner asked for this on 30 November, the evening
-- after pg_stat_statements jammed the database for three hours: a table that
-- grows forever is the same class of thing, slower.
--
-- Tolerates the old code: it touches no table the application reads and no
-- contract any screen depends on. cron.job_run_details is pg_cron's own
-- bookkeeping, and the prune is a delete and a schedule.
-- ─────────────────────────────────────────────────────────────

-- ── the backlog, once ─────────────────────────────────────────
-- Deleted by end_time rather than start_time, so a run still going when this
-- is applied is never removed from under pg_cron.
delete from cron.job_run_details
 where end_time is not null
   and end_time < now() - interval '30 days';

-- ── and every night after ────────────────────────────────────
--
-- 04:12 Mountain, which is 11:12 UTC in winter and 10:12 in summer. pg_cron
-- schedules in UTC, and the practice's own jobs already run on the quarter
-- hour, so this sits off them: a prune holding a lock on the history table
-- while eight jobs try to write their rows to it is the jam it exists to
-- prevent, in miniature.
select cron.schedule(
  'zion-prune-cron-history',
  '12 11 * * *',
  $$delete from cron.job_run_details where end_time is not null and end_time < now() - interval '30 days'$$
);

-- ── and the planner is told what is there ────────────────────
-- It had never been analyzed, which is why a count of it was a sequential
-- scan of 26,815 rows.
analyze cron.job_run_details;
