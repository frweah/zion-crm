-- Three of the alarm's reports, resolved with the cause named
--
-- The read-rate alarm filed three reports on the evening of 18 December -
-- 21:00, 22:00 and 22:05 Mountain - and all three are the verify suite's own
-- runs, which finished at 21:40, 21:55 and 22:05. The suite reads 195 scripts
-- worth of fixtures against every table the practice has rules about, so
-- `authorizations` at 248,586 reads against a usual 17,690 is the suite and
-- nothing else; no staff member was working at that hour and nothing else was
-- connected.
--
-- They are resolved rather than deleted, which is the standing rule for a
-- report this work files, and each says in its note why. They are left as a
-- question for the owner rather than tuned away: the suite will trip this
-- alarm every night it runs, and whether the alarm should know about the
-- suite - or whether a nightly report naming the suite is the right amount of
-- noise - is his call, not one to make quietly at eleven at night.

do $$
declare
  v_author uuid;
  v_closed int;
  v_open   int;
begin
  select id into v_author from public.staff where is_system and name = 'Automated check' limit 1;

  update public.problem_reports
     set resolved_at = now(),
         resolved_by = v_author,
         note = 'The verify suite''s own run, not a seat. The suite finished at 21:40, 21:55 '
                'and 22:05 Mountain and reads every table the practice has a rule about. '
                'Left for the owner to decide whether the alarm should know about the suite.'
   where resolved_at is null
     and screen = 'Admin → System'
     and (what like 'Read volume is up across%' or what like 'Unusual read volume on%')
     and created_at > timestamptz '2026-12-19 03:30:00+00';
  get diagnostics v_closed = row_count;

  select count(*) into v_open from public.problem_reports where resolved_at is null;
  raise notice '% report(s) resolved with the cause named; % open report(s) left', v_closed, v_open;
end $$;
