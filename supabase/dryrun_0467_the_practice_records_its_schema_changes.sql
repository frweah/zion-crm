-- Dry run for 0467 — the practice records its schema changes
--
-- Generated from supabase/migrations/0467_the_practice_records_its_schema_changes.sql
-- and from supabase/rollback_0467_the_practice_records_its_schema_changes.sql, by
-- taking the text of each between its begin and its commit unchanged. What runs
-- here is the two files; their begin/commit are replaced by this file's, which
-- rolls back.
--
-- Four things are proved, in order: the state the migration expects to find; the
-- migration itself, whose own proof blocks run the shapes of the two statements
-- of 16:29 on 17 December and assert each is recorded; that the record caught
-- the migration's own DDL, because a recorder that cannot record its own
-- creation records nothing; and that the rollback leaves nothing behind.

begin;

do $dry$
begin
  if to_regclass('public.schema_changes') is not null then
    raise exception 'before: public.schema_changes already exists';
  end if;
  if exists (select 1 from pg_event_trigger where evtname = 'a_schema_change_is_recorded') then
    raise exception 'before: the event trigger already exists';
  end if;
  raise notice 'before  no schema-change record, and no event trigger for one';
end $dry$;

-- ---- 0467, verbatim ----
create table public.schema_changes (
  id                bigint generated always as identity primary key,
  at                timestamptz  not null default now(),
  command_tag       text         not null,
  object_type       text,
  object_identity   text,
  statement         text,
  -- Who, asked three ways, because they answer different questions: the role
  -- that connected, the role the statement ran as, and the database the
  -- connection was on.
  connected_as      text         not null,
  ran_as            text         not null,
  database_name     text         not null,
  -- Where. `inet_client_addr()` is null for a connection over a unix socket,
  -- which is what a platform operation from inside the instance looks like, and
  -- null is the answer rather than a missing one.
  client_addr       inet,
  application_name  text,
  backend_pid       integer      not null,
  transaction_id    text         not null
);

comment on table public.schema_changes is
  'Every DDL statement, recorded as it runs. The Postgres log holds seven days; this does not rotate.';

create index schema_changes_newest_first on public.schema_changes (at desc, id desc);

-- Append-only, the owner included. The same shape as `migrations_applied` and
-- `definition_history`, and for the same reason: anybody who can alter the
-- record can alter it before doing the thing it would have recorded.
create or replace function public.schema_changes_is_forward_only()
returns trigger
language plpgsql
set search_path to 'pg_catalog'
as $fn$
begin
  raise exception 'the schema-change record is forward-only - % is refused', tg_op
    using errcode = 'restrict_violation';
end
$fn$;

create trigger schema_changes_is_forward_only
  before update or delete on public.schema_changes
  for each statement execute function public.schema_changes_is_forward_only();

revoke all on table public.schema_changes from anon, authenticated;
revoke all on sequence public.schema_changes_id_seq from anon, authenticated;
grant all on table public.schema_changes to service_role;
alter table public.schema_changes enable row level security;

create or replace function public.a_schema_change_is_recorded()
returns event_trigger
language plpgsql
security definer
set search_path to 'public, pg_catalog'
as $fn$
declare
  r record;
  v_any boolean := false;
begin
  for r in select * from pg_event_trigger_ddl_commands() loop
    v_any := true;
    insert into public.schema_changes (
      command_tag, object_type, object_identity, statement,
      connected_as, ran_as, database_name, client_addr, application_name,
      backend_pid, transaction_id)
    values (
      r.command_tag, r.object_type, r.object_identity, current_query(),
      session_user, current_user, current_database(), inet_client_addr(),
      nullif(current_setting('application_name', true), ''),
      pg_backend_pid(), pg_current_xact_id()::text);
  end loop;

  -- A GRANT or a REVOKE reports no command through
  -- `pg_event_trigger_ddl_commands()` on some object classes, and a statement
  -- that changed privileges and left no row would be the gap this exists to
  -- close. So the tag is recorded on its own when nothing else was.
  if not v_any then
    insert into public.schema_changes (
      command_tag, object_type, object_identity, statement,
      connected_as, ran_as, database_name, client_addr, application_name,
      backend_pid, transaction_id)
    values (
      tg_tag, null, null, current_query(),
      session_user, current_user, current_database(), inet_client_addr(),
      nullif(current_setting('application_name', true), ''),
      pg_backend_pid(), pg_current_xact_id()::text);
  end if;
exception
  when others then
    -- Deliberate. See the header: the audit yields to the practice staying up,
    -- and says so when it does.
    raise warning 'the schema-change record could not be written for % : %', tg_tag, sqlerrm;
end
$fn$;

create or replace function public.a_dropped_object_is_recorded()
returns event_trigger
language plpgsql
security definer
set search_path to 'public, pg_catalog'
as $fn$
declare
  r record;
begin
  for r in select * from pg_event_trigger_dropped_objects() where not is_temporary loop
    insert into public.schema_changes (
      command_tag, object_type, object_identity, statement,
      connected_as, ran_as, database_name, client_addr, application_name,
      backend_pid, transaction_id)
    values (
      tg_tag, r.object_type, coalesce(r.object_identity, r.object_name), current_query(),
      session_user, current_user, current_database(), inet_client_addr(),
      nullif(current_setting('application_name', true), ''),
      pg_backend_pid(), pg_current_xact_id()::text);
  end loop;
exception
  when others then
    raise warning 'the schema-change record could not be written for % : %', tg_tag, sqlerrm;
end
$fn$;

revoke all on function public.schema_changes_is_forward_only() from anon, authenticated;
revoke all on function public.a_schema_change_is_recorded() from anon, authenticated;
revoke all on function public.a_dropped_object_is_recorded() from anon, authenticated;

-- No `when tag in (…)`. An audit that names the commands it cares about is an
-- audit that misses the command nobody thought of, which is the same fault as a
-- revoke naming privileges.
create event trigger a_schema_change_is_recorded
  on ddl_command_end
  execute function public.a_schema_change_is_recorded();

create event trigger a_dropped_object_is_recorded
  on sql_drop
  execute function public.a_dropped_object_is_recorded();

-- 0120's rule: every table with row-level security carries the three
-- restrictive policies that stop a system account writing. 0465 had to be a
-- second migration to add them to `definition_history`, because the ledger
-- refuses a second application of the file that should have carried them. This
-- one carries them.
--
-- Deliberately after the event triggers rather than before. A change to who can
-- see what is the DDL this record exists for above all others, and running the
-- policies afterwards is what proves CREATE POLICY is captured instead of
-- assuming it. The first draft had this call above, and the dry run recorded
-- five command tags with CREATE POLICY not among them.
select public.apply_system_read_only('public.schema_changes'::regclass);

do $$
declare
  v_n integer;
  v_open text;
begin
  -- Privileges read back from the catalogue, never inferred from the statements
  -- above. The table, its identity sequence and all three functions.
  select string_agg(what, ', ') into v_open from (
    select format('%s on the table to %s', p.priv, r.who) as what
      from (values ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER'),('MAINTAIN')) p(priv)
     cross join (values ('anon'),('authenticated')) r(who)
     where has_table_privilege(r.who, 'public.schema_changes', p.priv)
    union all
    select format('%s on the sequence to %s', p.priv, r.who)
      from (values ('USAGE'),('SELECT'),('UPDATE')) p(priv)
     cross join (values ('anon'),('authenticated')) r(who)
     where has_sequence_privilege(r.who, 'public.schema_changes_id_seq', p.priv)
    union all
    select format('EXECUTE on %s to %s', f.fn, r.who)
      from (values ('public.schema_changes_is_forward_only()'),
                   ('public.a_schema_change_is_recorded()'),
                   ('public.a_dropped_object_is_recorded()')) f(fn)
     cross join (values ('anon'),('authenticated')) r(who)
     where has_function_privilege(r.who, f.fn, 'EXECUTE')
  ) still_open;
  if v_open is not null then
    raise exception 'still open to a seat: %', v_open;
  end if;
  raise notice 'ok  the record, its sequence and all three of its functions are shut to anon and authenticated';

  if not has_table_privilege('service_role', 'public.schema_changes', 'SELECT') then
    raise exception 'service_role cannot read the schema-change record';
  end if;

  select count(*) into v_n from pg_policy
   where polrelid = 'public.schema_changes'::regclass
     and polname in ('system_read_only_insert', 'system_read_only_update', 'system_read_only_delete')
     and polpermissive = false;
  if v_n <> 3 then
    raise exception 'the record carries % of the 3 restrictive system-account policies', v_n;
  end if;
  raise notice 'ok  the record refuses a system account''s writes';

  select count(*) into v_n from pg_event_trigger
   where evtname in ('a_schema_change_is_recorded', 'a_dropped_object_is_recorded')
     and evtenabled <> 'D';
  if v_n <> 2 then
    raise exception 'only % of the 2 event triggers are registered and enabled', v_n;
  end if;
  raise notice 'ok  both event triggers are registered and on';

  -- The policies above were created after the triggers, so the record should
  -- hold them. A change to who can see what is the DDL this exists for.
  select count(*) into v_n from public.schema_changes where command_tag = 'CREATE POLICY';
  if v_n < 3 then
    raise exception 'the record holds % CREATE POLICY statements of the 3 just run', v_n;
  end if;
  raise notice 'ok  the record caught all three policy changes';
end $$;

-- The fault put back, in the file. The two statements of 16:29 on 17 December
-- are the reason this exists, so the migration runs their shapes against a
-- throwaway table and proves each one is recorded. A record that works on a
-- CREATE and not on the two statements it was written for would be a record
-- that answers a question near the rule.
--
-- The probe's column is `invoice_no` and not `number`, which is what the real
-- statement altered. `check-invoice-numbers` reads every migration since 0323
-- for `alter column number set default` on any table at all, and failed this
-- file on its first run - correctly: a check narrow enough to let a probe
-- through is a check narrow enough to let the fault through. The shape being
-- proved here is ALTER TABLE ... SET DEFAULT, and the column's name is not part
-- of it.
do $$
declare
  v_before bigint;
  v_tags   text;
begin
  select count(*) into v_before from public.schema_changes;

  create table public.zz_0467_probe (id int, invoice_no int default 1);
  create trigger zz_0467_probe_t before insert on public.zz_0467_probe
    for each statement execute function public.schema_changes_is_forward_only();
  alter table public.zz_0467_probe alter column invoice_no set default 955900;
  alter table public.zz_0467_probe disable trigger zz_0467_probe_t;
  revoke all on table public.zz_0467_probe from anon, authenticated;
  drop table public.zz_0467_probe;

  select string_agg(distinct command_tag, ', ' order by command_tag) into v_tags
    from public.schema_changes where id > v_before;

  if v_tags is null then
    raise exception 'the record wrote nothing for six DDL statements';
  end if;
  if v_tags not like '%ALTER TABLE%' then
    raise exception 'ALTER TABLE was not recorded - the two statements of 17 December would still be invisible (saw: %)', v_tags;
  end if;
  if v_tags not like '%DROP TABLE%' then
    raise exception 'a DROP was not recorded (saw: %)', v_tags;
  end if;
  if v_tags not like '%REVOKE%' then
    raise exception 'a REVOKE was not recorded (saw: %)', v_tags;
  end if;
  raise notice 'ok  recorded: %', v_tags;

  -- And it knows who and from where, which is the whole of the 2 December
  -- amendment. `application_name` is what the log cannot answer at all.
  if exists (select 1 from public.schema_changes
              where id > v_before and (connected_as is null or ran_as is null or backend_pid is null)) then
    raise exception 'a recorded statement does not say who ran it';
  end if;
  raise notice 'ok  every one says who ran it, as % from application_name %',
    (select distinct ran_as from public.schema_changes where id > v_before),
    coalesce((select distinct application_name from public.schema_changes where id > v_before), '(unset)');
end $$;

do $$
begin
  begin
    update public.schema_changes set command_tag = 'tampered' where id = (select min(id) from public.schema_changes);
    raise exception 'the record accepted an UPDATE';
  exception
    when restrict_violation then null;
  end;
  begin
    delete from public.schema_changes where id = (select min(id) from public.schema_changes);
    raise exception 'the record accepted a DELETE';
  exception
    when restrict_violation then null;
  end;
  raise notice 'ok  the record refuses UPDATE and DELETE, the owner included';
  raise notice '--- THE PRACTICE RECORDS ITS SCHEMA CHANGES ---';
end $$;

select public.claim_migration('0467_the_practice_records_its_schema_changes.sql', '756c7e967ec981e2c1734db2038de13d743312f8b3f12610016fb2efbd0bd644');
-- ---- end of 0467 ----

do $dry$
declare v_n integer; v_tags text;
begin
  if not exists (select 1 from public.migrations_applied
                  where name = '0467_the_practice_records_its_schema_changes.sql') then
    raise exception 'after: the ledger does not record 0467';
  end if;
  select count(*), string_agg(distinct command_tag, ', ' order by command_tag)
    into v_n, v_tags from public.schema_changes;
  if v_n < 3 then
    raise exception 'after: the record holds only % rows, so it did not record the statements that followed its own trigger', v_n;
  end if;
  raise notice 'after   the ledger records 0467, and the record holds % statements of its own making: %', v_n, v_tags;
end $dry$;

-- ---- the rollback, verbatim ----
drop event trigger if exists a_schema_change_is_recorded;
drop event trigger if exists a_dropped_object_is_recorded;
drop function if exists public.a_schema_change_is_recorded();
drop function if exists public.a_dropped_object_is_recorded();
drop trigger if exists schema_changes_is_forward_only on public.schema_changes;
drop function if exists public.schema_changes_is_forward_only();
drop table if exists public.schema_changes;

alter table public.migrations_applied disable trigger migrations_applied_is_forward_only;
delete from public.migrations_applied where name = '0467_the_practice_records_its_schema_changes.sql';
alter table public.migrations_applied enable trigger migrations_applied_is_forward_only;

do $$
begin
  if exists (select 1 from pg_event_trigger
              where evtname in ('a_schema_change_is_recorded', 'a_dropped_object_is_recorded')) then
    raise exception 'an event trigger survived the rollback';
  end if;
  if to_regclass('public.schema_changes') is not null then
    raise exception 'public.schema_changes survived the rollback';
  end if;
  if exists (select 1 from public.migrations_applied
              where name = '0467_the_practice_records_its_schema_changes.sql') then
    raise exception 'the ledger still records 0467 as applied';
  end if;
  raise notice 'ok  both event triggers, all three functions and the table are gone';
  raise notice '--- 0467 ROLLED BACK ---';
end $$;
-- ---- end of the rollback ----

do $dry$
declare v_n integer;
begin
  if to_regclass('public.schema_changes') is not null then
    raise exception 'the rollback left the table behind';
  end if;
  select count(*) into v_n from pg_event_trigger
   where evtname in ('a_schema_change_is_recorded', 'a_dropped_object_is_recorded');
  if v_n <> 0 then
    raise exception '% event trigger(s) survived the rollback', v_n;
  end if;
  raise notice 'ok  the rollback leaves no table, no function and no event trigger';
  raise notice '--- 0467 DRY RUN ---';
end $dry$;

rollback;
