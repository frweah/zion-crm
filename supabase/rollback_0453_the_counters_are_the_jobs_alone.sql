-- Rollback of 0453 — the counters are the job's alone
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/rollback_0453_the_counters_are_the_jobs_alone.sql
--
-- Authored before 0453 is applied.
--
-- Read this before running it. 0453 is a security fix, and undoing it puts
-- back two things the suite failed: three elevated functions any signed-in
-- seat can call, and a table that does not refuse the system account's writes.
-- The suite will go red again the moment it runs, and it will be right.
--
-- There is almost never a reason to run this. If the grants somehow broke
-- something, the thing to find is what in the application is calling a
-- function only the scheduled job should call - because nothing is supposed
-- to, and a caller appearing is itself the finding. Put the grant back for an
-- hour if you must, and then take it away again.
--
-- The policies are restored as 0451 wrote them rather than left to
-- `apply_system_read_only`, so that running this really does return the
-- database to where it stood - a rollback that tidies while it reverses is a
-- rollback nobody can reason about at two in the morning.

begin;

grant execute on function public.sample_read_rates()              to anon, authenticated;
grant execute on function public.tell_someone_about_a_burst()     to anon, authenticated;
grant execute on function public.read_rate_alarm(bigint, numeric) to anon, authenticated;

grant insert, update, delete on public.read_rate_samples to anon, authenticated;

drop policy if exists system_read_only_insert on public.read_rate_samples;
drop policy if exists system_read_only_update on public.read_rate_samples;
drop policy if exists system_read_only_delete on public.read_rate_samples;

create policy read_rate_samples_system_insert on public.read_rate_samples
  for insert to authenticated with check (false);
create policy read_rate_samples_system_update on public.read_rate_samples
  for update to authenticated using (false) with check (false);
create policy read_rate_samples_system_delete on public.read_rate_samples
  for delete to authenticated using (false);

do $$
begin
  raise notice 'ROLLBACK OF 0453 COMPLETE — the three functions are callable by every seat again, and the suite will fail on it';
end $$;

commit;
