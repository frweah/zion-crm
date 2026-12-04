-- The put-backs say which job.
--
-- Tolerates the old code: a view nothing live reads, over a log nothing live
-- writes but the trigger.
--
-- 0423 put the history of a mark into application_error_changes and showed
-- none of it: a put-back left no line on any screen, which made it the one
-- action in this feature with no record a person could read. The owner asked
-- for that line under the Removed list (4 December 2026).
--
-- A view rather than the page joining it up, because the log holds a match_id
-- and nothing else - and the page's two reads of client_job_history are the
-- board and the Removed list, neither of which holds an application that was
-- put back and then marked again, or one older than the Removed list's two
-- hundred. A list built from the ids the page happened to have would drop
-- those lines without saying so.
--
-- Admin's, by inheritance rather than by a second rule: security_invoker
-- means the view reads as the person reading it, so the log's own policy is
-- the gate and a Job Search seat gets no rows rather than an error. Every
-- other table it touches is readable by any active staff member, so the log
-- is the whole of the gate - which is what makes one `select` here answer the
-- same question the Removed list answers.

create or replace view public.client_put_backs as
select m.client_id,
       e.match_id,
       e.seq,
       e.at,
       e.staff_name,
       emp.name as employer_name,
       l.title
  from public.application_error_changes e
  join public.lead_matches m on m.id = e.match_id
  join public.job_leads   l on l.id = m.lead_id
  join public.employers emp on emp.id = l.employer_id
 where e.action = 'Put back';

-- A read-only view arrives writable and reading as its owner. Both are
-- undone here rather than discovered later (0417, 0420).
alter view public.client_put_backs set (security_invoker = true);
revoke all on public.client_put_backs from anon, authenticated;
grant select on public.client_put_backs to authenticated;

comment on view public.client_put_backs is
  'Applications put back onto a client''s board after being marked as entered in error, with who did it. Admin''s, through the log''s own policy.';
