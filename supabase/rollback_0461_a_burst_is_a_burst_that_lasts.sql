-- Rollback of 0461. Authored from the live catalog before 0461 was applied.
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/rollback_0461_a_burst_is_a_burst_that_lasts.sql
--
-- 0461 drops `read_rate_alarm` to add a window count and to rename a returned
-- column, so this drops the widened one and puts the original back, body read
-- off `pg_get_functiondef` rather than off an older migration. The grants are
-- written out explicitly because a drop takes them with it: postgres and
-- service_role, never a signed-in seat.
--
-- It deliberately does NOT re-open the fifteen reports 0461 resolves. Those
-- were resolved with a cause named, and a rollback of the rule does not make
-- the cause untrue.

begin;

drop function if exists public.read_rate_alarm(bigint, numeric, integer);

CREATE OR REPLACE FUNCTION public.read_rate_alarm(p_floor bigint DEFAULT 500, p_multiple numeric DEFAULT 10)
 RETURNS TABLE(relname text, reads_this_interval bigint, usual bigint, since timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog', 'pg_temp'
AS $function$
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
       and r.reads >= r.prev_reads          -- a counter that went backwards is a stats reset, not a burst
  ),
  latest as (
    select distinct on (d.relname) d.relname, d.delta, d.prev_at
      from deltas d
     order by d.relname, d.taken_at desc
  ),
  -- The usual rate is taken from every interval EXCEPT the one being judged.
  --
  -- Including it lets a burst inflate its own baseline, and the shorter the
  -- history the worse it is: with two intervals of 5 and 953, the median is
  -- 479 and the burst has to beat ten times itself to be noticed. The dry run
  -- caught this before it was applied - the verify script's fixture happened
  -- to carry five samples and passed, which is exactly how an off-by-a-median
  -- survives into production.
  numbered as (
    select d.*, row_number() over (partition by d.relname order by d.taken_at desc) as rn
      from deltas d
  ),
  usual as (
    select n.relname,
           coalesce(percentile_cont(0.5) within group (order by n.delta), 0)::bigint as median_delta
      from numbered n
     where n.rn > 1
     group by n.relname
  )
  select l.relname,
         l.delta::bigint,
         u.median_delta,
         l.prev_at
    from latest l
    join usual u on u.relname = l.relname
   where l.delta > p_floor
     and l.delta > (u.median_delta * p_multiple)
   order by l.delta desc;
$function$
;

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

revoke execute on function public.read_rate_alarm(bigint, numeric) from anon, authenticated;
grant  execute on function public.read_rate_alarm(bigint, numeric) to service_role;
revoke execute on function public.tell_someone_about_a_burst() from anon, authenticated;
grant  execute on function public.tell_someone_about_a_burst() to service_role;

do $$
begin
  if to_regprocedure('public.read_rate_alarm(bigint,numeric)') is null then
    raise exception 'The previous signature is missing after the rollback.';
  end if;
  if to_regprocedure('public.read_rate_alarm(bigint,numeric,integer)') is not null then
    raise exception 'The widened signature survived, so two functions answer one name.';
  end if;
  if has_function_privilege('anon', 'public.read_rate_alarm(bigint,numeric)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.read_rate_alarm(bigint,numeric)', 'EXECUTE') then
    raise exception 'The alarm is open to a seat after the rollback.';
  end if;
  if not has_function_privilege('service_role', 'public.read_rate_alarm(bigint,numeric)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.tell_someone_about_a_burst()', 'EXECUTE') then
    raise exception 'A grant the catalog held before 0461 is missing after the rollback.';
  end if;
  raise notice 'ok  the single-window alarm is back, alone, with the grants the catalog held';
end $$;

commit;
