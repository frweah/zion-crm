-- One-time: watch the alarm fire, on the live database, not in a rollback
--
-- 0451's verify script and 0454's dry run both prove the arithmetic inside a
-- transaction that is rolled back. That is the right place for arithmetic and
-- the wrong place for this question, which is whether the thing fires at all
-- when nobody is holding a transaction open: the job writing, the alarm
-- reading what the job wrote, and a report arriving where somebody sees it.
--
-- The owner's reason for asking, which is the right one: it had reported zero
-- problems, which is correct for a quiet night and is also exactly what an
-- alarm that cannot fire reports. Every other check tonight earned its trust
-- by being watched failing. This one had not.
--
-- The burst is deliberately enormous rather than realistic. Several real
-- tables are still bursting in the live window from the suite's own run, and
-- a fixture has to be the hardest-hit table to be the one named - a fixture
-- cannot outvote the practice. The companion cleanup takes its rows out.

begin;

do $$
declare v_fixtures int;
begin
  select count(*) into v_fixtures from public.read_rate_samples where relname = 'zz_fixture_burst';
  if v_fixtures > 0 then
    raise exception 'BEFORE: fixture rows are already here - run the cleanup first';
  end if;
  raise notice 'BEFORE: no fixture rows, and % report(s) on file',
    (select count(*) from public.problem_reports);
end $$;

insert into public.read_rate_samples (relname, reads, taken_at)
select 'zz_fixture_burst', 1000 + (g * 4), now() - make_interval(mins => (13 - g) * 5)
  from generate_series(0, 11) as g;
insert into public.read_rate_samples (relname, reads, taken_at)
values ('zz_fixture_burst', 1044 + 500000, now());

do $$
declare r record; v_filed int; v_what text;
begin
  for r in select * from public.read_rate_alarm() where relname = 'zz_fixture_burst' loop
    raise notice 'THE ALARM FIRED: % read % times in the interval, against a usual %',
      r.relname, r.reads_this_interval, r.usual;
  end loop;
  if not found then
    raise exception 'THE ALARM DID NOT FIRE on a burst of half a million reads';
  end if;

  select public.tell_someone_about_a_burst() into v_filed;
  if v_filed < 1 then
    raise exception 'The alarm fired and filed nothing - nobody would have been told';
  end if;

  select r2.what into v_what from public.problem_reports r2
    join public.staff s on s.id = r2.staff_id
   where s.is_system and r2.resolved_at is null
   order by r2.created_at desc limit 1;

  if v_what is null or v_what not like '%zz_fixture_burst%' then
    raise exception 'A report was filed but it does not name the burst: %', coalesce(v_what, '<none>');
  end if;
  raise notice 'SOMEBODY WAS TOLD, open on Admin → System: %', v_what;
end $$;

commit;
