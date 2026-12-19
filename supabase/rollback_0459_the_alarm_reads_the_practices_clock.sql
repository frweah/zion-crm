-- Rollback of 0459. Authored from the live catalog before 0459 was applied.
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/rollback_0459_the_alarm_reads_the_practices_clock.sql
--
-- This puts the burst times back into the server's zone, which is UTC, and is
-- therefore a rollback to a known wrong reading. It exists because every
-- migration has one, not because anybody should want it.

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
      v_tables, to_char(v_top.since, 'HH24:MI'), v_top.relname,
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
    v_top.relname, to_char(v_top.since, 'HH24:MI'), v_names) || v_overlap);

  return 1;
end;
$function$
;

revoke execute on function public.tell_someone_about_a_burst() from anon, authenticated;
grant execute on function public.tell_someone_about_a_burst() to service_role;

do $$
begin
  if position($q$at time zone 'America/Denver', 'HH24:MI'$q$ in
       pg_get_functiondef('public.tell_someone_about_a_burst()'::regprocedure)) > 0
     and position($q$v_top.since at time zone$q$ in
       pg_get_functiondef('public.tell_someone_about_a_burst()'::regprocedure)) > 0 then
    raise exception 'The burst times are still in the practice''s zone after the rollback.';
  end if;
  raise notice 'ok  the previous body is back';
end $$;

commit;
