-- The practice notices a burst
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/verify_the_practice_notices_a_burst.sql
--
-- The standing check for 0451. Two bursts went unnoticed in two days because
-- nothing was counting; this asks whether the thing that counts them is still
-- there, still scheduled, and still able to tell the difference between a busy
-- table and a burst.
--
-- The alarm's own arithmetic is the part worth testing, because it is the part
-- that will be wrong quietly. A floor alone alarms on any quiet table having a
-- busy minute; a multiple alone alarms on a table that normally answers twice.
-- Both are asked here, each with the other's case put to it.

begin;

do $$
declare
  v_job     int;
  v_rows    int;
  v_secdef  boolean;
  v_author  uuid;
  v_zone_top record;
  v_zone_what text;
begin
  -- ── 1. it is still scheduled, and still often enough ────
  select count(*) into v_job from cron.job where jobname = 'zion-read-rate' and active;
  if v_job <> 1 then
    raise exception '1: zion-read-rate is not scheduled and active, so nothing is counting';
  end if;
  raise notice '1: zion-read-rate is scheduled and active';

  -- ── 2. and the sample cannot be written by a seat ───────
  --
  -- A seat that could write here could cover a burst by putting a quiet number
  -- over a loud one, which would be worse than not counting at all.
  if not (select c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace
           where n.nspname='public' and c.relname='read_rate_samples') then
    raise exception '2: row level security is off on read_rate_samples';
  end if;
  if has_table_privilege('authenticated', 'public.read_rate_samples', 'insert')
     and exists (select 1 from pg_policy p join pg_class c on c.oid=p.polrelid
                  where c.relname='read_rate_samples' and p.polcmd='a'
                    and coalesce(pg_get_expr(p.polwithcheck, p.polrelid),'') not like '%false%') then
    raise exception '2: a signed-in seat can write a sample, so a burst can be papered over';
  end if;
  raise notice '2: samples are read-only to every seat';

  select p.prosecdef into v_secdef from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname='sample_read_rates';
  if v_secdef is not true then
    raise exception '3: sample_read_rates is not SECURITY DEFINER, so the job cannot write its own samples';
  end if;
  raise notice '3: the sampler writes as its owner';

  -- ── 4. a sample actually records something ──────────────
  perform public.sample_read_rates();
  select count(*) into v_rows from public.read_rate_samples where taken_at > now() - interval '1 minute';
  if v_rows = 0 then
    raise exception '4: a sample wrote no rows at all';
  end if;
  raise notice '4: one sample recorded % tables', v_rows;

  -- ── 5. a busy table on its own is not a burst ───────────
  --
  -- Two samples five minutes apart, both large and both normal for that table.
  -- The floor is passed and the multiple is not, so nothing alarms. This is the
  -- case a floor-only alarm gets wrong every afternoon.
  -- Every sample first, not just this fixture's.
  --
  -- The live table is the practice's own: the sampling job writes 182 rows
  -- every five minutes, and when THIS SUITE runs it reads every table in the
  -- practice at once, so several real tables are genuinely bursting while
  -- these assertions run. Since 0454 that many at once is the broad branch,
  -- and a fixture expecting its own named report gets nothing. A fixture
  -- cannot outvote the practice, so the practice is cleared out of the way
  -- inside a transaction that is rolled back.
  delete from public.read_rate_samples;
  delete from public.read_rate_samples where relname = 'zz_fixture_busy';
  insert into public.read_rate_samples (relname, reads, taken_at) values
    ('zz_fixture_busy',  100000, now() - interval '20 minutes'),
    ('zz_fixture_busy',  120000, now() - interval '15 minutes'),
    ('zz_fixture_busy',  140000, now() - interval '10 minutes'),
    ('zz_fixture_busy',  160000, now() - interval '5 minutes'),
    ('zz_fixture_busy',  180000, now());
  if exists (select 1 from public.read_rate_alarm() where relname = 'zz_fixture_busy') then
    raise exception '5: a table that is always busy raised an alarm for being busy';
  end if;
  raise notice '5: a table that is always busy does not alarm';

  -- ── 6. a quiet table having a quiet minute is not either ─
  delete from public.read_rate_samples where relname = 'zz_fixture_quiet';
  insert into public.read_rate_samples (relname, reads, taken_at) values
    ('zz_fixture_quiet', 10, now() - interval '10 minutes'),
    ('zz_fixture_quiet', 12, now() - interval '5 minutes'),
    ('zz_fixture_quiet', 80, now());
  if exists (select 1 from public.read_rate_alarm() where relname = 'zz_fixture_quiet') then
    raise exception '6: a quiet table alarmed on 68 reads, which is noise';
  end if;
  raise notice '6: a quiet table having a busier minute does not alarm';

  -- ── 7. a burst that LASTS does, and a single spike does not ───
  --
  -- Owner, 21 December 2026: "A loop is sustained because a tab stays open; a
  -- sweep finishes." 0461 alarms only when the same table stays above the
  -- threshold for three consecutive samples.
  --
  -- This fixture used to plant a quiet ramp and ONE jumping window, described
  -- as "the numbers actually seen on 18 December". That was written from the
  -- summary figure rather than from the sample history, and the history says
  -- otherwise: the real 18 December burst on `staff_prefs` ran TEN consecutive
  -- windows. So the single window was never the shape of the thing this alarm
  -- was built for, and it is now the shape of everything it was built to
  -- ignore - fifteen reports in three days, every one of them a sweep.
  --
  -- Both halves are asked together, because a rule that fired on neither would
  -- pass a check that only asked the first.
  delete from public.read_rate_samples where relname = 'zz_fixture_burst';
  insert into public.read_rate_samples (relname, reads, taken_at) values
    ('zz_fixture_burst',  1000, now() - interval '40 minutes'),
    ('zz_fixture_burst',  1004, now() - interval '35 minutes'),
    ('zz_fixture_burst',  1009, now() - interval '30 minutes'),
    ('zz_fixture_burst',  1013, now() - interval '25 minutes'),
    ('zz_fixture_burst',  1017, now() - interval '20 minutes'),
    ('zz_fixture_burst',  1021, now() - interval '15 minutes'),
    ('zz_fixture_burst',  1974, now() - interval '10 minutes'),
    ('zz_fixture_burst',  2927, now() - interval '5 minutes'),
    ('zz_fixture_burst',  3880, now());
  if not exists (select 1 from public.read_rate_alarm() where relname = 'zz_fixture_burst') then
    raise exception '7: three windows of 953 scans against a usual handful raised no alarm';
  end if;
  raise notice '7: a burst sustained across three samples raises the alarm';

  delete from public.read_rate_samples where relname = 'zz_fixture_spike';
  insert into public.read_rate_samples (relname, reads, taken_at)
  select 'zz_fixture_spike', 1000 + (g * 4), now() - make_interval(mins => (13 - g) * 5)
    from generate_series(0, 11) as g;
  insert into public.read_rate_samples (relname, reads, taken_at)
  values ('zz_fixture_spike', 1044 + 1900, now());
  if exists (select 1 from public.read_rate_alarm() where relname = 'zz_fixture_spike') then
    raise exception '7: a single jumping window still raises the alarm, which is the sweep shape';
  end if;
  raise notice '7: and one jumping window on its own raises nothing';

  -- ── 8. a counter reset is not a burst ───────────────────
  --
  -- `pg_stat_user_tables` can be reset, and the sample after a reset is smaller
  -- than the one before it. Subtracting gives a large negative, and a check
  -- that took its absolute value would cry wolf every time somebody reset the
  -- statistics.
  delete from public.read_rate_samples where relname = 'zz_fixture_reset';
  insert into public.read_rate_samples (relname, reads, taken_at) values
    ('zz_fixture_reset', 5000000, now() - interval '10 minutes'),
    ('zz_fixture_reset',      12, now() - interval '5 minutes'),
    ('zz_fixture_reset',      40, now());
  if exists (select 1 from public.read_rate_alarm() where relname = 'zz_fixture_reset') then
    raise exception '8: a statistics reset was reported as a burst';
  end if;
  raise notice '8: a statistics reset is not mistaken for a burst';

  -- ── 9. and somebody is told, once ───────────────────────
  perform public.tell_someone_about_a_burst();
  select count(*) into v_rows from public.problem_reports
   where what like 'Unusual scan volume on zz_fixture_burst%';
  if v_rows <> 1 then
    raise exception '9: the burst was filed % times rather than once', v_rows;
  end if;

  -- Filed again straight away: still one, because an alarm that files every
  -- five minutes all afternoon is an alarm somebody turns off.
  perform public.tell_someone_about_a_burst();
  select count(*) into v_rows from public.problem_reports
   where what like 'Unusual scan volume on zz_fixture_burst%';
  if v_rows <> 1 then
    raise exception '9: the same burst was filed again within the hour (% rows)', v_rows;
  end if;
  raise notice '9: the burst is filed once and not again within the hour';

  -- ── 10. filed by the machine, never under a colleague ───
  if exists (
    select 1 from public.problem_reports r join public.staff s on s.id = r.staff_id
     where r.what like 'Unusual scan volume on zz_fixture_burst%' and not s.is_system
  ) then
    raise exception '10: a machine finding was filed under a real person''s name';
  end if;
  raise notice '10: the finding is filed under the system account';

  -- ── 11. thirty tables at once is the suite, and files ONE ───
  --
  -- 0451 filed one report per table and put 36 on the screen in its first
  -- fifteen minutes, 30 of them about the verify suite reading every table at
  -- once. 0454 tells the shapes apart: a burst on one table is a screen, a
  -- burst on thirty is the practice's own tooling. Asserted here rather than
  -- only in 0454's dry run, because the dry run proves the new rule once and
  -- the suite is what proves nobody quietly undoes it.
  delete from public.read_rate_samples;
  delete from public.problem_reports where what like '%scan volume%' or what like 'Scan volume%';

  insert into public.read_rate_samples (relname, reads, taken_at)
  select 'zz_fixture_' || t, 1000 + (g * 4), now() - make_interval(mins => (14 - g) * 5)
    from generate_series(1, 31) as t, generate_series(0, 11) as g;
  insert into public.read_rate_samples (relname, reads, taken_at)
  select 'zz_fixture_' || t, 1044 + (w * 90000), now() - make_interval(mins => (3 - w) * 5)
    from generate_series(1, 31) as t, generate_series(1, 3) as w;

  v_rows := public.tell_someone_about_a_burst();
  if v_rows <> 1 then
    raise exception '11: a burst on 31 tables filed % reports', v_rows;
  end if;
  if not exists (select 1 from public.problem_reports where what like 'Scan volume is up across 31 tables%') then
    raise exception '11: a burst on 31 tables was not named as a broad one';
  end if;
  raise notice '11: a burst on thirty-one tables files one report, named as the practice''s own';

  -- ── 12. and one table still gets through as a screen ───
  delete from public.read_rate_samples;
  delete from public.problem_reports where what like 'Scan volume is up across%';

  insert into public.read_rate_samples (relname, reads, taken_at)
  select 'zz_fixture_loop', 1000 + (g * 4), now() - make_interval(mins => (14 - g) * 5)
    from generate_series(0, 11) as g;
  insert into public.read_rate_samples (relname, reads, taken_at)
  select 'zz_fixture_loop', 1044 + (w * 1900), now() - make_interval(mins => (3 - w) * 5)
    from generate_series(1, 3) as w;

  v_rows := public.tell_someone_about_a_burst();
  if v_rows <> 1 then
    raise exception '12: one table bursting filed % reports', v_rows;
  end if;
  if not exists (select 1 from public.problem_reports
                  where what like 'Unusual scan volume on zz_fixture_loop%'
                    and what like '%likely one screen%') then
    raise exception '12: the render-loop shape was not reported as one screen';
  end if;
  raise notice '12: one table read far above its usual is still reported as a screen';

  -- ── 13. the report says what else was running, and decides nothing on it ───
  --
  -- Owner, 19 December 2026: "ATTRIBUTE, never suppress. A suppression rule
  -- would hide the one broad burst that is real." So the two halves are asked
  -- together: a broad burst beside a verify run is still filed AND names it,
  -- and a broad burst with no verify run near it is filed with no clause. A
  -- check that only asked the first would pass a function that had quietly
  -- started swallowing the second.
  delete from public.read_rate_samples;
  delete from public.problem_reports where what like 'Scan volume is up across%';
  delete from public.practice_health where kind = 'verify';

  insert into public.read_rate_samples (relname, reads, taken_at)
  select 'zz_fixture_wide_' || n, 1000 + (g * 4), now() - make_interval(mins => (14 - g) * 5)
    from generate_series(1, 8) as n, generate_series(0, 11) as g;
  insert into public.read_rate_samples (relname, reads, taken_at)
  select 'zz_fixture_wide_' || n, 1044 + (w * 1900), now() - make_interval(mins => (3 - w) * 5)
    from generate_series(1, 8) as n, generate_series(1, 3) as w;

  insert into public.practice_health (kind, at, ok, detail, recorded_by)
  values ('verify', now() - interval '2 minutes', true, 'fixture', 'fixture');

  v_rows := public.tell_someone_about_a_burst();
  if v_rows <> 1 then
    raise exception '13: a broad burst beside a verify run filed % reports', v_rows;
  end if;
  if not exists (select 1 from public.problem_reports
                  where what like 'Scan volume is up across%'
                    and what like '%A verify run finished at%') then
    raise exception '13: the broad report did not name the verify run beside it';
  end if;
  raise notice '13: a broad burst beside a verify run is reported, and says so';

  delete from public.problem_reports where what like 'Scan volume is up across%';
  delete from public.practice_health where kind = 'verify';

  v_rows := public.tell_someone_about_a_burst();
  if v_rows <> 1 then
    raise exception '13: a broad burst with no verify run filed % reports', v_rows;
  end if;
  if exists (select 1 from public.problem_reports
              where what like 'Scan volume is up across%'
                and what like '%verify run%') then
    raise exception '13: the report named a verify run that is not on the record';
  end if;
  raise notice '13: and with no verify run near it the same burst is reported with no clause';

  -- ── 14. and every time in it is the practice's own clock ───
  --
  -- A report filed at 13:55 Mountain said "since 20:50", which is UTC: five
  -- minutes before the report in real time and nearly seven hours after it on
  -- the face of it. `to_char` on a timestamptz renders in the server's zone and
  -- the server is UTC - the same fault `fmtStamp`, `today()` and `fmtDay` were
  -- each fixed for. 0458 made it visible by adding a clause that reads Mountain
  -- correctly, so one sentence carried two zones.
  --
  -- The expected string is taken from whatever table the alarm puts at the top,
  -- never from the fixture: the live database can be in a genuine burst bigger
  -- than anything planted here, and the first draft of 0459's dry run failed
  -- against a report that was perfectly correct for that reason.
  --
  -- Both branches are asked, because they are two `format()` calls and a
  -- replace-all that matched once would leave the other printing UTC.
  select id into v_author from public.staff
   where is_system and name = 'Automated check' limit 1;
  if v_author is null then
    raise exception '14: no system account to file under';
  end if;

  delete from public.read_rate_samples;
  delete from public.problem_reports where staff_id = v_author;
  delete from public.practice_health where kind = 'verify';

  insert into public.read_rate_samples (relname, reads, taken_at)
  select 'zz_fixture_zone_' || n, 1000 + (g * 4),
         date_trunc('minute', now()) - make_interval(mins => (14 - g) * 5)
    from generate_series(1, 8) as n, generate_series(0, 11) as g;
  insert into public.read_rate_samples (relname, reads, taken_at)
  select 'zz_fixture_zone_' || n, 1044 + (w * 2900),
         date_trunc('minute', now()) - make_interval(mins => (3 - w) * 5)
    from generate_series(1, 8) as n, generate_series(1, 3) as w;

  select * into v_zone_top from public.read_rate_alarm() order by scans_this_interval desc limit 1;
  if v_zone_top is null then
    raise exception '14: the alarm sees no burst, so no time is printed to check';
  end if;
  if to_char(v_zone_top.since, 'HH24:MI')
     = to_char(v_zone_top.since at time zone 'America/Denver', 'HH24:MI') then
    raise exception '14: the two zones render the same string, so this proves nothing';
  end if;

  v_rows := public.tell_someone_about_a_burst();
  if v_rows <> 1 then
    raise exception '14: the broad burst filed % reports', v_rows;
  end if;
  select what into v_zone_what from public.problem_reports
   where staff_id = v_author order by created_at desc limit 1;
  if v_zone_what not like '%since '
       || to_char(v_zone_top.since at time zone 'America/Denver', 'HH24:MI') || '%' then
    raise exception '14: the broad report does not read the practice''s zone';
  end if;
  if v_zone_what like '%since ' || to_char(v_zone_top.since, 'HH24:MI') || '%' then
    raise exception '14: the broad report still carries the server''s zone';
  end if;
  raise notice '14: the broad report prints the practice''s clock, not the server''s';

  delete from public.read_rate_samples;
  delete from public.problem_reports where staff_id = v_author;
  insert into public.read_rate_samples (relname, reads, taken_at)
  select 'zz_fixture_zone_one', 1000 + (g * 4),
         date_trunc('minute', now()) - make_interval(mins => (14 - g) * 5)
    from generate_series(0, 11) as g;
  insert into public.read_rate_samples (relname, reads, taken_at)
  select 'zz_fixture_zone_one', 1044 + (w * 2900),
         date_trunc('minute', now()) - make_interval(mins => (3 - w) * 5)
    from generate_series(1, 3) as w;

  select * into v_zone_top from public.read_rate_alarm() order by scans_this_interval desc limit 1;
  if v_zone_top is null then
    raise exception '14: the single-table fixture is not seen as a burst';
  end if;
  v_rows := public.tell_someone_about_a_burst();
  if v_rows <> 1 then
    raise exception '14: the narrow burst filed % reports', v_rows;
  end if;
  select what into v_zone_what from public.problem_reports
   where staff_id = v_author order by created_at desc limit 1;
  if v_zone_what not like 'Unusual scan volume on%' then
    raise exception '14: the narrow branch did not fire, so its time was not asked';
  end if;
  if v_zone_what not like '%since '
       || to_char(v_zone_top.since at time zone 'America/Denver', 'HH24:MI') || '%'
     or v_zone_what like '%since ' || to_char(v_zone_top.since, 'HH24:MI') || '%' then
    raise exception '14: the narrow report does not read the practice''s zone';
  end if;
  raise notice '14: and so does the narrow one - both format() calls, not just the first';
end $$;

select 'THE PRACTICE NOTICES A BURST VERIFIED' as verified;

rollback;
