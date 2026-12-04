-- An application put back.
--
-- Tolerates the old code: the table is new and nothing live reads or writes
-- it, and the trigger below only widens what it permits - the live code never
-- sends a null in_error_at on a marked row, because until now nothing could.
--
-- 0421 made Delete mean "entered in error" and gave the mark no undo, on the
-- reasoning that a mark which can be sent away again makes the Removed list a
-- list of what somebody last decided rather than of what happened. The owner's
-- ruling (4 December 2026) keeps that for everybody but Admin: Admin can put
-- one back, it is logged the way the mark is, and it is not offered to Job
-- Search.
--
-- Which means the mark can no longer be its own record. Clearing the two
-- columns is what puts the application back on all nineteen readers at once,
-- and it is also what erases who marked it - so the history moves off the row
-- and into a log, written by the same trigger that stamps the mark.
--
-- The log cascades with the application, like its status history (0419) and
-- unlike the Team files log, whose rows deliberately outlive the file. A
-- hard-deleted lead_matches row means a removed client - that is the only
-- thing that still deletes one - and the history of marks on an application
-- nobody can name belongs to nobody.
--
-- Admin's alone to read. The two columns are readable by every active staff
-- member and stay that way, but the only screen that shows any of this is the
-- Removed list on the client's record, which is Admin's. A read is one line to
-- widen if somebody needs it; a log read by everybody is not narrowed again.

-- ─────────────────────────────────────────────────────────────
-- The log
-- ─────────────────────────────────────────────────────────────
create table if not exists public.application_error_changes (
  id         uuid primary key default gen_random_uuid(),
  seq        bigserial,
  at         timestamptz not null default now(),
  match_id   uuid not null references public.lead_matches(id) on delete cascade,
  action     text not null check (action in ('Marked', 'Put back')),
  staff_id   uuid references public.staff(id) on delete set null,
  staff_name text not null default ''
);

comment on table public.application_error_changes is
  'Every time an application was marked as entered in error or put back onto the board, and who did it.';

create index if not exists application_error_changes_match
  on public.application_error_changes (match_id, seq desc);

alter table public.application_error_changes enable row level security;

drop policy if exists application_error_changes_read on public.application_error_changes;
create policy application_error_changes_read on public.application_error_changes
  for select to authenticated using ((select public.is_admin()));

-- SELECT and nothing else. The trigger writes these rows as its owner, so no
-- insert privilege is needed by anybody signed in - and a table-level grant is
-- what refuses a hand-written line, because the system_read_only policies
-- below are permissive and would admit one on their own.
revoke all on public.application_error_changes from anon, authenticated;
grant select on public.application_error_changes to authenticated;
select public.apply_system_read_only('application_error_changes');

create or replace function public.application_error_changes_append_only()
returns trigger language plpgsql as $$
begin
  raise exception 'What happened to an application is a record; it is added to, never changed or removed.'
    using errcode = 'insufficient_privilege';
end;
$$;

drop trigger if exists application_error_changes_append_only on public.application_error_changes;
create trigger application_error_changes_append_only
  before update or delete on public.application_error_changes
  for each row execute function public.application_error_changes_append_only();

-- ─────────────────────────────────────────────────────────────
-- The mark, and now the put-back
-- ─────────────────────────────────────────────────────────────
create or replace function public.in_error_is_stamped_not_typed()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $fn$
declare
  v_me   uuid;
  v_name text;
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

  if old.in_error_at is not null then
    -- Putting it back. Admin's alone, and logged the way the mark is: who and
    -- when are taken from whoever is asking rather than from what was sent.
    if new.in_error_at is null then
      if not public.is_admin() then
        raise exception 'Only Admin can put a removed job back on the board.'
          using errcode = 'insufficient_privilege';
      end if;
      v_me := public.current_staff_id();
      select name into v_name from public.staff where id = v_me;
      -- Half a mark is no mark, and the paired-null check would refuse this
      -- row for the sake of a column the screen has no field for.
      new.in_error_by := null;
      insert into public.application_error_changes (match_id, action, staff_id, staff_name)
      values (new.id, 'Put back', v_me, coalesce(v_name, ''));
      return new;
    end if;

    -- Still marked, and the mark is not somebody else's to re-date or re-sign.
    if new.in_error_at is distinct from old.in_error_at
       or new.in_error_by is distinct from old.in_error_by then
      raise exception 'That application is already marked as entered in error.'
        using errcode = 'check_violation';
    end if;
    return new;
  end if;

  v_me := public.current_staff_id();
  if v_me is null then
    raise exception 'Only somebody signed in can mark an application as entered in error.'
      using errcode = 'insufficient_privilege';
  end if;
  select name into v_name from public.staff where id = v_me;

  new.in_error_at := now();
  new.in_error_by := v_me;
  insert into public.application_error_changes (match_id, action, staff_id, staff_name)
  values (new.id, 'Marked', v_me, coalesce(v_name, ''));
  return new;
end $fn$;

comment on function public.in_error_is_stamped_not_typed is
  'Stamps who marked an application as entered in error and when, lets Admin alone put one back, and logs both.';
