-- Zion Vocational Rehab CRM
-- 0441 — a worksite visit is six numbers and a note
--
-- Step 6 of the forms brief, ruling 4: `Worksite visit` becomes a note type,
-- and USOR 93 is filled from those notes where they exist.
--
-- `notes` is nineteen scalar columns and holds no structured field at all, so
-- the six ratings USOR 93 asks for had nowhere to go. The owner's choice of
-- 11 December 2026 was a child table rather than a `data jsonb` on `notes`:
-- a rating is a number from 1 to 10 and a constraint can say so, which a
-- jsonb field cannot, and `notes` stays one shape.
--
-- One row per note, keyed by the note. There is deliberately **no
-- `client_id` and no observation date** on this table: the note already says
-- whose visit it was and when, and two copies of either are two things that
-- can disagree. `notes.at` is the observation date USOR 93 prints.
--
-- One visit is one observation, not two. USOR 93 asks for two
-- (`o1_*`, `o2_*`) over six rows each, which is where step 1's count of
-- twelve ratings and ruling 4's six come from: six per visit, two visits per
-- form. The six rows are `WORKSITE_ROWS` in `lib/form-templates.ts`, already
-- shared with the WSA form's `w_*`, and the column names here are that list's
-- own keys with `r_` in front — `check-worksite-visits` holds the two to each
-- other, because the way this comes apart is a seventh row added to the form
-- and never added here.
--
-- `r_time` rather than `time`, because a column called `time` is a type name
-- in disguise and would need quoting at every reader.
--
-- -- Tolerates the old code: nothing deployed writes this table. A new table
-- whose constraints nothing can yet violate is not a refusal, the way a new
-- function that raises is not one, so this may go in before or after the push
-- that reads it.
--
-- The visibility rule is the note's own, read once rather than restated. A
-- `select` on `public.notes` inside a policy is itself filtered by that
-- table's policies for every role but the owner, so "you may see this
-- observation if you may see its note" is one copy of a rule that otherwise
-- would have been spelled twice — and the day `notes_read` changes, this
-- changes with it. The write rule has to be written out, because no read of a
-- note tells you whether you could update it; `verify_a_worksite_visit` holds
-- it to `notes_update`.
--
-- A records request discloses a client's notes (`notes=notes` in
-- `verify_records_request`), so ratings somebody wrote about a client's
-- attendance and grooming are disclosed with the note they belong to. That is
-- why this migration also replaces `records_request_bundle_before_billing`:
-- a table of judgments about a client that a records request could not see
-- would be a hole this step dug.

create table if not exists public.worksite_observations (
  note_id         uuid primary key references public.notes(id) on delete cascade,
  r_attendance    smallint check (r_attendance    between 1 and 10),
  r_time          smallint check (r_time          between 1 and 10),
  r_appearance    smallint check (r_appearance    between 1 and 10),
  r_communication smallint check (r_communication between 1 and 10),
  r_completion    smallint check (r_completion    between 1 and 10),
  r_quality       smallint check (r_quality       between 1 and 10),
  created_at      timestamptz not null default now(),

  -- A visit with no rating at all is a note, and belongs in `notes` alone.
  constraint worksite_observations_says_something check (
    coalesce(r_attendance, r_time, r_appearance,
             r_communication, r_completion, r_quality) is not null)
);

alter table public.worksite_observations enable row level security;

revoke all on table public.worksite_observations from anon, authenticated;
grant select, insert, update, delete on table public.worksite_observations to authenticated;
grant all on table public.worksite_observations to service_role;

-- You may see it if you may see its note. One copy of the rule.
create policy worksite_observations_read on public.worksite_observations
  for select to authenticated
  using (exists (select 1 from public.notes n where n.id = note_id));

-- And you may write it where you could correct the note itself, which is the
-- predicate of `notes_update` and nothing wider.
create policy worksite_observations_insert on public.worksite_observations
  for insert to authenticated
  with check (exists (
    select 1 from public.notes n
     where n.id = note_id
       and ((select public.is_admin()) or n.staff_id = (select public.current_staff_id()))));

create policy worksite_observations_update on public.worksite_observations
  for update to authenticated
  using (exists (
    select 1 from public.notes n
     where n.id = note_id
       and ((select public.is_admin()) or n.staff_id = (select public.current_staff_id()))))
  with check (exists (
    select 1 from public.notes n
     where n.id = note_id
       and ((select public.is_admin()) or n.staff_id = (select public.current_staff_id()))));

create policy worksite_observations_delete on public.worksite_observations
  for delete to authenticated
  using (exists (
    select 1 from public.notes n
     where n.id = note_id
       and ((select public.is_admin()) or n.staff_id = (select public.current_staff_id()))));

-- The automated account writes nothing anywhere (0295).
create policy system_read_only_insert on public.worksite_observations
  for insert to authenticated
  with check (not (select public.current_staff_is_system()));

create policy system_read_only_update on public.worksite_observations
  for update to authenticated
  using (not (select public.current_staff_is_system()))
  with check (not (select public.current_staff_is_system()));

create policy system_read_only_delete on public.worksite_observations
  for delete to authenticated
  using (not (select public.current_staff_is_system()));

-- The notes section of the bundle, dumped live with `pg_get_functiondef` and
-- edited rather than retyped, so nothing else in it moves.
CREATE OR REPLACE FUNCTION public.records_request_bundle_before_billing(p_client uuid, p_purpose text DEFAULT 'Records request'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'vault', 'extensions'
AS $function$
declare
  v_out    jsonb;
  v_client jsonb;
begin
  if not public.is_admin() then
    raise exception 'Only Admin produces a records request.'
      using errcode = 'insufficient_privilege';
  end if;

  select to_jsonb(c) - 'legacy_id' - 'ghl_id' - 'import_review'
    into v_client
    from public.clients c where c.id = p_client;

  if v_client is null then
    raise exception 'That client does not exist.' using errcode = 'no_data_found';
  end if;

  perform public.log_access('Records request', p_client, null, p_purpose);

  select jsonb_build_object(
    'produced_at', now(),
    'client', v_client,

    'restricted_details', (
      select to_jsonb(p) from public.client_private p where p.client_id = p_client
    ),

    'intake', (
      select to_jsonb(i) - 'id' from public.intakes i where i.client_id = p_client
    ),

    'stage_history', (
      select coalesce(jsonb_agg(to_jsonb(h) - 'id' order by h.at), '[]'::jsonb)
        from public.client_stage_history h where h.client_id = p_client
    ),

    'notes', (
      /*
       * The ratings go with the note they belong to (0441).
       *
       * A worksite visit's six numbers are judgments about a client's
       * attendance, appearance and work, written on a note that is already
       * disclosed. Leaving them out would answer a records request with less
       * than the practice holds, which is the same reasoning as the other
       * spellings of somebody's own name above.
       *
       * `to_jsonb(n)` is kept rather than a column list so a new column on
       * `notes` keeps flowing through without this function being edited, and
       * the join is left so that a note with no ratings reads exactly as it
       * did before.
       */
      select coalesce(jsonb_agg(
               case when w.note_id is null
                    then to_jsonb(n) - 'id' - 'legacy_id'
                    else (to_jsonb(n) - 'id' - 'legacy_id')
                         || jsonb_build_object('worksite_ratings',
                              to_jsonb(w) - 'note_id' - 'created_at')
               end order by n.ts), '[]'::jsonb)
        from public.notes n
        left join public.worksite_observations w on w.note_id = n.id
       where n.client_id = p_client
    ),

    'counselor_contacts', (
      select coalesce(jsonb_agg(
               -- A voicemail's outcome is the client's own words, read off
               -- the recording. They are in the `recordings` section of this
               -- same bundle, and the owner's ruling is that a records
               -- request carries them once rather than twice (0402, 0404).
               -- Nothing is withheld: the fact of the call is in `calls`, the
               -- audio is in `files`, and the words are in `recordings`.
               case when cl.method = any (array['Voicemail', 'Missed call'])
                    then to_jsonb(cl) - 'id' - 'legacy_id' - 'outcome'
                    else to_jsonb(cl) - 'id' - 'legacy_id' end
               order by cl.date), '[]'::jsonb)
        from public.contact_log cl where cl.client_id = p_client
    ),

    'tasks', (
      select coalesce(jsonb_agg(to_jsonb(t) - 'id' - 'legacy_id' order by t.created_at), '[]'::jsonb)
        from public.tasks t where t.client_id = p_client
    ),

    'authorizations', (
      select coalesce(jsonb_agg(to_jsonb(a) - 'legacy_id' order by a.start_date), '[]'::jsonb)
        from public.authorizations a where a.client_id = p_client
    ),

    'service_hours', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'worked_on', w.worked_on, 'hours', w.hours,
               'description', w.description, 'category', w.category,
               'voided', w.voided) order by w.worked_on), '[]'::jsonb)
        from public.work_sessions w where w.client_id = p_client
    ),

    'forms', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'template_id', f.template_id, 'month', f.month, 'status', f.status,
               'completed_at', f.completed_at, 'sent_at', f.sent_at, 'sent_to', f.sent_to,
               'data', f.data) order by f.created_at), '[]'::jsonb)
        from public.forms f where f.client_id = p_client
    ),

    'placements', (
      select coalesce(jsonb_agg(to_jsonb(pl) - 'id' - 'legacy_id' order by pl.start_date), '[]'::jsonb)
        from public.placements pl where pl.client_id = p_client
    ),

    'jobs_applied_for', (
      select coalesce(jsonb_agg(
               (to_jsonb(m) - 'id')
               || jsonb_build_object('statuses', (
                    select coalesce(jsonb_agg(jsonb_build_object(
                             'status', h.status,
                             'at', h.at,
                             'note', h.note,
                             'reported_by', h.reported_by_name,
                             'recorded_by_a_rule', h.automatic
                           ) order by h.at, h.created_at), '[]'::jsonb)
                      from public.job_status_history h where h.match_id = m.id
                  ))
               order by m.created_at), '[]'::jsonb)
        from public.lead_matches m where m.client_id = p_client
    ),

    -- What the client said about working at each place they applied to, in
    -- their own words, from their reply to the Friday text (0387-0389). Their
    -- own sentence about themselves, so a records request that left it out
    -- would be incomplete - and it sits beside the application it answers.
    'what_they_said_about_places', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'employer', e.name,
               'role', l.title,
               'applied_on', m.applied_on,
               'answer', f.answer,
               'said', f.said,
               'at', f.at)
               order by f.seq), '[]'::jsonb)
        from public.application_feedback f
        join public.lead_matches m on m.id = f.match_id
        join public.job_leads l on l.id = m.lead_id
        left join public.employers e on e.id = l.employer_id
       where f.client_id = p_client
    ),

    'appointments', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'kind', e.kind, 'title', e.title, 'starts_at', e.starts_at,
               'ends_at', e.ends_at, 'location', e.location, 'note', e.note)
               order by e.starts_at), '[]'::jsonb)
        from public.calendar_events e where e.client_id = p_client
    ),

    'texts', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'direction', m.direction, 'phone', m.phone, 'body', m.body,
               'kind', m.kind, 'status', m.status,
               'at', coalesce(m.sent_at, m.created_at)) order by m.created_at), '[]'::jsonb)
        from public.sms_messages m where m.client_id = p_client
    ),

    -- Every call either way, and the message they left (0394). A voicemail
    -- is the client's own voice asking the practice something, which is the
    -- clearest case there is for something belonging in their record - and
    -- the transcript is read here in SQL, which is one of the three places
    -- the 14 November rule names as allowed to read it.
    'calls', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'direction', vc.direction,
               'from', vc.from_phone,
               'to', vc.to_phone,
               'what_happened', vc.state,
               'at', vc.started_at,
               'seconds', vc.seconds,
               'message_seconds', vc.recording_secs)
               order by vc.started_at), '[]'::jsonb)
        from public.voice_calls vc
       where vc.client_id = p_client
    ),

    'texting_consent', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'state', ev.state, 'method', ev.method, 'note', ev.note, 'at', ev.at)
               order by ev.seq), '[]'::jsonb)
        from public.sms_consent_events ev where ev.client_id = p_client
    ),

    'email', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'subject', ml.subject, 'direction', ml.direction,
               'counterpart', ml.counterpart_email, 'sent_at', ml.sent_at)
               order by ml.sent_at), '[]'::jsonb)
        from public.mail_log ml where ml.client_id = p_client
    ),

    -- Conversations about the client (0104): texts, web chats and staff
    -- threads about them, every message, removed ones as the marker they left.
    'conversations', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'kind', cv.kind, 'title', cv.title, 'started', cv.created_at,
               'messages', (select coalesce(jsonb_agg(jsonb_build_object(
                                 'from', case msg.sender_kind when 'staff' then msg.sender_label else msg.sender_kind end,
                                 'at', msg.created_at,
                                 'text', case when msg.removed_at is null then msg.body else '(message removed)' end)
                               order by msg.seq), '[]'::jsonb)
                          from public.messages msg where msg.conversation_id = cv.id))
               order by cv.created_at), '[]'::jsonb)
        from public.conversations cv where cv.client_id = p_client
    ),

    'files', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'filename', at2.filename, 'category', at2.category,
               'note', at2.note, 'size_bytes', at2.size_bytes,
               'restricted', at2.restricted, 'added', at2.created_at)
               order by at2.created_at), '[]'::jsonb)
        from public.attachments at2 where at2.client_id = p_client
    ),

    'who_read_this_record', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'at', l.at, 'who', l.staff_name, 'role', l.staff_role,
               'what', l.subject, 'why', l.purpose) order by l.at), '[]'::jsonb)
        from public.access_log l where l.client_id = p_client
    ),

    -- Who can sign in to the portal for this person, including guardians.
    'portal_access', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'kind', pa.kind, 'name', pa.name, 'relationship', pa.relationship,
               'phone', pa.phone, 'email', pa.email,
               'given_by', pa.invited_by_name, 'given_at', pa.invited_at,
               'first_signed_in_at', pa.first_signed_in_at, 'last_signed_in_at', pa.last_signed_in_at,
               'turned_off_at', pa.disabled_at, 'turned_off_because', pa.disabled_reason)
               order by pa.invited_at), '[]'::jsonb)
        from public.portal_accounts pa where pa.client_id = p_client
    ),

    -- Every consent choice, in the order made, with what it was made against.
    'portal_consent', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'kind', pc.kind, 'given', pc.given, 'at', pc.at,
               'terms_version', pc.terms_version, 'by', pc.actor_name,
               'acting_as', pc.acting_as, 'ip', pc.ip, 'browser', pc.user_agent)
               order by pc.seq), '[]'::jsonb)
        from public.portal_consents pc where pc.client_id = p_client
    ),

    'portal_activity', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'at', pv.at, 'what', pv.action, 'detail', pv.detail,
               'by', pv.actor_name, 'acting_as', pv.acting_as)
               order by pv.seq), '[]'::jsonb)
        from public.portal_activity pv where pv.client_id = p_client
    )
  ) into v_out;

  return v_out;
end;
$function$;
