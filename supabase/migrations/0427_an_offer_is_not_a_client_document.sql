-- ─────────────────────────────────────────────────────────────
-- 0427 — an offer is not a client document, and a circular is nobody's
--
-- 0426 gave every waiting document a reason, and the day it went live the
-- reason said the queue was 244 rows deep with 193 of them waiting on "No
-- client match", the oldest 59 days old. Sorted by hand, all 193 from
-- utah.gov, they were three different things wearing one label:
--
--   139 an ISO — USOR's Invitation to Submit Offers. A person is named, with
--       a service list and a county, and every provider on the list is asked
--       whether it will take the work. Nobody is a client yet, so no folder
--       could ever have matched: "No client match" was not a fault to fix,
--       it was the normal condition of an offer. What it needs is an answer.
--
--    41 a circular sent to every provider — job lists, hiring notices,
--       handouts, training invitations, an events map. There is nothing to
--       file and nobody to tell.
--
--    13 the practice's own, and lost in the noise: two authorizations, four
--       USOR-94s, a plan amendment waiting on signatures, two financial needs
--       letters, three unnamed scans and a resume. The oldest had waited 45
--       days with nobody looking, because 93% of what the queue was holding
--       up for a person to read was not a client document at all.
--
-- So `stopped_because` was right that something was in the way and wrong
-- about what. A document now says which of the three it is, and the three
-- have three different endings: an offer waits for a yes or a no on its own
-- list, a circular is recorded and out of the way, and a client's document
-- keeps its reason and stays in the queue.
--
-- And the reason 0426 left out: a file too large to keep. Nothing has hit
-- the 50 MB limit yet, but the largest document on file is 34.6 MB, and the
-- answer for one that is over cannot be "save it again on the machine".
--
-- Tolerates the old code: every constraint here either permits null or only
-- widens an existing list, and the live code writes neither column. The new
-- functions raise, but nothing deployed calls them yet.
-- ─────────────────────────────────────────────────────────────

-- ── which of the three it is ─────────────────────────────────
alter table public.inbox_documents
  add column if not exists what_it_is text;

alter table public.inbox_documents
  drop constraint if exists inbox_documents_what_it_is_known;
alter table public.inbox_documents
  add constraint inbox_documents_what_it_is_known
  check (what_it_is is null or what_it_is in ('An offer', 'Not ours'));

-- ── and the reason 0426 left out ─────────────────────────────
alter table public.inbox_documents
  drop constraint if exists inbox_documents_stopped_because_known;
alter table public.inbox_documents
  add constraint inbox_documents_stopped_because_known
  check (stopped_because is null or stopped_because in (
    'Scan unreadable',
    'No V-number',
    'No client match',
    'Authorization not on file',
    'No file stored',
    'Too large to keep',
    'Filing failed'
  ));

-- ── the queue is client documents only ───────────────────────
--
-- The whole point. An offer has its own list and a circular has nothing to
-- do, so neither belongs in front of the person working the queue.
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
    c.name as client_name,
    d.client_id is null as needs_a_client,
    d.kind = 'Unreadable' as needs_typing_in,
    d.kind = 'Authorization' as needs_confirming,
    d.stopped_because,
    case d.stopped_because
      when 'Scan unreadable' then 'Type it in, or scan it again'
      when 'No V-number' then 'Find the number on the paper, or say there is not one'
      when 'No client match' then 'Say whose folder this is'
      when 'Authorization not on file' then 'Confirm it to create the authorization'
      when 'No file stored' then 'It arrived empty or would not upload — save it again on the machine'
      when 'Too large to keep' then 'Scan it again at a lower resolution'
      when 'Filing failed' then 'It is tried again on every pass — tell the administrator if it stays here'
      else null::text
    end as what_to_do
   from public.inbox_documents d
     left join public.clients c on c.id = d.client_id
  where d.state = 'Pending' and d.what_it_is is null;

alter view public.inbox_pending set (security_invoker = true);
revoke all on public.inbox_pending from authenticated;
grant select on public.inbox_pending to authenticated;

-- ── and so is the list of things waiting on a person ─────────
create or replace view public.needs_a_person as
select 'document'::text as source, d.id, d.first_seen as waiting_since, d.stopped_because,
       d.client_id, c.name as client_name, d.folder_name as came_from, d.filename as what,
       d.storage_path, null::text as who_sent_it, d.id as about_document
  from public.inbox_documents d left join public.clients c on c.id = d.client_id
 where d.state = 'Pending' and d.stopped_because is not null and d.what_it_is is null
union all
select 'mail'::text, m.id, coalesce(m.received_at, m.at),
       case m.decision when 'pdf inside a forward' then 'Inside a forward'
                       when 'not utah.gov, with a pdf' then 'Not a Utah sender'
                       when 'no client on file' then 'No client match'
                       when 'unreadable' then 'Scan unreadable' end,
       m.client_id, null::text, 'service@ mail'::text, m.subject, null::text,
       m.from_address, m.document_id
  from public.intake_mail m
 where m.decision in ('pdf inside a forward','not utah.gov, with a pdf','no client on file','unreadable')
   and m.document_id is null;

alter view public.needs_a_person set (security_invoker = true);
revoke all on public.needs_a_person from authenticated;
grant select on public.needs_a_person to authenticated;

-- ── offers from USOR ─────────────────────────────────────────
--
-- One row per offer, with the subject line kept because that is where USOR
-- says who it is about and which services are wanted. The age is in working
-- days — an offer that arrives on Friday afternoon is not two days old on
-- Sunday — and `late` is the one flag the screen needs, so the threshold
-- lives here rather than in three screens' worth of arithmetic.
create or replace view public.offers_from_usor as
select d.id,
       d.first_seen                          as came_in,
       d.filename                            as what,
       m.subject                             as said,
       m.from_address                        as who_sent_it,
       d.storage_path,
       d.kind,
       case when d.state = 'Pending' then 'Waiting'
            else coalesce(nullif(btrim(d.outcome), ''), 'Answered') end as answer,
       s.name                                as answered_by,
       d.decided_at                          as answered_at,
       public.business_days_between(d.first_seen, now()) as working_days_waiting,
       (d.state = 'Pending'
        and public.business_days_between(d.first_seen, now()) > 1) as late
  from public.inbox_documents d
  left join public.staff s on s.id = d.decided_by
  left join lateral (
    select im.subject, im.from_address
      from public.intake_mail im
     where im.document_id = d.id
     order by coalesce(im.received_at, im.at)
     limit 1
  ) m on true
 where d.what_it_is = 'An offer';

alter view public.offers_from_usor set (security_invoker = true);
revoke all on public.offers_from_usor from authenticated;
grant select on public.offers_from_usor to authenticated;

-- ── who may see an offer ─────────────────────────────────────
--
-- The documents table is Admin's, with Billing let in for authorizations
-- (0103). An offer is neither: it is the practice deciding whether to take
-- work, which is Reports' to run and the owner's to see. Nothing else about
-- the table changes, so a Reports seat reading it still gets no rows for
-- anything but an offer.
drop policy if exists inbox_documents_read on public.inbox_documents;
create policy inbox_documents_read on public.inbox_documents
  for select using (
    (select public.is_admin())
    or ((select public.staff_has_area('billing', 'edit'))
        and (kind = 'Authorization' or proposal -> 'filename' ->> 'named' = 'Authorization'))
    or (what_it_is = 'An offer' and (select public.current_staff_role()) = 'Reports')
  );

-- ── answering one ────────────────────────────────────────────
--
-- A function rather than a policy, because what a Reports seat may change on
-- an offer is three columns and nothing else, and RLS cannot say that.
create or replace function public.answer_the_offer(p_doc uuid, p_answer text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_role  text := public.filing_caller_role();
  v_staff uuid := public.current_staff_id();
  v_what  text;
  v_state text;
begin
  if v_role is null or v_role not in ('service_role', 'Admin', 'Reports') then
    raise exception 'Answering an offer is Admin''s and Reports''.'
      using errcode = 'insufficient_privilege';
  end if;
  if coalesce(p_answer, '') not in ('Responded', 'Declined') then
    raise exception 'An offer is answered Responded or Declined.' using errcode = 'check_violation';
  end if;

  select what_it_is, state into v_what, v_state
    from public.inbox_documents where id = p_doc;
  if not found then
    raise exception 'There is no such document.' using errcode = 'no_data_found';
  end if;
  if v_what is distinct from 'An offer' then
    raise exception 'That is not an offer from USOR.' using errcode = 'check_violation';
  end if;
  if v_state <> 'Pending' then
    raise exception 'That offer has been answered already.' using errcode = 'check_violation';
  end if;

  update public.inbox_documents
     set state = 'Filed', outcome = p_answer, decided_by = v_staff, decided_at = now()
   where id = p_doc and state = 'Pending';
end;
$$;
revoke execute on function public.answer_the_offer(uuid, text) from public, anon;
grant execute on function public.answer_the_offer(uuid, text) to authenticated, service_role;

-- ── and saying a document is nobody's ────────────────────────
--
-- The word list that recognises a circular is deliberately short, because a
-- word that could sit on a client's paperwork would hide that paperwork. So
-- it misses some — five job lists and postings are in the queue as this goes
-- in — and this is the one click that deals with those.
create or replace function public.that_is_not_ours(p_doc uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_role  text := public.filing_caller_role();
  v_staff uuid := public.current_staff_id();
  v_doc   public.inbox_documents%rowtype;
begin
  if v_role is null or v_role not in ('service_role', 'Admin', 'Reports') then
    raise exception 'Only Admin and Reports sort the document queue.'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_doc from public.inbox_documents where id = p_doc;
  if not found then
    raise exception 'There is no such document.' using errcode = 'no_data_found';
  end if;
  if v_doc.state <> 'Pending' then
    raise exception 'That document has been dealt with already.' using errcode = 'check_violation';
  end if;
  if v_doc.client_id is not null then
    raise exception 'That document is on a client''s folder, so it is not a circular.'
      using errcode = 'check_violation';
  end if;

  update public.inbox_documents
     set what_it_is = 'Not ours',
         state = 'Filed',
         outcome = 'Not ours — a circular to every provider',
         decided_by = v_staff,
         decided_at = now()
   where id = p_doc and state = 'Pending';
end;
$$;
revoke execute on function public.that_is_not_ours(uuid) from public, anon;
grant execute on function public.that_is_not_ours(uuid) to authenticated, service_role;
