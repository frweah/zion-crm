-- How many hours the posting is.
--
-- Tolerates the old code: the column is new and nullable, its check permits
-- null and the empty string, and the view only gains a column.
--
-- Rei writes the hours at the front of every opening she finds - "-PART-TIME -
-- Dishwasher | ..." - and the box that reads those lines (0422, lib/job-paste)
-- has to put that somewhere. Not `hours_week`, which is a number of hours and
-- is what the job-search spreadsheet asked employers for (owner, 3 December
-- 2026): "full-time" is not a number, and writing it into a numeric field in
-- words is how a column stops being answerable.
--
-- Four values, blank being one of them. Blank is not "we forgot to ask" made
-- tidy: most postings do not say, and a column that forces a guess gets one.
--
-- The check permits '' as well as null because the screens send '' for a text
-- field nobody filled in, and a constraint that refuses that would turn an
-- empty field into an error message about a constraint.

alter table public.job_leads
  add column if not exists schedule text;

comment on column public.job_leads.schedule is
  'Full-time, Part-time, Flexible, or blank. How many hours the posting is, as the posting says it - hours_week is a number of hours and answers a different question.';

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.job_leads'::regclass
       and conname = 'job_leads_schedule_check'
  ) then
    alter table public.job_leads
      add constraint job_leads_schedule_check
      check (coalesce(schedule, '') in ('', 'Full-time', 'Part-time', 'Flexible'));
  end if;
end $$;

-- The job card reads the posting through this view, so the column has to reach
-- it. The body is the live definition with one line added, and the option is
-- re-set because `create or replace view` keeps the grants and clears the
-- options - which is what 0419 did by accident and 0420 undid.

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
    m.in_error_by,
    l.schedule
   FROM lead_matches m
     JOIN job_leads l ON l.id = m.lead_id
     JOIN employers e ON e.id = l.employer_id;
alter view public.client_job_history set (security_invoker = true);
