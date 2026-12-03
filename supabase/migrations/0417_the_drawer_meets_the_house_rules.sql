/**
 * Team files meets two house rules it was written without (2 December 2026).
 *
 * 0416 went out with its own checks green and the verify suite caught two
 * things no check in `prebuild` can see, because both are rules about every
 * table in the database rather than about this feature:
 *
 *   `verify_rls_evaluate_once` - a policy that calls `is_active_staff()`
 *   bare asks who you are once per row. Wrapped in a sub-select it is an
 *   InitPlan and runs once for the statement. `team_files` was written that
 *   way and `team_file_categories` was not, which is the kind of miss that
 *   comes of copying the interesting table and typing the dull one.
 *
 *   `verify_system_account` - every table a signed-in person can write must
 *   refuse the automation's own staff row. The drawer is for people: the
 *   agent has no business filing a report under its own name, and nothing
 *   deployed asks it to.
 *
 * Tolerates the old code: the only writer refused by anything here is the
 * system account, which nothing deployed asks to write these tables.
 */

-- ── asked once per statement, not once per row ───────────────
drop policy if exists team_file_categories_read on public.team_file_categories;
create policy team_file_categories_read on public.team_file_categories
  for select to authenticated using ((select public.is_active_staff()));

drop policy if exists team_file_categories_write on public.team_file_categories;
create policy team_file_categories_write on public.team_file_categories
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- ── the automation files nothing ─────────────────────────────
-- Restrictive policies, so they narrow what is already there rather than
-- opening anything. Staff are unaffected; the system account cannot write.
select public.apply_system_read_only('team_files');
select public.apply_system_read_only('team_file_categories');
