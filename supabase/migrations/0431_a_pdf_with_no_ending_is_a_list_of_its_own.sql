-- ─────────────────────────────────────────────────────────────
-- 0431 — a PDF with no ending is a list of its own
--
-- 0426 named the fault: a document that arrives has two honest endings, the
-- confirm queue with its fields read or the confirm queue with a sentence
-- saying what a person has to do, and the third ending — filed, and nobody
-- told — cost the practice 42 authorizations over 22 clients, the oldest
-- waiting 86 days.
--
-- 0427 added two more endings, and both are real: an offer waits for a yes or
-- a no on its own list, and a circular is recorded as nobody's and out of the
-- way. So the question "where can a PDF stop" now has five answers, and the
-- rule that there is no sixth was written down in a comment and asked of
-- nothing.
--
-- This is that rule, as one definition, so the verify script asks the
-- practice's own rule rather than a copy of it. Asked of the whole table
-- rather than of a window: the window belongs to the question somebody asks,
-- and on 8 December 2026 the answer over all 1,028 documents is one row — a
-- client's USOR 94 from 13 September, in their own named folder, marked
-- "Filed as a note", with no client on the row and nothing on anybody's
-- record. The paper is in storage and the practice has never seen it.
--
-- The five endings:
--
--   in the queue        Pending with no sorting on it, which is what the
--                       person working the queue sees
--   sorted             `what_it_is` is set: an offer is on the offers list,
--                       a circular is recorded as nobody's
--   set aside          'Ignored', which the filing rules use for paper that is
--                       not a client document at all, with the reason in the
--                       outcome
--   on the record       the paper is on a client's folder, matched by the
--                       storage path it was saved under — all 766 documents
--                       filed on a client match by both path and filename, and
--                       the path is the stronger of the two because a filename
--                       is not unique to a client
--   decided             somebody set it, which covers every door a person
--                       presses
--
-- Tolerates the old code: a view nothing reads yet, and no column or
-- constraint changes.
-- ─────────────────────────────────────────────────────────────

begin;

create or replace view public.documents_with_no_ending as
select d.id,
       d.first_seen,
       d.filename,
       d.folder_name,
       d.relative_path,
       d.client_id,
       d.kind,
       d.state,
       d.outcome,
       d.stopped_because,
       d.storage_path,
       public.business_days_between(d.first_seen, now()) as working_days_waiting
  from public.inbox_documents d
 -- The five endings, negated, in the order they are described above. Said as
 -- four clauses rather than five because "in the queue" and "set aside" are
 -- both the state column, and a redundant clause is one somebody later reads
 -- as doing something.
 where d.what_it_is is null
   and d.state not in ('Pending', 'Ignored')
   and d.decided_by is null
   and not (d.client_id is not null
            and exists (select 1 from public.attachments t
                         where t.client_id = d.client_id
                           and (t.storage_path = d.storage_path
                                or (d.storage_path is null and t.filename = d.filename))));

alter view public.documents_with_no_ending set (security_invoker = true);
revoke all on public.documents_with_no_ending from authenticated;
grant select on public.documents_with_no_ending to authenticated;

comment on view public.documents_with_no_ending is
  'Documents that are in none of the five endings a PDF may stop in: the state 0426 was written for.';

commit;
