-- Zion Vocational Rehab CRM — a PDF has two endings, and both are visible (0426)
--
-- The fault this answers: 42 authorizations across 22 clients were read
-- correctly, had their V-number written into the document's own outcome, and
-- were then marked `Filed`. The queue reads `state = 'Pending'`, so the one
-- document that said it needed confirming could never be confirmed. The oldest
-- waited 86 days.
--
-- Each rule is tried from the direction that would break it:
--
--   a document cannot be finished with something still in its way;
--   leaving the queue clears the way, so the four functions that finish a
--     document — none of which knows the column exists — are not refused;
--   a reason outside the vocabulary is refused;
--   the queue carries the reason and the next move for every reason there is;
--   the list shows a waiting document, and a message that never became one;
--   a message whose document was made is on the list once, not twice;
--   a message already answered may be revised towards needing a person, and
--     never away from it;
--   a document with no file at all is on the list, and leaves it when the
--     file somebody saved properly arrives;
--   the list is not writable by a signed-in person.
--
-- Run as the service role, which is what both readers are.
--
-- Everything is rolled back. `intake_mail.seq` is a bigserial and its values
-- leak, which is harmless: it orders rows and nothing reads it as a count.

begin;

do $$
declare
  v_client   uuid;
  v_doc      uuid;
  v_done     uuid;
  v_mailed   uuid;
  v_reason   text;
  v_n        bigint;
  v_was      text;
  v_moves    int;
  v_state    text;
  v_blank    uuid;
  v_refused  boolean;
  failures   text[] := '{}';

begin
  -- ── fixtures ───────────────────────────────────────────────
  insert into public.clients (name, status, stage)
  values ('ZZ Quiet-Path Tester', 'Active', 'Intake')
  returning id into v_client;

  insert into public.inbox_documents
    (sha256, folder_name, relative_path, filename, size_bytes, kind, storage_path, client_id)
  values (repeat('7', 64), 'ZZ Quiet-Path Tester', 'ZZ/zq-auth.pdf', 'zq-auth.pdf', 900,
          'Authorization', 'inbox/zq-auth.pdf', v_client)
  returning id into v_doc;

  insert into public.inbox_documents
    (sha256, folder_name, relative_path, filename, size_bytes, kind, storage_path, client_id)
  values (repeat('8', 64), 'ZZ Quiet-Path Tester', 'ZZ/zq-note.pdf', 'zq-note.pdf', 900,
          'Other', 'inbox/zq-note.pdf', v_client)
  returning id into v_done;

  -- ── 1. a reason outside the vocabulary is refused ──────────
  --
  -- The closed list is what lets the queue be grouped and counted. An open
  -- one becomes a sentence somebody typed, which is how the 42 were lost.
  v_refused := false;
  begin
    update public.inbox_documents set stopped_because = 'somebody should look at this'
     where id = v_doc;
  exception when check_violation then v_refused := true;
  end;
  if not v_refused then
    failures := failures || 'a reason outside the vocabulary was accepted'::text;
  end if;

  update public.inbox_documents set stopped_because = 'Authorization not on file' where id = v_doc;
  select stopped_because into v_reason from public.inbox_documents where id = v_doc;
  if v_reason is distinct from 'Authorization not on file' then
    failures := failures || format('a reason in the vocabulary did not stick: %s', coalesce(v_reason, 'null'))::text;
  end if;

  -- ── 2. finished means nothing in the way ───────────────────
  --
  -- Written as the fault: Filed, with the reason still on the row. Had this
  -- been refused in October the 42 would have been a failed write on the
  -- first one instead of a silence on all of them.
  --
  -- The trigger clears the way before the constraint is asked, so this
  -- succeeds and the reason is gone — which is the point. What must not
  -- happen is the row ending up Filed *and* still waiting on somebody.
  update public.inbox_documents set state = 'Filed', decided_at = now() where id = v_doc;
  select state, stopped_because into v_state, v_reason
    from public.inbox_documents where id = v_doc;
  if v_state is distinct from 'Filed' then
    failures := failures || 'a document could not be finished at all'::text;
  end if;
  if v_reason is not null then
    failures := failures || format('a finished document is still waiting on somebody: %s', v_reason)::text;
  end if;

  -- And the constraint itself, asked directly: the trigger only fires on an
  -- update, so an insert is the way to prove the constraint is there.
  v_refused := false;
  begin
    insert into public.inbox_documents
      (sha256, folder_name, relative_path, filename, size_bytes, kind, state, stopped_because)
    values (repeat('9', 64), 'ZZ Quiet-Path Tester', 'ZZ/zq-bad.pdf', 'zq-bad.pdf', 1, 'Authorization',
            'Filed', 'No V-number');
  exception when check_violation then v_refused := true;
  end;
  if not v_refused then
    failures := failures || 'a document was inserted Filed with something in its way'::text;
  end if;

  -- ── 3. the four finishers are not refused ──────────────────
  --
  -- confirm_authorization_document, file_document_as_note,
  -- link_document_to_authorization and replace_placeholder_authorization all
  -- set Filed and none of them has heard of this column. A scan that stopped
  -- as unreadable and was later typed in goes through the second of those, so
  -- the trigger is what stops the constraint being a worse fault than the bug.
  update public.inbox_documents set stopped_because = 'Scan unreadable' where id = v_done;
  update public.inbox_documents set state = 'Ignored', outcome = 'set aside by hand' where id = v_done;
  select stopped_because into v_reason from public.inbox_documents where id = v_done;
  if v_reason is not null then
    failures := failures || 'setting a document aside left it waiting on somebody'::text;
  end if;

  -- ── 4. the queue carries the reason and the next move ──────
  update public.inbox_documents
     set state = 'Pending', decided_at = null, stopped_because = 'No V-number'
   where id = v_doc;

  select count(*) into v_n from public.inbox_pending
   where id = v_doc and stopped_because = 'No V-number' and what_to_do is not null;
  if v_n <> 1 then
    failures := failures || 'the queue does not carry the reason and the next move'::text;
  end if;

  -- Every reason has a next move, asked of the view rather than of a list
  -- kept beside it. A reason with no sentence is a chip that tells somebody
  -- they have a problem and not what to do about it.
  v_moves := 0;
  for v_reason in
    select unnest(array['Scan unreadable', 'No V-number', 'No client match',
                        'Authorization not on file', 'No file stored', 'Filing failed'])
  loop
    update public.inbox_documents set stopped_because = v_reason where id = v_doc;
    select count(*) into v_n from public.inbox_pending
     where id = v_doc and what_to_do is not null and what_to_do <> '';
    if v_n <> 1 then
      failures := failures || format('"%s" has no next move in the queue', v_reason)::text;
    else
      v_moves := v_moves + 1;
    end if;
  end loop;
  if v_moves <> 6 then
    failures := failures || format('%s of 6 reasons have a next move', v_moves)::text;
  end if;

  -- ── 5. the list shows both readers ─────────────────────────
  update public.inbox_documents set stopped_because = 'Authorization not on file' where id = v_doc;

  select count(*) into v_n from public.needs_a_person
   where id = v_doc and source = 'document' and stopped_because = 'Authorization not on file';
  if v_n <> 1 then
    failures := failures || 'a waiting document is not on the needs-a-person list'::text;
  end if;

  -- A message that never became a document: a PDF inside a forward.
  insert into public.intake_mail (message_id, from_address, subject, received_at, decision, detail)
  values ('zq-forward-1', 'zq.counselor@utah.gov', 'FW: ZQ authorization', now() - interval '3 days',
          'pdf inside a forward', '1 forwarded message(s) attached')
  returning id into v_mailed;

  select count(*) into v_n from public.needs_a_person
   where id = v_mailed and source = 'mail' and stopped_because = 'Inside a forward';
  if v_n <> 1 then
    failures := failures || 'a PDF inside a forward is not on the needs-a-person list'::text;
  end if;

  -- A stranger who attached one. Still not read, still not filed, now visible.
  insert into public.intake_mail (message_id, from_address, subject, received_at, decision, detail)
  values ('zq-stranger-1', 'zq.someone@example.com', 'ZQ paperwork', now() - interval '2 days',
          'not utah.gov, with a pdf', 'left alone, and it has 1 attachment(s) a person should look at');

  select count(*) into v_n from public.needs_a_person
   where source = 'mail' and stopped_because = 'Not a Utah sender' and who_sent_it = 'zq.someone@example.com';
  if v_n <> 1 then
    failures := failures || 'a stranger who attached a PDF is not on the needs-a-person list'::text;
  end if;

  -- ── 6. and shows it once ───────────────────────────────────
  --
  -- A message whose document was made is the document's row. Without this the
  -- count is wrong, and a count nobody trusts is a count nobody reads.
  insert into public.intake_mail (message_id, from_address, subject, received_at, decision, detail, document_id)
  values ('zq-unreadable-1', 'zq.counselor@utah.gov', 'ZQ scan', now() - interval '1 day',
          'unreadable', 'no text in it', v_doc);

  select count(*) into v_n from public.needs_a_person where about_document = v_doc;
  if v_n <> 1 then
    failures := failures || format('a document with a message behind it is on the list %s times', v_n)::text;
  end if;

  -- ── 7. a decision may be revised, one way only ─────────────
  --
  -- `on conflict do nothing` is what keeps one reply per document, and it also
  -- meant 365 messages recorded as "not utah.gov" before anybody looked at
  -- their attachments could never be revised.
  insert into public.intake_mail (message_id, from_address, subject, received_at, decision, detail)
  values ('zq-revise-1', 'zq.someone@example.com', 'ZQ second look', now(), 'not utah.gov', 'left alone');

  perform public.intake_record_mail('zq-revise-1', 'zq.someone@example.com', 'ZQ second look',
                                    now(), 'not utah.gov, with a pdf', 'it has a PDF on it');
  select decision into v_was from public.intake_mail where message_id = 'zq-revise-1';
  if v_was is distinct from 'not utah.gov, with a pdf' then
    failures := failures || format('a message with a PDF on it stayed at "%s"', coalesce(v_was, 'null'))::text;
  end if;

  -- And never back. An answer that needs somebody is not undone by a later
  -- pass that happens to read less.
  perform public.intake_record_mail('zq-revise-1', 'zq.someone@example.com', 'ZQ second look',
                                    now(), 'not utah.gov', 'left alone');
  select decision into v_was from public.intake_mail where message_id = 'zq-revise-1';
  if v_was is distinct from 'not utah.gov, with a pdf' then
    failures := failures || 'a message stopped needing a person without anybody deciding'::text;
  end if;

  -- A decision outside the vocabulary is refused, so a reader that invents one
  -- fails where somebody can see it rather than at the end of a cron run.
  v_refused := false;
  begin
    insert into public.intake_mail (message_id, from_address, subject, received_at, decision)
    values ('zq-bogus-1', 'zq.someone@example.com', 'ZQ', now(), 'probably fine');
  exception when check_violation then v_refused := true;
  end;
  if not v_refused then
    failures := failures || 'a decision outside the vocabulary was accepted'::text;
  end if;

  -- ── 8. the list is read, not written ───────────────────────
  --
  -- Supabase grants every new view to `authenticated` on creation, insert
  -- included, so a view nobody revoked arrives writable.
  select count(*) into v_n
    from information_schema.role_table_grants
   where table_schema = 'public'
     and table_name in ('needs_a_person', 'inbox_pending')
     and grantee = 'authenticated'
     and privilege_type <> 'SELECT';
  if v_n <> 0 then
    failures := failures || format('%s write grant(s) on the queue views', v_n)::text;
  end if;

  select count(*) into v_n
    from pg_class c
   where c.relname in ('needs_a_person', 'inbox_pending')
     and c.relnamespace = 'public'::regnamespace
     and coalesce((select option_value from pg_options_to_table(c.reloptions)
                    where option_name = 'security_invoker'), 'false') <> 'true';
  if v_n <> 0 then
    failures := failures || format('%s queue view(s) read as their owner rather than as the person', v_n)::text;
  end if;

  -- ── 9. a document with no file at all ──────────────────────
  --
  -- A PDF that was saved as nothing — a save that never finished — has no
  -- bytes to store and nothing to read. The agent used to leave it out of the
  -- manifest, so the CRM never heard it existed: one run said 838 files
  -- against 839 on the disk, and the missing one was an authorization. It is
  -- recorded now with no stored file, which is a shape every other fixture
  -- here has a path for, so it is asked separately: a queue that drops the
  -- row with nothing attached is the same silence in a different place.
  insert into public.inbox_documents
    (sha256, folder_name, relative_path, filename, size_bytes, kind, storage_path,
     client_id, stopped_because)
  values (repeat('9', 64), 'ZZ Quiet-Path Tester', 'ZZ/zq-empty.pdf', 'zq-empty.pdf', 0,
          'Unread', null, v_client, 'No file stored')
  returning id into v_blank;

  select count(*) into v_n
    from public.needs_a_person
   where id = v_blank
     and source = 'document'
     and stopped_because = 'No file stored'
     and storage_path is null;
  if v_n <> 1 then
    failures := failures || 'a document with no stored file is not on the list'::text;
  end if;

  select what_to_do into v_reason from public.inbox_pending where id = v_blank;
  if coalesce(v_reason, '') = '' then
    failures := failures || 'the queue shows no next move for a document with no stored file'::text;
  end if;

  -- The real file arriving is a different document: the same path, its own
  -- contents, its own hash. Both rows have to be able to exist, or the file
  -- somebody saved properly is refused by the placeholder standing in for it.
  -- Not an assertion about a unique index either, because there is none to
  -- break: five paths in the live table already hold more than one document,
  -- a file having been replaced in the folder, so one could not be built.
  insert into public.inbox_documents
    (sha256, folder_name, relative_path, filename, size_bytes, kind, storage_path, client_id)
  values (repeat('a', 64), 'ZZ Quiet-Path Tester', 'ZZ/zq-empty.pdf', 'zq-empty.pdf', 4100,
          'Authorization', 'inbox/zq-empty.pdf', v_client);

  -- And then the placeholder is finished, which is what the arrival route
  -- does once the real file is in. It is exercised rather than asserted on:
  -- that a document carrying a reason can be finished at all is rule 3's,
  -- proven there by dropping the trigger, and asserting it twice would mean
  -- this section failing for something that is not about it.
  update public.inbox_documents
     set state = 'Filed', outcome = 'The file arrived with something in it'
   where id = v_blank;

  select count(*) into v_n from public.needs_a_person where id = v_blank;
  if v_n <> 0 then
    failures := failures || 'a placeholder whose file arrived is still waiting on the list'::text;
  end if;

  if array_length(failures, 1) > 0 then
    raise exception E'FAILED:\n  %', array_to_string(failures, E'\n  ');
  end if;
  raise notice 'verify_no_silent_path: ok';
end;
$$;

rollback;
