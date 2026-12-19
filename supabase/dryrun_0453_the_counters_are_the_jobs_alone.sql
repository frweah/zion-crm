-- 0453 — the counters are the job's alone
--
-- The suite failed 0451 twice, the same evening it was applied, and both
-- findings are real:
--
--   verify_portal_rls — elevated functions a signed-in user can call with no
--   check of who is calling: read_rate_alarm, sample_read_rates,
--   tell_someone_about_a_burst
--
--   verify_system_account — these tables do not refuse the system account's
--   writes - call apply_system_read_only on them: read_rate_samples
--
-- The first is the more interesting. 0451 said
-- `revoke all on function ... from public` and granted execute to
-- `service_role` only - and every one of the three came out callable by
-- `authenticated` anyway, because Supabase sets default privileges that grant
-- EXECUTE on new functions in `public` to `anon` and `authenticated`.
-- Revoking from PUBLIC does not touch a grant made to a named role. This
-- database has been bitten by the same shape before: a new view arrives
-- writable, and now a new function arrives callable.
--
-- What that meant in practice is that any signed-in seat could call
-- `tell_someone_about_a_burst()` and file problem reports under the system
-- account, and `sample_read_rates()` to write samples - the exact write the
-- table's policies were put there to refuse. Neither is a disaster, and both
-- are the kind of thing nobody would have found by reading the migration,
-- which is the argument for the suite rather than for more careful reading.
--
-- The fix is to take the grants away rather than to add a caller check.
-- Nothing in the application calls any of the three: the job does, and pg_cron
-- runs it as the job's owner. A function nobody may call needs no gate, and a
-- gate on a function that should not be reachable at all is the weaker of the
-- two answers.
--
-- Tolerates the old code: nothing deployed calls any of the three, and the
-- scheduled job is unaffected because it does not run as `authenticated`.

begin;
-- GENERATED from 0453. Do not edit: edit the migration and generate again.
do $$
begin
  if not has_function_privilege('authenticated', 'public.tell_someone_about_a_burst()', 'execute') then
    raise exception 'BEFORE: authenticated already cannot call it, so there is nothing to prove';
  end if;
  raise notice 'BEFORE: a signed-in seat can call all three - this is what the suite failed';
end $$;


revoke execute on function public.sample_read_rates()              from anon, authenticated;
revoke execute on function public.tell_someone_about_a_burst()     from anon, authenticated;
revoke execute on function public.read_rate_alarm(bigint, numeric) from anon, authenticated;

-- The table has the same disease as the functions, found while proving this
-- migration: 0451 said `revoke all ... from public` and granted SELECT, and
-- `authenticated` came out holding INSERT, UPDATE and DELETE anyway. The seat
-- was refused only because no permissive insert policy existed - true today,
-- and one permissive policy added for a good reason in a year's time would
-- quietly undo it. A grant that was never meant to exist is taken away rather
-- than left resting on the absence of something else.
revoke insert, update, delete on public.read_rate_samples from anon, authenticated;

-- The house helper, instead of the three policies 0451 hand-rolled. They said
-- the same thing, and saying it by hand is how the next table comes to say it
-- slightly differently - which is what `verify_system_account` is for.
drop policy if exists read_rate_samples_system_insert on public.read_rate_samples;
drop policy if exists read_rate_samples_system_update on public.read_rate_samples;
drop policy if exists read_rate_samples_system_delete on public.read_rate_samples;

select public.apply_system_read_only('public.read_rate_samples');

-- ── 1. the seats cannot call them any more ────────────────
do $$
declare r record;
begin
  for r in select unnest(array[
      'public.sample_read_rates()',
      'public.tell_someone_about_a_burst()',
      'public.read_rate_alarm(bigint, numeric)']) as f
  loop
    if has_function_privilege('authenticated', r.f, 'execute')
       or has_function_privilege('anon', r.f, 'execute') then
      raise exception 'AFTER 1: % is still callable by a seat', r.f;
    end if;
  end loop;
  raise notice 'AFTER 1: none of the three is callable by anon or authenticated';
end $$;

-- ── 2. AND THE JOB CAN STILL WRITE ────────────────────────
--
-- The condition the owner put on approving this, and the right one: this is
-- the same shape as the fault caught four hours ago on this very stream, where
-- a caller check written for seats would have silently refused the sweeps.
-- `apply_system_read_only` makes a table refuse the system account, and the
-- sampler's whole job is to write to it. If the job runs as anything the
-- helper now refuses, the alarm goes quiet and nothing says so - the worst
-- failure available to a thing whose only purpose is to speak up.
--
-- Proved by running as the job's own role, read from cron.job rather than
-- assumed, and counting the rows it wrote.
do $$
declare
  v_user  text;
  v_before bigint;
  v_after  bigint;
begin
  select username into v_user from cron.job where jobname = 'zion-read-rate';
  if v_user is null then
    raise exception 'AFTER 2: zion-read-rate is not scheduled, so there is no job role to test';
  end if;

  select count(*) into v_before from public.read_rate_samples;

  execute format('set local role %I', v_user);
  perform public.sample_read_rates();
  reset role;

  select count(*) into v_after from public.read_rate_samples;

  if v_after <= v_before then
    raise exception
      'AFTER 2: the job role % wrote nothing after the policy change - the alarm would have gone quiet', v_user;
  end if;
  raise notice 'AFTER 2: the job role % still wrote % samples after the policy change', v_user, v_after - v_before;
end $$;

-- ── 3. and a signed-in seat still cannot write one ────────
do $$
declare v_refused boolean := false;
begin
  begin
    set local role authenticated;
    insert into public.read_rate_samples (relname, reads) values ('zz_fixture_seat_write', 1);
    reset role;
  exception when others then
    reset role;
    v_refused := true;
  end;

  if not v_refused then
    raise exception 'AFTER 3: a signed-in seat wrote a sample, so a burst can be papered over';
  end if;
  raise notice 'AFTER 3: a signed-in seat is still refused when it tries to write a sample';

  -- And the helper's own policies are the ones in place now, named its way.
  if not exists (select 1 from pg_policy p join pg_class c on c.oid = p.polrelid
                  where c.relname = 'read_rate_samples' and p.polname = 'system_read_only_insert') then
    raise exception 'AFTER 4: apply_system_read_only did not leave its policies behind';
  end if;
  if exists (select 1 from pg_policy p join pg_class c on c.oid = p.polrelid
              where c.relname = 'read_rate_samples' and p.polname = 'read_rate_samples_system_insert') then
    raise exception 'AFTER 4: 0451''s hand-rolled policy is still there alongside the helper''s';
  end if;
  raise notice 'AFTER 4: the house policies replaced the hand-rolled ones rather than joining them';
end $$;


rollback;
