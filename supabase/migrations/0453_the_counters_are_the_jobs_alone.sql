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

commit;
