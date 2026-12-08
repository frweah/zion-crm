-- Zion Vocational Rehab CRM — every authorization-like PDF is somewhere (0426-0431)
--
-- The rule, in the owner's words: every authorization-like PDF seen in the
-- last thirty days has a record, a queue item, or a needs-a-person item, and
-- nothing else is a passing state.
--
-- It is asked because the practice lost 42 authorizations to a state nobody
-- had named. The reader read each one, pulled the V-number out, wrote
-- "V1011567 is not on file: confirm it to create the authorization" into the
-- document's own outcome — and marked it `Filed`. The queue reads
-- `state = 'Pending'`, so the one document that said out loud it needed
-- confirming was the one that could never be confirmed. 22 clients waited, the
-- oldest 86 days, and every screen in the practice said there was nothing to
-- do.
--
-- `check-no-silent-path` asks the code the same question. This asks the data,
-- which is the half that can be wrong while every rule in the code is right: a
-- row written before a rule existed, or by a backfill, or by a path nobody
-- reads any more.
--
-- Where the rule lives is `documents_with_no_ending` (0431), not here. A
-- verify script holding its own copy of a five-part rule is a script that
-- agrees with the practice on the day it is written and never again.
--
-- The fault is put back: a ZZ document in exactly the shape the 42 were in is
-- inserted inside the transaction, and the rule is asked three times — without
-- it, with it, and with the same document put back in the queue — because a
-- rule that names everything would pass the first of those and a rule that
-- names nothing would pass the second. Everything is rolled back.

begin;

do $$
declare
  v_ghost    uuid;
  v_before   integer;
  v_after    integer;
  v_queued   integer;
  v_seen     integer;
  v_queue    integer;
  v_person   integer;
  v_offer    integer;
  v_record   integer;
  v_decided  integer;
  v_mail     integer;
  v_with     integer;
  v_old      record;
  failures   text[] := '{}';
begin
  -- ── what the practice holds today ──────────────────────────
  --
  -- Counted before the fixture goes in, so the numbers reported are the
  -- practice's own. `30 days` is the owner's window and belongs to the
  -- question rather than to the rule, which is why it is here and not in the
  -- view.
  select count(*),
         count(*) filter (where d.state = 'Pending' and d.what_it_is is null),
         count(*) filter (where d.state = 'Pending' and d.stopped_because is not null
                            and d.what_it_is is null),
         count(*) filter (where d.what_it_is is not null),
         count(*) filter (where d.client_id is not null
                            and exists (select 1 from public.attachments t
                                         where t.client_id = d.client_id
                                           and (t.storage_path = d.storage_path
                                                or (d.storage_path is null
                                                    and t.filename = d.filename)))),
         count(*) filter (where d.decided_by is not null or d.state = 'Ignored')
    into v_seen, v_queue, v_person, v_offer, v_record, v_decided
    from public.inbox_documents d
   where d.first_seen > now() - interval '30 days'
     and (d.kind = 'Authorization'
          or d.filename ~* '(^|[^a-z0-9])(auth|authorization|v[0-9]{6,8})'
          or d.proposal -> 'filename' ->> 'named' = 'Authorization');

  raise notice 'seen  % authorization-like PDFs in 30 days: % in the queue, % with a reason, % sorted, % on a record, % decided or set aside',
    v_seen, v_queue, v_person, v_offer, v_record, v_decided;

  if v_seen = 0 then
    failures := failures || 'no authorization-like PDF arrived in 30 days, so this asked nothing of the practice - the agent or the mailbox has stopped'::text;
  end if;

  -- ── the live answer ────────────────────────────────────────
  select count(*) into v_before
    from public.documents_with_no_ending d
   where d.first_seen > now() - interval '30 days';

  if v_before > 0 then
    failures := failures || format(
      '%s PDF(s) from the last 30 days are in none of the five endings: not in the queue, not sorted, not set aside, not on a record, and nobody decided',
      v_before)::text;
  else
    raise notice 'ok  every PDF of the last 30 days has an ending';
  end if;

  -- ── and the ones older than the window ─────────────────────
  --
  -- Reported rather than failed. The window is the owner's and this script
  -- answers it; a document from before it is still worth saying out loud,
  -- because the whole fault this family of migrations is about is a document
  -- nobody could see.
  --
  -- By id and date, never by folder or filename: a folder is a client's name
  -- and so is half the filenames in it, and a script that reports a problem by
  -- printing the client's name onto somebody's terminal is the same mistake
  -- `verify_no_warrant_in_prose` refuses to make. The id is enough to look it
  -- up.
  for v_old in
    select d.id, d.first_seen::date as came_in, d.kind, d.state
      from public.documents_with_no_ending d
     where d.first_seen <= now() - interval '30 days'
     order by d.first_seen
     limit 20
  loop
    raise notice 'older  % arrived % as % and is %',
      v_old.id, v_old.came_in, v_old.kind, v_old.state;
  end loop;

  -- ── the mail that carried one ──────────────────────────────
  select count(*), count(*) filter (where m.document_id is not null
                                      or m.decision in ('pdf inside a forward',
                                                        'not utah.gov, with a pdf',
                                                        'no client on file',
                                                        'unreadable'))
    into v_mail, v_with
    from public.intake_mail m
   where coalesce(m.received_at, m.at) > now() - interval '30 days'
     -- Every decision that means a PDF was there. "no pdf", and "not utah.gov"
     -- without one, are the two that mean there was not.
     and m.decision in ('authorization', 'authorization attached', 'referral',
                        'referral re-sent', 'ambiguous name', 'other',
                        'pdf inside a forward', 'not utah.gov, with a pdf',
                        'no client on file', 'unreadable');

  if v_mail <> v_with then
    failures := failures || format(
      '%s of %s messages that carried a PDF in the last 30 days became no document and are on no list',
      v_mail - v_with, v_mail)::text;
  else
    raise notice 'ok  all % messages that carried a PDF became a document or are on the list', v_mail;
  end if;

  -- ── the fault, put back ────────────────────────────────────
  --
  -- An authorization by name, filed, on nobody's folder, with no reason and
  -- nobody's decision. This is the shape all 42 were in, and a rule that could
  -- not see it would be a rule that passes the bug it was written for.
  insert into public.inbox_documents
    (sha256, folder_name, relative_path, filename, size_bytes, kind, state, outcome,
     storage_path, first_seen)
  values (repeat('a7', 32), 'ZQ Unanswered', 'ZQ Unanswered/zq-auth-v9000001.pdf',
          'zq-auth-v9000001.pdf', 2000, 'Authorization', 'Filed',
          'V9000001 is not on file: confirm it to create the authorization',
          'inbox/zq-auth-v9000001.pdf', now() - interval '3 days')
  returning id into v_ghost;

  select count(*) into v_after
    from public.documents_with_no_ending d
   where d.first_seen > now() - interval '30 days';

  if v_after <> v_before + 1 then
    failures := failures || format(
      'a document filed with nobody told is not read as unanswered: the list went from %s to %s',
      v_before, v_after)::text;
  else
    raise notice 'ok  a document filed with nobody told is on the list, which is the fault this asks about';
  end if;

  -- The same document, now in the queue where it belongs. The rule has to stop
  -- naming it, or what it is really asserting is that nothing is ever filed.
  update public.inbox_documents
     set state = 'Pending', stopped_because = 'Authorization not on file'
   where id = v_ghost;

  select count(*) into v_queued
    from public.documents_with_no_ending d
   where d.first_seen > now() - interval '30 days';

  if v_queued <> v_before then
    failures := failures || 'a document put back in the queue is still read as unanswered'::text;
  else
    raise notice 'ok  and the same document in the queue is not';
  end if;

  -- ── it is on both lists while it waits ─────────────────────
  if not exists (select 1 from public.inbox_pending p where p.id = v_ghost) then
    failures := failures || 'a waiting authorization document is not in the queue'::text;
  elsif not exists (select 1 from public.needs_a_person n
                     where n.source = 'document' and n.id = v_ghost) then
    failures := failures || 'a waiting authorization document with a reason is not on the list of things waiting on a person'::text;
  else
    raise notice 'ok  while it waits it is on both lists';
  end if;

  -- ── and the sorting cannot hide it ─────────────────────────
  --
  -- The one way a document could leave both lists without anybody deciding
  -- anything: `what_it_is` set on a document that is on a client's folder.
  -- 0427 refuses that at the door; this asks it of the table.
  if exists (select 1 from public.inbox_documents d
              where d.client_id is not null and d.what_it_is is not null) then
    failures := failures || 'a document on a client''s folder has been sorted as an offer or as nobody''s, which takes it off both lists'::text;
  else
    raise notice 'ok  no document on a client''s folder has been sorted away';
  end if;

  if array_length(failures, 1) > 0 then
    raise exception E'\n  FAILED  %', array_to_string(failures, E'\n  FAILED  ');
  end if;
  raise notice 'ok  no PDF goes unanswered';
end $$;

rollback;
