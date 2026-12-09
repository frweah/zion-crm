/**
 * A note is corrected in the open, and never deleted.
 *
 * Record brief item 2 (owner, 8 December 2026). The author edits their own
 * notes with a full version history - who, when, before and after. An Admin
 * edits any note, into the same log. Nobody deletes. *Entered in error* hides
 * a note from the timeline and from reports, and keeps it.
 *
 * The report that preceded this found three things, and each one is answered
 * here:
 *
 *   - **Who may edit already matched what was asked.** `notes_update` admits
 *     Admin and the note's author and has done since it was written. Nothing
 *     about that changes.
 *   - **No history was kept anywhere.** There is no `notes` history table, no
 *     `updated_at`, and no trigger watching the text. An edit left no trace
 *     at all - which is survivable only because nothing deployed could make
 *     one: there is no edit screen, so the policy has been unexercised.
 *   - **Deletion was allowed**, contrary to the brief. `notes_delete` admitted
 *     Admin and the author, and `authenticated` held table-wide DELETE.
 *
 * Two narrowings come with it, both of the same kind as 0434's:
 *
 *   - `authenticated` held UPDATE on **all seventeen** columns of `notes`,
 *     `client_id`, `staff_id`, `staff_name`, `id`, `created_at` and `ts`
 *     among them. An edit could therefore move a note to a different client
 *     or re-attribute it to a different colleague, and the version history
 *     would faithfully record it having happened. The grant now names the six
 *     fields an edit is about, plus the two this migration adds.
 *   - DELETE goes, policy and grant both. "Nobody deletes" is not a rule a
 *     policy can express while the grant is there, because a policy decides
 *     *which rows* and the grant decides *whether at all*.
 *
 * `note_events` keys on `note_id` and deliberately carries **no client_id**.
 * `verify_records_request` asks the catalog for every table holding one and
 * requires each to be in a client's records bundle or on a written list of
 * exclusions - so a `client_id` here would force a decision about what a
 * client is owed that the brief does not make. The note it belongs to carries
 * the client, nothing deletes notes any more, so the path always resolves,
 * and `team_file_events` keys on its file the same way.
 */

-- Tolerates the old code: nothing deployed updates or deletes a note. Every
-- `from("notes")` in the repository is an insert or a select - there is no
-- edit screen yet, which is why an edit leaving no trace had never cost
-- anything. So the narrowed UPDATE grant and the removed DELETE cannot refuse
-- a write the live code makes, whichever order the two go out in.

-- ── the two columns a withdrawal needs ─────────────────────────

alter table public.notes
  add column if not exists in_error_at timestamptz,
  add column if not exists in_error_by uuid references public.staff(id);

comment on column public.notes.in_error_at is
  'When this note was marked entered in error. Hidden from the timeline and '
  'from reports, kept on file. Null for a note that stands.';

-- ── the log ────────────────────────────────────────────────────

create table if not exists public.note_events (
  id          uuid primary key default gen_random_uuid(),
  seq         bigserial not null,
  at          timestamptz not null default now(),
  note_id     uuid references public.notes(id) on delete cascade,
  note_type   text not null default '',
  action      text not null,
  changes     jsonb not null default '{}'::jsonb,
  staff_id    uuid references public.staff(id) on delete set null,
  staff_name  text not null default '',
  constraint note_events_action_check
    check (action = any (array['Edited', 'Entered in error', 'Put back']))
);

create index if not exists note_events_note_idx on public.note_events (note_id, seq desc);

/*
 * The two foreign keys, stated again for a database where the table already
 * exists - `create table if not exists` above leaves an existing one alone.
 *
 * The cascade is what the verify suite asked for. Nothing in the practice can
 * delete a note any more, but the *fixtures* can: they run as the owner, so
 * the grant does not stop them, and `verify_activity` and
 * `verify_no_warrant_in_prose` both write a note, read it and delete it.
 * Both failed on the first run of the suite after this migration with "update
 * or delete on table notes violates foreign key constraint" - a new table
 * tripping fixtures that have nothing to do with it, which is the reason the
 * whole suite is run rather than the one new script.
 *
 * `team_file_events` deliberately keeps *no* key to its file, because a team
 * file can be removed and its log has to outlive the removal and say so.
 * Notes have no such action, so a note that truly ceases to exist should not
 * leave its history behind with nothing to point at.
 */
alter table public.note_events drop constraint if exists note_events_note_id_fkey;
alter table public.note_events
  add constraint note_events_note_id_fkey
  foreign key (note_id) references public.notes(id) on delete cascade;

alter table public.note_events drop constraint if exists note_events_staff_id_fkey;
alter table public.note_events
  add constraint note_events_staff_id_fkey
  foreign key (staff_id) references public.staff(id) on delete set null;

alter table public.note_events enable row level security;

/*
 * A log line is readable by whoever can read the note it is about.
 *
 * The nested select runs under `notes`' own read policy, so this needs no
 * copy of the visible_roles rule and cannot drift from it. A note entered in
 * error is invisible to everybody but Admin, so its history is too - the one
 * seat that can put it back is the one seat that can see what it is putting
 * back.
 */
drop policy if exists note_events_read on public.note_events;
create policy note_events_read on public.note_events
  for select to authenticated
  using (
    (select public.is_admin())
    or exists (select 1 from public.notes n where n.id = note_events.note_id)
  );

-- Nobody writes the log by hand, Admin included: there is no insert, update
-- or delete policy, and the trigger that writes it is security definer.
-- Supabase grants a new table to authenticated, so the grant is taken back
-- rather than assumed absent.
revoke all on public.note_events from authenticated;
grant select on public.note_events to authenticated;

/*
 * And it refuses the system account, like every other table (0295).
 *
 * There is no insert, update or delete policy here, so an automated account
 * could not write to it anyway - but `verify_system_account` asks the rule of
 * every table rather than of a list, and a table that answers "no policy at
 * all" is not the same answer as "refuses the system account". It found this
 * one the first time the suite ran after the migration.
 */
select public.apply_system_read_only('public.note_events'::regclass);

-- ── what an edit records ───────────────────────────────────────

/**
 * Writes the history, and gives a withdrawal its own word.
 *
 * The six watched fields are exactly the six the UPDATE grant allows, so a
 * field that can be changed is a field that is recorded, by construction
 * rather than by two lists being kept in step by hand.
 *
 * A withdrawal is not an edit. It would otherwise read as
 * `in_error_at: from null to a timestamp`, and what the practice needs on the
 * screen is "Entered in error".
 */
create or replace function public.note_log()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_changes jsonb := '{}'::jsonb;
  v_me      uuid  := public.current_staff_id();
  v_name    text;
  v_action  text;
begin
  select name into v_name from public.staff where id = v_me;

  -- The withdrawal first, because it is the one that is not an edit.
  if new.in_error_at is distinct from old.in_error_at then
    v_action := case when new.in_error_at is null then 'Put back' else 'Entered in error' end;
    insert into public.note_events (note_id, note_type, action, staff_id, staff_name)
    values (new.id, new.type, v_action, v_me, coalesce(v_name, ''));
    return new;
  end if;

  if new.text is distinct from old.text then
    v_changes := v_changes || jsonb_build_object('text',
      jsonb_build_object('from', old.text, 'to', new.text));
  end if;
  if new.at is distinct from old.at then
    v_changes := v_changes || jsonb_build_object('at',
      jsonb_build_object('from', old.at, 'to', new.at));
  end if;
  if new.type is distinct from old.type then
    v_changes := v_changes || jsonb_build_object('type',
      jsonb_build_object('from', old.type, 'to', new.type));
  end if;
  if new.category is distinct from old.category then
    v_changes := v_changes || jsonb_build_object('category',
      jsonb_build_object('from', old.category, 'to', new.category));
  end if;
  if new.method is distinct from old.method then
    v_changes := v_changes || jsonb_build_object('method',
      jsonb_build_object('from', old.method, 'to', new.method));
  end if;
  if new.visible_roles is distinct from old.visible_roles then
    v_changes := v_changes || jsonb_build_object('visible_roles',
      jsonb_build_object('from', to_jsonb(old.visible_roles), 'to', to_jsonb(new.visible_roles)));
  end if;

  -- An update that changed none of the six is not an edit and gets no line.
  if v_changes <> '{}'::jsonb then
    insert into public.note_events (note_id, note_type, action, changes, staff_id, staff_name)
    values (new.id, new.type, 'Edited', v_changes, v_me, coalesce(v_name, ''));
  end if;

  return new;
end
$function$;

drop trigger if exists notes_are_logged on public.notes;
create trigger notes_are_logged
  after update on public.notes
  for each row execute function public.note_log();

-- ── nobody deletes ─────────────────────────────────────────────

drop policy if exists notes_delete on public.notes;
revoke delete on public.notes from authenticated;

-- ── an edit is about six fields, and no others ─────────────────

revoke update on public.notes from authenticated;
grant update (text, at, type, category, method, visible_roles, in_error_at, in_error_by)
  on public.notes to authenticated;

-- ── entered in error leaves the record ─────────────────────────

/*
 * A withdrawn note leaves every other seat's reach, and stays in reach of
 * the two who may undo it: its author, and Admin.
 *
 * **A row cannot be updated into invisibility.** The first version of this
 * excluded a withdrawn note from everybody but Admin, and the author could
 * then not withdraw their own note at all: Postgres refused the update with
 * "new row violates row-level security policy", because the row the update
 * produced would not have been visible to the seat producing it. Which is
 * exactly the thing the brief asks the author to be able to do, and it failed
 * in a sentence that says nothing about the real cause. A plain correction by
 * the same seat worked, so the fault looked like it was about who rather than
 * about what, and it took isolating the clause to see it.
 *
 * So the policy keeps the author in, and the *timeline* does the hiding: the
 * client record draws the live notes and puts the withdrawn ones behind a
 * count, so the default view is clean for everybody while whoever made the
 * mistake can still find it and put it back. Every other seat loses the row
 * entirely, which is what "hidden" has to mean for it to be worth anything.
 *
 * None of this reaches a reader running as the service role, and one exists:
 * `lib/report-drafts.ts` builds a draft with an admin client. That half is
 * done in the query, because RLS is not a rule the service role is subject
 * to, and a report is exactly where a note nobody meant to write must not
 * appear.
 */
drop policy if exists notes_read on public.notes;
create policy notes_read on public.notes
  for select to authenticated
  using (
    (select public.is_admin())
    or (
      (select public.is_active_staff())
      and (select public.current_staff_role()) = any (visible_roles)
      and (in_error_at is null or staff_id = (select public.current_staff_id()))
    )
  );
