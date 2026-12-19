-- Cleanup for the watched-firing test, and for the flood 0451 filed
--
-- Two different things, handled two different ways on purpose.
--
-- The fixture's rows are deleted. They are a synthetic table that does not
-- exist and a report about it; there is nothing to keep.
--
-- The 36 reports 0451 filed are RESOLVED, not deleted. They are a true record
-- that the practice was told something, and the practice's own rule is that a
-- row stays on the record and the least destructive option that does the job
-- is the one taken. Resolving clears Admin → System and leaves the history,
-- and each one says in its note why it was closed rather than acted on.

begin;

do $$
declare
  v_author   uuid;
  v_fixtures int;
  v_noise    int;
begin
  select id into v_author from public.staff where is_system and name = 'Automated check' limit 1;

  delete from public.problem_reports where what like '%zz_fixture_burst%';
  get diagnostics v_fixtures = row_count;
  delete from public.read_rate_samples where relname = 'zz_fixture_burst';
  raise notice 'the fixture is gone: % report(s) and % sample(s) deleted',
    v_fixtures, (select count(*) from public.read_rate_samples where relname = 'zz_fixture_burst');

  update public.problem_reports
     set resolved_at = now(),
         resolved_by = v_author,
         note = 'Filed by the read-rate alarm in the fifteen minutes after it was installed. '
             || 'The reads were real - the verify suite walked every table at 20:35 Mountain - '
             || 'but one report per table is the fault 0454 fixes, not a problem on the screen.'
   where staff_id = v_author
     and resolved_at is null
     and (what like 'Unusual read volume on %' or what like 'Read volume is up across%');
  get diagnostics v_noise = row_count;
  raise notice '% of the alarm''s reports resolved with a note saying why', v_noise;
end $$;

do $$
declare v_open int; v_fix int; v_alarming int;
begin
  select count(*) into v_open from public.problem_reports where resolved_at is null;
  select count(*) into v_fix from public.read_rate_samples where relname like 'zz_fixture%';
  select count(*) into v_alarming from public.read_rate_alarm();
  if v_fix <> 0 then
    raise exception 'fixture samples are still here: %', v_fix;
  end if;
  raise notice 'AFTER: % open problem report(s), % fixture row(s), % table(s) alarming right now',
    v_open, v_fix, v_alarming;
end $$;

commit;
