-- The month a monthly form is owed for.
--
-- A monthly USOR report was chased by its own rule in the nightly alerts
-- until 0405 folded "what needs doing" into one engine. That rule asked two
-- questions of a month: were there service hours in it, or was there a note
-- saying somebody worked the case. The engine asks `client_paperwork`
-- instead, and `client_paperwork` only ever knew about the hours.
--
-- `public.service_entries` has no rows. It has never had any: this practice
-- records what a coach did in the notes and bills from the authorization.
-- So the only evidence the fold kept is evidence that does not exist here,
-- and the alert went quiet without failing.
--
-- What that cost, read from the data on 3 December 2026:
--
--   * the last `monthly_forms` notification was raised on 1 November 2026.
--     There have been none since, and `kind = 'form'`, the engine's
--     replacement for it, has never raised one at all.
--   * eighteen monthly reports for November are not on file for an
--     authorization that is live, against clients the notes say were worked
--     that month. The engine was reporting none of them.
--   * the pre-0405 rule, asked of tonight's data, raises eight. The
--     difference is below.
--
-- So `client_paperwork` learns what the old rule knew: a month is owed a
-- monthly form when hours were logged in it, or when a note of a type that
-- would go into that form is dated in it. The types are the ones
-- `lib/form-autofill.ts` reads to fill USOR 96 - Job search, Application
-- submitted, Interview, Employer contact - plus Coaching session, which is
-- the evidence for the monthly Job Coaching report and is why this raises
-- eighteen where the old rule raised eight. The old four were written before
-- the coaching note type existed; a rule that cannot see the only monthly
-- service the practice sells is not the rule being restored. Personal is
-- excluded, as it is in the autofill: the category means this is nobody
-- else's business, and a form that goes to a counselor is somebody else.
--
-- The reach is last month and this one, which is the reach the old rule had.
-- Every month on file would be the honest answer to "which forms are
-- missing" and a list nobody can work; if the owner wants the backlog it is
-- one line in `worked` below.
--
-- Two things fall out of rewriting the view rather than patching it:
--
--   * a month is now asked for once. The old `expected` unioned "months
--     with hours" against "the current month, zero hours", and those two
--     rows differ in `hours_logged`, so a current month with hours in it
--     produced two paperwork rows. Nothing showed it, because nothing has
--     ever logged an hour. `hours_logged` is now summed per month instead.
--   * the engine's own label said "0. hours logged" on every one of these.
--
-- Tolerates the old code: a view and a function, both read-only. Nothing
-- deployed sends anything either of them can now refuse, and the screens
-- that read `client_paperwork` read the same thirteen columns.
--
-- The database is the authority: the function below is the live definition
-- of `next_steps` as of this migration, with one expression changed.

-- ── which months a monthly form is owed for ──────────────────
create or replace view public.client_paperwork
with (security_invoker = true) as
with required as (
  select a.client_id,
         a.id as auth_id,
         a.number as auth_number,
         a.service_type,
         t.id as template_id,
         t.usor,
         t.name as form_name,
         t.monthly
    from public.authorizations a
    join public.form_templates t
      on t.required_for_billing and (a.service_type = any (t.services))
   where a.status = any (array['Authorized', 'Due', 'Submitted'])
),
-- A month somebody worked. The note types are the ones that fill the form,
-- and the month is last month: this month is not late yet.
worked as (
  select r.auth_id,
         to_char(n.at, 'YYYY-MM') as month
    from required r
    join public.notes n on n.client_id = r.client_id
   where r.monthly
     and n.type = any (array['Job search', 'Application submitted', 'Interview',
                             'Employer contact', 'Coaching session'])
     and coalesce(n.category, '') <> 'Personal'
     and to_char(n.at, 'YYYY-MM')
         = to_char(public.practice_today() - interval '1 month', 'YYYY-MM')
   group by 1, 2
),
months as (
  select r.auth_id, to_char(se.date, 'YYYY-MM') as month
    from required r
    join public.service_entries se on se.auth_id = r.auth_id
   where r.monthly
  union
  -- The month in hand is always asked for, so an authorization nobody has
  -- touched this month does not read as "nothing needed".
  select r.auth_id, to_char(public.practice_today(), 'YYYY-MM')
    from required r
   where r.monthly
  union
  select w.auth_id, w.month from worked w
),
expected as (
  select r.client_id, r.auth_id, r.auth_number, r.service_type, r.template_id,
         r.usor, r.form_name, r.monthly,
         m.month,
         coalesce((select sum(se.hours) from public.service_entries se
                    where se.auth_id = r.auth_id
                      and to_char(se.date, 'YYYY-MM') = m.month), 0::numeric) as hours_logged,
         exists (select 1 from worked w
                  where w.auth_id = r.auth_id and w.month = m.month) as worked
    from required r
    join months m on m.auth_id = r.auth_id
   where r.monthly
  union all
  select r.client_id, r.auth_id, r.auth_number, r.service_type, r.template_id,
         r.usor, r.form_name, r.monthly,
         null::text as month,
         coalesce((select sum(se.hours) from public.service_entries se
                    where se.auth_id = r.auth_id), 0::numeric) as hours_logged,
         false as worked
    from required r
   where not r.monthly
)
select e.client_id,
       e.auth_id,
       e.auth_number,
       e.service_type,
       e.template_id,
       e.usor,
       e.form_name,
       e.monthly,
       e.month,
       e.hours_logged,
       f.id as form_id,
       f.status as form_status,
       case
         when f.status = any (array['Completed', 'Sent']) then 'Complete'
         when f.status = 'Draft' then 'In progress'
         when coalesce(e.hours_logged, 0::numeric) > 0::numeric then 'Missing'
         -- Hours are the first evidence and the notes are the one this
         -- practice actually leaves.
         when e.worked then 'Missing'
         else 'Not started'
       end as state
  from expected e
  left join public.forms f
    on f.client_id = e.client_id
   and f.template_id = e.template_id
   and f.auth_id = e.auth_id
   and (e.month is null or f.month = e.month);

-- ── the engine's label says hours only where there are hours ─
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
     where m.interview_on between (select today from day) and (select today from day) + 7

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
$function$
;


-- The grants and the restriction come back with the view, because
-- `create or replace view` keeps them; the suite asks anyway.
