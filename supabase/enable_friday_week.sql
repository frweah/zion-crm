-- Zion Vocational Rehab CRM — turn on the Friday week email (item G)
--
-- Run once, after the route is deployed. It copies the nightly digest's call
-- — the same app address and the same cron secret — onto /api/cron/week, so
-- the secret is never typed anywhere and never ends up in a file. The
-- messages digest is turned on the same way, and for the same reason.
--
-- **Three firings, two hours in Utah, and the same clock all year.** pg_cron
-- thinks in UTC. Utah is UTC-6 from March to November and UTC-7 the rest of
-- the year, so a job fixed at one UTC hour is three in the afternoon for half
-- the year and two for the other half. Two hours there are wanted: the weekly
-- updates are drafted at 14:00 and the email goes at 15:00 (part B, 9 Nov
-- 2026). So the job fires at 20:00, 21:00 and 22:00 UTC on a Friday and the
-- route acts on whichever firing is the hour it wants in Utah — 20:00 and
-- 21:00 are two and three o'clock there in the summer half, 21:00 and 22:00
-- in the winter one. Three http calls a week is cheaper than a twice-yearly
-- conversation about why the email arrived at two.
--
-- **The third hour was in the database and not here for three weeks.** It went
-- into the live job by hand the week the drafting was written, and this file
-- was left saying two firings until 3 Dec 2026, when the owner asked why the
-- file and the scheduler disagreed. Nothing was broken by it — the database
-- held the right answer — but nothing would have said so either.
-- `check-scheduler` now works the hours out from the route itself and holds
-- this line and `verify_scheduler.sql` to them, so the next hour the route
-- acts at fails the build until the job fires at it.

do $$
declare
  v_command text;
begin
  select command into v_command from cron.job where jobname = 'zion-nightly-digest';
  if v_command is null then
    raise exception 'The nightly digest is not scheduled, so there is no address and secret to copy. Run enable_email_digest.sql first.';
  end if;
  begin
    perform cron.unschedule('zion-friday-week');
  exception when others then
    null;
  end;
  perform cron.schedule('zion-friday-week', '0 20,21,22 * * 5',
    replace(v_command, '/api/cron/notify', '/api/cron/week'));
end $$;

-- Check it is scheduled:
--   select jobname, schedule, active from cron.job order by jobname;
--
-- And what it would say today, without sending anything:
--   curl -H "Authorization: Bearer $CRON_SECRET" 'https://APP/api/cron/week?dry=1'
