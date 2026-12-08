-- ─────────────────────────────────────────────────────────────
-- 0426 — a PDF has two endings, and both are visible
--
-- Reconciling ninety days of arrivals against the record found 42
-- authorizations, across 22 clients, that had been read correctly and then
-- lost. The reader pulled the V-number out of each one, wrote
-- "V1011567 is not on file: confirm it to create the authorization" into the
-- document's own outcome — and marked the document `Filed`. The queue reads
-- `state = 'Pending'`. So the one document that said out loud it needed
-- confirming was the one document that could never be confirmed. The oldest
-- had been waiting 86 days, and nothing anywhere was counting.
--
-- Two things were wrong and only one of them was the code.
--
--   Filing the paper and being finished with it were the same column. Putting
--   the PDF on the client is a good thing to do automatically; deciding that
--   an authorization is not owed is not. `state` now answers only the second,
--   and only a person sets it.
--
--   A document that stops has no way to say what stopped it. 202 documents
--   were waiting, most of them utah.gov bulk mail with no client attached, so
--   a real authorization among them was not findable by anybody. A reason, from
--   a closed list, is what makes 42 findable among 200 — and what lets the
--   queue be grouped, counted and sorted oldest-first within a reason.
--
-- This supersedes the decision of 10 October 2026 to clear the queue in bulk
-- and ask no per-file questions. That was the right answer to a queue nobody
-- worked. The owner has now asked for a queue that announces itself, with an
-- engine item when anything waits past a working day, which is the other
-- answer to the same problem.
--
-- Tolerates the old code: nothing adds a column that must be sent. The new
-- column is nullable and no deployed code writes it, so every row the live
-- code inserts leaves it null. The one new refusal — `Filed` with a reason
-- still on the row — cannot fire on a row the live code wrote, because the
-- live code never puts a reason on one. The decision vocabulary for
-- `intake_mail` only widens; every string the live reader sends is still
-- accepted.
-- ─────────────────────────────────────────────────────────────

-- ── what is in the way ───────────────────────────────────────
alter table public.inbox_documents
  add column if not exists stopped_because text;

alter table public.inbox_documents
  drop constraint if exists inbox_documents_stopped_because_known;

-- A closed list, for the reason an open one does not work: a sentence
-- somebody typed cannot be grouped, counted or sorted, and a queue that
-- cannot be grouped is the queue 42 authorizations were lost in.
-- lib/needs-a-person.ts holds the same five words, and
-- scripts/check-no-silent-path.mjs holds the two to each other.
alter table public.inbox_documents
  add constraint inbox_documents_stopped_because_known
  check (stopped_because is null or stopped_because = any (array[
    'Scan unreadable',
    'No V-number',
    'No client match',
    'Authorization not on file',
    'No file stored',
    'Filing failed'
  ]));

-- ── the refusal that makes the fault unwritable ──────────────
--
-- Not a rule about authorizations. A rule about the shape of the bug: a
-- document with something still in its way cannot be marked finished. Had
-- this been here in October the 42 would have been a failed write on the
-- first one rather than a silence on all of them.
--
-- A check constraint rather than a trigger, because it is a fact about a row
-- and not an event, and because a constraint is read by anybody looking at
-- the table rather than having to be gone looking for.
alter table public.inbox_documents
  drop constraint if exists inbox_documents_finished_means_nothing_in_the_way;

alter table public.inbox_documents
  add constraint inbox_documents_finished_means_nothing_in_the_way
  check (not (state = 'Filed' and stopped_because is not null));

-- And the one rule that keeps the constraint from being a trap.
--
-- Four functions finish a document — confirm_authorization_document,
-- file_document_as_note, link_document_to_authorization and
-- replace_placeholder_authorization — and every one of them sets `Filed`
-- without knowing this column exists. A scan that stopped as unreadable and
-- was later typed in would have had its note refused by the constraint above,
-- which is a worse fault than the one being fixed.
--
-- So leaving the queue clears the way, here, once, rather than in each of the
-- four and in every writer added after them. The constraint is then something
-- that cannot be violated rather than something each caller has to remember.
create or replace function public.inbox_document_clears_the_way()
returns trigger language plpgsql as $$
begin
  if new.state is distinct from 'Pending' then
    new.stopped_because := null;
  end if;
  return new;
end;
$$;

drop trigger if exists inbox_document_clears_the_way on public.inbox_documents;
create trigger inbox_document_clears_the_way
  before update on public.inbox_documents
  for each row execute function public.inbox_document_clears_the_way();

comment on column public.inbox_documents.stopped_because is
  'What a person has to do before this document can be confirmed. Null means nothing is in the way.';

-- ── mail that never became a document at all ─────────────────
--
-- A PDF the reader cannot reach is still a PDF that arrived. Two paths were
-- silent: a message from somebody who is not a Utah counselor but who
-- attached a PDF anyway — 365 such messages in 90 days, and nobody could say
-- whether one of them carried an authorization — and a PDF inside a forwarded
-- message, which Graph hands over as an itemAttachment with no PDF content
-- type, so the old reader recorded the message as "no pdf".
--
-- Neither is opened. The utah.gov rule is exactly what it was, and what is
-- inside a forward is a person's guess to make. What changes is that leaving
-- it alone is visible.
alter table public.intake_mail
  drop constraint if exists intake_mail_decision_known;

alter table public.intake_mail
  add constraint intake_mail_decision_known
  check (decision = any (array[
    'not utah.gov', 'not utah.gov, with a pdf',
    'no pdf', 'pdf inside a forward',
    'referral', 'referral re-sent', 'authorization',
    'authorization attached', 'no client on file', 'ambiguous name',
    'other', 'unreadable'
  ]));

-- ── a message already answered can still turn out to need somebody ──
--
-- `on conflict do nothing` is what keeps Rule 4 to one reply per document,
-- and it also meant a decision could never be revised. That is right for
-- every decision but one: a message recorded as "not utah.gov" before the
-- reader looked at its attachments is a message whose answer was taken
-- without the facts. 365 of them in ninety days, and the reader is about to
-- start noticing which of them carried a PDF — but only on mail that arrives
-- after the deploy, because this function would silently keep the old answer
-- for anything already in the table.
--
-- So one upgrade, in one direction only: an answer that needs nobody may
-- become an answer that needs somebody, never the other way round. Nothing
-- about the reply changes.
--
-- Replaced from the live definition rather than from an earlier migration,
-- because 0182's copy is not what is running.
create or replace function public.intake_record_mail(
  p_message text, p_from text, p_subject text, p_received timestamptz,
  p_decision text, p_detail text default ''::text, p_sha256 text default null,
  p_doc uuid default null, p_client uuid default null, p_reply boolean default false)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_id uuid; v_replied timestamptz; v_was text;
begin
  insert into public.intake_mail
    (message_id, from_address, subject, received_at, decision, detail, sha256,
     document_id, client_id, replied_at)
  values (p_message, lower(btrim(coalesce(p_from, ''))), coalesce(p_subject, ''), p_received,
          p_decision, coalesce(p_detail, ''), p_sha256, p_doc, p_client,
          case when p_reply then now() end)
  on conflict (message_id, coalesce(sha256, '')) do nothing
  returning id into v_id;

  if v_id is not null then
    return p_reply;   -- newly recorded: the reply is this call's to send
  end if;

  -- Already seen. One revision is allowed: towards needing a person.
  select decision into v_was from public.intake_mail
   where message_id = p_message and coalesce(sha256, '') = coalesce(p_sha256, '');
  if p_decision in ('pdf inside a forward', 'not utah.gov, with a pdf', 'no client on file', 'unreadable')
     and v_was not in ('pdf inside a forward', 'not utah.gov, with a pdf', 'no client on file', 'unreadable')
  then
    update public.intake_mail
       set decision = p_decision, detail = coalesce(p_detail, '')
     where message_id = p_message and coalesce(sha256, '') = coalesce(p_sha256, '');
  end if;

  -- The reply is sent only if it never was.
  select replied_at into v_replied from public.intake_mail
   where message_id = p_message and coalesce(sha256, '') = coalesce(p_sha256, '');
  if p_reply and v_replied is null then
    update public.intake_mail set replied_at = now()
     where message_id = p_message and coalesce(sha256, '') = coalesce(p_sha256, '');
    return true;
  end if;
  return false;
end;
$function$;

-- ── the queue, with the reason on every row ──────────────────
create or replace view public.inbox_pending as
select d.id,
       d.sha256,
       d.folder_name,
       d.relative_path,
       d.filename,
       d.size_bytes,
       d.file_modified,
       d.first_seen,
       d.kind,
       d.state,
       d.parsed,
       d.proposal,
       d.storage_path,
       d.client_id,
       c.name                                   as client_name,
       (d.client_id is null)                    as needs_a_client,
       (d.kind = 'Unreadable')                  as needs_typing_in,
       (d.kind = 'Authorization')               as needs_confirming,
       d.stopped_because,
       -- The next move, in the words the person reads. One line naming the
       -- thing and what to do about it, which is the house rule for anything
       -- that reports a problem.
       case d.stopped_because
         when 'Scan unreadable'           then 'Type it in, or scan it again'
         when 'No V-number'               then 'Find the number on the paper, or say there is not one'
         when 'No client match'           then 'Say whose folder this is'
         when 'Authorization not on file' then 'Confirm it to create the authorization'
         when 'No file stored'            then 'It arrived empty or would not upload — save it again on the machine'
         when 'Filing failed'             then 'It is tried again on every pass — tell the administrator if it stays here'
       end                                      as what_to_do
  from public.inbox_documents d
  left join public.clients c on c.id = d.client_id
 where d.state = 'Pending';

alter view public.inbox_pending set (security_invoker = true);
revoke all on public.inbox_pending from authenticated;
grant select on public.inbox_pending to authenticated;

comment on view public.inbox_pending is
  'Documents the readers have posted that nobody has acted on yet, with what is in the way of each one.';

-- ── everything waiting on a person, from both readers ────────
--
-- One list, two sources, because a counselor does not care which door a PDF
-- came through and neither does the person who has to finish it. A document
-- has a file to open; a message has only itself, which is why the mail half
-- carries the subject and the sender instead of a filename.
--
-- Oldest first is the view's own order (owner): the thing that has waited
-- longest is the thing that has been failed longest.
create or replace view public.needs_a_person as
select 'document'::text                     as source,
       d.id,
       d.first_seen                         as waiting_since,
       d.stopped_because,
       d.client_id,
       c.name                               as client_name,
       d.folder_name                        as came_from,
       d.filename                           as what,
       d.storage_path,
       null::text                           as who_sent_it,
       -- Which PDF this row is about, so "is this on the list twice" can be
       -- asked at all. It could not be before: a duplicate mail row carries
       -- its own id, so counting by `id` found the document row and no other
       -- however many rows were really there, and the dedup below went
       -- unproven until a fault was put back to look for it.
       d.id                                 as about_document
  from public.inbox_documents d
  left join public.clients c on c.id = d.client_id
 where d.state = 'Pending'
   and d.stopped_because is not null
union all
select 'mail'::text                         as source,
       m.id,
       coalesce(m.received_at, m.at)        as waiting_since,
       case m.decision
         when 'pdf inside a forward'      then 'Inside a forward'
         when 'not utah.gov, with a pdf'  then 'Not a Utah sender'
         when 'no client on file'         then 'No client match'
         when 'unreadable'                then 'Scan unreadable'
       end                                  as stopped_because,
       m.client_id,
       null::text                           as client_name,
       'service@ mail'::text                as came_from,
       m.subject                            as what,
       null::text                           as storage_path,
       m.from_address                       as who_sent_it,
       m.document_id                        as about_document
  from public.intake_mail m
 where m.decision in ('pdf inside a forward', 'not utah.gov, with a pdf', 'no client on file', 'unreadable')
   -- A message whose document did get made is the document's row, not a
   -- second one. Without this, an unreadable scan that reached the queue
   -- would be on the list twice and the count would be wrong.
   and m.document_id is null;

alter view public.needs_a_person set (security_invoker = true);
revoke all on public.needs_a_person from authenticated;
grant select on public.needs_a_person to authenticated;

comment on view public.needs_a_person is
  'Every PDF either reader could not finish, from the folders and from the mail, oldest first, with what is in the way.';
