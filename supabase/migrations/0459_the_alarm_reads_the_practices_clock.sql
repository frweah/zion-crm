-- The alarm reads the practice's clock
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/migrations/0459_the_alarm_reads_the_practices_clock.sql
--
-- Found while proving 0458, on the eight reports open at the time. A report
-- filed at 13:55 Mountain said "Read volume is up across 9 tables since
-- 20:50" - and 20:50 is UTC, which is five minutes BEFORE the report in real
-- time and nearly seven hours after it on the face of it. `to_char` on a
-- timestamptz renders in the server's zone, and the server is UTC, which is
-- the same fault `fmtStamp`, `today()` and now `fmtDay` were each fixed for.
--
-- It is fixed here rather than written down because 0458 made it worse: that
-- migration's own clause reads `at time zone 'America/Denver'`, correctly, so
-- a broad burst beside a verify run would have printed one time in UTC and the
-- other in Mountain inside a single sentence. Two zones in one sentence is
-- harder to read than either zone consistently, and the half that was already
-- right is not the half to change.
--
-- The body below was read off `pg_get_functiondef` and both occurrences were
-- replaced by count, with the count asserted before and the old form asserted
-- gone afterwards - a replace-all that silently matched once would otherwise
-- leave one branch printing UTC.
--
-- Tolerates the old code: nothing in the application calls this function, and
-- the only change is which zone a time is rendered in.

begin;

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
   order by reads_this_interval desc limit 1;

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
      'Read volume is up across %s tables since %s, %s hardest at %s reads '
      || 'against a usual %s. That many at once is usually the practice''s own '
      || 'suite or a sweep rather than a screen - check what was running.',
      v_tables, to_char(v_top.since at time zone 'America/Denver', 'HH24:MI'), v_top.relname,
      v_top.reads_this_interval, v_top.usual) || v_overlap);
    return 1;
  end if;

  -- Narrow: this is the one worth waking up for. One report, naming all of
  -- them, suppressed for an hour on the table at the top of it - the same
  -- suppression as before, so a loop that runs for twenty minutes is reported
  -- once rather than four times.
  if exists (
    select 1 from public.problem_reports
     where staff_id = v_author
       and what like 'Unusual read volume on ' || v_top.relname || '%'
       and created_at > now() - interval '1 hour'
  ) then
    return 0;
  end if;

  select string_agg(a.relname || ' (' || a.reads_this_interval || ' against a usual '
                    || a.usual || ')', ', ' order by a.reads_this_interval desc)
    into v_names
    from public.read_rate_alarm() a;

  insert into public.problem_reports (staff_id, screen, what)
  values (v_author, 'Admin → System', format(
    'Unusual read volume on %s since %s: %s. Few enough tables that this is '
    || 'likely one screen - the PostgREST logs for that window say which seat.',
    v_top.relname, to_char(v_top.since at time zone 'America/Denver', 'HH24:MI'), v_names) || v_overlap);

  return 1;
end;
$function$
;

revoke execute on function public.tell_someone_about_a_burst() from anon, authenticated;
grant execute on function public.tell_someone_about_a_burst() to service_role;

do $$
declare
  v_def text := pg_get_functiondef('public.tell_someone_about_a_burst()'::regprocedure);
begin
  if has_function_privilege('anon', 'public.tell_someone_about_a_burst()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.tell_someone_about_a_burst()', 'EXECUTE') then
    raise exception 'A seat can execute tell_someone_about_a_burst.';
  end if;
  if not has_function_privilege('service_role', 'public.tell_someone_about_a_burst()', 'EXECUTE') then
    raise exception 'service_role cannot execute tell_someone_about_a_burst.';
  end if;
  -- Read off the live definition rather than off this file: both branches, and
  -- no bare one left behind.
  if position($q$to_char(v_top.since, 'HH24:MI')$q$ in v_def) > 0 then
    raise exception 'A burst time is still rendered in the server''s zone.';
  end if;
  raise notice 'ok  both burst times render in the practice''s zone, and no seat can execute the function - read from the catalog';
end $$;

commit;
