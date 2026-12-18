-- Rollback of 0450  One number can go the other way
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/rollback_0450_one_number_can_go_the_other_way.sql
--
-- Written before 0450 was applied, not after something went wrong (owner,
-- 18 December 2026). A rollback sketched under pressure at one in the
-- afternoon is a rollback nobody has read, and the migration it undoes is
-- always the one that is currently breaking a screen.
--
-- This is a forward migration like any other: it is applied, not reverted, and
-- if it is ever used it should be renamed into the numbered sequence so the
-- history reads in order. It is kept outside `supabase/migrations/` until then
-- so it does not take a number it may never need.
--
-- WHAT IT UNDOES. Everything 0450 added and nothing else. The practice-wide
-- switch, `org_settings.sms_provider` and `sms_provider()`, is not touched by
-- 0450 and is not touched here, so running this cannot change which carrier
-- the practice is on.
--
-- SAFE TO RUN BEFORE THE CODE IS BACK. `sms_provider_for` goes away, so any
-- deployed code still calling it fails its send and records the message as
-- Failed with the reason, which leaves it retryable - it does not send through
-- the wrong carrier. If the override code is live, push the revert first and
-- run this after; if the only thing applied is 0450 itself, this stands alone.
--
-- WHAT IS LOST. Any override rows. There is no way to keep them: the table is
-- the only place they exist. Before running this against a database that has
-- real overrides on it, read them out and keep them somewhere - they are a
-- handful of rows and somebody chose each one. They hold client phone numbers,
-- so wherever they are kept is not this repository.

begin;

-- The function first. While the table still exists, dropping this is the one
-- step that actually changes behaviour: every number goes back to the
-- practice-wide switch, which is what the practice did before 0450.
drop function if exists public.sms_provider_for(text);

-- Then the table, policies and grants with it.
drop table if exists public.sms_number_carrier;

commit;

-- Proof it is gone, printed rather than assumed. The database is the authority
-- on its own state, so this asks it rather than trusting that the statements
-- above did what they say.
do $$
declare
  v_fn  int;
  v_tbl int;
begin
  select count(*) into v_fn
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'sms_provider_for';

  select count(*) into v_tbl
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname = 'sms_number_carrier';

  if v_fn <> 0 or v_tbl <> 0 then
    raise exception 'ROLLBACK OF 0450 INCOMPLETE: % function(s), % table(s) left', v_fn, v_tbl;
  end if;

  raise notice 'ROLLBACK OF 0450 COMPLETE: sms_provider_for and sms_number_carrier are gone';
  raise notice 'the practice-wide switch is untouched; every number reads sms_provider() again';
end $$;
