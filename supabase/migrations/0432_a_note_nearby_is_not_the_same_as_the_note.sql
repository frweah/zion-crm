-- A note nearby is not the same as the note about that work.
--
-- Tolerates the old code: the view keeps every column it had and the two new
-- functions are new, so nothing deployed sends anything it did not send
-- before. The live screen reads `client_id, client_name, date, entries` and
-- goes on reading exactly those.
--
-- 0425 asked whether *a* note existed on the client's record within two days
-- of an end-of-day entry. That is the question the acceptance tests of 8
-- December 2026 caught being wrong, and it was wrong in the expensive
-- direction: it calls work covered when it is not.
--
-- One client's end-of-day entries of 30 November, 1, 4 and 5 December all say
-- he was hired by a named employer. There is no note recording that hire, no
-- `placements` row and no application outcome - the hire exists nowhere in
-- this database but those four sentences. Each of those days also carries an
-- entry about his monthly report, and a note was written about the monthly
-- report. So a note existed within two days, the old rule called the day
-- covered, and the view showed nothing. His week reported no client activity
-- at all while the record said he had started a job.
--
-- So the question becomes whether a note nearby carries the *substance* of
-- the entry, and it is asked of each entry rather than of the day: that
-- client's 30 November holds two entries, one of which is answered by the
-- note and one of which is not.
--
-- **Where the rule lives.** It lived twice - here in SQL for Home -> Today
-- and again in `endOfDayNeedsANote` in lib/period-shape.ts for the assembly
-- layer - with `check-client-period` holding the two to the same number of
-- days. A number can be checked that way. A rule about words cannot, because
-- prebuild has no database to ask, so a second copy would be a second answer
-- nobody could compare. The copy is gone: `assembleClientPeriod` reads this
-- view for its gaps, and the only implementation is the one the screen reads.
-- `verify_the_end_of_day_gaps.sql` is where the behaviour is proved.

-- ── the words of a sentence that could be missing ────────────
--
-- Four letters or more, deduplicated, and not one of the words the practice's
-- own paperwork is made of. The stop list is the load-bearing part and it is
-- measured, not guessed: "Monthly progress report submitted / Complete -
-- Francis and Rei were CC'd on the emails" is three quarters of November's
-- end-of-day entries and there is nothing in it that could be missing from
-- anybody's record. Stripped of paperwork words it has nothing left, and an
-- entry with nothing left is covered by construction rather than flagged - it
-- is the practice describing its own filing, not work that went unrecorded.
--
-- What survives is the other kind: an employer, a decision, a place, a name,
-- an interview, a hire.
create or replace function public.entry_words(p_text text)
  returns text[]
  language sql
  immutable
  parallel safe
as $function$
  select coalesce(array_agg(distinct w), '{}'::text[])
    from unnest(regexp_split_to_array(lower(coalesce(p_text, '')), '[^a-z0-9]+')) as w
   where length(w) >= 4
     and w <> all (array[
       -- English filler
       'that','this','with','from','have','been','will','they','their','them',
       'there','these','those','then','than','when','what','where','which',
       'while','about','after','before','during','until','upon','onto','into',
       'over','under','also','just','only','more','most','some','such','very',
       'much','many','made','make','does','done','each','both','same','other',
       'another','because','however','therefore','would','could','should',
       'your','yours','ours','being','were','where','still','next','last',
       'today','yesterday','tomorrow','week','month','monday','tuesday',
       'wednesday','thursday','friday','saturday','sunday','january',
       'february','march','april','june','july','august','september',
       'october','november','december',
       -- the practice's own paperwork, which is what these entries are mostly
       -- made of and is never the thing that goes unrecorded
       'client','clients','update','updates','updated','progress','report',
       'reports','reported','reporting','monthly','weekly','general',
       'submit','submitted','submission','complete','completed','completing',
       'pending','draft','drafted','drafting','sent','send','sending',
       'email','emails','emailed','file','files','filed','upload','uploaded',
       'uploading','invoice','invoices','invoiced','billing','billed',
       'document','documents','documentation','note','notes','noted','case',
       'counselor','counsellor','zion','rehab','vocational'
     ]);
$function$;

revoke execute on function public.entry_words(text) from public, anon;
grant execute on function public.entry_words(text) to authenticated, service_role;

comment on function public.entry_words(text) is
  'The words of a sentence that could be missing from a record: four letters or more, deduplicated, without English filler or the practice''s own paperwork vocabulary.';

-- ── whether a note carries an entry's substance ──────────────
--
-- **One word in common, of four or more.** Both halves of that were measured
-- against November rather than chosen, and the first draft of this function
-- was wrong in the other direction.
--
-- That draft asked for half of the entry's distinctive words. It caught the
-- hire, and it flagged **192 of November's 272 entries** - 71% - because an
-- end-of-day sentence and the note about the same work are written in
-- different words by the same person a day apart. A flag that fires on seven
-- entries in ten is the list again, and the hire is buried in it exactly as
-- it was before. The best nearby note shares four or more words with 76 of
-- November's entries and nothing at all with 56, so overlap separates the two
-- kinds; how *much* overlap does not.
--
-- So the question is whether the notes nearby are about this at all. Nothing
-- in common with any of them is the signal, and it is the signal the case
-- this was written for gives: that client's four "hired by" entries share not
-- one word with any note within two days, while the entry about his monthly
-- report shares two with the note about his monthly report.
--
-- Four words is the floor for asking. Below that an entry is the practice
-- describing its own filing - "Monthly progress report submitted, Francis and
-- Rei were CC'd" has one distinctive word left after the stop list - and
-- there is nothing in it that could be missing from a record.
--
-- Whole words rather than substrings, which is the strict direction: "hire"
-- does not answer "hired". A rule about work that went unrecorded should
-- rather ask twice than answer for something it has not seen.
--
-- The measured result: 71 of November's 272 entries, against the 34 the
-- date-only rule found. Every one of the 37 added is an entry whose
-- neighbouring notes carry none of its words.
create or replace function public.note_covers_the_entry(p_entry text, p_note text)
  returns boolean
  language sql
  immutable
  parallel safe
as $function$
  select cardinality(q.ws) < 4
      or exists (select 1 from unnest(q.ws) as x where x = any (q.ns))
    from (select public.entry_words(p_entry) as ws,
                 public.entry_words(p_note)  as ns) q;
$function$;

revoke execute on function public.note_covers_the_entry(text, text) from public, anon;
grant execute on function public.note_covers_the_entry(text, text) to authenticated, service_role;

comment on function public.note_covers_the_entry(text, text) is
  'Whether a note is about the same work as an end-of-day entry: one distinctive word in common, matched as a whole word. An entry with fewer than four distinctive words is the practice describing its own filing and is covered by construction.';

-- ── the entries with nothing on the record behind them ───────
--
-- Every column 0425 had, in the same order, because Home -> Today reads four
-- of them. `entries` now counts the entries of that day that nothing on the
-- record answers rather than all of them, so a day whose paperwork entry is
-- recorded and whose visit is not reads as one rather than two.
--
-- Two days either side, unchanged: an end-of-day report written on the Friday
-- about Thursday's visit is the ordinary case, and a rule that demanded the
-- note share the date would call most of the practice's work a gap. The same
-- number is read out of this file by `check-client-period`.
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
        and public.note_covers_the_entry(
              concat_ws(' ', c.topic, c.outcome), n.text)
   )
 group by c.client_id, cl.client_no, cl.name, c.date, c.staff_id;

alter view public.end_of_day_without_note set (security_invoker = true);
revoke all on public.end_of_day_without_note from anon, authenticated;
grant select on public.end_of_day_without_note to authenticated;

comment on view public.end_of_day_without_note is
  'End-of-day contact-log entries whose substance appears in no note on the client record within two days: work that was reported and never written down. One row per client per day per staff member, counting only the entries nothing answers. Flagged on Home -> Today and read by the assembly layer, never silently dropped from a report.';
