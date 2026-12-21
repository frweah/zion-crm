-- Forward-only by content hash
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/migrations/0462_forward_only_by_content_hash.sql
--
-- Owner, 21 December 2026: "Record every applied migration by name and hash;
-- refusal enforced in the database so a file whose hash is already recorded
-- cannot be applied again, whoever sends it. This is now the top item."
--
-- WHAT WENT WRONG WITHOUT IT. Re-running a migration does not re-run history -
-- almost every function here is `create or replace`, so applying an old file
-- again silently reverts every later version of everything it touches. That is
-- not hypothetical: it is written down as a standing hazard, and on 17 December
-- statements were applied for real that a rule like this would have refused.
-- Supabase's own migration history does not help, because it records only what
-- went in through the management API: 25 entries against 470 files.
--
-- WHERE THE REFUSAL ACTUALLY LIVES, which is the point of the ruling:
--
--   * **The primary key on `content_hash`.** This is the whole of the teeth. A
--     second application of the same bytes is refused by the table itself, so it
--     holds against `run-sql.mjs`, against the management API, against psql and
--     against a hand-typed INSERT. `claim_migration` only turns that refusal
--     into a sentence a person can act on.
--   * **The claim travels inside the file.** A runner that computed the hash
--     itself would be a rule that only one client keeps, and the ruling says
--     "whoever sends it". So the claim is the migration's own last statement
--     before `commit`, which also means it rolls back with a migration that
--     fails - a migration that did not apply must not be recorded as applied.
--   * **The ledger is forward-only.** A trigger refuses UPDATE and DELETE,
--     including to the owner. Without it the rule is advisory: anyone who can
--     re-apply a migration can first delete its row, and then the hash check is
--     theatre. Removing a row means dropping the trigger on purpose, which is a
--     decision in the audit log rather than a DELETE nobody sees.
--
-- WHAT IT DOES NOT DO. The database cannot read a file, so it cannot know that
-- the hash a migration claims is the hash of that migration. That half is
-- `check-migrations`, which recomputes it in `prebuild` on every build. The two
-- together are the rule; either alone is half of it. The hash is defined once,
-- in `scripts/migration-hash.mjs`: line endings normalised, because this repo
-- is CRLF here and LF on the builder, and the claim line itself excluded,
-- because a file cannot contain the hash of its own bytes.
--
-- THE 470 ALREADY APPLIED are recorded by `scripts/record-applied-migrations.mjs`,
-- run once after this. They are marked `backfilled` rather than `claimed`,
-- because what is known about them is only what they hash to today - not when
-- each went in, nor who sent it. Saying that in a column is better than a
-- ledger that implies a precision it does not have.
--
-- THE SCREENS THIS COULD BREAK: none. No screen, route or library file
-- mentions any of these objects - this is the first migration to create them.
-- Admin → System shows problem reports and health, and reads neither.
--
-- Tolerates the old code: nothing deployed reads or writes any of this, and the
-- only caller is a migration's own claim line.

begin;

create table public.migrations_applied (
  -- The hash is the key, not the name. A file renamed is the same migration;
  -- a file edited is a different one, and the ruling is about content.
  content_hash text primary key check (content_hash ~ '^[0-9a-f]{64}$'),
  name         text        not null check (length(name) between 1 and 200),
  -- When the row was written, which is always known and always true.
  recorded_at  timestamptz not null default now(),
  -- When the migration was applied, which for the four hundred and seventy that
  -- went in before this ledger existed is NOT known. Null says so. The
  -- alternative was to default it to the moment of the backfill, and then every
  -- refusal would have told a person those files were applied on 21 December -
  -- a column that lies quietly is worse than one that admits a gap.
  applied_at   timestamptz,
  -- Who sent it, in the three terms that answer "whoever sends it": the role,
  -- the address it came from and what the client called itself. `run-sql.mjs`
  -- and the management API arrive as different roles from different addresses,
  -- and a row that cannot say which is a row that cannot settle an argument.
  sent_by      text                 default current_user,
  sent_from    inet                 default inet_client_addr(),
  sent_via     text                 default current_setting('application_name', true),
  recorded     text        not null default 'claimed'
    check (recorded in ('claimed', 'backfilled')),
  -- A claimed row knows when and who; a backfilled one knows neither, and
  -- saying one thing in the recorded column and another in the columns beside it is
  -- a ledger stops being evidence.
  constraint migrations_applied_says_what_it_knows check (
    (recorded = 'claimed'     and applied_at is not null and sent_by is not null)
    or
    (recorded = 'backfilled'  and applied_at is null     and sent_by is null)
  )
);

comment on table public.migrations_applied is
  'Every migration applied to this database, by name and content hash. Forward-only: rows are never changed or removed.';

create index migrations_applied_by_name on public.migrations_applied (name);

alter table public.migrations_applied enable row level security;
-- No policy, deliberately. Nothing on a screen reads this, and a table with
-- RLS on and no policy answers every seat with no rows rather than an error.

create function public.migrations_applied_is_forward_only()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_catalog', 'pg_temp'
as $fn$
begin
  raise exception
    'The migration ledger is forward-only: rows are never changed or removed. To re-apply %, drop this trigger on purpose first.',
    coalesce(old.name, '(unknown)')
    using errcode = 'raise_exception';
end;
$fn$;

create trigger migrations_applied_is_forward_only
  before update or delete on public.migrations_applied
  for each row execute function public.migrations_applied_is_forward_only();

-- Both refusals have to name when a migration went in, and for a backfilled
-- one nobody knows. Written once rather than twice, because a sentence
-- duplicated is a sentence that gets fixed in one place.
create function public.when_it_went_in(p_applied_at timestamp with time zone)
returns text
language sql
immutable
set search_path to 'pg_catalog', 'pg_temp'
as $fn$
  select case
    when p_applied_at is null then 'before this ledger existed'
    else 'on ' || to_char(p_applied_at at time zone 'America/Denver', 'FMDay DD FMMonth YYYY')
  end;
$fn$;

create function public.claim_migration(p_name text, p_hash text)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_catalog', 'pg_temp'
as $fn$
declare
  v_when timestamptz;
  v_as   text;
begin
  if p_name is null or p_hash is null then
    raise exception 'A migration claims itself by name and hash; one of them is missing.';
  end if;

  -- The same bytes, already in. Named with the date and the name it went in
  -- under, because the usual cause is a file applied twice under two names.
  select a.applied_at, a.name into v_when, v_as
    from public.migrations_applied a where a.content_hash = p_hash;
  if found then
    raise exception
      '% was already applied % as %. Applying it again would revert every later version of what it replaces - add a new migration instead.',
      p_name, public.when_it_went_in(v_when), v_as
      using errcode = 'raise_exception';
  end if;

  -- The same name, different bytes: the file was edited after it was applied.
  -- Refused for the same reason, and said differently because the remedy is
  -- different - this one is somebody editing history rather than repeating it.
  select a.applied_at into v_when
    from public.migrations_applied a where a.name = p_name limit 1;
  if found then
    raise exception
      '% was applied % with different content. An applied migration is history: add a new one rather than editing it.',
      p_name, public.when_it_went_in(v_when)
      using errcode = 'raise_exception';
  end if;

  -- A claimed row knows when: it is being applied now. The column has no
  -- default on purpose, so that a row which does NOT know has to say so.
  insert into public.migrations_applied (content_hash, name, applied_at)
  values (p_hash, p_name, now());
end;
$fn$;

comment on function public.claim_migration(text, text) is
  'A migration''s own last statement before commit. Records it, and refuses bytes or a name already applied.';

-- Supabase's default privileges hand every new table and function in `public`
-- to `anon` and `authenticated`, and revoking from PUBLIC does not touch a
-- grant made to a named role. Nothing on a screen reads any of this, so all
-- three are closed to both seats and the privileges are read back from the
-- catalog below rather than inferred from these lines.
revoke all on table public.migrations_applied from anon, authenticated;
revoke execute on function public.claim_migration(text, text) from anon, authenticated;
revoke execute on function public.migrations_applied_is_forward_only() from anon, authenticated;
revoke execute on function public.when_it_went_in(timestamp with time zone) from anon, authenticated;
grant execute on function public.claim_migration(text, text) to service_role;

-- This migration claims itself: the first use of the rule is the migration that
-- makes it, which is also the only way to prove the claim line works before
-- anything depends on it.
select public.claim_migration('0462_forward_only_by_content_hash.sql', '1250608ed94d079e83d614a99cbb2a79682b4b88158e7b1151ce086cf830eb3d');

do $$
declare
  v_blocked boolean;
begin
  if to_regclass('public.migrations_applied') is null then
    raise exception 'The ledger is missing.';
  end if;

  -- The teeth, asked of the catalog rather than of the migration's own text.
  if not exists (
    select 1 from pg_constraint c
     where c.conrelid = 'public.migrations_applied'::regclass
       and c.contype = 'p'
       and (select array_agg(attname::text order by attnum) from pg_attribute
             where attrelid = c.conrelid and attnum = any (c.conkey)) = array['content_hash']
  ) then
    raise exception 'content_hash is not the primary key, so a repeat is refused by nothing.';
  end if;

  if not exists (
    select 1 from pg_trigger t
     where t.tgrelid = 'public.migrations_applied'::regclass
       and t.tgname = 'migrations_applied_is_forward_only'
       and not t.tgisinternal
  ) then
    raise exception 'The forward-only trigger is not on the ledger.';
  end if;

  -- And that it actually refuses, rather than merely existing.
  begin
    v_blocked := false;
    delete from public.migrations_applied where name = '0462_forward_only_by_content_hash.sql';
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'A row was deleted from a ledger that is supposed to be forward-only.';
  end if;

  if has_table_privilege('anon', 'public.migrations_applied', 'SELECT')
     or has_table_privilege('authenticated', 'public.migrations_applied', 'SELECT')
     or has_table_privilege('authenticated', 'public.migrations_applied', 'INSERT')
     or has_table_privilege('authenticated', 'public.migrations_applied', 'UPDATE')
     or has_table_privilege('authenticated', 'public.migrations_applied', 'DELETE') then
    raise exception 'The ledger is open to a signed-in seat.';
  end if;
  if has_function_privilege('anon', 'public.claim_migration(text,text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.claim_migration(text,text)', 'EXECUTE') then
    raise exception 'claim_migration is callable by a signed-in seat.';
  end if;
  if not has_function_privilege('service_role', 'public.claim_migration(text,text)', 'EXECUTE') then
    raise exception 'service_role cannot claim a migration.';
  end if;

  if not exists (select 1 from public.migrations_applied
                  where name = '0462_forward_only_by_content_hash.sql' and applied_at is not null) then
    raise exception 'This migration did not record itself, or recorded itself without a date.';
  end if;

  -- The constraint that keeps the two halves honest, exercised rather than read.
  begin
    v_blocked := false;
    insert into public.migrations_applied (content_hash, name, recorded, applied_at)
    values (repeat('f', 64), 'zz_a_backfilled_row_with_a_date.sql', 'backfilled', now());
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'A backfilled row was recorded with a date it cannot know.';
  end if;

  raise notice 'ok  the ledger refuses a repeat by its key, refuses a delete by its trigger, and is closed to every seat';
end $$;

commit;
