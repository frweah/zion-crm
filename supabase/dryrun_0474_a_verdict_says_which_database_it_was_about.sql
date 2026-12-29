-- ════════════════════════════════════════════════════════════════════════════
-- Dry run of 0474_a_verdict_says_which_database_it_was_about.sql
--
-- Generated from the migration and its rollback, never typed beside them. One
-- transaction, rolled back at the end: the fault as it stands, the migration,
-- the rollback that puts the fault back, and the migration again.
-- ════════════════════════════════════════════════════════════════════════════

begin;

do $before$
declare v_n int;
begin
  select count(*) into v_n from information_schema.columns
   where table_schema = 'public' and table_name = 'practice_health' and column_name = 'at_migration';
  if v_n = 0 then
    raise notice 'before: a verdict carries nothing saying which database it was about';
  else
    raise notice 'before: the column is already there';
  end if;
end $before$;

-- ── 1. the migration ───────────────────────────────────────────────────────

alter table public.practice_health
  add column if not exists at_migration text;

comment on column public.practice_health.at_migration is
  'The content hash of the newest applied migration when this verdict was recorded. A verdict whose hash is not the ledger''s newest is about a database that has moved on.';

drop function if exists public.practice_health_summary();

CREATE OR REPLACE FUNCTION public.practice_health_summary()
 RETURNS TABLE(verify_at timestamp with time zone, verify_ok boolean, verify_detail text, verify_stale boolean, backup_at timestamp with time zone, backup_ok boolean, backup_detail text, graph_total integer, graph_expiring integer, graph_soonest timestamp with time zone, graph_failing integer, stale_count integer, billing_over_90 integer, billing_over_90_amount numeric, billing_oldest date, reports_due integer, reports_sent integer, reports_overdue integer, reports_oldest_unsent date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    (select h.at from public.practice_health h where h.kind = 'verify'),
    (select h.ok from public.practice_health h where h.kind = 'verify'),
    (select coalesce(h.detail, '') from public.practice_health h where h.kind = 'verify'),

    -- Whether the verdict is still about this database.
    --
    -- On 24 December 2026 the suite was recorded FAILING with four scripts
    -- named. The migration that made them fail was rolled back half an hour
    -- later and the record was never written again, so for four days the
    -- practice's own health said four scripts were failing in a database that
    -- had stopped existing - and it was read, and acted on, as current.
    --
    -- A verdict knows which database it was about: `at_migration` is the
    -- content hash of the newest applied migration at the moment it was
    -- recorded. If the ledger has moved since, the verdict is about something
    -- else. A verdict with no migration on it - every one written before this
    -- column existed - cannot be shown to be current, and says so rather than
    -- claiming to be.
    (select h.at_migration is distinct from (
            select m.content_hash from public.migrations_applied m
             order by m.recorded_at desc, m.name desc limit 1)
       from public.practice_health h where h.kind = 'verify'),

    (select h.at from public.practice_health h where h.kind = 'backup'),
    (select h.ok from public.practice_health h where h.kind = 'backup'),
    (select coalesce(h.detail, '') from public.practice_health h where h.kind = 'backup'),

    -- Graph: how many subscriptions, how many are stuck, the soonest to go,
    -- and how many last reported an error.
    --
    -- Six hours, not three days: the maximum lifetime Microsoft gives a mail
    -- subscription is 70 hours, so a three-day threshold is above the longest
    -- a healthy one can live and flags all of them, always. The renewer runs
    -- every quarter hour, so six hours left means twenty-four passes have gone
    -- by without it being renewed.
    (select count(*)::integer from public.microsoft_subscriptions),
    (select count(*)::integer from public.microsoft_subscriptions
      where expires_at < now() + interval '6 hours'),
    (select min(expires_at) from public.microsoft_subscriptions),
    (select count(*)::integer from public.microsoft_subscriptions
      where coalesce(last_error, '') <> ''),

    -- The Stale view's own count, from the same function the screen reads, so
    -- the email and the screen cannot disagree.
    (select count(*)::integer from public.billing_worklist() w where w.blocked),

    -- Submitted and not paid for more than ninety days: money the practice
    -- thinks it is owed and has heard nothing about.
    (select count(*)::integer from public.authorization_record a
      where a.submitted_on is not null and a.paid_on is null
        and a.submitted_on < public.practice_today() - 90),
    (select coalesce(sum(a.amount), 0) from public.authorization_record a
      where a.submitted_on is not null and a.paid_on is null
        and a.submitted_on < public.practice_today() - 90),
    (select min(a.submitted_on) from public.authorization_record a
      where a.submitted_on is not null and a.paid_on is null),

    -- Reports: waiting to go, gone, past their due date and not gone, and the
    -- period of the oldest that has not gone.
    (select count(*)::integer from public.client_reports r
      where r.status in ('Draft', 'Reviewed', 'Signed')),
    (select count(*)::integer from public.client_reports r where r.status = 'Sent'),
    (select count(*)::integer from public.client_reports r
      where r.status <> 'Sent' and r.due_on < public.practice_today()),
    (select min(r.period) from public.client_reports r where r.status <> 'Sent');
$function$
;

-- A drop takes the privileges with it. These are the ones it had: the owner
-- and the service role, and no seat - the Monday email runs as the service
-- role, and nothing on screen calls it.
revoke all on function public.practice_health_summary() from anon, authenticated;
grant execute on function public.practice_health_summary() to service_role;

-- ── proofs ──────────────────────────────────────────────────────────────────
do $proof$
declare
  v_newest text;
  v_stale boolean;
  v_acl text;
begin
  -- 1. The privileges the drop took away are back, read from the catalog and
  --    not from the lines above.
  select p.proacl::text into v_acl
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'practice_health_summary';
  if v_acl not like '%service_role=X%' then
    raise exception 'the summary came back without the service role''s execute: %', v_acl;
  end if;
  if v_acl like '%anon=X%' or v_acl like '%authenticated=X%' then
    raise exception 'the summary came back callable by a seat: %', v_acl;
  end if;
  raise notice 'ok  the summary is the owner''s and the service role''s, as it was: %', v_acl;

  -- 2. The verdict standing in the table right now was written before this
  --    column existed, so it carries no migration and must read as stale.
  select verify_stale into v_stale from public.practice_health_summary();
  if not v_stale then
    raise exception 'a verdict with no migration on it read as current';
  end if;
  raise notice 'ok  the verdict on file carries no migration and reads as stale';

  -- 3. Given the ledger's newest, it reads as current again. Written and read
  --    back inside this migration, which is rolled forward by the suite's own
  --    next run.
  select m.content_hash into v_newest from public.migrations_applied m
   order by m.recorded_at desc, m.name desc limit 1;
  update public.practice_health set at_migration = v_newest where kind = 'verify';
  select verify_stale into v_stale from public.practice_health_summary();
  if v_stale then
    raise exception 'a verdict carrying the ledger''s newest migration still read as stale';
  end if;
  raise notice 'ok  a verdict carrying the ledger''s newest migration reads as current';

  -- 4. And the fault put back: one character out and it is stale again.
  update public.practice_health set at_migration = 'zz' || v_newest where kind = 'verify';
  select verify_stale into v_stale from public.practice_health_summary();
  if not v_stale then
    raise exception 'a verdict naming a migration the ledger does not hold read as current';
  end if;
  raise notice 'ok  a verdict naming a migration the ledger does not hold reads as stale';

  -- Left as it honestly is: this migration is itself about to become the
  -- ledger's newest, so the verdict on file is about the database before it.
  update public.practice_health set at_migration = null where kind = 'verify';
end $proof$;

select public.claim_migration('0474_a_verdict_says_which_database_it_was_about.sql', '6087d0f6885a21b7b50b8646a84a97ec54c00d199ad533f849664bcc8f71f2db');


-- ── 2. the rollback ────────────────────────────────────────────────────────

set local zion.definition_return = 'public.practice_health_summary()';

drop function if exists public.practice_health_summary();

-- The summary as it stood before 0474, with no word on which database the
-- verdict was about.
CREATE OR REPLACE FUNCTION public.practice_health_summary()
 RETURNS TABLE(verify_at timestamp with time zone, verify_ok boolean, verify_detail text, backup_at timestamp with time zone, backup_ok boolean, backup_detail text, graph_total integer, graph_expiring integer, graph_soonest timestamp with time zone, graph_failing integer, stale_count integer, billing_over_90 integer, billing_over_90_amount numeric, billing_oldest date, reports_due integer, reports_sent integer, reports_overdue integer, reports_oldest_unsent date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    (select h.at from public.practice_health h where h.kind = 'verify'),
    (select h.ok from public.practice_health h where h.kind = 'verify'),
    (select coalesce(h.detail, '') from public.practice_health h where h.kind = 'verify'),
    (select h.at from public.practice_health h where h.kind = 'backup'),
    (select h.ok from public.practice_health h where h.kind = 'backup'),
    (select coalesce(h.detail, '') from public.practice_health h where h.kind = 'backup'),

    -- Graph: how many subscriptions, how many are stuck, the soonest to go,
    -- and how many last reported an error.
    --
    -- Six hours, not three days: the maximum lifetime Microsoft gives a mail
    -- subscription is 70 hours, so a three-day threshold is above the longest
    -- a healthy one can live and flags all of them, always. The renewer runs
    -- every quarter hour, so six hours left means twenty-four passes have gone
    -- by without it being renewed.
    (select count(*)::integer from public.microsoft_subscriptions),
    (select count(*)::integer from public.microsoft_subscriptions
      where expires_at < now() + interval '6 hours'),
    (select min(expires_at) from public.microsoft_subscriptions),
    (select count(*)::integer from public.microsoft_subscriptions
      where coalesce(last_error, '') <> ''),

    -- The Stale view's own count, from the same function the screen reads, so
    -- the email and the screen cannot disagree.
    (select count(*)::integer from public.billing_worklist() w where w.blocked),

    -- Submitted and not paid for more than ninety days: money the practice
    -- thinks it is owed and has heard nothing about.
    (select count(*)::integer from public.authorization_record a
      where a.submitted_on is not null and a.paid_on is null
        and a.submitted_on < public.practice_today() - 90),
    (select coalesce(sum(a.amount), 0) from public.authorization_record a
      where a.submitted_on is not null and a.paid_on is null
        and a.submitted_on < public.practice_today() - 90),
    (select min(a.submitted_on) from public.authorization_record a
      where a.submitted_on is not null and a.paid_on is null),

    -- Reports: waiting to go, gone, past their due date and not gone, and the
    -- period of the oldest that has not gone.
    (select count(*)::integer from public.client_reports r
      where r.status in ('Draft', 'Reviewed', 'Signed')),
    (select count(*)::integer from public.client_reports r where r.status = 'Sent'),
    (select count(*)::integer from public.client_reports r
      where r.status <> 'Sent' and r.due_on < public.practice_today()),
    (select min(r.period) from public.client_reports r where r.status <> 'Sent');
$function$
;

revoke all on function public.practice_health_summary() from anon, authenticated;
grant execute on function public.practice_health_summary() to service_role;

alter table public.practice_health drop column if exists at_migration;

alter table public.migrations_applied disable trigger user;
delete from public.migrations_applied
 where name = '0474_a_verdict_says_which_database_it_was_about.sql';
alter table public.migrations_applied enable trigger user;

do $back$
declare v_n int;
begin
  select count(*) into v_n from information_schema.columns
   where table_schema = 'public' and table_name = 'practice_health' and column_name = 'at_migration';
  if v_n <> 0 then
    raise exception 'the column is still there after the rollback';
  end if;
  perform public.practice_health_summary();
  raise notice 'rolled back: a verdict says nothing about which database it was about again';
end $back$;


-- ── 3. the migration again ─────────────────────────────────────────────────

alter table public.practice_health
  add column if not exists at_migration text;

comment on column public.practice_health.at_migration is
  'The content hash of the newest applied migration when this verdict was recorded. A verdict whose hash is not the ledger''s newest is about a database that has moved on.';

set local zion.definition_return = 'public.practice_health_summary()';

drop function if exists public.practice_health_summary();

CREATE OR REPLACE FUNCTION public.practice_health_summary()
 RETURNS TABLE(verify_at timestamp with time zone, verify_ok boolean, verify_detail text, verify_stale boolean, backup_at timestamp with time zone, backup_ok boolean, backup_detail text, graph_total integer, graph_expiring integer, graph_soonest timestamp with time zone, graph_failing integer, stale_count integer, billing_over_90 integer, billing_over_90_amount numeric, billing_oldest date, reports_due integer, reports_sent integer, reports_overdue integer, reports_oldest_unsent date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    (select h.at from public.practice_health h where h.kind = 'verify'),
    (select h.ok from public.practice_health h where h.kind = 'verify'),
    (select coalesce(h.detail, '') from public.practice_health h where h.kind = 'verify'),

    -- Whether the verdict is still about this database.
    --
    -- On 24 December 2026 the suite was recorded FAILING with four scripts
    -- named. The migration that made them fail was rolled back half an hour
    -- later and the record was never written again, so for four days the
    -- practice's own health said four scripts were failing in a database that
    -- had stopped existing - and it was read, and acted on, as current.
    --
    -- A verdict knows which database it was about: `at_migration` is the
    -- content hash of the newest applied migration at the moment it was
    -- recorded. If the ledger has moved since, the verdict is about something
    -- else. A verdict with no migration on it - every one written before this
    -- column existed - cannot be shown to be current, and says so rather than
    -- claiming to be.
    (select h.at_migration is distinct from (
            select m.content_hash from public.migrations_applied m
             order by m.recorded_at desc, m.name desc limit 1)
       from public.practice_health h where h.kind = 'verify'),

    (select h.at from public.practice_health h where h.kind = 'backup'),
    (select h.ok from public.practice_health h where h.kind = 'backup'),
    (select coalesce(h.detail, '') from public.practice_health h where h.kind = 'backup'),

    -- Graph: how many subscriptions, how many are stuck, the soonest to go,
    -- and how many last reported an error.
    --
    -- Six hours, not three days: the maximum lifetime Microsoft gives a mail
    -- subscription is 70 hours, so a three-day threshold is above the longest
    -- a healthy one can live and flags all of them, always. The renewer runs
    -- every quarter hour, so six hours left means twenty-four passes have gone
    -- by without it being renewed.
    (select count(*)::integer from public.microsoft_subscriptions),
    (select count(*)::integer from public.microsoft_subscriptions
      where expires_at < now() + interval '6 hours'),
    (select min(expires_at) from public.microsoft_subscriptions),
    (select count(*)::integer from public.microsoft_subscriptions
      where coalesce(last_error, '') <> ''),

    -- The Stale view's own count, from the same function the screen reads, so
    -- the email and the screen cannot disagree.
    (select count(*)::integer from public.billing_worklist() w where w.blocked),

    -- Submitted and not paid for more than ninety days: money the practice
    -- thinks it is owed and has heard nothing about.
    (select count(*)::integer from public.authorization_record a
      where a.submitted_on is not null and a.paid_on is null
        and a.submitted_on < public.practice_today() - 90),
    (select coalesce(sum(a.amount), 0) from public.authorization_record a
      where a.submitted_on is not null and a.paid_on is null
        and a.submitted_on < public.practice_today() - 90),
    (select min(a.submitted_on) from public.authorization_record a
      where a.submitted_on is not null and a.paid_on is null),

    -- Reports: waiting to go, gone, past their due date and not gone, and the
    -- period of the oldest that has not gone.
    (select count(*)::integer from public.client_reports r
      where r.status in ('Draft', 'Reviewed', 'Signed')),
    (select count(*)::integer from public.client_reports r where r.status = 'Sent'),
    (select count(*)::integer from public.client_reports r
      where r.status <> 'Sent' and r.due_on < public.practice_today()),
    (select min(r.period) from public.client_reports r where r.status <> 'Sent');
$function$
;

-- A drop takes the privileges with it. These are the ones it had: the owner
-- and the service role, and no seat - the Monday email runs as the service
-- role, and nothing on screen calls it.
revoke all on function public.practice_health_summary() from anon, authenticated;
grant execute on function public.practice_health_summary() to service_role;

-- ── proofs ──────────────────────────────────────────────────────────────────
do $proof$
declare
  v_newest text;
  v_stale boolean;
  v_acl text;
begin
  -- 1. The privileges the drop took away are back, read from the catalog and
  --    not from the lines above.
  select p.proacl::text into v_acl
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'practice_health_summary';
  if v_acl not like '%service_role=X%' then
    raise exception 'the summary came back without the service role''s execute: %', v_acl;
  end if;
  if v_acl like '%anon=X%' or v_acl like '%authenticated=X%' then
    raise exception 'the summary came back callable by a seat: %', v_acl;
  end if;
  raise notice 'ok  the summary is the owner''s and the service role''s, as it was: %', v_acl;

  -- 2. The verdict standing in the table right now was written before this
  --    column existed, so it carries no migration and must read as stale.
  select verify_stale into v_stale from public.practice_health_summary();
  if not v_stale then
    raise exception 'a verdict with no migration on it read as current';
  end if;
  raise notice 'ok  the verdict on file carries no migration and reads as stale';

  -- 3. Given the ledger's newest, it reads as current again. Written and read
  --    back inside this migration, which is rolled forward by the suite's own
  --    next run.
  select m.content_hash into v_newest from public.migrations_applied m
   order by m.recorded_at desc, m.name desc limit 1;
  update public.practice_health set at_migration = v_newest where kind = 'verify';
  select verify_stale into v_stale from public.practice_health_summary();
  if v_stale then
    raise exception 'a verdict carrying the ledger''s newest migration still read as stale';
  end if;
  raise notice 'ok  a verdict carrying the ledger''s newest migration reads as current';

  -- 4. And the fault put back: one character out and it is stale again.
  update public.practice_health set at_migration = 'zz' || v_newest where kind = 'verify';
  select verify_stale into v_stale from public.practice_health_summary();
  if not v_stale then
    raise exception 'a verdict naming a migration the ledger does not hold read as current';
  end if;
  raise notice 'ok  a verdict naming a migration the ledger does not hold reads as stale';

  -- Left as it honestly is: this migration is itself about to become the
  -- ledger's newest, so the verdict on file is about the database before it.
  update public.practice_health set at_migration = null where kind = 'verify';
end $proof$;

select public.claim_migration('0474_a_verdict_says_which_database_it_was_about.sql', '6087d0f6885a21b7b50b8646a84a97ec54c00d199ad533f849664bcc8f71f2db');


rollback;
