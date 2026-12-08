-- Approved by the owner, 7 December 2026. Run once.
--
-- On 7 December a Claude session working for the owner added the narrative of
-- three November progress reports to the client files they belong to, so that
-- future reports build on what was actually reported rather than on a draft
-- nobody used. The reports had been written by hand and emailed from
-- service@zionvocrehab.com, outside the CRM:
--
--   #1011  ->  the counselor on that file   1 December
--   #1006  ->  the counselor on that file   1 December
--   #1041  ->  the counselor on that file   30 November, acknowledged 1 December
--
-- No client, counselor or staff name appears below. The practice's rule is
-- that none of them reaches a tracked file, and a remediation script is not
-- the exception to it: the client numbers identify the rows, and the person
-- whose act this is comes out of the staff row rather than being typed here.
--
-- The content is right - it is the text of the mail that went - and the write
-- was not answerable. It went in with a database key, not through a screen,
-- and the `sent_report` object it added names a date and no person. That is
-- the same gap as 23 November, on a different table: `client_reports` is not
-- one of the four money tables, so nothing refused it.
--
-- It also went in at about 16:30 Mountain on a Monday, inside the window
-- CLAUDE.md puts production off limits. Three jsonb updates are not a sweep
-- and there is no sign they cost the practice anything, but the rule did not
-- get asked.
--
-- So this names the act. Each `sent_report` is stamped with the staff member
-- whose act it is and with the file that did it. Nothing else changes: no
-- report content is edited, no status moves, no row is created or removed, and
-- the generated draft each row already held is left exactly as it was.
--
-- Run after 7pm Mountain:
--   node --env-file=.env.local scripts/run-sql.mjs supabase/once_2026-12-07_the_sent_reports_say_who_recorded_them.sql

begin;

do $$
declare
  v_me   uuid := '04b7945f-f14b-42a9-a6c4-6dda453bd17b';  -- the owner's staff row
  v_who  text;
  v_rows jsonb := '[
    {"client_no": 1011, "report": "dda9b453-b48d-4ee2-9db7-eb14e4ff1a29"},
    {"client_no": 1006, "report": "580e1be0-945b-4953-a917-1cbc6251a48c"},
    {"client_no": 1041, "report": "00a28a55-a198-448d-9254-677806588efe"}
  ]'::jsonb;
  r       jsonb;
  v_id    uuid;
  v_n     integer;
  v_total integer := 0;
begin
  select name into v_who from public.staff
   where id = v_me and role = 'Admin' and active;
  if v_who is null then
    raise exception 'The staff id these reports would be recorded under is not an active Admin.';
  end if;

  for r in select * from jsonb_array_elements(v_rows) loop
    v_id := (r->>'report')::uuid;

    -- The row has to be the one this script was approved for: the November
    -- monthly report for that client, carrying the sent_report that went in
    -- unattributed. Anything else and this stops rather than stamping a row
    -- nobody looked at.
    if not exists (
      select 1
        from public.client_reports cr
        join public.clients c on c.id = cr.client_id
       where cr.id = v_id
         and c.client_no = (r->>'client_no')::integer
         and cr.period = date '2026-11-01'
         and cr.template = 'Monthly client report'
    ) then
      raise exception 'Report % is not the November monthly report for client %.', v_id, r->>'client_no';
    end if;

    if (select content -> 'sent_report' from public.client_reports where id = v_id) is null then
      raise exception 'Report % carries no sent_report; nothing has been changed.', v_id;
    end if;

    -- Idempotent: a second run finds the stamp already there and leaves it.
    if (select content -> 'sent_report' ->> 'recorded_by' from public.client_reports where id = v_id) is not null then
      raise notice 'client % already says who recorded it; left alone.', r->>'client_no';
      continue;
    end if;

    update public.client_reports
       set content = jsonb_set(
             content,
             '{sent_report}',
             (content -> 'sent_report')
               || jsonb_build_object(
                    'recorded_by', v_me,
                    'recorded_by_name', v_who,
                    'recorded_through', 'once_2026-12-07_the_sent_reports_say_who_recorded_them.sql',
                    'recorded_note',
                      'Captured from service@zionvocrehab.com by a Claude session on 2026-12-07 and '
                      || 'recorded in the owner''s name on their instruction. The report itself was '
                      || 'written and sent by hand; this row is the record of it, not the sending of it.'
                  )
           ),
           updated_at = now()
     where id = v_id;

    get diagnostics v_n = row_count;
    if v_n <> 1 then
      raise exception 'The stamp on client % did not land (% row(s)).', r->>'client_no', v_n;
    end if;
    v_total := v_total + 1;
    raise notice 'client % -> sent_report recorded by the owner', r->>'client_no';
  end loop;

  -- No November sent_report on this practice's files may be unattributed.
  select count(*) into v_n
    from public.client_reports cr
    join public.clients c on c.id = cr.client_id
   where cr.content ? 'sent_report'
     and cr.content -> 'sent_report' ->> 'recorded_by' is null
     and not public.is_fixture_name(c.name);
  if v_n <> 0 then
    raise exception '% sent_report(s) still name no person.', v_n;
  end if;

  raise notice 'Stamped % row(s). No sent_report names no person.', v_total;
end $$;

commit;
