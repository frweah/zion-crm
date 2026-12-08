-- Zion Vocational Rehab CRM — an end-of-day entry nothing wrote down (0432)
--
-- `contact_log` is 81% one staff member's end-of-day report, so the reporting
-- rebuild stops reading those rows as narrative. Stopping reading them is not
-- the same as discarding them: an entry with nothing on the client's record
-- behind it is a question for the person who wrote it, and the view
-- `end_of_day_without_note` is that question.
--
-- 0425 asked whether *a* note existed within two days. 0432 asks whether a
-- note nearby is about the same work, because the first question answered
-- wrongly in the expensive direction: four entries saying a client had been
-- hired were called covered by a note about his monthly report, and the hire
-- is recorded nowhere else in this database.
--
-- Three things are asked here, in the order of how much they can cost:
--
--   the rule itself, as a truth table on the two functions — they are pure,
--     so this needs no fixtures and no client;
--
--   that the view agrees with the rule on the practice's own rows, in both
--     directions. That is the half a truth table cannot reach: a view that
--     called the function on the wrong column, or dropped the call, would
--     pass every test above. It is asked as an invariant rather than against
--     a known client, because an entry somebody writes a note for tomorrow
--     stops being a gap, and a script that failed when staff fixed something
--     would be teaching them not to;
--
--   and the view's own gates — the fixture filter, who may read it, and that
--     it is not writable.
--
-- Everything that writes is rolled back.

begin;

do $$
declare
  v_client   uuid;
  v_staff    uuid;
  v_n        integer;
  v_words    text[];
  failures   text[] := '{}';

  -- The case this rule was written for, in the practice's own words. The
  -- entry says somebody was hired; the note beside it says a monthly report
  -- went out. They share nothing, and under the old rule the note answered
  -- the entry.
  k_hire     text := 'Employment Update / In-Progress - Spoke with the client, who shared that he was hired by a grocery employer as a cart attendant';
  k_report   text := 'Client update: November monthly job progress report submitted to the VR counselor, report file uploaded to the record.';
  -- And the entry the note does answer.
  k_filed    text := 'Monthly Reports / Complete - Drafted and sent the November monthly progress report';
begin
  -- ── 1. the words of a sentence that could be missing ───────
  v_words := public.entry_words('Spoke with the client about the Harmons interview');
  if 'harmons' <> all (v_words) then
    failures := failures || 'entry_words loses an employer name'::text;
  end if;
  if 'interview' <> all (v_words) then
    failures := failures || 'entry_words loses the word interview'::text;
  end if;
  -- The paperwork vocabulary and English filler are both out, and so is
  -- anything shorter than four letters.
  if 'client' = any (v_words) or 'with' = any (v_words) or 'the' = any (v_words) then
    failures := failures || 'entry_words keeps filler or paperwork words, so every entry looks substantive'::text;
  end if;
  if cardinality(public.entry_words('Monthly progress report submitted. Complete - CC''d on the emails.')) >= 4 then
    failures := failures || 'an entry that is nothing but paperwork still has four distinctive words, so it will be flagged as missing work'::text;
  end if;
  -- Deduplicated, or a sentence that repeats a word would clear the floor on
  -- its own.
  if cardinality(public.entry_words('Harmons Harmons Harmons Harmons')) <> 1 then
    failures := failures || 'entry_words does not deduplicate'::text;
  end if;

  -- ── 2. whether a note is about the same work ───────────────
  if public.note_covers_the_entry(k_hire, k_report) then
    failures := failures || 'a note about a monthly report answers an entry about a hire, which is the fault 0432 was written for'::text;
  end if;
  if not public.note_covers_the_entry(k_filed, k_report) then
    failures := failures || 'a note about the monthly report does not answer the entry about sending the monthly report'::text;
  end if;
  -- One word is enough. Asking for more flagged 192 of November's 272
  -- entries, because the same person writes the entry and the note in
  -- different words a day apart.
  if not public.note_covers_the_entry(
       'Interview coordination with the Harmons hiring manager about Tuesday',
       'Spoke to Harmons about something else entirely') then
    failures := failures || 'one distinctive word in common is not enough to answer an entry'::text;
  end if;
  -- Whole words, not substrings: the strict direction.
  if public.note_covers_the_entry(
       'Employment outcome recorded after the employer hired him permanently',
       'Discussed what a hire would mean for his benefits') then
    failures := failures || 'a substring answers an entry, so "hire" is read as "hired"'::text;
  end if;
  -- An entry with nothing in it is covered by construction, whatever the note
  -- says, because there is nothing in it that could be missing.
  if not public.note_covers_the_entry('Monthly report submitted', 'Something unrelated') then
    failures := failures || 'an entry with fewer than four distinctive words is flagged as missing work'::text;
  end if;

  -- ── 3. the view agrees with the rule, both directions ──────
  --
  -- Over the practice's own end-of-day entries. Neither of these can be
  -- satisfied by a view that stopped calling the function.
  select count(*) into v_n
    from public.contact_log c
    join public.clients cl on cl.id = c.client_id
   where c.method = 'End of day report'
     and cl.merged_into is null
     and not public.is_fixture_name(cl.name)
     and exists (select 1 from public.notes n
                  where n.client_id = c.client_id
                    and n.at between c.date - 2 and c.date + 2
                    and public.note_covers_the_entry(
                          concat_ws(' ', c.topic, c.outcome), n.text))
     and exists (select 1 from public.end_of_day_without_note v
                  where v.client_id = c.client_id and v.date = c.date
                    -- Only where every entry of that day is answered: a day
                    -- with one answered entry and one unanswered is on the
                    -- view for the unanswered one, correctly.
                    and not exists (
                      select 1 from public.contact_log c2
                       where c2.client_id = c.client_id and c2.date = c.date
                         and c2.method = 'End of day report'
                         and not exists (select 1 from public.notes n2
                                          where n2.client_id = c2.client_id
                                            and n2.at between c2.date - 2 and c2.date + 2
                                            and public.note_covers_the_entry(
                                                  concat_ws(' ', c2.topic, c2.outcome), n2.text))));
  if v_n > 0 then
    failures := failures || format('%s end-of-day entries are on the view although a note nearby carries their words', v_n)::text;
  end if;

  select count(*) into v_n
    from public.contact_log c
    join public.clients cl on cl.id = c.client_id
   where c.method = 'End of day report'
     and cl.merged_into is null
     and not public.is_fixture_name(cl.name)
     and not exists (select 1 from public.notes n
                      where n.client_id = c.client_id
                        and n.at between c.date - 2 and c.date + 2
                        and public.note_covers_the_entry(
                              concat_ws(' ', c.topic, c.outcome), n.text))
     and not exists (select 1 from public.end_of_day_without_note v
                      where v.client_id = c.client_id and v.date = c.date);
  if v_n > 0 then
    failures := failures || format('%s end-of-day entries nothing wrote down are missing from the view', v_n)::text;
  end if;

  -- How many there are is reported rather than asserted. The number moves as
  -- staff write things down, which is the point of the flag.
  select count(*) into v_n from public.end_of_day_without_note;
  raise notice 'seen  % client-days with an end-of-day entry nothing wrote down', v_n;

  -- ── 4. a fixture is not somebody's missing paperwork ───────
  insert into public.staff (name, email, role, active)
  values ('ZZ Gap Writer', 'zz-gap-writer@example.test', 'Job Coach', true)
  returning id into v_staff;
  insert into public.clients (name, stage, status)
  values ('ZZ Gap Client', 'Job Search', 'Active') returning id into v_client;

  insert into public.contact_log (client_id, date, method, topic, outcome, staff_id)
  values (v_client, public.practice_today(), 'End of day report',
          'Employment Update',
          'Spoke with the client, who shared that he was hired by a grocery employer as a cart attendant',
          v_staff);

  if exists (select 1 from public.end_of_day_without_note where client_id = v_client) then
    failures := failures || 'a fixture client appears on the end-of-day flag, so a rolled-back test becomes somebody''s missing paperwork'::text;
  end if;

  -- ── 5. and the view's gates ────────────────────────────────
  select count(*) into v_n from pg_class
   where oid = 'public.end_of_day_without_note'::regclass
     and (reloptions @> array['security_invoker=true']
       or reloptions @> array['security_invoker=on']);
  if v_n <> 1 then
    failures := failures || 'the end-of-day view does not read as the person reading it, so it answers for clients they may not see'::text;
  end if;

  select count(*) into v_n from information_schema.role_table_grants
   where table_schema = 'public' and table_name = 'end_of_day_without_note'
     and grantee in ('anon', 'authenticated') and privilege_type <> 'SELECT';
  if v_n <> 0 then
    failures := failures || 'the end-of-day view is writable'::text;
  end if;
  select count(*) into v_n from information_schema.role_table_grants
   where table_schema = 'public' and table_name = 'end_of_day_without_note'
     and grantee = 'authenticated' and privilege_type = 'SELECT';
  if v_n <> 1 then
    failures := failures || 'the end-of-day view cannot be read by a member of staff at all'::text;
  end if;

  -- And the two functions are nobody's but a signed-in seat's.
  select count(*) into v_n
    from pg_proc p
    join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public'
     and p.proname in ('entry_words', 'note_covers_the_entry')
     and (has_function_privilege('anon', p.oid, 'execute')
       or has_function_privilege('public', p.oid, 'execute'));
  if v_n <> 0 then
    failures := failures || 'the end-of-day word functions are open to anon or public'::text;
  end if;

  if array_length(failures, 1) > 0 then
    raise exception E'\n  FAILED  %', array_to_string(failures, E'\n  FAILED  ');
  end if;
  raise notice 'ok  an end-of-day entry is answered by a note about the same work, or it is asked about';
end $$;

rollback;
