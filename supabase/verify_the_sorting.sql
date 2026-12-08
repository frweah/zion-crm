-- Zion Vocational Rehab CRM — the queue is client documents only (0427, 0428)
--
-- The fault this answers: on 7 December 2026 the document queue was 244 rows
-- deep, 193 of them waiting on "No client match", and 180 of those 193 were
-- not the practice's documents at all — 139 offers from USOR, which no folder
-- could ever have matched, and 41 circulars sent to every provider. The 13
-- that were ours, two authorizations and four USOR-94s among them, had been
-- invisible behind the other 180 for up to 45 days.
--
-- So a document now says which of the three it is, and each of the three has
-- a different ending. Each rule is tried from the direction that would break
-- it:
--
--   an offer is out of the queue and off the list of things waiting on a
--     person, and on its own list — tried with the backfilled shape, which
--     still carries the reason, because an offer with no reason would pass a
--     list that had stopped asking what the document is;
--   a client's own document keeps its reason and stays in both;
--   the age is in working days, not calendar days;
--   `late` is for an unanswered offer past one working day, and never for a
--     brand-new one or an answered one however old;
--   answering an offer records the answer, who and when, and clears the
--     reason; saying a document is nobody's does the same;
--   and the table clears it on its own for anything else that stops waiting,
--     which is the rule both doors would otherwise be leaning on: it is asked
--     of an update that does not clear it, because a door that clears it
--     itself proves nothing about the table;
--   every refusal is checked by the code it raises, not merely by having
--     raised: signed in as nobody, each of these functions refuses for lack
--     of a seat, so a refusal test run outside a seat proves the seat rule
--     twice and the rule it was written for not at all;
--   'Too large to keep' carries its next move;
--   a Reports seat reads an offer and not a client's document;
--   all three lists read as the person reading them and none is writable.
--
-- Everything is rolled back. `intake_mail.seq` is a bigserial and its values
-- leak, which is harmless: it orders rows and nothing reads it as a count.

begin;

do $$
declare
  v_rep      uuid;
  v_rep_uid  uuid := gen_random_uuid();
  v_bil      uuid;
  v_bil_uid  uuid := gen_random_uuid();
  v_client   uuid;
  v_offer    uuid;   -- the backfilled shape: an offer that still says "No client match"
  v_fresh    uuid;   -- one that arrived today
  v_done     uuid;   -- one answered a month ago
  v_circ     uuid;   -- nobody's, and nobody has said so yet
  v_mine     uuid;   -- the practice's own, with a reason
  v_big      uuid;   -- over the limit
  v_n        integer;
  v_text     text;
  v_state    text;
  v_when     timestamptz;
  v_who      uuid;
  v_code     text;
  v_list     text;
  failures   text[] := '{}';
begin
  -- ── seats ──────────────────────────────────────────────────
  insert into public.staff (name, email, role, active)
  values ('ZZ Sorting Reports', 'zz-sorting-reports@example.test', 'Reports', true)
  returning id into v_rep;
  insert into public.staff (name, email, role, active)
  values ('ZZ Sorting Billing', 'zz-sorting-billing@example.test', 'Billing', true)
  returning id into v_bil;
  insert into auth.users (id, instance_id, aud, role, email,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (v_rep_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'zz-sorting-reports@example.test', '{}', '{}', now(), now()),
         (v_bil_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'zz-sorting-billing@example.test', '{}', '{}', now(), now());
  update public.staff set user_id = v_rep_uid where id = v_rep;
  update public.staff set user_id = v_bil_uid where id = v_bil;

  insert into public.clients (name, stage, status)
  values ('ZZ Sorting Client', 'Intake', 'Active') returning id into v_client;

  -- ── the six documents ──────────────────────────────────────
  insert into public.inbox_documents
    (sha256, folder_name, relative_path, filename, size_bytes, kind, storage_path,
     first_seen, what_it_is, stopped_because)
  values (repeat('d1', 32), 'service@ mail', 'mail/zq/zq-iso.pdf', 'zq-iso.pdf', 1000,
          'Unread', 'inbox/zq-iso.pdf', now() - interval '14 days', 'An offer', 'No client match')
  returning id into v_offer;

  insert into public.intake_mail (message_id, from_address, subject, received_at, decision, document_id)
  values ('zq-iso@example.test', 'noreply@utah.gov', 'ZQ ISO for a county',
          now() - interval '14 days', 'no client on file', v_offer);

  insert into public.inbox_documents
    (sha256, folder_name, relative_path, filename, size_bytes, kind, storage_path,
     first_seen, what_it_is)
  values (repeat('d2', 32), 'service@ mail', 'mail/zq/zq-iso-today.pdf', 'zq-iso-today.pdf', 1000,
          'Unread', 'inbox/zq-iso-today.pdf', now(), 'An offer')
  returning id into v_fresh;

  insert into public.inbox_documents
    (sha256, folder_name, relative_path, filename, size_bytes, kind, storage_path,
     first_seen, what_it_is, state, outcome, decided_by, decided_at)
  values (repeat('d3', 32), 'service@ mail', 'mail/zq/zq-iso-old.pdf', 'zq-iso-old.pdf', 1000,
          'Unread', 'inbox/zq-iso-old.pdf', now() - interval '30 days', 'An offer',
          'Filed', 'Declined', v_rep, now() - interval '29 days')
  returning id into v_done;

  insert into public.inbox_documents
    (sha256, folder_name, relative_path, filename, size_bytes, kind, storage_path, stopped_because)
  values (repeat('d4', 32), 'service@ mail', 'mail/zq/zq-joblist.pdf', 'zq-joblist.pdf', 1000,
          'Unread', 'inbox/zq-joblist.pdf', 'No client match')
  returning id into v_circ;

  insert into public.inbox_documents
    (sha256, folder_name, relative_path, filename, size_bytes, kind, storage_path,
     client_id, stopped_because)
  values (repeat('d5', 32), 'ZZ Sorting Client', 'ZZ/zq-auth.pdf', 'zq-auth.pdf', 1000,
          'Authorization', 'inbox/zq-auth.pdf', v_client, 'Authorization not on file')
  returning id into v_mine;

  insert into public.inbox_documents
    (sha256, folder_name, relative_path, filename, size_bytes, kind, storage_path, stopped_because)
  values (repeat('d6', 32), 'ZZ Sorting Client', 'ZZ/zq-huge.pdf', 'zq-huge.pdf', 62000000,
          'Unread', null, 'Too large to keep')
  returning id into v_big;

  -- ── 1. an offer is not in the queue ────────────────────────
  select count(*) into v_n from public.inbox_pending where id in (v_offer, v_fresh);
  if v_n <> 0 then
    failures := failures || format('%s offer(s) are in front of the person working the queue', v_n);
  end if;

  -- And not on the list of things waiting on a person. This is the fixture
  -- that carries a reason: one without would be off that list anyway, and the
  -- rule would read as proven with the clause taken out.
  select count(*) into v_n from public.needs_a_person where id = v_offer;
  if v_n <> 0 then
    failures := failures || 'an offer is on the list of things waiting on a person'::text;
  end if;

  select count(*) into v_n from public.offers_from_usor where id = v_offer;
  if v_n <> 1 then
    failures := failures || 'an offer is not on the offers list'::text;
  end if;

  -- The subject line is where USOR says who the offer is about and which
  -- services are wanted, so it is the one thing on that list a person reads
  -- before deciding.
  select said into v_text from public.offers_from_usor where id = v_offer;
  if coalesce(v_text, '') = '' then
    failures := failures || 'an offer does not say what it asked for'::text;
  end if;

  -- ── 2. a client's own document is in both, with its reason ──
  select count(*) into v_n from public.inbox_pending
   where id = v_mine and what_to_do = 'Confirm it to create the authorization';
  if v_n <> 1 then
    failures := failures || 'the practice''s own document left the queue with the offers'::text;
  end if;
  select count(*) into v_n from public.needs_a_person where id = v_mine;
  if v_n <> 1 then
    failures := failures || 'the practice''s own document is not waiting on anybody'::text;
  end if;

  -- ── 3. the age is in working days ──────────────────────────
  --
  -- Fourteen calendar days is nine or ten working days, whichever day of the
  -- week the suite runs on, so a single number would fail every weekend. What
  -- the rule has to rule out is calendar days, which would say 14.
  select working_days_waiting into v_n from public.offers_from_usor where id = v_offer;
  if v_n is null or v_n < 9 or v_n > 10 then
    failures := failures || format(
      'an offer 14 calendar days old is %s working days old, which is neither 9 nor 10', v_n);
  end if;

  -- ── 4. and `late` is about an unanswered one ───────────────
  select count(*) into v_n from public.offers_from_usor where id = v_offer and late;
  if v_n <> 1 then
    failures := failures || 'an offer unanswered for a fortnight is not flagged'::text;
  end if;
  select count(*) into v_n from public.offers_from_usor where id = v_fresh and late;
  if v_n <> 0 then
    failures := failures || 'an offer that arrived today is already flagged as late'::text;
  end if;
  select count(*) into v_n from public.offers_from_usor where id = v_done and late;
  if v_n <> 0 then
    failures := failures || 'an offer answered a month ago is flagged as late'::text;
  end if;
  select answer into v_text from public.offers_from_usor where id = v_done;
  if v_text is distinct from 'Declined' then
    failures := failures || format('an answered offer reads as "%s" rather than its answer', v_text);
  end if;
  select answered_by into v_text from public.offers_from_usor where id = v_done;
  if v_text is distinct from 'ZZ Sorting Reports' then
    failures := failures || 'an answered offer does not say who answered it'::text;
  end if;

  -- ── 5. 'Too large to keep' carries its next move ───────────
  select what_to_do into v_text from public.inbox_pending where id = v_big;
  if coalesce(v_text, '') = '' then
    failures := failures || 'a file over the limit sits in the queue with nothing to do about it'::text;
  end if;

  -- ── 6. a Reports seat reads an offer and nothing else ──────
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_rep_uid, 'role', 'authenticated')::text, true);

  select count(*) into v_n from public.inbox_documents where id = v_offer;
  if v_n <> 1 then
    failures := failures || 'a Reports seat cannot read an offer'::text;
  end if;
  select count(*) into v_n from public.inbox_documents where id in (v_mine, v_circ, v_big);
  if v_n <> 0 then
    failures := failures || format('a Reports seat reads %s of the practice''s own documents', v_n);
  end if;

  -- ── 7. answering one ───────────────────────────────────────
  --
  -- Still signed in as that seat, and it stays signed in for the three
  -- refusals below. Signed in as nobody every one of them is refused for
  -- having no seat, which is a different rule and one section 8 already
  -- proves — so the code each refusal raises is checked, not just that it
  -- refused.
  begin
    perform public.answer_the_offer(v_offer, 'Responded');
  exception when others then
    failures := failures || format('Reports cannot answer an offer: %s', sqlerrm);
  end;

  begin
    perform public.answer_the_offer(v_offer, 'Declined');
    failures := failures || 'an offer can be answered twice'::text;
  exception when others then
    if sqlstate <> '23514' then
      failures := failures || format('answering twice is refused as %s, not as a bad answer', sqlstate);
    end if;
  end;

  begin
    perform public.answer_the_offer(v_mine, 'Responded');
    failures := failures || 'a client''s document can be answered as an offer'::text;
  exception when others then
    if sqlstate <> '23514' then
      failures := failures || format(
        'answering a client''s document is refused as %s, not as not being an offer', sqlstate);
    end if;
  end;

  begin
    perform public.answer_the_offer(v_fresh, 'Maybe');
    failures := failures || 'an offer can be answered with a word that is not an answer'::text;
  exception when others then
    if sqlstate <> '23514' then
      failures := failures || format(
        'a word that is not an answer is refused as %s, not as a bad answer', sqlstate);
    end if;
  end;

  -- ── 8. and whose the two doors are ─────────────────────────
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_bil_uid, 'role', 'authenticated')::text, true);
  begin
    perform public.answer_the_offer(v_fresh, 'Responded');
    failures := failures || 'a Billing seat can answer an offer'::text;
  exception when others then
    if sqlstate <> '42501' then
      failures := failures || format(
        'a Billing seat answering an offer is refused as %s, not for want of a seat', sqlstate);
    end if;
  end;
  begin
    perform public.that_is_not_ours(v_circ);
    failures := failures || 'a Billing seat can say a document is nobody''s'::text;
  exception when others then
    if sqlstate <> '42501' then
      failures := failures || format(
        'a Billing seat sorting the queue is refused as %s, not for want of a seat', sqlstate);
    end if;
  end;

  -- ── 9. saying a document is nobody's ───────────────────────
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_rep_uid, 'role', 'authenticated')::text, true);
  begin
    perform public.that_is_not_ours(v_circ);
  exception when others then
    failures := failures || format('Reports cannot say a circular is nobody''s: %s', sqlerrm);
  end;
  -- Refused on a document that is on somebody's folder: that is the practice's
  -- paper, and a circular is nobody's by definition.
  begin
    perform public.that_is_not_ours(v_mine);
    failures := failures || 'a document on a client''s folder can be called a circular'::text;
  exception when others then
    if sqlstate <> '23514' then
      failures := failures || format(
        'a client''s document is refused as %s, not for being on a folder', sqlstate);
    end if;
  end;
  begin
    perform public.that_is_not_ours(v_circ);
    failures := failures || 'a document already dealt with can be called a circular again'::text;
  exception when others then
    if sqlstate <> '23514' then
      failures := failures || format(
        'a document already dealt with is refused as %s, not for being done', sqlstate);
    end if;
  end;

  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);

  -- ── 10. and what the two doors wrote ───────────────────────
  select state, outcome, stopped_because, decided_by, decided_at
    into v_state, v_text, v_list, v_who, v_when
    from public.inbox_documents where id = v_offer;
  if v_state is distinct from 'Filed' then
    failures := failures || 'an answered offer is still waiting'::text;
  end if;
  if v_text is distinct from 'Responded' then
    failures := failures || 'answering an offer did not record the answer'::text;
  end if;
  if v_who is distinct from v_rep then
    failures := failures || 'answering an offer did not record who answered it'::text;
  end if;
  if v_when is null then
    failures := failures || 'answering an offer did not record when'::text;
  end if;
  if v_list is not null then
    failures := failures || format(
      'an answered offer still says "%s" is in its way, which the table refuses', v_list);
  end if;
  select count(*) into v_n from public.offers_from_usor where id = v_offer and answer = 'Responded';
  if v_n <> 1 then
    failures := failures || 'an answered offer does not read as answered on its list'::text;
  end if;

  select state, what_it_is, stopped_because, decided_by
    into v_state, v_text, v_list, v_who
    from public.inbox_documents where id = v_circ;
  if v_text is distinct from 'Not ours' then
    failures := failures || 'a circular was not recorded as nobody''s'::text;
  end if;
  if v_state is distinct from 'Filed' then
    failures := failures || 'a circular that is nobody''s is still waiting'::text;
  end if;
  if v_list is not null then
    failures := failures || format(
      'a circular that is nobody''s still says "%s" is in its way', v_list);
  end if;
  if v_who is distinct from v_rep then
    failures := failures || 'saying a document is nobody''s did not record who said so'::text;
  end if;
  select count(*) into v_n from public.inbox_pending where id = v_circ;
  if v_n <> 0 then
    failures := failures || 'a circular is still in front of the person working the queue'::text;
  end if;
  select count(*) into v_n from public.needs_a_person where id = v_circ;
  if v_n <> 0 then
    failures := failures || 'a circular is still waiting on a person'::text;
  end if;

  -- A document a refused seat reached for was not changed anyway.
  select state into v_state from public.inbox_documents where id = v_fresh;
  if v_state is distinct from 'Pending' then
    failures := failures || 'an offer a refused seat touched was changed anyway'::text;
  end if;

  -- ── 11. a document that stops waiting stops having a reason ─
  --
  -- This is 0426's trigger, and it is asked here because it is what makes the
  -- two doors above work: the table refuses a finished document with
  -- something in its way, and every row the split was written for carries
  -- 'No client match'. Both doors clear it themselves since 0428, which is
  -- why this is asked of an update that does not — the rule belongs to the
  -- table, and proving it through a door that no longer needs it would prove
  -- nothing about the table. 'Filed' rather than 'Ignored' because the
  -- constraint names 'Filed': set to 'Ignored' a document keeps its reason
  -- whatever the trigger does, and then the two halves of this rule — the
  -- update being refused, and the reason surviving it — read as one fault.
  begin
    update public.inbox_documents set state = 'Filed' where id = v_big;
  exception when others then
    failures := failures || format(
      'a document cannot stop waiting unless its reason is cleared by hand: %s', sqlerrm);
  end;
  select state, stopped_because into v_state, v_list
    from public.inbox_documents where id = v_big;
  if v_state = 'Filed' and v_list is not null then
    failures := failures || format(
      'a document that stopped waiting kept "%s" in its way', v_list);
  end if;

  -- ── 12. all three lists, read as the reader and read-only ──
  foreach v_list in array array['offers_from_usor', 'inbox_pending', 'needs_a_person'] loop
    -- Postgres stores what was written, so the option reads back as
    -- `security_invoker=true` here and `=on` where somebody wrote "on". Both
    -- are the setting; a pattern match on the word alone would also pass
    -- `=false`, which is the fault.
    select count(*) into v_n from pg_class
     where oid = ('public.' || v_list)::regclass
       and (reloptions @> array['security_invoker=true']
         or reloptions @> array['security_invoker=on']);
    if v_n <> 1 then
      failures := failures || format('%s does not read as the person reading it', v_list);
    end if;
    select count(*) into v_n from information_schema.role_table_grants
     where table_schema = 'public' and table_name = v_list
       and grantee = 'authenticated' and privilege_type <> 'SELECT';
    if v_n <> 0 then
      failures := failures || format('%s is writable by a signed-in person', v_list);
    end if;
    select count(*) into v_n from information_schema.role_table_grants
     where table_schema = 'public' and table_name = v_list
       and grantee = 'authenticated' and privilege_type = 'SELECT';
    if v_n <> 1 then
      failures := failures || format('%s cannot be read by a signed-in person at all', v_list);
    end if;
  end loop;

  if array_length(failures, 1) > 0 then
    raise exception E'FAILED:\n  %', array_to_string(failures, E'\n  ');
  end if;
  raise notice 'verify_the_sorting: ok';
end;
$$;

rollback;
