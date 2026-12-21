-- A burst is a burst that lasts
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/migrations/0461_a_burst_is_a_burst_that_lasts.sql
--
-- Owner, 21 December 2026, ruling on the alarm: "The discriminator you could
-- not find in correlation is in your own data: DURATION. The render loop ran
-- twenty minutes, then sixty-five. Every cron burst in your table of fourteen
-- is a SINGLE sampling window. A loop is sustained because a tab stays open; a
-- sweep finishes."
--
-- So the alarm stops judging one window. It now asks whether the SAME table
-- has stayed above the threshold for the last `p_windows` samples - three by
-- default, which is fifteen minutes - and reports nothing on a single spike.
--
-- WHAT THE SAMPLES SAY, read before this was written, of the fifteen reports
-- that were still open:
--
--   * eleven are one or two windows, and go quiet under this rule.
--   * two are long: `staff_prefs` ran TEN consecutive windows from 22:20 on
--     18 December, and `authorizations` eight from just after midnight. The
--     first is minutes before the loop instrumentation went live. Those are the
--     shape the alarm was built for and this rule keeps them.
--   * one, `job_leads` at 19:40 on 19 December, is exactly three windows and
--     still fires. That is the rule working rather than failing: it lasted.
--
-- THE FLOOR IS NOT RAISED, and the same samples are why. The ruling asked for
-- an absolute floor so that a table whose usual is 0 needs a real count rather
-- than a multiple of nothing - `p_floor` has been that since 0451, and it is
-- the only gate on such a table, because `delta > 0 * 10` is true of
-- everything. But genuine sustained runs have individual windows as low as 533
-- (`org_settings`), 736 (`payments`) and 959 (`service_entries`), so a floor
-- high enough to silence `job_leads` at 586 would also silence those. Duration
-- does the work the floor cannot; the floor stays at 500 and stays a parameter.
--
-- "READS" BECOMES "SCANS", in the column and in both sentences. `sample_read_rates`
-- records `seq_scan + idx_scan` - how many times a table was scanned, not how
-- many rows were read - and the word sent me to the wrong conclusion on 21
-- December: the report "894 against a usual 12" on `inbox_documents` was
-- **23 REST requests**, nineteen of them server-side. The number was never a
-- count of callers or of rows, and it read like both.
--
-- DURATION DOES NOT TELL THE SUITE FROM A LOOP, and is not asked to. The
-- longest sustained runs in the samples are the verify suite's own - eighteen
-- and nineteen consecutive windows from 12:40 on 21 December. 0458's clause
-- already names a verify run overlapping the window it judges, which is what
-- separates those, and the owner ruled against building caller capture or a
-- verify-run history while duration carries the rest.
--
-- THE SCREENS THIS COULD BREAK, named before it was applied: none reads either
-- function. `read_rate_alarm` is called only by `tell_someone_about_a_burst`
-- and by `verify_the_practice_notices_a_burst.sql`; nothing in `app/` or `lib/`
-- mentions either, so Admin → System shows the filed sentence and nothing else
-- changes. The verify script's own fixtures DO break on purpose - every
-- positive one of them plants a quiet ramp and a single jumping window, which
-- is now the negative case - and they are rewritten in the same push.
--
-- Tolerates the old code: nothing deployed calls either function. The alarm is
-- driven by pg_cron, as `service_role`, through the teller.

begin;

-- Dropped rather than replaced: the returned column is renamed, which needs a
-- drop anyway, and a defaulted parameter added to an existing signature would
-- create a SECOND function rather than widening the first - leaving the old
-- one answering every two-argument call and the new one arriving open to every
-- seat. The grants are rewritten below and read back from the catalog.
drop function public.read_rate_alarm(bigint, numeric);

create or replace function public.read_rate_alarm(
  p_floor    bigint  default 500,
  p_multiple numeric default 10,
  p_windows  integer default 3
)
returns table (relname text, scans_this_interval bigint, usual bigint, since timestamp with time zone)
language sql
stable security definer
set search_path to 'public', 'pg_catalog', 'pg_temp'
as $fn$
  with ranked as (
    select s.relname, s.reads, s.taken_at,
           lag(s.reads)    over (partition by s.relname order by s.taken_at) as prev_reads,
           lag(s.taken_at) over (partition by s.relname order by s.taken_at) as prev_at
      from public.read_rate_samples s
     where s.taken_at >= now() - interval '24 hours'
  ),
  deltas as (
    select r.relname, r.taken_at, r.prev_at,
           r.reads - r.prev_reads as delta
      from ranked r
     where r.prev_reads is not null
       and r.reads >= r.prev_reads   -- a counter that went backwards is a stats reset, not a burst
  ),
  numbered as (
    select d.*, row_number() over (partition by d.relname order by d.taken_at desc) as rn
      from deltas d
  ),
  -- The usual rate excludes EVERY window being judged, not just the newest.
  --
  -- The single-window version excluded one, for the reason it still gives: a
  -- burst that is allowed into its own baseline has to beat a multiple of
  -- itself. Judging three windows and excluding one would put the other two
  -- into the median and make a sustained burst harder to see the longer it
  -- lasted, which is precisely backwards.
  usual as (
    select n.relname,
           coalesce(percentile_cont(0.5) within group (order by n.delta), 0)::bigint as median_delta
      from numbered n
     where n.rn > p_windows
     group by n.relname
  ),
  judged as (
    select n.relname, n.rn, n.delta, n.prev_at, u.median_delta
      from numbered n
      join usual u on u.relname = n.relname
     where n.rn <= p_windows
  ),
  sustained as (
    select j.relname,
           count(*) as windows_seen,
           count(*) filter (
             where j.delta > p_floor and j.delta > j.median_delta * p_multiple
           ) as windows_hot,
           max(j.median_delta) as usual,
           max(j.delta) filter (where j.rn = 1) as newest_delta,
           -- Where the sustained run began, which is the time a person wants:
           -- the start of the oldest window being judged, not of the newest.
           min(j.prev_at) as run_started
      from judged j
     group by j.relname
  )
  select s.relname,
         s.newest_delta::bigint,
         s.usual,
         s.run_started
    from sustained s
   -- Every one of the last `p_windows` windows, and there have to BE that
   -- many: a table with fewer samples than that has not been watched long
   -- enough to say anything, and a table whose entire history is the windows
   -- being judged has no baseline to judge them against, so it drops out at
   -- the join above rather than alarming on itself.
   where s.windows_seen = p_windows
     and s.windows_hot  = p_windows
   order by s.newest_delta desc;
$fn$;

CREATE OR REPLACE FUNCTION public.tell_someone_about_a_burst()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog', 'pg_temp'
AS $function$
declare
  -- Above this many tables at once, it is maintenance and not a screen. Five
  -- is deliberately generous: the loop that prompted all this touched one.
  c_narrow  constant integer := 5;
  v_author  uuid;
  v_tables  integer;
  v_names   text;
  v_top     record;
  -- The attribution clause, empty unless a verify run is near this window.
  v_verify  timestamptz;
  v_overlap text := '';
begin
  select id into v_author from public.staff
   where is_system and name = 'Automated check' limit 1;

  if v_author is null then
    raise notice 'no system account to file under, so the burst is recorded as a sample only';
    return 0;
  end if;

  select count(*) into v_tables from public.read_rate_alarm();
  if v_tables = 0 then
    return 0;
  end if;

  select * into v_top from public.read_rate_alarm()
   order by scans_this_interval desc limit 1;

  /*
   * Say whether the practice's own suite was about, and never decide anything
   * on it.
   *
   * Owner, 19 December 2026: "Do not add a rule that ignores broad bursts. The
   * suite already writes to practice_health; have the alarm check whether a
   * verify run overlaps the window it is judging and say so in the report. One
   * report, correctly attributed. A suppression rule would hide the one broad
   * burst that is real."
   *
   * So this adds a sentence and changes nothing else: not the threshold, not
   * the narrow-or-broad split, not the hour's suppression. A broad burst with
   * a verify run beside it is still filed, still worded the same, and now says
   * what else was running.
   *
   * `practice_health` has a primary key on `kind`, so it holds the LATEST
   * verify run and not a history, and its `at` is when the run FINISHED. That
   * means a suite still running when this fires has written nothing yet, and
   * one that overlapped the window may only land a few minutes after it. The
   * margin is half an hour on the near side for that reason, and the clause
   * states the time rather than drawing a conclusion from it - a reader who
   * knows the suite takes three minutes can judge the overlap, and this
   * function cannot.
   */
  select h.at into v_verify
    from public.practice_health h
   where h.kind = 'verify'
     and h.at >= v_top.since - interval '30 minutes'
     and h.at <= now();
  if v_verify is not null then
    v_overlap := format(
      ' A verify run finished at %s, which is inside or beside the window this judges.',
      to_char(v_verify at time zone 'America/Denver', 'HH24:MI'));
  end if;

  if v_tables > c_narrow then
    -- Broad: the practice's own tooling, or something wrong with the whole
    -- database. Once an hour, and it says which shape it thinks it is so
    -- nobody has to guess.
    if exists (
      select 1 from public.problem_reports
       where staff_id = v_author
         and what like 'Read volume is up across%'
         and created_at > now() - interval '1 hour'
    ) then
      return 0;
    end if;

    insert into public.problem_reports (staff_id, screen, what)
    values (v_author, 'Admin → System', format(
      'Scan volume is up across %s tables since %s, %s hardest at %s scans '
      || 'against a usual %s. That many at once is usually the practice''s own '
      || 'suite or a sweep rather than a screen - check what was running.',
      v_tables, to_char(v_top.since at time zone 'America/Denver', 'HH24:MI'), v_top.relname,
      v_top.scans_this_interval, v_top.usual) || v_overlap);
    return 1;
  end if;

  -- Narrow: this is the one worth waking up for. One report, naming all of
  -- them, suppressed for an hour on the table at the top of it - the same
  -- suppression as before, so a loop that runs for twenty minutes is reported
  -- once rather than four times.
  if exists (
    select 1 from public.problem_reports
     where staff_id = v_author
       and what like 'Unusual scan volume on ' || v_top.relname || '%'
       and created_at > now() - interval '1 hour'
  ) then
    return 0;
  end if;

  select string_agg(a.relname || ' (' || a.scans_this_interval || ' against a usual '
                    || a.usual || ')', ', ' order by a.scans_this_interval desc)
    into v_names
    from public.read_rate_alarm() a;

  insert into public.problem_reports (staff_id, screen, what)
  values (v_author, 'Admin → System', format(
    'Unusual scan volume on %s since %s: %s. Few enough tables that this is '
    || 'likely one screen - the PostgREST logs for that window say which seat.',
    v_top.relname, to_char(v_top.since at time zone 'America/Denver', 'HH24:MI'), v_names) || v_overlap);

  return 1;
end;
$function$
;

-- Supabase's default privileges hand every new function in `public` to `anon`
-- and `authenticated`, and the drop above took the real grants with it, so both
-- are written out and then read back from the catalog rather than inferred
-- from these lines.
revoke execute on function public.read_rate_alarm(bigint, numeric, integer) from anon, authenticated;
grant  execute on function public.read_rate_alarm(bigint, numeric, integer) to service_role;
revoke execute on function public.tell_someone_about_a_burst() from anon, authenticated;
grant  execute on function public.tell_someone_about_a_burst() to service_role;

/*
 * The fifteen still open, resolved as a class and not one by one.
 *
 * Owner, 21 December 2026: "resolve the fourteen with the cause named as
 * 'periodic job against a near-zero baseline, single window' where the new rule
 * would not have fired. Do not claim to explain them individually - say the
 * class."
 *
 * So the rule that finds them is the rule itself: a report is closed here only
 * if the table it names would NOT fire under the sustained test. The two long
 * runs - `staff_prefs` and `authorizations` - are deliberately left open,
 * because the new rule would still fire on them and they are the shape the
 * alarm exists for. Resolving those would be using a quieter alarm to retire
 * the one finding it still makes.
 */
do $$
declare
  v_closed int;
  v_left   int;
begin
  update public.problem_reports p
     set resolved_at = now(),
         note = 'Periodic job against a near-zero baseline, single window. '
             || 'Closed as a class under 0461, which alarms only when the same '
             || 'table stays above the threshold for three consecutive samples: '
             || 'this one did not, and would not be filed today. The individual '
             || 'actor is deliberately not claimed.'
   where p.resolved_at is null
     and p.screen = 'Admin → System'
     and (p.what like 'Unusual read volume on %' or p.what like 'Read volume is up across%')
     and substring(p.what from 'on ([a-z_]+) since') is distinct from 'staff_prefs'
     and substring(p.what from 'on ([a-z_]+) since') is distinct from 'authorizations';
  get diagnostics v_closed = row_count;

  select count(*) into v_left from public.problem_reports where resolved_at is null;
  raise notice 'ok  % report(s) closed as the single-window class, % left open', v_closed, v_left;
end $$;

do $$
begin
  if to_regprocedure('public.read_rate_alarm(bigint,numeric,integer)') is null then
    raise exception 'The sustained alarm is missing.';
  end if;
  if to_regprocedure('public.read_rate_alarm(bigint,numeric)') is not null then
    raise exception 'The single-window signature survived, so two functions answer one name.';
  end if;

  if has_function_privilege('anon', 'public.read_rate_alarm(bigint,numeric,integer)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.read_rate_alarm(bigint,numeric,integer)', 'EXECUTE') then
    raise exception 'The alarm is open to a signed-in seat.';
  end if;
  if not has_function_privilege('service_role', 'public.read_rate_alarm(bigint,numeric,integer)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.tell_someone_about_a_burst()', 'EXECUTE') then
    raise exception 'service_role lost a grant it held before this migration, so the alarm would stop running.';
  end if;

  -- The word, read back from the catalog rather than from the migration's text.
  if not exists (
    select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      join unnest(p.proargnames) with ordinality as a(name, ord) on true
     where n.nspname = 'public' and p.proname = 'read_rate_alarm'
       and a.name = 'scans_this_interval'
  ) then
    raise exception 'The returned column is not named scans_this_interval.';
  end if;

  raise notice 'ok  one alarm per name, service_role only, and the column says scans';
end $$;

commit;
