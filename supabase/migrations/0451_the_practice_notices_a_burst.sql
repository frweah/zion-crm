-- 0451 — the practice notices a burst
--
-- Item D of the render-loop brief (owner, 18 December 2026).
--
-- On 17 December one seat produced about ninety renders of a single page in a
-- minute, and on 18 December the same seat produced 953 reads over seven
-- minutes. Nobody was told either time. The only reason the first was found is
-- that somebody happened to be looking at the right minute, and the second was
-- found afterwards, by going back through the logs.
--
-- Nothing the practice keeps could have caught either. `access_log` holds 5
-- rows for 17 December and 12 for 18 December in total, because it records
-- particular events rather than traffic: asked across both bursts it answers
-- zero, and the zero means "this is not the kind of thing I record" rather
-- than "nothing happened".
--
-- So this samples the counters Postgres already keeps. It does NOT count
-- requests per seat: a per-seat counter would tax every page load the practice
-- ever does, forever, to catch something that has happened twice, and it is
-- not needed - the PostgREST logs carry the JWT, so once this says a burst is
-- running the logs say whose seat it is. That is how the 18 December seat was
-- named. This answers "go and look"; the logs answer "at whom".
--
-- It is deliberately not `pg_stat_statements`. That extension held an
-- exclusive lock for three hours on 30 November and took sign-ins, pg_cron and
-- PostgREST's schema cache down with it. Nothing here reads it.
--
-- Tolerates the old code: it adds a table, two functions and a scheduled job.
-- Nothing deployed reads or writes any of them, no screen queries them, and no
-- page's behaviour changes. Applied on its own it only starts recording.

begin;

-- ── what the counters said, every few minutes ──────────────
--
-- One row per watched table per sample. Deliberately narrow: a table name, a
-- number and a time. It holds nothing about a client, nothing about a seat and
-- nothing anybody could be identified by, which is why it can be read by any
-- signed-in seat without a second thought about who is looking.
create table if not exists public.read_rate_samples (
  relname    text        not null,
  reads      bigint      not null,
  taken_at   timestamptz not null default now(),
  primary key (relname, taken_at)
);

comment on table public.read_rate_samples is
  'Snapshots of pg_stat_user_tables read counters, taken every few minutes, so a burst can be seen rather than stumbled on (0451).';

alter table public.read_rate_samples enable row level security;

drop policy if exists read_rate_samples_read on public.read_rate_samples;
create policy read_rate_samples_read on public.read_rate_samples
  for select to authenticated
  using ((select public.is_active_staff()));

-- Nobody types into this table. It is written by a scheduled job running as
-- the job's own role, and a seat that could write to it could hide a burst by
-- writing a quiet number over a loud one.
drop policy if exists read_rate_samples_system_insert on public.read_rate_samples;
create policy read_rate_samples_system_insert on public.read_rate_samples
  for insert to authenticated with check (false);
drop policy if exists read_rate_samples_system_update on public.read_rate_samples;
create policy read_rate_samples_system_update on public.read_rate_samples
  for update to authenticated using (false) with check (false);
drop policy if exists read_rate_samples_system_delete on public.read_rate_samples;
create policy read_rate_samples_system_delete on public.read_rate_samples
  for delete to authenticated using (false);

revoke all on public.read_rate_samples from public;
grant select on public.read_rate_samples to authenticated;
grant select, insert, update, delete on public.read_rate_samples to service_role;

create index if not exists read_rate_samples_by_table
  on public.read_rate_samples (relname, taken_at desc);

-- ── the sample, and the alarm it raises ───────────────────
--
-- SECURITY DEFINER because `pg_stat_user_tables` is read as the caller and the
-- job runs as a role that is not a seat; and because the insert is refused to
-- every seat by the policies above, which is the point.
create or replace function public.sample_read_rates()
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_catalog', 'pg_temp'
as $$
declare
  v_written integer;
begin
  insert into public.read_rate_samples (relname, reads)
  select c.relname, s.seq_scan + coalesce(s.idx_scan, 0)
    from pg_stat_user_tables s
    join pg_class c on c.oid = s.relid
   where s.schemaname = 'public'
  on conflict (relname, taken_at) do nothing;

  get diagnostics v_written = row_count;

  -- Seven days is enough to see a pattern and short enough that this table
  -- never becomes the thing somebody has to prune by hand. `cron.job_run_details`
  -- is already that, and is already on the queue for it.
  delete from public.read_rate_samples where taken_at < now() - interval '7 days';

  return v_written;
end;
$$;

revoke all on function public.sample_read_rates() from public;
grant execute on function public.sample_read_rates() to service_role;

/**
 * Which tables are being read far faster than they usually are.
 *
 * Two conditions, and both have to hold. The multiple is what makes it mean
 * anything - a table read two thousand times in five minutes may be perfectly
 * normal for that table - and the floor is what stops a quiet table that
 * normally answers twice an hour from alarming the moment it answers thirty
 * times. Either test alone produces a check nobody trusts by the second week.
 */
create or replace function public.read_rate_alarm(
  p_floor      bigint  default 500,
  p_multiple   numeric default 10
)
returns table (relname text, reads_this_interval bigint, usual bigint, since timestamptz)
language sql
stable
security definer
set search_path to 'public', 'pg_catalog', 'pg_temp'
as $$
  with ranked as (
    select s.relname, s.reads, s.taken_at,
           lag(s.reads)    over (partition by s.relname order by s.taken_at) as prev_reads,
           lag(s.taken_at) over (partition by s.relname order by s.taken_at) as prev_at
      from public.read_rate_samples s
     where s.taken_at >= now() - interval '24 hours'
  ),
  deltas as (
    select r.relname, r.taken_at, r.prev_at,
           r.reads - r.prev_reads as delta
      from ranked r
     where r.prev_reads is not null
       and r.reads >= r.prev_reads          -- a counter that went backwards is a stats reset, not a burst
  ),
  latest as (
    select distinct on (d.relname) d.relname, d.delta, d.prev_at
      from deltas d
     order by d.relname, d.taken_at desc
  ),
  -- The usual rate is taken from every interval EXCEPT the one being judged.
  --
  -- Including it lets a burst inflate its own baseline, and the shorter the
  -- history the worse it is: with two intervals of 5 and 953, the median is
  -- 479 and the burst has to beat ten times itself to be noticed. The dry run
  -- caught this before it was applied - the verify script's fixture happened
  -- to carry five samples and passed, which is exactly how an off-by-a-median
  -- survives into production.
  numbered as (
    select d.*, row_number() over (partition by d.relname order by d.taken_at desc) as rn
      from deltas d
  ),
  usual as (
    select n.relname,
           coalesce(percentile_cont(0.5) within group (order by n.delta), 0)::bigint as median_delta
      from numbered n
     where n.rn > 1
     group by n.relname
  )
  select l.relname,
         l.delta::bigint,
         u.median_delta,
         l.prev_at
    from latest l
    join usual u on u.relname = l.relname
   where l.delta > p_floor
     and l.delta > (u.median_delta * p_multiple)
   order by l.delta desc;
$$;

revoke all on function public.read_rate_alarm(bigint, numeric) from public;
grant execute on function public.read_rate_alarm(bigint, numeric) to authenticated, service_role;

-- ── and somebody is actually told ─────────────────────────
--
-- Written onto the screen the practice already reads when something is wrong,
-- rather than a new screen nobody has a habit of opening. Authored by the
-- system account, because `problem_reports.staff_id` is not nullable and a
-- machine's finding must not arrive under a colleague's name.
--
-- One row per table per hour at most. An alarm that files the same thing every
-- five minutes for an afternoon is an alarm somebody turns off.
create or replace function public.tell_someone_about_a_burst()
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_catalog', 'pg_temp'
as $$
declare
  v_author uuid;
  v_filed  integer := 0;
  r        record;
begin
  select id into v_author from public.staff
   where is_system and name = 'Automated check' limit 1;

  if v_author is null then
    raise notice 'no system account to file under, so the burst is recorded as a sample only';
    return 0;
  end if;

  for r in select * from public.read_rate_alarm() loop
    if exists (
      select 1 from public.problem_reports
       where staff_id = v_author
         and what like 'Unusual read volume on ' || r.relname || '%'
         and created_at > now() - interval '1 hour'
    ) then
      continue;
    end if;

    insert into public.problem_reports (staff_id, screen, what)
    values (
      v_author,
      'Admin → System',
      format(
        'Unusual read volume on %s — %s reads since %s, against a usual %s. '
        || 'The PostgREST logs for that window say which seat.',
        r.relname, r.reads_this_interval, to_char(r.since, 'HH24:MI'), r.usual
      )
    );
    v_filed := v_filed + 1;
  end loop;

  return v_filed;
end;
$$;

revoke all on function public.tell_someone_about_a_burst() from public;
grant execute on function public.tell_someone_about_a_burst() to service_role;

-- ── every five minutes ────────────────────────────────────
--
-- In `v_expected` in verify_scheduler.sql in the same commit. A job scheduled
-- and left out of that roster has happened twice here, and both times the
-- suite failed every morning until somebody added the name.
select cron.schedule(
  'zion-read-rate',
  '*/5 * * * *',
  $$select public.sample_read_rates(); select public.tell_someone_about_a_burst();$$
);

commit;
