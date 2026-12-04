-- An application entered in error.
--
-- Tolerates the old code: the two columns are new and nullable, so nothing
-- that is live can send them, nothing can trip the trigger that refuses an
-- undo, and every filter added below is a filter on rows that do not exist
-- yet.
--
-- Rei asked for Delete on the job board (owner, 3 December 2026). What Delete
-- cannot be is a delete: a mistaken application has the client's own answer to
-- the Friday text hanging off it (application_feedback), its status history,
-- and its weekly update items - all three on delete cascade. Removing the line
-- would take the client's words with it. So the row stays and says it should
-- never have been there, and everything that counts applications stops
-- counting it.
--
-- Who and when are stamped by the database rather than sent by the screen. A
-- column that records who did something and takes the name from whoever is
-- asking records nothing.
--
-- The readers below are not a list somebody remembered. They are every view
-- and function in public whose definition names lead_matches, asked of the
-- catalogue: pg_get_viewdef and pg_get_functiondef over the whole schema. That
-- returned nineteen objects where the plan for this work had ten, and one of
-- the nine nobody had thought of (client_last_activity_for) is what the
-- clients list reads to say when anybody last did anything.
--
-- Three of the nineteen are deliberately left alone, and the reasons are the
-- feature rather than an oversight:
--
--   records_request_bundle_before_billing - the bundle is built with
--     to_jsonb(m), so the two new columns join it by themselves. A disclosure
--     to a third party now carries the application and the fact that it was
--     entered in error. Dropping the row would make the bundle disagree with
--     the record it is a copy of.
--
--   client_said_no_to - the client's "I would not work there" about an
--     employer. They said it. The line being typed by mistake does not unsay
--     it, and this is the function that stops staff putting them forward
--     there again.
--
--   can_record_application_status - a role rule, and the ruling was the
--     existing five-role rule with no new access rule (owner, 3 December
--     2026). A voided application is refused a new status by the screen that
--     records one, not by a policy.
--
-- The view and function bodies here are the live definitions with the clause
-- added, read back with pg_get_viewdef and pg_get_functiondef rather than
-- retyped. That is why they are machine-formatted and carry no prose: several
-- have been replaced since the migration that reads most like them, and the
-- oldest file is the one that reads most like the rule.

-- ── the two columns ─────────────────────────────────────────

alter table public.lead_matches
  add column if not exists in_error_at timestamptz,
  add column if not exists in_error_by uuid references public.staff(id);

comment on column public.lead_matches.in_error_at is
  'When this application was marked as never having happened. The row stays; every count and board skips it.';

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.lead_matches'::regclass
       and conname = 'lead_matches_in_error_is_whole'
  ) then
    alter table public.lead_matches
      add constraint lead_matches_in_error_is_whole
      check ((in_error_at is null) = (in_error_by is null));
  end if;
end $$;

-- ── who and when are the database's answer ──────────────────

create or replace function public.in_error_is_stamped_not_typed()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $fn$
begin
  if tg_op = 'INSERT' then
    -- Nothing arrives already a mistake. An insert that says otherwise is
    -- something going straight at the table rather than through the screen.
    if new.in_error_at is null and new.in_error_by is null then
      return new;
    end if;
    raise exception 'A new application cannot arrive marked as entered in error.'
      using errcode = 'check_violation';
  end if;

  if old.in_error_at is null and new.in_error_at is null then
    return new;
  end if;

  -- Already marked, and it stays marked. There is no undo on the screen, and a
  -- mark that can be sent away again makes the Removed list a list of what
  -- somebody last decided rather than of what happened.
  if old.in_error_at is not null then
    if new.in_error_at is distinct from old.in_error_at
       or new.in_error_by is distinct from old.in_error_by then
      raise exception 'That application is already marked as entered in error.'
        using errcode = 'check_violation';
    end if;
    return new;
  end if;

  if public.current_staff_id() is null then
    raise exception 'Only somebody signed in can mark an application as entered in error.'
      using errcode = 'insufficient_privilege';
  end if;

  new.in_error_at := now();
  new.in_error_by := public.current_staff_id();
  return new;
end $fn$;

drop trigger if exists lead_matches_in_error on public.lead_matches;
create trigger lead_matches_in_error
  before insert or update of in_error_at, in_error_by on public.lead_matches
  for each row execute function public.in_error_is_stamped_not_typed();

-- ── the reminders a mistaken interview booked ───────────────
--
-- The trigger has to hear about the column, or the interview stays on the
-- calendar and the practice texts the client a reminder for a job nobody
-- applied for.

CREATE OR REPLACE FUNCTION public.sync_match_reminders()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_client_name text;
  v_employer    text;
  v_title       text;
  v_owner       uuid;
  v_match       uuid := coalesce(new.id, old.id);
  v_client      uuid := coalesce(new.client_id, old.client_id);
begin
  -- Who the reminder belongs to. The client's assigned staff member, or
  -- whoever recorded the match - and failing both, whoever the practice says
  -- owns placements (org_settings.placement_staff_id, 0182).
  --
  -- That last fallback is not tidiness. calendar_events.staff_id is not null,
  -- so a reminder with nobody to own it did not fall back to anybody - it
  -- raised and took the whole update with it. Unreachable while the only way
  -- to set a follow-up date was a screen, which always records who was
  -- looking; reachable the moment a hire sets one by itself (Rule 8, 0184),
  -- which is where verify_leads found it.
  select c.name,
         coalesce(c.assigned_staff_id,
                  new.created_by, old.created_by,
                  (select placement_staff_id from public.org_settings limit 1))
    into v_client_name, v_owner
    from public.clients c where c.id = v_client;

  -- Nobody has to own a reminder that is being taken away. Removing a client
  -- cascades to its job matches, and this trigger then fires for each one with
  -- the client row already deleted: the select above finds nothing, every
  -- fallback is null, and this guard refused the delete with a sentence about
  -- reminders. Somebody removing a client who had ever been put forward for a
  -- job was told "There is nobody to own the reminders for this job match" and
  -- could not remove them.
  --
  -- The delete branch below needs no owner - it only takes reminders away, and
  -- it still runs, so a reminder already pushed to Outlook is still marked for
  -- removal there. The same correction as `application_is_gone` (0270) and
  -- `authorization_is_gone`: a trigger that keeps a record in step has to let
  -- go when the thing it is keeping in step is being deleted.
  if v_owner is null and tg_op <> 'DELETE' and new.in_error_at is null then
    -- Still nobody. Say so rather than failing on a not-null column three
    -- statements later, where the message would be about calendar_events.
    raise exception 'There is nobody to own the reminders for this job match.'
      using hint = 'Assign the client to somebody, or set who owns placements in the practice settings.',
            errcode = 'check_violation';
  end if;

  select l.title, e.name into v_title, v_employer
    from public.job_leads l
    join public.employers e on e.id = l.employer_id
   where l.id = coalesce(new.lead_id, old.lead_id);

  -- ── the job is gone, or never happened ────────────────────────────────────────
  if tg_op = 'DELETE' or new.in_error_at is not null then
    -- Open reminders for a job that no longer exists are noise. A finished one
    -- stays: somebody did that preparation, and that is history rather than a
    -- pending obligation.
    delete from public.tasks
     where source_match_id = v_match and status = 'Open';
    delete from public.calendar_events
     where source_match_id = v_match and outlook_event_id is null;
    update public.calendar_events
       set push_state = 'To remove'
     where source_match_id = v_match and outlook_event_id is not null;
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  -- ── the interview ──────────────────────────────────────────
  -- An interview that is not going to happen (0117) asks for nothing.
  if new.interview_on is not null
     and coalesce(new.interview_result, '') not in ('Cancelled', 'Backed out', 'Unscheduled') then
    insert into public.tasks (client_id, assigned_staff_id, title, due, status,
                              system_generated, source_match_id, source_kind, created_by)
    values (v_client, v_owner,
            'Interview prep — ' || v_client_name || ' at ' || v_employer,
            new.interview_on - 1, 'Open', true, v_match, 'Interview prep', v_owner)
    on conflict (source_match_id, source_kind)
      where source_match_id is not null and status = 'Open'
    do update set due = excluded.due, title = excluded.title,
                  assigned_staff_id = excluded.assigned_staff_id
      -- A reminder somebody has already dealt with is not reopened by an edit.
      where public.tasks.status = 'Open';

    insert into public.tasks (client_id, assigned_staff_id, title, due, status,
                              system_generated, source_match_id, source_kind, created_by)
    values (v_client, v_owner,
            'Interview today — ' || v_client_name || ' at ' || v_employer,
            new.interview_on, 'Open', true, v_match, 'Interview day', v_owner)
    on conflict (source_match_id, source_kind)
      where source_match_id is not null and status = 'Open'
    do update set due = excluded.due, title = excluded.title,
                  assigned_staff_id = excluded.assigned_staff_id
      where public.tasks.status = 'Open';

    -- At the interview's own time when it has one (0117), otherwise nine in
    -- the morning, Mountain time, for an hour - said out loud rather than left
    -- to whatever the server's timezone happens to be.
    insert into public.calendar_events (client_id, staff_id, kind, title, starts_at, ends_at,
                                        location, origin, push_state, source_match_id, source_kind,
                                        note, created_by)
    values (v_client, v_owner, 'Interview',
            'Interview — ' || v_client_name || ' at ' || v_employer,
            (new.interview_on + coalesce(new.interview_time, time '09:00')) at time zone 'America/Denver',
            (new.interview_on + coalesce(new.interview_time, time '09:00') + interval '1 hour') at time zone 'America/Denver',
            coalesce(new.interview_location, ''),
            'CRM', 'Pending', v_match, 'Interview',
            concat_ws(' · ', nullif(v_title, ''), nullif(new.interview_kind, '')), v_owner)
    on conflict (source_match_id, source_kind) where source_match_id is not null
    do update set starts_at = excluded.starts_at, ends_at = excluded.ends_at,
                  location = excluded.location, note = excluded.note,
                  title = excluded.title, staff_id = excluded.staff_id,
                  push_state = case when public.calendar_events.outlook_event_id is null
                                    then 'Pending' else 'Pending' end;
  else
    delete from public.tasks
     where source_match_id = v_match and source_kind in ('Interview prep', 'Interview day')
       and status = 'Open';
    delete from public.calendar_events
     where source_match_id = v_match and source_kind = 'Interview'
       and outlook_event_id is null;
    update public.calendar_events
       set push_state = 'To remove'
     where source_match_id = v_match and source_kind = 'Interview'
       and outlook_event_id is not null;
  end if;

  -- ── the follow-up ──────────────────────────────────────────
  if new.follow_up_on is not null then
    insert into public.tasks (client_id, assigned_staff_id, title, due, status,
                              system_generated, source_match_id, source_kind, created_by)
    values (v_client, v_owner,
            'Follow up — ' || v_client_name || ' at ' || v_employer,
            new.follow_up_on, 'Open', true, v_match, 'Follow-up', v_owner)
    on conflict (source_match_id, source_kind)
      where source_match_id is not null and status = 'Open'
    do update set due = excluded.due, title = excluded.title,
                  assigned_staff_id = excluded.assigned_staff_id
      where public.tasks.status = 'Open';

    insert into public.calendar_events (client_id, staff_id, kind, title, starts_at, ends_at,
                                        origin, push_state, source_match_id, source_kind,
                                        note, created_by)
    values (v_client, v_owner, 'Follow-up',
            'Follow up — ' || v_client_name || ' at ' || v_employer,
            (new.follow_up_on + time '09:00') at time zone 'America/Denver',
            (new.follow_up_on + time '09:30') at time zone 'America/Denver',
            'CRM', 'Pending', v_match, 'Follow-up',
            coalesce(v_title, ''), v_owner)
    on conflict (source_match_id, source_kind) where source_match_id is not null
    do update set starts_at = excluded.starts_at, ends_at = excluded.ends_at,
                  title = excluded.title, staff_id = excluded.staff_id,
                  push_state = 'Pending';
  else
    delete from public.tasks
     where source_match_id = v_match and source_kind = 'Follow-up' and status = 'Open';
    delete from public.calendar_events
     where source_match_id = v_match and source_kind = 'Follow-up'
       and outlook_event_id is null;
    update public.calendar_events
       set push_state = 'To remove'
     where source_match_id = v_match and source_kind = 'Follow-up'
       and outlook_event_id is not null;
  end if;

  return new;
end;
$function$;

drop trigger if exists lead_matches_reminders on public.lead_matches;
create trigger lead_matches_reminders
  after insert or update of interview_on, interview_time, interview_location,
                            interview_kind, interview_result, follow_up_on,
                            in_error_at
  on public.lead_matches
  for each row execute function public.sync_match_reminders();

-- ── the readers ─────────────────────────────────────────────
--
-- Each view is followed by `alter view ... set (security_invoker = true)`,
-- because `create or replace view` keeps the grants and clears the options.
-- That is not a precaution; it is what 0419 did by accident and 0420 undid.

create or replace view public.client_job_history as
 SELECT m.id AS match_id,
    m.client_id,
    m.status,
    job_status_rank(m.status) AS status_rank,
    m.applied_on,
    m.interview_on,
    m.follow_up_on,
    m.decided_on,
    m.outcome,
    m.notes,
    m.placement_id,
    m.created_at,
    m.updated_at,
    l.id AS lead_id,
    l.title,
    l.wage_range,
    l.location,
    l.status AS lead_status,
    e.id AS employer_id,
    e.name AS employer_name,
    e.contact_name,
    e.contact_phone,
    e.contact_email,
    m.interview_time,
    m.interview_kind,
    m.interview_location,
    m.interview_confirmed,
    m.interview_result,
    l.requisition,
    l.posting_url,
    l.apply_url,
    l.hours_week,
    e.industry,
    m.in_error_at,
    m.in_error_by
   FROM lead_matches m
     JOIN job_leads l ON l.id = m.lead_id
     JOIN employers e ON e.id = l.employer_id;
alter view public.client_job_history set (security_invoker = true);

create or replace view public.client_application_status as
 SELECT h.id,
    h.match_id,
    m.client_id,
    h.status,
    h.at,
    h.note,
    h.automatic,
    h.reported_by,
    h.reported_by_name,
    h.created_at,
    h.id = first_value(h.id) OVER (PARTITION BY h.match_id ORDER BY h.at DESC, h.created_at DESC) AS latest,
    l.title,
    e.name AS employer_name,
    h.from_status
   FROM job_status_history h
     JOIN lead_matches m ON m.id = h.match_id
     JOIN job_leads l ON l.id = m.lead_id
     JOIN employers e ON e.id = l.employer_id
  WHERE m.in_error_at IS NULL;
alter view public.client_application_status set (security_invoker = true);

create or replace view public.client_activity as
 SELECT feed.client_id,
    feed.at,
    feed.kind,
    feed.title,
    feed.detail,
    feed.who,
    feed.tab,
    feed.ref_id
   FROM ( SELECT n.client_id,
            COALESCE(n.at::timestamp with time zone, n.created_at) AS at,
                CASE
                    WHEN n.method = 'Phone'::text THEN 'Call'::text
                    ELSE 'Note'::text
                END AS kind,
            n.type AS title,
            n.text AS detail,
            n.staff_name AS who,
            'notes'::text AS tab,
            n.id AS ref_id
           FROM notes n
          WHERE n.category IS DISTINCT FROM 'Personal'::text
        UNION ALL
         SELECT h.client_id,
            COALESCE(h.at::timestamp with time zone, h.created_at) AS "coalesce",
            'Stage'::text AS text,
            'Moved to '::text || h.stage,
            ''::text AS text,
            s.name,
            'overview'::text AS text,
            h.id
           FROM client_stage_history h
             LEFT JOIN staff s ON s.id = h.staff_id
        UNION ALL
         SELECT m.client_id,
            m.applied_on::timestamp with time zone AS applied_on,
            'Job'::text AS text,
            'Applied — '::text || COALESCE(e.name, l.title, 'a job'::text),
            COALESCE(l.title, ''::text) AS "coalesce",
            s.name,
            'overview'::text AS text,
            m.id
           FROM lead_matches m
             JOIN job_leads l ON l.id = m.lead_id
             LEFT JOIN employers e ON e.id = l.employer_id
             LEFT JOIN staff s ON s.id = m.created_by
          WHERE m.applied_on IS NOT NULL AND m.in_error_at IS NULL
        UNION ALL
         SELECT m.client_id,
            m.interview_on::timestamp with time zone AS interview_on,
            'Interview'::text AS text,
            'Interview — '::text || COALESCE(e.name, l.title, 'a job'::text),
            COALESCE(l.title, ''::text) AS "coalesce",
            s.name,
            'overview'::text AS text,
            m.id
           FROM lead_matches m
             JOIN job_leads l ON l.id = m.lead_id
             LEFT JOIN employers e ON e.id = l.employer_id
             LEFT JOIN staff s ON s.id = m.created_by
          WHERE m.interview_on IS NOT NULL AND m.in_error_at IS NULL
        UNION ALL
         SELECT m.client_id,
            m.follow_up_on::timestamp with time zone AS follow_up_on,
            'Follow-up'::text AS text,
            'Follow up — '::text || COALESCE(e.name, l.title, 'a job'::text),
            COALESCE(l.title, ''::text) AS "coalesce",
            s.name,
            'overview'::text AS text,
            m.id
           FROM lead_matches m
             JOIN job_leads l ON l.id = m.lead_id
             LEFT JOIN employers e ON e.id = l.employer_id
             LEFT JOIN staff s ON s.id = m.created_by
          WHERE m.follow_up_on IS NOT NULL AND m.in_error_at IS NULL
        UNION ALL
         SELECT m.client_id,
            m.decided_on::timestamp with time zone AS decided_on,
            'Job'::text AS text,
            (m.status || ' — '::text) || COALESCE(e.name, l.title, 'a job'::text),
            COALESCE(NULLIF(m.outcome, ''::text), m.notes, ''::text) AS "coalesce",
            s.name,
            'overview'::text AS text,
            m.id
           FROM lead_matches m
             JOIN job_leads l ON l.id = m.lead_id
             LEFT JOIN employers e ON e.id = l.employer_id
             LEFT JOIN staff s ON s.id = m.created_by
          WHERE m.decided_on IS NOT NULL AND m.in_error_at IS NULL
        UNION ALL
         SELECT t.client_id,
            t.done_at,
            'Task'::text AS text,
            'Done — '::text || t.title,
            ''::text AS text,
            s.name,
            'tasks'::text AS text,
            t.id
           FROM tasks t
             LEFT JOIN staff s ON s.id = t.assigned_staff_id
          WHERE t.status = 'Done'::text AND t.done_at IS NOT NULL
        UNION ALL
         SELECT f.client_id,
            f.completed_at,
            'Form'::text AS text,
            'Completed — '::text || COALESCE(ft.name, 'form'::text),
            ''::text AS text,
            f.completed_by_name,
            'forms'::text AS text,
            f.id
           FROM forms f
             LEFT JOIN form_templates ft ON ft.id = f.template_id
          WHERE f.completed_at IS NOT NULL
        UNION ALL
         SELECT f.client_id,
            f.sent_at,
            'Form'::text AS text,
            'Sent — '::text || COALESCE(ft.name, 'form'::text),
            COALESCE(f.sent_to, ''::text) AS "coalesce",
            f.completed_by_name,
            'forms'::text AS text,
            f.id
           FROM forms f
             LEFT JOIN form_templates ft ON ft.id = f.template_id
          WHERE f.sent_at IS NOT NULL
        UNION ALL
         SELECT cl.client_id,
            cl.date::timestamp with time zone AS date,
            'Counselor'::text AS text,
            cl.method || COALESCE(' — '::text || NULLIF(cl.topic, ''::text), ''::text),
            COALESCE(cl.outcome, ''::text) AS "coalesce",
            s.name,
            'counselors'::text AS text,
            cl.id
           FROM contact_log cl
             LEFT JOIN staff s ON s.id = cl.staff_id
          WHERE cl.client_id IS NOT NULL
        UNION ALL
         SELECT p.client_id,
            p.start_date::timestamp with time zone AS start_date,
            'Placement'::text AS text,
            'Started — '::text || COALESCE(NULLIF(p.employer, ''::text), 'a placement'::text),
            COALESCE(p.title, ''::text) AS "coalesce",
            NULL::text AS text,
            'placements'::text AS text,
            p.id
           FROM placements p
          WHERE p.start_date IS NOT NULL
        UNION ALL
         SELECT p.client_id,
            c.at::timestamp with time zone AS at,
            'Retention'::text AS text,
            (c.label || ' check — '::text) || COALESCE(NULLIF(p.employer, ''::text), 'placement'::text),
            ''::text AS text,
            NULL::text AS text,
            'placements'::text AS text,
            p.id
           FROM placements p
             CROSS JOIN LATERAL ( VALUES (p.check30,'30 day'::text), (p.check60,'60 day'::text), (p.check90,'90 day'::text)) c(at, label)
          WHERE c.at IS NOT NULL
        UNION ALL
         SELECT a.client_id,
            se.date::timestamp with time zone AS date,
            'Hours'::text AS text,
            (fmt_hours(se.hours) || ' logged'::text) ||
                CASE
                    WHEN se.non_billable THEN ' (non-billable)'::text
                    ELSE ''::text
                END,
            COALESCE(se.notes, ''::text) AS "coalesce",
            s.name,
            'authorizations'::text AS text,
            se.id
           FROM service_entries se
             JOIN authorizations a ON a.id = se.auth_id
             LEFT JOIN staff s ON s.id = se.staff_id
        UNION ALL
         SELECT ce.client_id,
            ce.starts_at,
            'Appointment'::text AS text,
            (ce.kind || ' — '::text) || ce.title,
            COALESCE(ce.location, ''::text) AS "coalesce",
            s.name,
            'calendar'::text AS text,
            ce.id
           FROM calendar_events ce
             LEFT JOIN staff s ON s.id = ce.staff_id
          WHERE ce.client_id IS NOT NULL
        UNION ALL
         SELECT ml.client_id,
            ml.sent_at,
            'Mail'::text AS text,
                CASE ml.direction
                    WHEN 'Incoming'::text THEN 'From '::text
                    ELSE 'To '::text
                END || ml.counterpart_email,
            ml.subject,
            NULL::text AS text,
            'calendar'::text AS text,
            ml.id
           FROM mail_log ml
          WHERE ml.client_id IS NOT NULL
        UNION ALL
         SELECT sm.client_id,
            COALESCE(sm.sent_at, sm.created_at) AS "coalesce",
            'Text'::text AS text,
                CASE sm.direction
                    WHEN 'Incoming'::text THEN 'From the client'::text
                    ELSE 'To the client'::text
                END ||
                CASE
                    WHEN sm.status = 'Failed'::text THEN ' — not delivered'::text
                    WHEN sm.kind = 'Reminder'::text THEN ' — appointment reminder'::text
                    ELSE ''::text
                END,
            sm.body,
            s.name,
            'calendar'::text AS text,
            sm.id
           FROM sms_messages sm
             LEFT JOIN staff s ON s.id = sm.created_by
          WHERE sm.client_id IS NOT NULL
        UNION ALL
         SELECT a.client_id,
            COALESCE(pay.warrant_date::timestamp with time zone, pay.created_at) AS "coalesce",
            'Payment'::text AS text,
            (('Paid $'::text || to_char(pay.amount, 'FM999,999,990.00'::text)) || ' — '::text) || COALESCE(NULLIF(a.number, ''::text), a.service_type),
                CASE pay.source
                    WHEN 'Warrant'::text THEN 'Read from the warrant'::text
                    WHEN 'Workbook'::text THEN 'Workbook import'::text
                    ELSE 'By hand'::text
                END AS "case",
            NULLIF(pay.recorded_by_name, ''::text) AS "nullif",
            'payments'::text AS text,
            pay.id
           FROM payments pay
             JOIN authorizations a ON a.id = pay.auth_id
        UNION ALL
         SELECT c.client_id,
            COALESCE(c.last_message_at, c.created_at) AS "coalesce",
            'Chat'::text AS text,
                CASE
                    WHEN c.title <> ''::text THEN 'Staff thread — '::text || c.title
                    ELSE 'Staff thread about this client'::text
                END AS "case",
            COALESCE(( SELECT string_agg(s.name, ', '::text ORDER BY s.name) AS string_agg
                   FROM conversation_participants p
                     JOIN staff s ON s.id = p.staff_id
                  WHERE p.conversation_id = c.id AND p.left_at IS NULL), ''::text) AS "coalesce",
            ( SELECT s.name
                   FROM staff s
                  WHERE s.id = c.created_by) AS name,
            'chat'::text AS text,
            c.id
           FROM conversations c
          WHERE c.kind = 'internal'::text AND c.client_id IS NOT NULL
        UNION ALL
         SELECT c.client_id,
            COALESCE(c.last_message_at, c.created_at) AS "coalesce",
            'Website'::text AS text,
            'Chat on the website'::text AS text,
            COALESCE(( SELECT m.body
                   FROM messages m
                  WHERE m.conversation_id = c.id AND m.sender_kind = 'visitor'::text
                  ORDER BY m.seq
                 LIMIT 1), ''::text) AS "coalesce",
            ( SELECT s.name
                   FROM staff s
                  WHERE s.id = c.assigned_staff_id) AS name,
            'web'::text AS text,
            c.id
           FROM conversations c
          WHERE c.kind = 'web'::text AND c.client_id IS NOT NULL AND NOT c.spam
        UNION ALL
         SELECT r.client_id,
            COALESCE(r.confirmed_at, r.created_at) AS "coalesce",
            'Recording'::text AS text,
            COALESCE(NULLIF(att.filename, ''::text), 'Recording'::text) ||
                CASE
                    WHEN r.minutes IS NULL THEN ''::text
                    WHEN r.minutes < 1::numeric THEN ' — under a minute'::text
                    ELSE (' — '::text || to_char(round(r.minutes), 'FM999990'::text)) || ' min'::text
                END,
            ''::text AS text,
            s.name,
            'documents'::text AS text,
            r.id
           FROM recordings r
             LEFT JOIN attachments att ON att.id = r.attachment_id
             LEFT JOIN staff s ON s.id = r.staff_id
          WHERE r.client_id IS NOT NULL
        UNION ALL
         SELECT cr.client_id,
            cr.sent_at,
            'Report'::text AS text,
            'Report sent — '::text || to_char(cr.period::timestamp with time zone, 'FMMon YYYY'::text),
            COALESCE(cr.sent_to, ''::text) AS "coalesce",
            s.name,
            'documents'::text AS text,
            cr.id
           FROM client_reports cr
             LEFT JOIN staff s ON s.id = cr.sent_by
          WHERE cr.sent_at IS NOT NULL
        UNION ALL
         SELECT i.client_id,
            i.submitted_on::timestamp with time zone AS submitted_on,
            'Invoice'::text AS text,
            (('Invoice '::text || i.number::text) || ' — $'::text) || to_char(i.amount, 'FM999,999,990.00'::text),
            COALESCE(NULLIF(a.number, ''::text), a.service_type, ''::text) AS "coalesce",
            s.name,
            'billing'::text AS text,
            i.id
           FROM invoices i
             LEFT JOIN authorizations a ON a.id = i.auth_id
             LEFT JOIN staff s ON s.id = i.submitted_by
          WHERE i.submitted_on IS NOT NULL AND i.client_id IS NOT NULL) feed
UNION ALL
 SELECT f.client_id,
    f.at,
    'Rating'::text AS kind,
        CASE
            WHEN f.answer = 'Yes'::text THEN 'Would work there - '::text
            ELSE 'Would not work there - '::text
        END || COALESCE(e.name, l.title, 'a job'::text) AS title,
    f.said AS detail,
    split_part(btrim(c.name), ' '::text, 1) AS who,
    'jobs'::text AS tab,
    f.match_id AS ref_id
   FROM application_feedback f
     JOIN lead_matches m ON m.id = f.match_id
     JOIN job_leads l ON l.id = m.lead_id
     LEFT JOIN employers e ON e.id = l.employer_id
     JOIN clients c ON c.id = f.client_id
  WHERE m.in_error_at IS NULL;
alter view public.client_activity set (security_invoker = true);

create or replace view public.client_last_activity as
 SELECT c.id AS client_id,
    max(a.at) AS last_activity_at
   FROM clients c
     LEFT JOIN ( SELECT n.client_id,
            COALESCE(n.at::timestamp with time zone, n.created_at) AS at
           FROM notes n
          WHERE n.category IS DISTINCT FROM 'Personal'::text
        UNION ALL
         SELECT h.client_id,
            COALESCE(h.at::timestamp with time zone, h.created_at) AS "coalesce"
           FROM client_stage_history h
        UNION ALL
         SELECT m.client_id,
            GREATEST(m.applied_on, m.interview_on, m.follow_up_on, m.decided_on)::timestamp with time zone AS "greatest"
           FROM lead_matches m
             JOIN job_leads l ON l.id = m.lead_id
          WHERE m.in_error_at IS NULL
        UNION ALL
         SELECT t.client_id,
            t.done_at
           FROM tasks t
          WHERE t.status = 'Done'::text AND t.done_at IS NOT NULL
        UNION ALL
         SELECT f.client_id,
            GREATEST(f.completed_at, f.sent_at) AS "greatest"
           FROM forms f
        UNION ALL
         SELECT cl.client_id,
            cl.date::timestamp with time zone AS date
           FROM contact_log cl
          WHERE cl.client_id IS NOT NULL
        UNION ALL
         SELECT p.client_id,
            GREATEST(p.start_date, p.check30, p.check60, p.check90)::timestamp with time zone AS "greatest"
           FROM placements p
        UNION ALL
         SELECT au.client_id,
            se.date::timestamp with time zone AS date
           FROM service_entries se
             JOIN authorizations au ON au.id = se.auth_id
        UNION ALL
         SELECT ce.client_id,
            ce.starts_at
           FROM calendar_events ce
          WHERE ce.client_id IS NOT NULL
        UNION ALL
         SELECT ml.client_id,
            ml.sent_at
           FROM mail_log ml
          WHERE ml.client_id IS NOT NULL
        UNION ALL
         SELECT sm.client_id,
            COALESCE(sm.sent_at, sm.created_at) AS "coalesce"
           FROM sms_messages sm
          WHERE sm.client_id IS NOT NULL
        UNION ALL
         SELECT au.client_id,
            COALESCE(pay.warrant_date::timestamp with time zone, pay.created_at) AS "coalesce"
           FROM payments pay
             JOIN authorizations au ON au.id = pay.auth_id
        UNION ALL
         SELECT r.client_id,
            COALESCE(r.confirmed_at, r.created_at) AS "coalesce"
           FROM recordings r
          WHERE r.client_id IS NOT NULL
        UNION ALL
         SELECT cr.client_id,
            cr.sent_at
           FROM client_reports cr
          WHERE cr.sent_at IS NOT NULL
        UNION ALL
         SELECT i.client_id,
            i.submitted_on::timestamp with time zone AS submitted_on
           FROM invoices i
          WHERE i.submitted_on IS NOT NULL AND i.client_id IS NOT NULL) a ON a.client_id = c.id
  GROUP BY c.id;
alter view public.client_last_activity set (security_invoker = true);

create or replace view public.client_next_up as
 SELECT DISTINCT ON (client_id) client_id,
    at,
    kind,
    title
   FROM ( SELECT e.client_id,
            e.starts_at AS at,
            e.kind,
            e.title
           FROM calendar_events e
          WHERE e.client_id IS NOT NULL AND e.starts_at >= now() AND COALESCE(e.push_state, ''::text) <> 'To remove'::text
        UNION ALL
         SELECT t.client_id,
            t.due::timestamp with time zone AS due,
            'Task'::text AS text,
            t.title
           FROM tasks t
          WHERE t.client_id IS NOT NULL AND t.status = 'Open'::text AND t.due >= practice_today()
        UNION ALL
         SELECT m.client_id,
            m.interview_on::timestamp with time zone AS interview_on,
            'Interview'::text AS text,
            'Interview — '::text || COALESCE(e.name, l.title, 'a job'::text)
           FROM lead_matches m
             JOIN job_leads l ON l.id = m.lead_id
             LEFT JOIN employers e ON e.id = l.employer_id
          WHERE m.interview_on >= practice_today() AND m.in_error_at IS NULL
        UNION ALL
         SELECT m.client_id,
            m.follow_up_on::timestamp with time zone AS follow_up_on,
            'Follow-up'::text AS text,
            'Follow up — '::text || COALESCE(e.name, l.title, 'a job'::text)
           FROM lead_matches m
             JOIN job_leads l ON l.id = m.lead_id
             LEFT JOIN employers e ON e.id = l.employer_id
          WHERE m.follow_up_on >= practice_today() AND m.in_error_at IS NULL) x
  ORDER BY client_id, at;
alter view public.client_next_up set (security_invoker = true);

CREATE OR REPLACE FUNCTION public.client_last_activity_for(p_clients uuid[])
 RETURNS TABLE(client_id uuid, last_activity_at timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select c.id, max(a.at)
    from public.clients c
    left join lateral (
      select coalesce(n.at::timestamptz, n.created_at) as at
        from public.notes n
       where n.client_id = c.id and n.category is distinct from 'Personal'
      union all
      select coalesce(h.at::timestamptz, h.created_at)
        from public.client_stage_history h where h.client_id = c.id
      union all
      select greatest(m.applied_on, m.interview_on, m.follow_up_on, m.decided_on)::timestamptz
        from public.lead_matches m
        join public.job_leads l on l.id = m.lead_id
       where m.client_id = c.id
         and m.in_error_at is null
      union all
      select t.done_at
        from public.tasks t
       where t.client_id = c.id and t.status = 'Done' and t.done_at is not null
      union all
      select greatest(f.completed_at, f.sent_at)
        from public.forms f where f.client_id = c.id
      union all
      select cl.date::timestamptz
        from public.contact_log cl where cl.client_id = c.id
      union all
      select greatest(p.start_date, p.check30, p.check60, p.check90)::timestamptz
        from public.placements p where p.client_id = c.id
      union all
      select se.date::timestamptz
        from public.service_entries se
        join public.authorizations au on au.id = se.auth_id
       where au.client_id = c.id
      union all
      select ce.starts_at
        from public.calendar_events ce where ce.client_id = c.id
      union all
      select ml.sent_at
        from public.mail_log ml where ml.client_id = c.id
      union all
      select coalesce(sm.sent_at, sm.created_at)
        from public.sms_messages sm where sm.client_id = c.id
      union all
      select coalesce(pay.warrant_date::timestamptz, pay.created_at)
        from public.payments pay
        join public.authorizations au2 on au2.id = pay.auth_id
       where au2.client_id = c.id
      union all
      select coalesce(r.confirmed_at, r.created_at)
        from public.recordings r where r.client_id = c.id
      union all
      select cr.sent_at
        from public.client_reports cr
       where cr.client_id = c.id and cr.sent_at is not null
      union all
      select i.submitted_on::timestamptz
        from public.invoices i
       where i.client_id = c.id and i.submitted_on is not null
    ) a on true
   where c.id = any(p_clients)
   group by c.id;
$function$;

CREATE OR REPLACE FUNCTION public.weekly_update_facts(p_client uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- Who is asking. A definer function a signed-in person can call has to
  -- check: this one would otherwise answer "how many jobs has this client
  -- applied for" to anybody with a session, a client in the portal included.
  -- verify_portal_rls asks the question that found it.
  select case when public.reader_may_answer() then jsonb_build_object(
    'from', p_from,
    'to', p_to,
    -- Jobs applied for. A count, not a list: which employer rejected
    -- somebody is between them and the employer, and a text listing five
    -- employers is a text that reads as a report.
    'applied', (select count(*) from public.lead_matches m
                 where m.client_id = p_client and m.in_error_at is null
                   and m.applied_on between p_from and p_to),
    'interviews', (select count(*) from public.lead_matches m
                    where m.client_id = p_client and m.in_error_at is null
                      and m.interview_on between p_from and p_to),
    -- The next interview that has not happened yet, which is the one thing a
    -- person most wants reminding of.
    'interview_next', (select min(m.interview_on) from public.lead_matches m
                        where m.client_id = p_client
                          and m.in_error_at is null
                          and m.interview_on > p_to
                          and m.interview_on <= p_to + 14),
    -- A job that started this week. The employer is named here and nowhere
    -- else in the draft: the client works there, so it is not news to them,
    -- and it is the one fact worth a sentence of its own.
    'started', (select jsonb_build_object('employer', pl.employer, 'on', pl.start_date)
                  from public.placements pl
                 where pl.client_id = p_client and pl.start_date between p_from and p_to
                 order by pl.start_date limit 1),
    -- The next appointment with the practice. The kind and the time, never
    -- the title: a title is staff-written and could say anything.
    'next_appointment', (select min(e.starts_at) from public.calendar_events e
                          where e.client_id = p_client and e.starts_at > now()
                            and e.starts_at < now() + interval '14 days')
  ) end;
$function$;

CREATE OR REPLACE FUNCTION public.weekly_update_list(p_client uuid, p_from date, p_to date)
 RETURNS TABLE(item_no integer, match_id uuid, label text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with applied as (
    select m.id,
           e.name as employer,
           l.title,
           count(*) over (partition by e.id) as same_employer,
           row_number() over (order by m.applied_on, e.name, m.id) as pos
      from public.lead_matches m
      join public.job_leads l on l.id = m.lead_id
      join public.employers e on e.id = l.employer_id
     where m.client_id = p_client
       and m.in_error_at is null
       and m.applied_on between p_from and p_to
  )
  select a.pos::integer,
         a.id,
         public.sms_plain(
           case when a.same_employer > 1 and coalesce(btrim(a.title), '') <> ''
                then public.cut_to(a.employer, 20) || ' - ' || public.cut_to(a.title, 14)
                else public.cut_to(a.employer, 30) end)
    from applied a
   where public.reader_may_answer()
     and a.pos <= 20
   order by a.pos
$function$;

CREATE OR REPLACE FUNCTION public.clients_board_rows(p_today date DEFAULT NULL::date)
 RETURNS TABLE(client_id uuid, name text, stage text, counselor text, office text, assigned_staff_id uuid, assigned_to text, job_status text, job_status_on date, last_contact_at timestamp with time zone, last_contact_kind text, days_in_stage integer, report_status text, report_due_on date, goal text, services text[], funding_source text, availability text, applied_7d integer, next_interview date, last_note text, last_note_on date, flagged_for_review text, stage_request_id uuid, stage_request_to text, stage_request_by text, stage_request_at timestamp with time zone, stage_request_reason text, next_step text, next_step_severity integer, next_step_href text, next_kinds text[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with me as (select coalesce(p_today, public.practice_today()) as today),
  board as (
    select c.id, c.name, c.stage, c.target_jobs, c.counselor_id, c.assigned_staff_id,
           c.referring_office, c.funding_source, c.schedule, c.import_review
      from public.clients c
     where public.is_active_staff()
       and c.status = 'Active' and c.merged_into is null
  ),
  since as (
    select distinct on (h.client_id) h.client_id, coalesce(h.at_time::date, h.at) as since
      from public.client_stage_history h
      join board b on b.id = h.client_id and b.stage = h.stage
     order by h.client_id, h.at_time desc nulls last, h.at desc
  ),
  live as (
    select a.id, a.client_id, a.service_type, a.end_date
      from public.authorizations a
      join board b on b.id = a.client_id
     where a.status not in ('Paid', 'Closed')
  ),
  tags as (
    select l.client_id, array_agg(distinct l.service_type) as services
      from live l group by l.client_id
  ),
  note as (
    select distinct on (g.client_id) g.client_id,
           nullif(btrim(coalesce(g.outcome, '')), '') as outcome, g.date
      from public.contact_log g
      join board b on b.id = g.client_id
     order by g.client_id, g.date desc, g.created_at desc
  ),
  -- Somebody was reached: a text, an email, a logged counselor contact, an
  -- appointment. The day and the word, never the body.
  contact as (
    select distinct on (a.client_id) a.client_id, a.at, a.kind
      from public.client_activity a
      join board b on b.id = a.client_id
     where a.kind in ('Text', 'Mail', 'Counselor', 'Appointment')
     order by a.client_id, a.at desc
  ),
  job as (
    select distinct on (s.client_id) s.client_id, s.status, s.at::date as at
      from public.client_application_status s
      join board b on b.id = s.client_id
     order by s.client_id, s.at desc
  ),
  report as (
    select distinct on (r.client_id) r.client_id, r.status, r.due_on
      from public.client_reports r
      join board b on b.id = r.client_id, me
     where r.period = date_trunc('month', me.today::timestamptz)::date
     order by r.client_id, r.created_at desc
  ),
  searching as (
    select m.client_id,
           count(*) filter (where m.applied_on >= (select today from me) - 7) as applied_7d,
           min(m.interview_on) filter (where m.interview_on >= (select today from me)) as next_interview
      from public.lead_matches m
      join board b on b.id = m.client_id
     where m.in_error_at is null
     group by m.client_id
  ),
  -- The oldest ask still waiting, which is the one to decide first. One per
  -- client on the row: a client with two waiting requests is two stages being
  -- argued about, and the row says the first of them.
  asked as (
    select distinct on (q.client_id) q.client_id, q.id, q.to_stage, q.requested_at, q.reason,
           rq.name as by_name
      from public.client_stage_requests q
      join board b on b.id = q.client_id
      left join public.staff rq on rq.id = q.requested_by
     where q.outcome = 'Waiting'
     order by q.client_id, q.requested_at
  ),
  /*
   * What needs doing, from the one engine (0405).
   *
   * The board used to work out two of these for itself - the authorization
   * sentence and the next open task - and a third, the fortnight of silence,
   * was decided in TypeScript by a tile. Three answers to a question the
   * practice asks on six screens.
   *
   * `next_step` is the worst of them, which is the single cell the owner
   * asked for; `next_kinds` carries every kind firing for that client, so a
   * tile filters on the same answer rather than deciding again. Ordered by
   * severity then kind, so the cell is stable between two things equally
   * urgent rather than changing each time the board is drawn.
   */
  steps as (
    select n.client_id,
           array_agg(distinct n.kind) as kinds,
           (array_agg(n.what order by n.severity, n.kind))[1] as what,
           min(n.severity) as severity,
           (array_agg(n.action_href order by n.severity, n.kind))[1] as href
      from public.next_steps('board', null, null) n
     where n.client_id is not null
     group by n.client_id
  )
  select b.id, b.name, b.stage,
         co.name,
         nullif(btrim(coalesce(b.referring_office, '')), ''),
         b.assigned_staff_id, st.name,
         j.status, j.at,
         ct.at, ct.kind,
         greatest((select today from me) - coalesce(s.since, (select today from me)), 0)::int,
         rp.status, rp.due_on,
         nullif(btrim(coalesce(b.target_jobs, '')), ''),
         coalesce(t.services, '{}'::text[]),
         nullif(btrim(coalesce(b.funding_source, '')), ''),
         nullif(btrim(coalesce(b.schedule, '')), ''),
         coalesce(sr.applied_7d, 0)::int,
         sr.next_interview,
         n.outcome, n.date,
         nullif(btrim(coalesce(b.import_review, '')), ''),
         aq.id, aq.to_stage, aq.by_name, aq.requested_at, aq.reason,
         sp.what, sp.severity::int, sp.href, coalesce(sp.kinds, '{}'::text[])
    from board b
    left join public.counselors co on co.id = b.counselor_id
    left join public.staff st on st.id = b.assigned_staff_id
    left join since s on s.client_id = b.id
    left join tags t on t.client_id = b.id
    left join note n on n.client_id = b.id
    left join contact ct on ct.client_id = b.id
    left join job j on j.client_id = b.id
    left join report rp on rp.client_id = b.id
    left join searching sr on sr.client_id = b.id
    left join asked aq on aq.client_id = b.id
    left join steps sp on sp.client_id = b.id
   order by b.stage, b.name;
$function$;

CREATE OR REPLACE FUNCTION public.report_board_rows(p_period date DEFAULT NULL::date)
 RETURNS TABLE(row_key text, client_id uuid, client_name text, client_no integer, counselor text, office text, period date, template text, report_id uuid, status text, writer_id uuid, writer text, due_on date, days_left integer, signed_at timestamp with time zone, sent_at timestamp with time zone, sent_to text, owed boolean, services text[], hourly boolean, notes integer, contacts integer, hours numeric, weeks_confirmed integer, weeks_total integer, first_unconfirmed_week date, applications integer, placements integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with asked as (
    select date_trunc('month',
             coalesce(p_period, public.practice_today())::timestamp)::date as period
  ),
  span as (
    select period,
           (period + interval '1 month' - interval '1 day')::date as last_day,
           public.practice_today() as today
      from asked
  ),
  -- Active or On hold, the same caseload the scheduler drafts for. Read
  -- behind is_active_staff() rather than behind a role: every active staff
  -- member may open any report (0377), and the board is how they open one.
  caseload as (
    select c.id, c.name, c.client_no, c.counselor_id, c.referring_office
      from public.clients c
     where public.is_active_staff()
       and c.status in ('Active', 'On hold')
       and c.merged_into is null
  ),
  /*
   * And whoever already has a report in the month, caseload or not.
   *
   * Three of October's nineteen drafts belong to clients who have since been
   * made Inactive. The first version of this joined the caseload at the end
   * and those three disappeared off the board - three drafts in somebody's
   * name, still unsent, that no screen showed. A client who is closed is owed
   * nothing further, so they get no Not-started row; what was already written
   * about them is still the practice's to finish.
   */
  named as (
    select id, name, client_no, counselor_id, referring_office from caseload
    union
    select c.id, c.name, c.client_no, c.counselor_id, c.referring_office
      from public.clients c
      join public.client_reports r on r.client_id = c.id
      cross join span
     where public.is_active_staff()
       and r.period = span.period
       and c.merged_into is null
  ),
  -- The services the client held in the month, by the same open-ended rule
  -- buildPeriodContent uses: a missing date is an end the record does not
  -- have, not a service that had finished.
  live as (
    select a.client_id, a.service_type, a.rate_type, a.id
      from public.authorizations a
      join named cl on cl.id = a.client_id
      cross join span
     where a.status <> 'Closed'
       and (a.start_date is null or a.start_date <= span.last_day)
       and (a.end_date is null or a.end_date >= span.period)
  ),
  served as (
    select l.client_id,
           array_agg(distinct l.service_type) as services,
           bool_or(l.rate_type = 'Hourly') as hourly
      from live l
     group by l.client_id
  ),
  families as (
    select distinct l.client_id, public.service_family(l.service_type) as family
      from live l
     where public.service_family(l.service_type) is not null
  ),
  -- One row per client per report the month could hold. The monthly client
  -- report is owed; a service's own report is offered.
  wanted as (
    select cl.id as client_id, 'Monthly client report'::text as template, true as owed
      from caseload cl
    union all
    select f.client_id, public.report_template_for_family(f.family), false
      from families f
     where public.report_template_for_family(f.family) is not null
  ),
  made as (
    select r.id, r.client_id, r.template, r.status, r.owner_id, r.due_on,
           r.signed_at, r.sent_at, r.sent_to
      from public.client_reports r
      join named cl on cl.id = r.client_id
      cross join span
     where r.period = span.period
  ),
  -- A full join, so a report somebody assembled that the board would not
  -- have offered - a job search report, a month after the client was closed -
  -- is a row rather than a thing that quietly is not there.
  lines as (
    select coalesce(m.client_id, w.client_id) as client_id,
           coalesce(m.template, w.template) as template,
           m.id as report_id,
           coalesce(m.status, 'Not started') as status,
           m.owner_id, m.due_on, m.signed_at, m.sent_at, m.sent_to,
           coalesce(w.owed, false) as owed
      from wanted w
      full join made m
        on m.client_id = w.client_id and m.template = w.template
  ),
  -- What the month holds, per client. The same five things the drafter reads
  -- and no others: a text is in a report once somebody logged it as a
  -- contact, and a recording once it was confirmed, so neither is counted
  -- here as a thing of its own (ruling 5).
  noted as (
    select n.client_id, count(*)::int as n
      from public.notes n
      join named cl on cl.id = n.client_id
      cross join span
     where n.at between span.period and span.last_day
       and coalesce(n.category, '') <> 'Personal'
     group by n.client_id
  ),
  spoke as (
    select g.client_id, count(*)::int as n
      from public.contact_log g
      join named cl on cl.id = g.client_id
      cross join span
     where g.date between span.period and span.last_day
       and coalesce(g.category, '') <> 'Personal'
       -- A contact, and not the practice's paperwork about itself
       -- (ruling 5, 23 November 2026). This chip said 11 for a month that
       -- held 200 end-of-day roll-ups and 21 real contacts.
       and public.is_real_contact(g.method)
     group by g.client_id
  ),
  logged as (
    select l.client_id, round(sum(e.hours), 2) as hours
      from public.service_entries e
      join live l on l.id = e.auth_id
      cross join span
     where e.date between span.period and span.last_day
       and not e.non_billable
     group by l.client_id
  ),
  -- Rei's weeks: the weeks whose Monday falls inside the month, which is how
  -- the board's chip counts them. A month is assembled from the weeks that
  -- overlap it, five times a year one more than this - the chip is about
  -- whose weeks are waiting to be confirmed, not about the month's arithmetic.
  weeks as (
    select w.client_id,
           count(*)::int as all_weeks,
           count(*) filter (where w.status = 'Confirmed')::int as sure,
           min(w.week_start) filter (where w.status <> 'Confirmed') as first_open
      from public.client_weekly_reports w
      join named cl on cl.id = w.client_id
      cross join span
     where w.week_start between span.period and span.last_day
     group by w.client_id
  ),
  applied as (
    select m.client_id, count(*)::int as n
      from public.lead_matches m
      join named cl on cl.id = m.client_id
      cross join span
     where m.in_error_at is null
       and m.applied_on between span.period and span.last_day
     group by m.client_id
  ),
  placed as (
    select p.client_id, count(*)::int as n
      from public.placements p
      join named cl on cl.id = p.client_id
      cross join span
     where p.start_date between span.period and span.last_day
     group by p.client_id
  )
  select ln.client_id::text || '|' || ln.template,
         ln.client_id,
         cl.name,
         cl.client_no,
         co.name,
         nullif(btrim(coalesce(cl.referring_office, '')), ''),
         span.period,
         ln.template,
         ln.report_id,
         ln.status,
         ln.owner_id,
         st.name,
         /*
          * A report nobody has started still has a date it is wanted by, if
          * it is one the practice owes: the 5th of the month after, which is
          * what the scheduler stamps on the row it makes on the 1st. Read
          * from the same function, so the board and the draft cannot differ
          * by a day.
          *
          * The narrower reports are written when a counselor asks, so an
          * unstarted one has no date and is not late. This is the whole use
          * of `owed`: eleven clients hold a coaching authorization and the
          * board would otherwise have opened with eleven reports overdue
          * that nobody had asked for.
          */
         coalesce(ln.due_on,
                  case when ln.owed then public.monthly_report_due_on(span.period) end),
         case
           when coalesce(ln.due_on,
                         case when ln.owed then public.monthly_report_due_on(span.period) end) is null
             then null
           else (coalesce(ln.due_on,
                          public.monthly_report_due_on(span.period)) - span.today)::int
         end,
         ln.signed_at,
         ln.sent_at,
         ln.sent_to,
         ln.owed,
         coalesce(sv.services, '{}'::text[]),
         coalesce(sv.hourly, false),
         coalesce(nt.n, 0),
         coalesce(sp.n, 0),
         coalesce(lg.hours, 0)::numeric,
         coalesce(wk.sure, 0),
         coalesce(wk.all_weeks, 0),
         wk.first_open,
         coalesce(ap.n, 0),
         coalesce(pl.n, 0)
    from lines ln
    cross join span
    join named cl on cl.id = ln.client_id
    left join public.counselors co on co.id = cl.counselor_id
    left join public.staff st on st.id = ln.owner_id
    left join served sv on sv.client_id = ln.client_id
    left join noted nt on nt.client_id = ln.client_id
    left join spoke sp on sp.client_id = ln.client_id
    left join logged lg on lg.client_id = ln.client_id
    left join weeks wk on wk.client_id = ln.client_id
    left join applied ap on ap.client_id = ln.client_id
    left join placed pl on pl.client_id = ln.client_id
   order by cl.name, ln.template;
$function$;

CREATE OR REPLACE FUNCTION public.next_steps(p_scope text, p_person uuid, p_client uuid)
 RETURNS TABLE(client_id uuid, "when" timestamp with time zone, what text, who text, kind text, action_href text, severity integer, whose uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select * from (
    with day as (select public.practice_today() as today),
    scope_clients as (
      select c.id, c.name, c.phone,
             coalesce(sa.name, sb.name) as owner_name,
             sb.name as billing_name,
             sa.name as search_name,
             coalesce(c.assigned_staff_id, c.billing_staff_id) as owner_id,
             c.billing_staff_id as billing_id,
             c.assigned_staff_id as search_id
        from public.clients c
        left join public.staff sa on sa.id = c.assigned_staff_id
        left join public.staff sb on sb.id = c.billing_staff_id
       where c.merged_into is null
         and case p_scope
               when 'client' then p_client is not null and c.id = p_client
               when 'person' then p_person is not null
                                  and c.status = 'Active'
                                  and (c.assigned_staff_id = p_person
                                       or c.billing_staff_id = p_person)
               when 'board' then c.status = 'Active'
               when 'owner' then c.status = 'Active'
               else false
             end
    ),
    threads as (
      select t.client_id,
             max(t.waiting_hours) as waiting_hours,
             min(t.quiet_days) as quiet_days
        from public.client_threads_board() t
        join scope_clients s on s.id = t.client_id
       group by t.client_id
    ),
    live_auths as (
      select a.id, a.client_id, coalesce(nullif(a.number, ''), a.service_type) as label
        from public.authorizations a
        join scope_clients s on s.id = a.client_id
       where a.status in ('Authorized', 'Due', 'Submitted')
         and not a.is_placeholder
    )

    select s.id, now(), 'Unanswered - they spoke ' || t.waiting_hours || ' hours ago',
           s.owner_name, 'reply',
           '/clients/' || s.id || '?tab=messages', 1, s.owner_id
      from scope_clients s
      join threads t on t.client_id = s.id
     where t.waiting_hours is not null

    union all
    select s.id,
           (k.due::timestamp at time zone 'America/Denver'),
           case when k.due is null then 'Task: ' || k.title
                when k.due < (select today from day) then 'Overdue task: ' || k.title
                else 'Task: ' || k.title end,
           coalesce(ts.name, s.owner_name), 'task',
           '/clients/' || s.id || '?tab=dashboard',
           case
             when k.due is null then 4
             when k.due <= (select today from day) then 1
             when k.due <= (select today from day) + 7 then 2
             else 3
           end,
           coalesce(k.assigned_staff_id, s.owner_id)
      from scope_clients s
      join public.tasks k on k.client_id = s.id and k.status = 'Open'
      left join public.staff ts on ts.id = k.assigned_staff_id
     where p_scope <> 'person' or k.assigned_staff_id is null or k.assigned_staff_id = p_person

    union all
    select null::uuid,
           (k.due::timestamp at time zone 'America/Denver'),
           case when k.due is not null and k.due < (select today from day)
                  then 'Overdue task: ' || k.title else 'Task: ' || k.title end,
           ts.name, 'task', '/tasks',
           case
             when k.due is null then 4
             when k.due <= (select today from day) then 1
             when k.due <= (select today from day) + 7 then 2
             else 3
           end,
           k.assigned_staff_id
      from public.tasks k
      left join public.staff ts on ts.id = k.assigned_staff_id
     where k.status = 'Open' and k.client_id is null
       and (p_scope = 'owner'
            or (p_scope = 'person' and k.assigned_staff_id = p_person))

    union all
    select s.id, null::timestamptz,
           a.label || ' - ' || t.attention,
           s.billing_name, 'authorization',
           '/billing/authorizations/' || a.id,
           case
             when t.urgency <= 1 then 1
             when t.urgency <= 3 then 2
             when t.urgency <= 6 then 3
             else 4
           end,
           s.billing_id
      from scope_clients s
      join live_auths a on a.client_id = s.id
      join public.authorization_attention_for(
             array(select id from live_auths), (select today from day)) t on t.auth_id = a.id
     where coalesce(t.attention, '') <> ''

    union all
    select s.id, null::timestamptz,
           p.usor || ' needed - ' || p.form_name
             || coalesce(' for ' || p.month, '')
             -- Hours only where there are hours. This practice records
             -- almost none, so every one of these read "0. hours logged"
             -- the moment the items came back - which says nothing
             -- happened in a month that is on the list because something
             -- did.
             || case when coalesce(p.hours_logged, 0) > 0
                     then ' - ' || trim(to_char(p.hours_logged, 'FM999990.9')) || ' hours logged'
                     else '' end,
           s.billing_name, 'form',
           '/billing/report?client=' || s.id, 2, s.billing_id
      from scope_clients s
      join public.client_paperwork p on p.client_id = s.id
     where p.state = 'Missing'

    union all
    select s.id, n.at,
           'Appointment - ' || n.title, s.owner_name, 'appointment',
           '/clients/' || s.id || '?tab=dashboard',
           case when n.at < now() + interval '24 hours' then 1 else 3 end,
           s.owner_id
      from scope_clients s
      join public.client_next_up n on n.client_id = s.id and n.kind = 'Appointment'

    union all
    select s.id, (g.follow_up::timestamp at time zone 'America/Denver'),
           'Counselor follow-up due: ' || coalesce(nullif(g.topic, ''), 'no topic recorded'),
           coalesce(gs.name, s.owner_name), 'followup',
           '/clients/' || s.id || '?tab=documents#notes', 1, coalesce(g.staff_id, s.owner_id)
      from scope_clients s
      join public.contact_log g on g.client_id = s.id
      left join public.staff gs on gs.id = g.staff_id
     where g.follow_up is not null and not g.follow_up_done
       and g.follow_up <= (select today from day)

    union all
    select s.id, (m.interview_on::timestamp at time zone 'America/Denver'),
           'Interview - ' || coalesce(e.name, l.title, 'a job'),
           s.search_name, 'interview',
           '/clients/' || s.id || '?tab=jobs', 2, s.search_id
      from scope_clients s
      join public.lead_matches m on m.client_id = s.id
      join public.job_leads l on l.id = m.lead_id
      left join public.employers e on e.id = l.employer_id
     where m.in_error_at is null
       and m.interview_on between (select today from day) and (select today from day) + 7

    union all
    select s.id, null::timestamptz,
           'Fifth shift reached - '
             || coalesce(nullif(pl.employer, ''), 'the placement')
             || ' - USOR 92 and the placement bill are due',
           s.billing_name, 'placement',
           '/billing/report?client=' || s.id, 2, s.billing_id
      from scope_clients s
      join public.placements pl on pl.client_id = s.id
     where pl.fifth_shift_on is not null
       and not exists (
         select 1 from public.forms f
          join public.authorizations a on a.id = f.auth_id
         where f.client_id = s.id and f.template_id = 'usor92'
           and f.status <> 'Draft' and a.service_type like 'Job Placement%')

    union all
    select s.id, null::timestamptz,
           'Thirty days of stability - '
             || coalesce(nullif(pl.employer, ''), 'the placement')
             || coalesce(' - ' || nullif(pl.stability_basis, ''), '')
             || ' - High Quality Indicators may be billed',
           s.billing_name, 'stability',
           '/clients/' || s.id || '?tab=billing', 2, s.billing_id
      from scope_clients s
      join public.placements pl on pl.client_id = s.id
     where pl.stability_on is not null
       and pl.stability_on + 30 <= (select today from day)
       and not exists (
         select 1 from public.authorizations a
         where a.client_id = s.id
           and a.service_type like '%HQ Indicator%'
           and a.status in ('Submitted', 'Paid'))

    union all
    select s.id, ((pl.start_date + d.days)::timestamp at time zone 'America/Denver'),
           d.label || ' check due - ' || coalesce(nullif(pl.employer, ''), 'a placement'),
           s.search_name, 'retention',
           '/clients/' || s.id || '?tab=jobs', 2, s.search_id
      from scope_clients s
      join public.placements pl on pl.client_id = s.id
      cross join lateral (values
        (pl.check30, 30, '30 day'), (pl.check60, 60, '60 day'), (pl.check90, 90, '90 day')
      ) d(done, days, label)
     where pl.start_date is not null and d.done is null
       and pl.start_date + d.days <= (select today from day)

    union all
    -- Nobody has recorded whether they agreed to be texted, and there is a
    -- number to text. Read from the consent itself: the threads board only
    -- sees a client it has something to show for, so a number that lives on
    -- the record and never reached client_phones was invisible to it.
    select s.id, null::timestamptz,
           'Texting consent not recorded - they cannot be texted until it is',
           s.owner_name, 'consent',
           '/clients/' || s.id || '?tab=messages&edit=preferences#texting', 3, s.owner_id
      from scope_clients s
     where not exists (select 1 from public.sms_consent_events e where e.client_id = s.id)
       and (nullif(btrim(coalesce(s.phone, '')), '') is not null
            or exists (select 1 from public.client_phones p where p.client_id = s.id))

    union all
    select s.id, null::timestamptz,
           case when t.quiet_days is null then 'Nothing recorded with them at all'
                else 'Quiet ' || t.quiet_days || ' days' end,
           s.owner_name, 'quiet',
           '/clients/' || s.id || '?tab=dashboard', 3, s.owner_id
      from scope_clients s
      join threads t on t.client_id = s.id
     where t.quiet_days is null or t.quiet_days >= 14
  ) as rows_for_staff
   where public.reader_may_answer();
$function$;
