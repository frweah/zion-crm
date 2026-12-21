-- The ledger refuses the system account
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/migrations/0463_the_ledger_refuses_the_system_account.sql
--
-- 0462's ledger was green on its own verify script and failed two others, which
-- is the whole argument for running the suite between migrations rather than
-- only the new script: `verify_system_account` asks that **every** RLS-enabled
-- table in `public` carries the three `system_read_only_*` policies, and a table
-- that arrived twenty minutes ago carried none.
--
-- The policies are restrictive and apply to `authenticated` only, so they
-- narrow and never grant: the ledger stays unreadable to every seat, which is
-- what 0462 set out to do. What they add is the practice's standing rule that
-- an automated account reads and does not write.
--
-- Why this is a separate migration rather than a correction to 0462: 0462 has
-- been applied and claimed, and the rule it created refuses a file whose name
-- is already recorded with different bytes. The first thing the rule did was
-- stop its own author editing it. That is the rule working, and the remedy it
-- prescribes is exactly this file.
--
-- THE SCREENS THIS COULD BREAK: none. No screen reads `migrations_applied`, and
-- a restrictive policy on a table nothing queries changes nothing a person sees.
--
-- Tolerates the old code: nothing deployed writes this table at all, so a policy
-- refusing a write cannot refuse one that is being made.

begin;

select public.apply_system_read_only('public.migrations_applied');

select public.claim_migration('0463_the_ledger_refuses_the_system_account.sql', 'a0724665fe647d40b38aaa2d4d5ee08ced2b6f2ad85a73032bc7149cf05405ba');

do $$
declare
  v_policies int;
  v_seen     int;
begin
  select count(*) into v_policies from pg_policies
   where schemaname = 'public' and tablename = 'migrations_applied'
     and policyname in ('system_read_only_insert', 'system_read_only_update', 'system_read_only_delete');
  if v_policies <> 3 then
    raise exception 'The ledger carries % of the three system_read_only policies.', v_policies;
  end if;

  -- Restrictive, not permissive. A permissive policy here would be the opposite
  -- of 0462: it would start granting a seat the rows the table was closed for.
  if exists (
    select 1 from pg_policies
     where schemaname = 'public' and tablename = 'migrations_applied'
       and policyname like 'system_read_only%' and permissive <> 'RESTRICTIVE'
  ) then
    raise exception 'A system_read_only policy on the ledger is permissive, which would open it rather than narrow it.';
  end if;

  -- And the seat still reads nothing, exercised rather than assumed.
  begin
    set local role authenticated;
    perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
    begin
      select count(*) into v_seen from public.migrations_applied;
    exception when insufficient_privilege then
      v_seen := 0;
    end;
    reset role;
  end;
  if v_seen > 0 then
    raise exception 'A signed-in seat now reads % rows of the ledger.', v_seen;
  end if;

  raise notice 'ok  the ledger refuses the system account''s writes and still shows a seat nothing';
end $$;

commit;
