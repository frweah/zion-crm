/**
 * Team files — the drawer the team leaves reports in (owner, 2 December 2026).
 *
 * A monthly job-search report written for a counselor, an intake pack, the
 * billing summary for November: work one person makes and another person
 * needs. Until now it went by email, which means it is in one inbox and the
 * person who needs it next month cannot find it.
 *
 * Built the same way as a client's documents, deliberately, so nobody learns
 * two upload forms: the bytes go browser → storage, the row is recorded by a
 * server action, the types are a table rather than a list in a file, and
 * every write is logged by a trigger rather than by the screen.
 *
 * Four things it is not. It is not a client document - a report linked to a
 * client is linked for finding, and a document that belongs on a client's
 * record belongs on their record (which is why it is skipped from the records
 * request, see verify_records_request). It takes no audio and no images, so a
 * transcript or a recording cannot arrive here. Delete is Admin's. And a
 * warrant or voucher number typed into the name or the note is refused, by
 * the same function that refuses one in a note.
 *
 * Every refusal below is declared in the line the check reads.
 */

-- Tolerates the old code: every table here is new, so nothing deployed
-- writes to them. The warrant triggers and the append-only trigger cannot
-- reach a save the live code makes, in either order of going out.

-- ─────────────────────────────────────────────────────────────
-- The bucket
--
-- Its own, because neither of the others can hold these. The client-files
-- policies key off an attachments row, so an object with no row is refused;
-- staff-files is a personnel file, which is the person's and Admin's.
--
-- PDF, Word and Excel, and nothing else. "No transcripts or audio" is the
-- bucket's own mime list rather than a sentence on a screen - storage refuses
-- an .m4a before a byte of it moves, whatever any form happens to offer.
-- ─────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('team-files', 'team-files', false, 26214400, array[
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "zion read team files" on storage.objects;
create policy "zion read team files" on storage.objects
  for select to authenticated
  using (bucket_id = 'team-files' and public.is_active_staff());

drop policy if exists "zion write team files" on storage.objects;
create policy "zion write team files" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'team-files' and public.is_active_staff());

-- Removing the stored copy is Admin's, like the row. The delete in the screen
-- goes through the service role once the row delete has passed, as a client
-- document's does (0020), so this policy is the belt rather than the braces.
drop policy if exists "zion remove team files" on storage.objects;
create policy "zion remove team files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'team-files' and public.is_admin());

-- ─────────────────────────────────────────────────────────────
-- What kind of report it is
--
-- Data, not code. The owner named four; the fifth one somebody needs in March
-- is a row. check-quick-add is the lesson: a list of kinds written into a
-- file went stale within a month and nothing noticed.
-- ─────────────────────────────────────────────────────────────
create table if not exists public.team_file_categories (
  key        text primary key,
  label      text not null,
  detail     text not null default '',
  sort_order integer not null default 100,
  active     boolean not null default true
);

alter table public.team_file_categories enable row level security;

drop policy if exists team_file_categories_read on public.team_file_categories;
create policy team_file_categories_read on public.team_file_categories
  for select to authenticated using (public.is_active_staff());

drop policy if exists team_file_categories_write on public.team_file_categories;
create policy team_file_categories_write on public.team_file_categories
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

insert into public.team_file_categories (key, label, detail, sort_order) values
  ('Job search monthly', 'Job search monthly', 'A client''s month, written for their counselor.', 10),
  ('Intake',             'Intake',             'An intake pack or the paperwork behind one.', 20),
  ('Billing',            'Billing',            'A summary, a reconciliation, anything the month was invoiced from.', 30),
  ('Other',              'Other',              'Say what it is in the note.', 999)
on conflict (key) do update set
  label = excluded.label, detail = excluded.detail, sort_order = excluded.sort_order;

-- ─────────────────────────────────────────────────────────────
-- The drawer
--
-- `month` is the month the report is about, which is not the month it was
-- filed in - a November report written on 1 December belongs under November.
-- Held to the first of the month, as client_reports is (0260), so grouping a
-- list by month is a sort rather than a date_trunc on every read.
--
-- `client_id` is optional and is a pointer for finding, not a filing
-- decision. A billing monthly naming eleven people cannot be filed under one
-- of them.
-- ─────────────────────────────────────────────────────────────
create table if not exists public.team_files (
  id               uuid primary key default gen_random_uuid(),
  filename         text not null check (length(trim(filename)) > 0),
  storage_path     text not null unique,
  mime_type        text not null default '',
  size_bytes       bigint not null default 0,
  category         text not null references public.team_file_categories(key),
  month            date not null,
  client_id        uuid references public.clients(id) on delete set null,
  note             text not null default '',
  uploaded_by      uuid references public.staff(id) on delete set null,
  uploaded_by_name text not null default '',
  created_at       timestamptz not null default now(),
  constraint team_files_first_of_month check (month = date_trunc('month', month)::date)
);

comment on table public.team_files is
  'Reports the team leaves for each other: shared with every active staff member, removed by Admin only. Not a client record - a client link here is for finding.';

create index if not exists team_files_month on public.team_files (month desc, created_at desc);
create index if not exists team_files_client on public.team_files (client_id) where client_id is not null;

alter table public.team_files enable row level security;

-- Everybody active reads the drawer. That is the point of it.
drop policy if exists team_files_read on public.team_files;
create policy team_files_read on public.team_files
  for select to authenticated using ((select public.is_active_staff()));

-- Anybody active files one, under their own name. Nobody files under
-- somebody else's, including Admin: the log would then say the wrong thing.
drop policy if exists team_files_insert on public.team_files;
create policy team_files_insert on public.team_files
  for insert to authenticated
  with check (
    (select public.is_active_staff())
    and uploaded_by is not distinct from (select public.current_staff_id())
  );

-- Correcting the name, the month, the type or the note: whoever filed it, or
-- Admin. The same test the client documents use.
drop policy if exists team_files_update on public.team_files;
create policy team_files_update on public.team_files
  for update to authenticated
  using ((select public.is_admin()) or uploaded_by = (select public.current_staff_id()))
  with check ((select public.is_admin()) or uploaded_by = (select public.current_staff_id()));

-- Delete is Admin's (owner, 2 December 2026). A shared drawer anybody can
-- empty is a drawer nobody can rely on.
drop policy if exists team_files_delete on public.team_files;
create policy team_files_delete on public.team_files
  for delete to authenticated using ((select public.is_admin()));

revoke all on public.team_files from anon;
grant select, insert, update, delete on public.team_files to authenticated;
revoke all on public.team_file_categories from anon;
grant select on public.team_file_categories to authenticated;

-- ─────────────────────────────────────────────────────────────
-- A warrant number is not prose, here either
--
-- 0384's rule, on the two columns somebody types into. It reads the name and
-- the note; it cannot read inside a PDF, and the owner has accepted that
-- edge. Admin is exempt, as there: they may read warrants, so a name of
-- theirs that holds one tells nobody anything.
-- ─────────────────────────────────────────────────────────────
drop trigger if exists team_files_no_warrant_in_name on public.team_files;
create trigger team_files_no_warrant_in_name
  before insert or update on public.team_files
  for each row execute function public.prose_is_not_a_warrant('filename');

drop trigger if exists team_files_no_warrant_in_note on public.team_files;
create trigger team_files_no_warrant_in_note
  before insert or update on public.team_files
  for each row execute function public.prose_is_not_a_warrant('note');

-- ─────────────────────────────────────────────────────────────
-- Every upload logged
--
-- The owner asked for the upload; the log records the edit and the removal
-- too, because "who took that down" is the question a shared drawer actually
-- raises. A trigger rather than a line in the screen, for the reason
-- client_document_log gives: the screen will not be the only thing that ever
-- writes this table.
--
-- Read by every active staff member, unlike the client document log. That one
-- is Admin's because it quotes the filenames of restricted documents; nothing
-- in this drawer is restricted from anybody who can open the screen, so a log
-- they cannot read would only hide which of them removed something.
-- ─────────────────────────────────────────────────────────────
create table if not exists public.team_file_events (
  id         uuid primary key default gen_random_uuid(),
  seq        bigserial,
  at         timestamptz not null default now(),
  file_id    uuid,
  filename   text not null default '',
  category   text not null default '',
  month      date,
  action     text not null check (action in ('Added', 'Edited', 'Removed')),
  changes    jsonb not null default '{}'::jsonb,
  staff_id   uuid references public.staff(id) on delete set null,
  staff_name text not null default ''
);

comment on table public.team_file_events is
  'What has happened in Team files: filed, corrected or taken down, and by whom.';

create index if not exists team_file_events_recent on public.team_file_events (seq desc);

alter table public.team_file_events enable row level security;

drop policy if exists team_file_events_read on public.team_file_events;
create policy team_file_events_read on public.team_file_events
  for select to authenticated using ((select public.is_active_staff()));

revoke all on public.team_file_events from anon, authenticated;
grant select on public.team_file_events to authenticated;
select public.apply_system_read_only('team_file_events');

create or replace function public.team_file_events_append_only()
returns trigger language plpgsql as $$
begin
  raise exception 'The Team files log is a record; it is added to, never changed or removed.'
    using errcode = 'insufficient_privilege';
end;
$$;

drop trigger if exists team_file_events_append_only on public.team_file_events;
create trigger team_file_events_append_only
  before update or delete on public.team_file_events
  for each row execute function public.team_file_events_append_only();

create or replace function public.team_file_log()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  k_watched constant text[] := array['filename', 'month', 'category', 'client_id', 'note'];
  v_old     jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) else '{}'::jsonb end;
  v_new     jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) else '{}'::jsonb end;
  v_changes jsonb := '{}'::jsonb;
  v_key     text;
  v_row     public.team_files;
  v_me      uuid := public.current_staff_id();
  v_name    text;
begin
  v_row := case when tg_op = 'DELETE' then old else new end;

  if tg_op = 'UPDATE' then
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

  select name into v_name from public.staff where id = v_me;

  insert into public.team_file_events
    (file_id, filename, category, month, action, changes, staff_id, staff_name)
  values (v_row.id, coalesce(v_row.filename, ''), coalesce(v_row.category, ''), v_row.month,
          case tg_op when 'INSERT' then 'Added' when 'DELETE' then 'Removed' else 'Edited' end,
          v_changes, v_me, coalesce(v_name, 'the system'));
  return null;
end;
$$;

comment on function public.team_file_log is
  'Records a team file being filed, corrected or taken down, with who did it.';

revoke all on function public.team_file_log() from anon, public;

drop trigger if exists team_files_log on public.team_files;
create trigger team_files_log
  after insert or update or delete on public.team_files
  for each row execute function public.team_file_log();
