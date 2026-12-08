-- The end-of-day entries with nothing on the client record behind them.
--
-- Tolerates the old code: a new view nothing live reads yet, over two tables
-- it does not change.
--
-- `contact_log` is not a conversation record. Measured 7 December 2026: 449
-- of its 557 rows carry method = 'End of day report', 272 of them in November
-- alone, written one row per client per task mentioned by one staff member
-- across fifteen clients. That is why November's monthly reports told
-- counselors that Zion had uploaded some documents and submitted an invoice,
-- and it is why the reporting rebuild stops reading those rows as narrative.
--
-- Stopping reading them is not the same as discarding them. 238 of November's
-- 272 - 87.5% - have a note for the same client within two days, so the
-- substance is already recorded where it belongs and dropping the end-of-day
-- row loses nothing at all. The other 34 are a logging gap: something was
-- reported at the end of a day and never written to the client's record.
--
-- So those 34 are a question for the person who wrote them rather than a
-- silent exclusion, and this view is the question. Discarding them is how
-- real work disappears from the record.
--
-- Two days either side, not the same day: an end-of-day report written on the
-- Friday about Thursday's visit is the ordinary case, and a rule that
-- demanded the note share the date would call most of the practice's
-- paperwork a gap. The same number lives in `NOTE_WITHIN_DAYS` in
-- lib/period-shape.ts, and `check-client-period` asserts the two agree -
-- the screen asks this view and the assembler asks the rule, and a dashboard
-- that flagged a row the assembler had quietly kept would send somebody
-- looking for work that was never missing.
--
-- One row per client per day per staff member. The log writes a row per task,
-- so a Tuesday somebody reported four things on is four rows and one gap, and
-- the staff member is carried so that the dashboard can show somebody their
-- own rather than everybody's.

create or replace view public.end_of_day_without_note as
select c.client_id,
       cl.client_no,
       cl.name            as client_name,
       c.date,
       c.staff_id,
       count(*)           as entries
  from public.contact_log c
  join public.clients cl on cl.id = c.client_id
 where c.method = 'End of day report'
   and cl.merged_into is null
   -- A fixture is not somebody's missing paperwork. The verify suite and the
   -- smoke sweeps build clients on production inside a transaction they roll
   -- back, and a name that got out of one is not a question for staff.
   and not public.is_fixture_name(cl.name)
   and not exists (
     select 1
       from public.notes n
      where n.client_id = c.client_id
        and n.at between c.date - 2 and c.date + 2
   )
 group by c.client_id, cl.client_no, cl.name, c.date, c.staff_id;

-- A read-only view arrives writable and reading as its owner. Both are undone
-- here rather than discovered later (0417, 0420). security_invoker means the
-- two tables' own policies are the gate: a seat that cannot read a client's
-- contact log gets no rows for that client rather than an error.
alter view public.end_of_day_without_note set (security_invoker = true);
revoke all on public.end_of_day_without_note from anon, authenticated;
grant select on public.end_of_day_without_note to authenticated;

comment on view public.end_of_day_without_note is
  'End-of-day contact-log entries with no note on the client record within two days: work that was reported and never written down. One row per client per day per staff member. Flagged on Home -> Today, never silently dropped from a report.';
