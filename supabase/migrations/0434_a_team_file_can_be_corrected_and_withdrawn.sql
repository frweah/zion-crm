-- A team file can be corrected, and withdrawn without being lost.

-- Tolerates the old code: both columns are nullable and nothing deployed
-- writes them, so every live read and the one live insert behave exactly as
-- before. The narrowed UPDATE grant takes nothing away from live code either
-- - no screen updates a team file today; actions.ts only inserts.

-- Item 1 of the record brief: the uploader, and Admin, can correct the month,
-- type, name, client and note on their own upload, and the uploader can mark
-- one "added in error" - hidden, kept, logged. Remove stays Admin.
--
-- Most of that was already here, which is what reading the live database
-- first is for. `team_files_update` already answers
-- `is_admin() or uploaded_by = current_staff_id()`, `team_files_delete`
-- already answers `is_admin()`, and `team_file_log` already watches exactly
-- those five fields and records each one's `from` and `to`. What was missing
-- was a state for the withdrawal, a narrower grant, and a screen.
--
-- **The grant was wider than the rule.** `authenticated` held UPDATE on all
-- twelve columns, `storage_path` among them, and the policy lets an uploader
-- update their own row - so an uploader could have pointed a row at a
-- different stored object while the screen showed the name they typed. No
-- screen offered it, which is why it had never happened, but a drawer the
-- whole practice reads should not rest on no screen offering it. The grant now
-- names the five fields the owner named, plus the two this migration adds.
--
-- `uploaded_by` was never a way in: the policy's WITH CHECK requires the new
-- row to still be the caller's, so a file could not be given away. It is
-- closed anyway, because a column that cannot usefully be written should not
-- be writable.
--
-- **Hidden means hidden from the drawer, not from Admin.** The row stays, the
-- stored file stays, and the event log holds who withdrew it and when. Admin
-- keeps seeing it, marked, because the alternative is that a withdrawal can
-- only be undone by somebody who cannot see what they are undoing. Remove is
-- still the only thing that takes it away, and Remove is still Admin's.

alter table public.team_files
  add column if not exists in_error_at timestamptz,
  add column if not exists in_error_by uuid references public.staff(id);

comment on column public.team_files.in_error_at is
  'When the uploader or an Admin withdrew this as added in error. The row and the stored file are kept; the drawer hides it and Admin still sees it.';

-- The grant names the fields the rule names. `revoke` first, because the
-- table-level grant is what made all twelve writable.
revoke update on public.team_files from authenticated;
grant update (filename, month, category, client_id, note, in_error_at, in_error_by)
  on public.team_files to authenticated;

/**
 * The log's own vocabulary, which held three words and now holds five.
 *
 * `team_file_events_action_check` allowed 'Added', 'Edited' and 'Removed'. A
 * trigger writing 'Added in error' into it raises, so without this the first
 * withdrawal anybody attempted would have failed in production - and failed
 * talking about a check constraint on a table the person has never heard of,
 * over a column they did not type into. `verify_team_files` found it before
 * the screen was trusted, which is the whole reason the rule is asked of the
 * data rather than read off the migration that was just written.
 *
 * The new set permits everything the old one did, so nothing already in the
 * log stops being valid and nothing deployed stops being able to write.
 */
alter table public.team_file_events
  drop constraint if exists team_file_events_action_check;
alter table public.team_file_events
  add constraint team_file_events_action_check
  check (action = any (array['Added', 'Edited', 'Removed', 'Added in error', 'Put back']));

/**
 * The log already watched the five fields. A withdrawal is not an edit, so it
 * gets its own word rather than appearing as `in_error_at: from null to a
 * timestamp`, which is how the practice would have had to read it.
 */
create or replace function public.team_file_log()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  k_watched constant text[] := array['filename', 'month', 'category', 'client_id', 'note'];
  v_old     jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) else '{}'::jsonb end;
  v_new     jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) else '{}'::jsonb end;
  v_changes jsonb := '{}'::jsonb;
  v_key     text;
  v_row     public.team_files;
  v_me      uuid := public.current_staff_id();
  v_name    text;
  v_action  text;
begin
  v_row := case when tg_op = 'DELETE' then old else new end;

  v_action := case tg_op when 'INSERT' then 'Added' when 'DELETE' then 'Removed' else 'Edited' end;

  if tg_op = 'UPDATE' then
    -- The withdrawal, and the undoing of one, are their own events. Either way
    -- this is the whole of what the save said, so the field changes are not
    -- also gathered: a row withdrawn and renamed in one statement is two
    -- things, and the drawer only offers them one at a time.
    if old.in_error_at is null and new.in_error_at is not null then
      v_action := 'Added in error';
    elsif old.in_error_at is not null and new.in_error_at is null then
      v_action := 'Put back';
    else
      foreach v_key in array k_watched loop
        if (v_old -> v_key) is distinct from (v_new -> v_key) then
          v_changes := v_changes || jsonb_build_object(v_key,
            jsonb_build_object('from', v_old -> v_key, 'to', v_new -> v_key));
        end if;
      end loop;
      -- A save that moved none of them is not news.
      if v_changes = '{}'::jsonb then
        return null;
      end if;
    end if;
  end if;

  select name into v_name from public.staff where id = v_me;

  insert into public.team_file_events
    (file_id, filename, category, month, action, changes, staff_id, staff_name)
  values (v_row.id, coalesce(v_row.filename, ''), coalesce(v_row.category, ''), v_row.month,
          v_action,
          v_changes, v_me, coalesce(v_name, 'the system'));
  return null;
end;
$function$;

/**
 * And who may withdraw one, which the update policy alone does not say.
 *
 * The policy admits the uploader and Admin to the row, so without this a
 * colleague who is neither could not reach it at all - but it is worth
 * refusing in a sentence rather than by silence, because an RLS refusal on an
 * update raises nothing and the screen would have shown the save succeeding.
 */
create or replace function public.team_file_withdrawal_is_the_uploaders()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if new.in_error_at is distinct from old.in_error_at then
    if not (public.is_admin() or old.uploaded_by = public.current_staff_id()) then
      raise exception 'Only the person who added this file, or an Admin, can withdraw it.'
        using errcode = 'insufficient_privilege';
    end if;
    new.in_error_by := case when new.in_error_at is null then null
                            else coalesce(new.in_error_by, public.current_staff_id()) end;
  end if;
  return new;
end;
$function$;

drop trigger if exists team_files_withdrawal_is_the_uploaders on public.team_files;
create trigger team_files_withdrawal_is_the_uploaders
  before update on public.team_files
  for each row execute function public.team_file_withdrawal_is_the_uploaders();
