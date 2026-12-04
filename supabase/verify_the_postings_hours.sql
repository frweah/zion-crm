-- How many hours the posting is (0422)
--
-- What has to hold:
--
--   The posting takes Full-time, Part-time and Flexible, and nothing else. A
--   word the paste box could never produce - "Full time", "PT", "Casual" - is
--   refused as it is written, rather than kept and read back at somebody later.
--
--   Blank is one of the four. Most postings do not say, and the screens send
--   an empty string for a field nobody filled in, so both null and '' are
--   permitted and mean the same thing: nobody said.
--
--   A posting that already has hours keeps them when something else about it
--   changes, and the hours can be corrected to any of the four without
--   touching anything else.
--
--   The job card reads the posting through client_job_history, so the column
--   reaches that view, and the view still answers as the person reading it
--   rather than as its owner.
--
--   Everybody who may write a job search may write the hours, and the column
--   arrived granted rather than needing one: a new column on a table with no
--   column ACLs is readable and writable by whoever may read and write the
--   table, which is what makes `select *` safe on it.
--
--   `hours_week` is a different question and still answers it. The two are not
--   the same field under two names, and writing one does not disturb the other.
--
-- Everything is rolled back.

begin;

do $$
declare
  v_staff uuid;
  v_employer uuid;
  v_lead uuid;
  v_client uuid;
  v_match uuid;
  v_word text; v_hours text; v_n integer;
  failures text[] := '{}';
begin
  insert into public.staff (name, email, role, active)
  values ('ZZ Hours Searcher', 'zz-hours-searcher@example.test', 'Job Search', true)
  returning id into v_staff;

  insert into public.employers (name) values ('ZQ Hours Diner') returning id into v_employer;

  -- ── the four the column accepts ────────────────────────────
  foreach v_word in array array['Full-time', 'Part-time', 'Flexible'] loop
    begin
      insert into public.job_leads (employer_id, title, schedule, source, created_by)
      values (v_employer, 'ZQ Dishwasher', v_word, 'Pasted list', v_staff)
      returning id into v_lead;
      if (select schedule from public.job_leads where id = v_lead) is distinct from v_word then
        failures := failures || format('a posting written as %L read back as %L', v_word,
          (select schedule from public.job_leads where id = v_lead));
      end if;
    exception when check_violation then
      failures := failures || format('%L is one of the four and was refused', v_word);
    end;
  end loop;

  -- Blank, both ways of saying it.
  begin
    insert into public.job_leads (employer_id, title, schedule, source, created_by)
    values (v_employer, 'ZQ Cook', '', 'Pasted list', v_staff);
  exception when check_violation then
    failures := failures || 'an empty Hours field was refused, so a posting that does not say cannot be saved'::text;
  end;
  begin
    insert into public.job_leads (employer_id, title, schedule, source, created_by)
    values (v_employer, 'ZQ Baker', null, 'Pasted list', v_staff);
  exception when check_violation then
    failures := failures || 'a posting with nothing said about the hours was refused'::text;
  end;

  -- ── and nothing else ───────────────────────────────────────
  --
  -- Each of these is a shape a real paste or a hand-typed correction arrives
  -- in, and each would read back at somebody as the hours if it were kept.
  foreach v_word in array array['Full time', 'full-time', 'PT', 'Part Time', 'Casual', 'Seasonal', '32 hrs'] loop
    begin
      insert into public.job_leads (employer_id, title, schedule, source, created_by)
      values (v_employer, 'ZQ Refused', v_word, 'Pasted list', v_staff);
      failures := failures || format('%L was kept as the hours', v_word);
    exception when check_violation then
      null;
    end;
  end loop;

  -- ── corrected, and not disturbed ───────────────────────────
  insert into public.job_leads (employer_id, title, schedule, hours_week, source, created_by)
  values (v_employer, 'ZQ Server', 'Part-time', '20', 'Pasted list', v_staff)
  returning id into v_lead;

  update public.job_leads set title = 'ZQ Server, evenings' where id = v_lead;
  select schedule, hours_week into v_word, v_hours from public.job_leads where id = v_lead;
  if v_word is distinct from 'Part-time' then
    failures := failures || format('changing the title moved the hours to %L', v_word);
  end if;
  if v_hours is distinct from '20' then
    failures := failures || format('the posting''s hours a week became %L', v_hours);
  end if;

  update public.job_leads set schedule = 'Full-time' where id = v_lead;
  select schedule, hours_week into v_word, v_hours from public.job_leads where id = v_lead;
  if v_word is distinct from 'Full-time' then
    failures := failures || format('a correction to the hours read back as %L', v_word);
  end if;
  if v_hours is distinct from '20' then
    failures := failures || format('correcting the hours changed hours a week to %L', v_hours);
  end if;

  begin
    update public.job_leads set schedule = 'Weekends' where id = v_lead;
    failures := failures || 'a posting could be corrected to a word the column does not accept'::text;
  exception when check_violation then
    null;
  end;

  -- ── it reaches the job card ────────────────────────────────
  -- `clients.schedule` is a different question with the same word on it - when
  -- the client can work - and nothing here touches it.
  insert into public.clients (name, stage)
  values ('ZZ Hours ZQ Client', 'Job Search') returning id into v_client;
  insert into public.lead_matches (lead_id, client_id, status, created_by)
  values (v_lead, v_client, 'Saved', v_staff) returning id into v_match;

  select schedule into v_word from public.client_job_history where match_id = v_match;
  if v_word is distinct from 'Full-time' then
    failures := failures || format('the job card reads the hours as %L', coalesce(v_word, '(nothing)'));
  end if;

  -- The view answers as the person reading it. A `create or replace view`
  -- clears this option while keeping the grants, which is how 0419 turned
  -- client_job_history into a view that read as its owner.
  if not exists (
    select 1 from pg_class
     where oid = 'public.client_job_history'::regclass
       and 'security_invoker=true' = any (reloptions)
  ) then
    failures := failures || 'client_job_history no longer reads as the person reading it'::text;
  end if;

  -- ── granted by the table, not by a column ──────────────────
  --
  -- The column arrived readable because job_leads has no column ACLs. If one
  -- is ever added, every later column arrives ungranted and `select *` on this
  -- table starts failing for a signed-in person - so the question is asked of
  -- the catalog rather than of a list of columns somebody keeps up to date.
  select count(*) into v_n
    from pg_attribute
   where attrelid = 'public.job_leads'::regclass
     and attnum > 0 and not attisdropped and attacl is not null;
  if v_n > 0 then
    failures := failures || format('job_leads has %s column grant(s), so a new column arrives ungranted', v_n);
  end if;
  if not has_column_privilege('authenticated', 'public.job_leads', 'schedule', 'SELECT') then
    failures := failures || 'a signed-in person cannot read the posting''s hours'::text;
  end if;
  if not has_column_privilege('authenticated', 'public.job_leads', 'schedule', 'UPDATE') then
    failures := failures || 'a signed-in person cannot correct the posting''s hours'::text;
  end if;

  -- ── the fixture exercised the rule ─────────────────────────
  --
  -- Without this, a fixture that failed to insert anything would report every
  -- rule above as holding.
  select count(*) into v_n from public.job_leads
   where employer_id = v_employer and coalesce(schedule, '') <> '';
  if v_n < 4 then
    failures := failures || format('the fixture only wrote %s postings with hours on them, so it asked nothing', v_n);
  end if;

  if array_length(failures, 1) > 0 then
    raise exception E'the posting''s hours:\n  - %', array_to_string(failures, E'\n  - ');
  end if;
  raise notice 'the posting''s hours: all ok';
end $$;

rollback;
