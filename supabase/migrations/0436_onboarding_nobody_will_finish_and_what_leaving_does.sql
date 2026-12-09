-- Onboarding nobody is going to finish, and what deactivation does
-- (owner, 8 and 9 December 2026; docs/briefs/2026-12-08-client-record-and-board.md,
-- item 3)
--
-- Two standing rules, each asked of the staff table rather than of a list of
-- people, so neither goes stale as colleagues arrive and leave.
--
--   A staff record active for more than 30 days whose onboarding items are
--   still open: they are closed as completed, by Admin, dated the day it
--   runs. One sweep clears the backlog and the rule stands from then on,
--   which is why it is a scheduled job and not a `once_` script: a sweep run
--   by hand leaves the same backlog re-accumulating by the next month.
--
--   A staff record being deactivated: the open tasks that are theirs alone
--   come off the list, and the ones about a client go to whoever that client
--   is assigned to. Standing behaviour on deactivation, not a sweep.
--
-- Tolerates the old code: nothing new is asked of a screen. A deactivation
-- sends exactly what it sent before, the checklist already reads `done_on`,
-- and neither rule refuses a write the live code could make.
--
-- ── what "the open onboarding items" can actually mean ───────
--
-- Eleven of the fourteen onboarding items carry an `auto_key`, and the
-- database refuses to let anybody tick one: `reject_manual_tick` answers an
-- insert with "That item is answered by the system, not by ticking it. It
-- becomes done when the thing itself is done." The screen agrees - in
-- app/(app)/admin/staff/checklist-forms.tsx an item with an auto_key is done
-- when `auto_done` is true and does not look at `done_on` at all.
--
-- So closing the open onboarding items can only mean the three manual ones:
-- the SOPs read, the practice email set up, the introductions to the
-- counselors made. The other eleven are open because a tax form has not been
-- signed or an address is not on file, and a sweep that marked those would be
-- making a claim about a document while the screen carried on saying it was
-- not there. The automatic items are left to the facts.
--
-- And an inactive record cannot have an onboarding item closed either way:
-- `staff_record_frozen` refuses every write to one but an offboarding item,
-- because an inactive record is kept as it was for retention. Which is the
-- answer to the question of whether the sweep should tidy up the people who
-- have left - it may not, and it should not want to.

-- ── the Admin, found by rule rather than named ───────────────
--
-- "Closed by Admin" has to resolve to somebody, and a migration that holds a
-- colleague's name is a name in a git history it cannot be taken back out of.
-- No automated account may be Admin (0295), so the active, non-system Admin
-- is a rule that finds one desk.
create or replace function public.the_admin()
returns uuid
language sql
stable
security definer
set search_path = public
as $fn$
  select id
    from public.staff
   where role = 'Admin' and active and not is_system
   order by created_at
   limit 1
$fn$;

comment on function public.the_admin() is
  'The practice Admin, found by rule (0436): active, not a system account. Used where a rule has to act as Admin - the onboarding sweep, and a task that cannot be handed to the client''s own staff.';

-- Called only from the two security-definer routines below, which run as the
-- owner, so nobody needs to hold this directly.
revoke execute on function public.the_admin() from public, anon, authenticated;
grant execute on function public.the_admin() to service_role;

-- ── the thirty-day sweep ────────────────────────────────────
--
-- No default on the date. A defaulted parameter is a second function with a
-- second signature, granted to everybody, which is how a rule acquires a way
-- round itself.
create or replace function public.close_stale_onboarding(p_today date)
returns integer
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_admin  uuid := public.the_admin();
  v_closed integer := 0;
begin
  -- No Admin on file is not the same as nothing to close, and must not read
  -- as it: done_by would be null and the record would say nobody closed it.
  if v_admin is null then
    raise notice 'no active Admin on file, so no onboarding item was closed';
    return 0;
  end if;

  with stale as (
    select s.id as staff_id, t.id as task_id
      from public.staff s
      cross join public.checklist_tasks t
      left join public.staff_employment e on e.staff_id = s.id
      left join public.staff_onboarding so on so.staff_id = s.id
      left join public.staff_checklist_items i on i.staff_id = s.id and i.task_id = t.id
     where s.active
       and not s.is_system
       and t.active
       and t.phase = 'Onboarding'
       -- Only the manual ones. The eleven automatic items are refused by
       -- reject_manual_tick, and rightly.
       and t.auto_key is null
       and (t.applies_to is null or coalesce(e.employment_type, 'Contractor') = any (t.applies_to))
       and i.done_on is null
       -- How long the record has been here: when onboarding started if that
       -- was recorded, else when they accepted the invitation, else when the
       -- record was made. Strictly more than thirty days, so a record on its
       -- thirtieth day is left alone.
       and (p_today - coalesce(so.started_at, s.accepted_at, s.created_at)::date) > 30
  )
  insert into public.staff_checklist_items (staff_id, task_id, done_on, done_by, note)
  select staff_id, task_id, p_today, v_admin,
         'Closed by Admin - open more than thirty days and the work carried on without it'
    from stale
  -- An item can already have a row with no date on it, from a tick undone.
  on conflict (staff_id, task_id) do update
     set done_on = excluded.done_on,
         done_by = excluded.done_by,
         note    = excluded.note;

  get diagnostics v_closed = row_count;
  if v_closed > 0 then
    raise notice 'closed % onboarding item(s) open more than thirty days', v_closed;
  end if;
  return v_closed;
end;
$fn$;

comment on function public.close_stale_onboarding(date) is
  'Closes the manual onboarding items of any active staff record more than thirty days old, as completed, by Admin, dated the day it runs (0436). Scheduled nightly as zion-onboarding-sweep.';

revoke execute on function public.close_stale_onboarding(date) from public, anon, authenticated;
grant execute on function public.close_stale_onboarding(date) to service_role;

-- ── nightly, in the practice's own date ─────────────────────
--
-- One firing rather than two. The jobs that post to a route are scheduled at
-- two UTC hours because the hour in Utah is the point of them; this one
-- compares dates, and `practice_today()` is the practice's date whichever
-- side of an offset change the firing lands on. 08:20 UTC is the small hours
-- in Utah either way.
select cron.unschedule('zion-onboarding-sweep')
 where exists (select 1 from cron.job where jobname = 'zion-onboarding-sweep');

select cron.schedule(
  'zion-onboarding-sweep',
  '20 8 * * *',
  $cron$select public.close_stale_onboarding(public.practice_today())$cron$
);

-- ── a removal can say who, where there is no seat to ask ────
--
-- `task_removal_stamp` has written `removed_by` from `current_staff_id()`
-- since 0297, because a value the browser sends is a value the browser can
-- choose and "who took this off the list" is the whole point of recording it.
-- That stands: where there is a seat, the seat still wins.
--
-- What it could not do is let a rule act. The deactivation below takes tasks
-- off the list inside whatever transaction deactivated the record, and a path
-- with no seat - a script, a job - would leave `removed_by` null, which
-- `tasks_removal_is_recorded` refuses. The deactivation would then fail for
-- the tidying rather than for anything the Admin did.
create or replace function public.task_removal_stamp()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $fn$
begin
  if new.status = 'Removed' and coalesce(old.status, '') <> 'Removed' then
    new.removed_at := now();
    new.removed_by := coalesce(public.current_staff_id(), new.removed_by);
    -- A task is off the list or finished, not both.
    new.done_at := null;
  end if;
  return new;
end;
$fn$;

-- ── what leaving does to the work ───────────────────────────
create or replace function public.deactivation_hands_the_work_on()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_actor  uuid := coalesce(public.current_staff_id(), public.the_admin());
  v_admin  uuid := public.the_admin();
  v_moved  integer := 0;
  v_closed integer := 0;
begin
  -- A task about a client goes to whoever the client is assigned to. Where
  -- the client has nobody, or is still assigned to the person leaving, it
  -- goes to Admin: a task that cannot be handed on must not quietly stay with
  -- somebody who has gone, and Admin is the desk that can see all of them.
  update public.tasks t
     set assigned_staff_id = case
           when c.assigned_staff_id is not null and c.assigned_staff_id <> old.id
             then c.assigned_staff_id
           else v_admin
         end
    from public.clients c
   where c.id = t.client_id
     and t.assigned_staff_id = old.id
     and t.status = 'Open';
  get diagnostics v_moved = row_count;

  -- And a task that is theirs alone comes off the list. Off the list, not
  -- Done: 0297 keeps those two facts apart because a task somebody finished
  -- and a task that should never have been raised are different things.
  --
  -- Only when there is somebody to record as having done it. Without that,
  -- `tasks_removal_is_recorded` would refuse the write and take the
  -- deactivation down with it, and a rule that cannot say who acted should
  -- leave the tasks where anybody can still see them.
  if v_actor is not null then
    update public.tasks t
       set status = 'Removed',
           removed_at = now(),
           removed_by = v_actor,
           removed_reason = 'Closed when the staff record was deactivated'
     where t.assigned_staff_id = old.id
       and t.client_id is null
       and t.status = 'Open';
    get diagnostics v_closed = row_count;
  else
    raise notice 'nobody to record as closing them, so % kept their own open tasks', old.name;
  end if;

  if v_moved > 0 or v_closed > 0 then
    raise notice 'deactivation: % task(s) handed on, % taken off the list', v_moved, v_closed;
  end if;
  return new;
end;
$fn$;

comment on function public.deactivation_hands_the_work_on() is
  'Standing behaviour on deactivation (0436): open tasks about a client go to the client''s assigned staff, open tasks that are theirs alone come off the list.';

drop trigger if exists staff_deactivation_hands_the_work_on on public.staff;
create trigger staff_deactivation_hands_the_work_on
  after update of active on public.staff
  for each row
  when (old.active and not new.active)
  execute function public.deactivation_hands_the_work_on();
