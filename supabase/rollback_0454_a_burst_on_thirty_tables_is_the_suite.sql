-- Rollback of 0454 — a burst on thirty tables is the suite
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/rollback_0454_a_burst_on_thirty_tables_is_the_suite.sql
--
-- Authored before 0454 was applied.
--
-- This puts back the version that files one report per table per interval,
-- which filed 36 reports in its first fifteen minutes - 30 of them about the
-- verify suite reading every table at once. An alarm that does that gets
-- switched off within a week, which is the same thing as not having one.
--
-- So there is no good reason to run this. If 0454 is wrong, the thing to do
-- is to fix the threshold forward, not to go back to the flood.

begin;

create or replace function public.tell_someone_about_a_burst()
returns integer language plpgsql security definer
set search_path to 'public', 'pg_catalog', 'pg_temp'
as $function$
declare
  v_author uuid;
  v_filed  integer := 0;
  r        record;
begin
  select id into v_author from public.staff
   where is_system and name = 'Automated check' limit 1;

  if v_author is null then
    raise notice 'no system account to file under, so the burst is recorded as a sample only';
    return 0;
  end if;

  for r in select * from public.read_rate_alarm() loop
    if exists (
      select 1 from public.problem_reports
       where staff_id = v_author
         and what like 'Unusual read volume on ' || r.relname || '%'
         and created_at > now() - interval '1 hour'
    ) then
      continue;
    end if;

    insert into public.problem_reports (staff_id, screen, what)
    values (
      v_author,
      'Admin → System',
      format(
        'Unusual read volume on %s — %s reads since %s, against a usual %s. '
        || 'The PostgREST logs for that window say which seat.',
        r.relname, r.reads_this_interval, to_char(r.since, 'HH24:MI'), r.usual
      )
    );
    v_filed := v_filed + 1;
  end loop;

  return v_filed;
end;
$function$;

revoke execute on function public.tell_someone_about_a_burst() from anon, authenticated;

do $$
begin
  raise notice 'ROLLBACK OF 0454 COMPLETE — one report per table per interval again, and the suite will file thirty of them';
end $$;

commit;
