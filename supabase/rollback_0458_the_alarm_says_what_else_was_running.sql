-- Rollback of 0458. Authored from the live catalog before 0458 was applied,
-- so what follows is the definition that was actually running, not a reading
-- of an older migration.
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/rollback_0458_the_alarm_says_what_else_was_running.sql
--
-- 0458 adds a sentence to the report and nothing else, so the rollback is the
-- previous body put back. The grants are written again below because a
-- create-or-replace leaves them alone but the rule about them is worth
-- restating where it can be read.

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
$function$
;

revoke execute on function public.tell_someone_about_a_burst() from anon, authenticated;
grant execute on function public.tell_someone_about_a_burst() to service_role;

do $$
begin
  if has_function_privilege('anon', 'public.tell_someone_about_a_burst()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.tell_someone_about_a_burst()', 'EXECUTE') then
    raise exception 'A seat can execute tell_someone_about_a_burst.';
  end if;
  if position('v_overlap' in pg_get_functiondef(
       'public.tell_someone_about_a_burst()'::regprocedure)) > 0 then
    raise exception 'The attribution clause is still in the function after the rollback.';
  end if;
  raise notice 'ok  the previous body is back and no seat can execute it';
end $$;

commit;
