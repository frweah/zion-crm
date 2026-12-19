-- Rollback of 0451 — the practice notices a burst
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/rollback_0451_the_practice_notices_a_burst.sql
--
-- Authored before 0451 was applied.
--
-- The job goes first and the table last, which is the order that matters: the
-- job is the only thing that writes, and a table dropped out from under a
-- running job would have the job failing every five minutes in
-- `cron.job_run_details` - a second, quieter problem in the place nobody
-- reads, while somebody is already dealing with whatever made them roll back.
--
-- It leaves the problem_reports rows the alarm filed. They are a record that
-- somebody was told something, and deleting them would be rewriting what the
-- practice saw. Admin can resolve them on the screen like any other.
--
-- Rolling this back does not break a single screen or send. Nothing deployed
-- reads the table or calls either function, so the practice returns to exactly
-- where it was: nothing counting, and the next burst going unnoticed unless
-- somebody happens to be looking - which is the state this migration exists to
-- end, and the reason to roll it forward again rather than leave it off.

begin;

select cron.unschedule('zion-read-rate')
 where exists (select 1 from cron.job where jobname = 'zion-read-rate');

drop function if exists public.tell_someone_about_a_burst();
drop function if exists public.read_rate_alarm(bigint, numeric);
drop function if exists public.sample_read_rates();
drop table if exists public.read_rate_samples;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'zion-read-rate') then
    raise exception 'the job is still scheduled, so the rollback did not take';
  end if;
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
              where n.nspname = 'public' and c.relname = 'read_rate_samples') then
    raise exception 'read_rate_samples is still there, so the rollback did not take';
  end if;
  raise notice 'ROLLBACK OF 0451 COMPLETE — nothing is counting reads; the filed problems are kept';
end $$;

commit;
