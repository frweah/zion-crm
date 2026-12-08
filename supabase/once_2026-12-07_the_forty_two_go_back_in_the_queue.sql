-- Zion Vocational Rehab CRM — the documents that were filed instead of confirmed
--
-- Run once. It commits.
--
-- 0426 stops the reader marking an authorization document `Filed` when the
-- authorization it names is not on file. This puts back the ones it already
-- did: read correctly, V-number pulled out, the sentence "is not on file:
-- confirm it to create the authorization" written into the document's own
-- outcome, and then marked Filed, which is the one state the confirm queue
-- cannot reach. 42 of them, 22 clients, the oldest waiting 86 days when this
-- was found on 7 December 2026.
--
-- What it does and does not touch:
--
--   Only documents whose own outcome says the reader wanted them confirmed,
--   and only where no authorization with that number exists on that client
--   today. Fourteen of the 56 were confirmed by hand in the meantime; those
--   stay as they are, because somebody did decide them.
--
--   The attachment is left exactly where it is. The paper being on the client
--   was right and is what makes it readable. What goes back is the queue's
--   question, not the filing.
--
--   `decided_at` is cleared, because nobody decided: it was set by a reader
--   putting paper away. `outcome` is kept — it is the evidence of what was
--   read, and it is how these rows were found.
--
--   Every other document already waiting gets the reason it was missing, so
--   the queue can be grouped and worked oldest first rather than scrolled.
--   202 were waiting with nothing on them to say why, which is how a real
--   authorization stayed unfindable among three months of utah.gov bulk mail.
--
-- To undo: the rows are the ones with
-- `stopped_because = 'Authorization not on file'` and a non-empty `outcome`;
-- setting them back to `state = 'Filed'` restores what was there, and the
-- trigger in 0426 clears the reason as they go.

begin;

do $$
declare
  v_back      int;
  v_kept      int;
  v_noclient  int;
  v_unread    int;
  v_left      bigint;
begin
  -- ── the ones the reader wanted confirmed and finished instead ──
  with said as (
    select d.id, d.client_id,
           upper((regexp_match(d.outcome, '(V[0-9]{6,8})'))[1]) as number
      from public.inbox_documents d
     where d.state = 'Filed'
       and d.outcome ilike '%confirm it to create the authorization%'
  ), still_missing as (
    select s.id from said s
     where s.number is not null
       and not exists (
         select 1 from public.authorizations a
          where a.client_id = s.client_id
            and public.normalize_auth_number(a.number) = public.normalize_auth_number(s.number))
  )
  update public.inbox_documents d
     set state = 'Pending',
         stopped_because = 'Authorization not on file',
         decided_at = null
   where d.id in (select id from still_missing);
  v_back := (select count(*) from public.inbox_documents
              where stopped_because = 'Authorization not on file' and outcome <> '');

  select count(*) into v_kept from public.inbox_documents
   where state = 'Filed' and outcome ilike '%confirm it to create the authorization%';

  -- ── and the reason on everything else that was waiting ─────
  update public.inbox_documents
     set stopped_because = 'No client match'
   where state = 'Pending' and stopped_because is null and client_id is null;
  v_noclient := (select count(*) from public.inbox_documents
                  where state = 'Pending' and stopped_because = 'No client match');

  update public.inbox_documents
     set stopped_because = 'Scan unreadable'
   where state = 'Pending' and stopped_because is null and kind = 'Unreadable';
  v_unread := (select count(*) from public.inbox_documents
                where state = 'Pending' and stopped_because = 'Scan unreadable');

  select count(*) into v_left from public.inbox_documents
   where state = 'Pending' and stopped_because is null;

  raise notice 'back in the queue, waiting on an authorization: %', v_back;
  raise notice 'left Filed because somebody confirmed them since: %', v_kept;
  raise notice 'waiting on a client: %', v_noclient;
  raise notice 'waiting to be typed in: %', v_unread;
  raise notice 'waiting with nothing in the way (ready to confirm): %', v_left;
end;
$$;

commit;
