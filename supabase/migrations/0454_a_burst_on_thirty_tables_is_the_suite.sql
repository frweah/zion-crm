-- 0454 — a burst on thirty tables is the suite
--
-- 0451's alarm went in at 20:30 Mountain and filed 36 problem reports in its
-- first fifteen minutes, on a Friday night with nobody working. It was not
-- wrong about the reads: the verify suite walked 193 scripts across every
-- table in the practice at 20:35, and the alarm dutifully filed one report per
-- table - staff 109,882 reads against a usual 2,391, invoices 99,754 against
-- 1,636, and twenty-eight more like them.
--
-- That is the failure this practice has already had once, when a parameter
-- defaulting to the interesting value sent 38 notifications in a night. An
-- alarm that files thirty reports about its own maintenance window is an alarm
-- somebody turns off, and a turned-off alarm is indistinguishable from the
-- morning of 18 December, when two bursts went unnoticed.
--
-- The shape tells them apart, and it is the whole of this migration:
--
--   A burst on ONE table is a screen. A render loop, a page re-reading the
--   same row - 953 requests from one seat against staff_onboarding - touches
--   the one or two tables that screen reads.
--
--   A burst on THIRTY tables is the practice's own tooling. The suite, the
--   smoke sweeps, a nightly job. Nothing a seat does reads thirty tables
--   harder than usual in the same five minutes.
--
-- So a narrow burst files one report naming every table in it, and a broad one
-- files a single report an hour saying volume is up across N tables - because
-- a database-wide read storm is worth knowing about once, and 0451's own
-- 30-November jam was exactly that. What is removed is the thirty.
--
-- The honest limit, found while proving this rather than after: a single
-- screen looping while the practice is already reading hard crosses the broad
-- threshold and is reported as a broad burst rather than as a screen. The
-- information is not lost with it - the broad line names the hardest-hit
-- table, and a loop reads far harder than ordinary work, so the looping table
-- is the one named. The dry run asserts exactly that, because a limitation
-- that is only written in a comment is a limitation nobody finds out about
-- until it matters.
--
-- Tolerates the old code: nothing deployed calls this; pg_cron does.

begin;

create or replace function public.tell_someone_about_a_burst()
returns integer language plpgsql security definer
set search_path to 'public', 'pg_catalog', 'pg_temp'
as $function$
declare
  -- Above this many tables at once, it is maintenance and not a screen. Five
  -- is deliberately generous: the loop that prompted all this touched one.
  c_narrow  constant integer := 5;
  v_author  uuid;
  v_tables  integer;
  v_names   text;
  v_top     record;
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
      v_top.reads_this_interval, v_top.usual));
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
    v_top.relname, to_char(v_top.since, 'HH24:MI'), v_names));

  return 1;
end;
$function$;

-- The grants, because a replaced function keeps its own and a new one would
-- not: asked for explicitly and read back from the catalog below.
revoke execute on function public.tell_someone_about_a_burst() from anon, authenticated;

do $$
begin
  if has_function_privilege('authenticated', 'public.tell_someone_about_a_burst()', 'execute')
     or has_function_privilege('anon', 'public.tell_someone_about_a_burst()', 'execute') then
    raise exception 'the catalog says a seat can still call it';
  end if;
  raise notice 'the catalog says neither anon nor authenticated can call it';
end $$;

commit;
