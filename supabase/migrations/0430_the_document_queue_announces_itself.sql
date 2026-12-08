-- ─────────────────────────────────────────────────────────────
-- 0430 — the document queue announces itself
--
-- The queue has been the practice's quietest list. 0426 gave every waiting
-- document a reason and 0427 took the 175 that were nobody's client out of
-- it, which left 69 client documents and 10 pieces of mail that a person has
-- to work — the oldest of them waiting since 13 September. Nothing anywhere
-- said so. The count lived on one screen, under Admin, which the person whose
-- desk it is reaches only through a billing grant.
--
-- The owner's ruling: the queue announces itself, oldest first, with an engine
-- item when anything waits past one working day, owner Margaret.
--
-- So this adds one arm to the engine (0405), which is the only thing in the
-- practice that answers "what needs doing" — the whole point of that
-- migration being that a seventh definition written somewhere else is how the
-- six disagreeing answers happened. The arm is one item for the whole queue,
-- addressed to `org_settings.intake_staff_id`: the desk the invoice chase
-- already writes to (0309), asked as a rule rather than written down as a
-- name.
--
-- The oldest-first half is the screen's, and is not here: `inbox_pending` was
-- always ordered by the reader, and the reader asked for newest first, which
-- put the 86-day-old row at the bottom of the page.
--
-- The definition below is what the database holds (scripts/dump-function.mjs),
-- with the new arm spliced in and nothing else touched. A replacement built
-- from the migration that last created a function is a replacement built on
-- the wrong thing.
--
-- Tolerates the old code: the new kind reaches a screen that already prints an
-- unknown kind as English rather than as the database's own key
-- (lib/next-steps.ts, kindWord), and the item carries no client, which Home
-- and the record already skip. Nothing here can refuse a write.
-- ─────────────────────────────────────────────────────────────

begin;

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

    union all
    /*
     * The document queue, to whoever's desk it is.
     *
     * One item for the whole queue rather than one per document: the queue is
     * a list somebody sits down to, and 79 items on a strip of what needs
     * doing would push everything else off it - which is the shape the 193
     * offers had before 0427 sorted them.
     *
     * Addressed to `org_settings.intake_staff_id`, which is who the invoice
     * chase already writes to (0309), so the desk is asked rather than a name
     * typed in here. Past one working day, because that is the owner's
     * threshold and because a document that arrived this morning is not late.
     */
    select null::uuid,
           q.oldest,
           'Document queue - ' || q.waiting || ' waiting, the oldest '
             || q.working_days || case when q.working_days = 1 then ' working day' else ' working days' end
             || ' ago',
           s.name, 'queue', '/admin/documents#inbox',
           -- It only appears once it is past the owner's threshold, so it is
           -- never anything but work for today.
           1,
           d.intake_staff_id
      from (select intake_staff_id from public.org_settings limit 1) d
      join public.staff s on s.id = d.intake_staff_id
      cross join lateral (
        select count(*) as waiting,
               min(waiting_since) as oldest,
               public.business_days_between(min(waiting_since), now()) as working_days
          from (
            select first_seen as waiting_since from public.inbox_pending
            union all
            select waiting_since from public.needs_a_person where source = 'mail'
          ) all_of_it
      ) q
     where q.waiting > 0
       and q.working_days > 1
       and (p_scope = 'owner' or (p_scope = 'person' and d.intake_staff_id = p_person))
  ) as rows_for_staff
   where public.reader_may_answer();
$function$;

comment on function public.next_steps(text, uuid, uuid) is
  'What needs doing, for one client, one person, the board or the whole practice.';

commit;
