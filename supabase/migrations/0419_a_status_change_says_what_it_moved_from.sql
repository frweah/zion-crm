-- A status change says what it moved from.
--
-- Tolerates the old code: the column has a default and a trigger fills it, so
-- nothing deployed sends it and no insert that works today starts failing. The
-- view gains a column at the end, which every reader selects by name.
--
-- `job_status_history` has recorded where an application got to since 0270,
-- append-only, with the date and the person who reported it. What it has never
-- recorded is where it came from, so the history read as a list of arrivals
-- with no journeys in it: 'Interviewed 4 Dec' says nothing about whether that
-- followed an interview being booked or came out of nowhere.
--
-- Asked for by Rei through the owner, 4 December 2026: "status keeps a history
-- (date, from, to, who) — never overwritten". Three of the four were already
-- here. This is the fourth.

-- ── where it came from ───────────────────────────────────────

alter table public.job_status_history
  add column if not exists from_status text not null default '';

comment on column public.job_status_history.from_status is
  'The word the application held before this entry - usually Saved on the first one. Empty only where there is no honest answer: an entry filed for a day earlier than one already recorded.';

/**
 * Read from the row, never taken from the form.
 *
 * Where an application came from is a fact about the record and not something
 * a screen knows: two people on the same job in the same minute would each
 * send the word their page was drawn with, and one of them would be wrong.
 * So the trigger overwrites whatever arrived, which is also why the policy
 * does not have to say anything about this column.
 */
create or replace function public.status_entry_says_where_it_came_from()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $fn$
begin
  select m.status into new.from_status
    from public.lead_matches m
   where m.id = new.match_id;

  -- An entry filed for a day earlier than one already recorded did not move
  -- the application from the word the column holds now, so it says nothing
  -- rather than something untrue. `application_status_lands_on_the_job` takes
  -- the same care in the other direction: the column carries where the
  -- application got to, not the last thing typed.
  if exists (
    select 1
      from public.job_status_history h
     where h.match_id = new.match_id
       and (h.at > new.at or (h.at = new.at and h.created_at > new.created_at))
  ) then
    new.from_status := '';
  end if;

  new.from_status := coalesce(new.from_status, '');
  return new;
end $fn$;

drop trigger if exists job_status_history_from on public.job_status_history;

create trigger job_status_history_from
  before insert on public.job_status_history
  for each row execute function public.status_entry_says_where_it_came_from();

-- ── and the view the record reads it through ─────────────────
--
-- `create or replace` rather than a drop: it keeps the grant and the
-- security_invoker setting, which a recreated view in this project does not —
-- Supabase hands every new view a full set of privileges, and one recreated
-- without `security_invoker` reads as its owner and shows rows the person
-- asking may not have.

create or replace view public.client_application_status as
 select h.id,
    h.match_id,
    m.client_id,
    h.status,
    h.at,
    h.note,
    h.automatic,
    h.reported_by,
    h.reported_by_name,
    h.created_at,
    h.id = first_value(h.id) over (partition by h.match_id order by h.at desc, h.created_at desc) as latest,
    l.title,
    e.name as employer_name,
    h.from_status
   from job_status_history h
     join lead_matches m on m.id = h.match_id
     join job_leads l on l.id = m.lead_id
     join employers e on e.id = l.employer_id;
