-- How a verification script says it passed.
--
-- Installed into `pg_temp` by scripts/run-sql.mjs and scripts/verify-all.mjs
-- before anything else runs, so it is the same helper everywhere and leaves
-- nothing behind: a pg_temp function dies with the session, so this is not a
-- new object in `public` and has no grants to get wrong.
--
-- The shape matches scripts/says.mjs, because the fault was the same on both
-- sides. Every helper here returns text[], so a script appends it to the
-- `failures` array it already keeps and the final `raise exception` it already
-- has needs no change:
--
--   failures := failures || pg_temp.asked('anon cannot read the documents list',
--                                         not has_table_privilege('anon', 'public.client_documents', 'select'));
--   failures := failures || pg_temp.says('who can read the documents list');
--
-- `asked` counts. `says` reports one line for the group, from that count
-- rather than from a number somebody typed, and turns a group that asked
-- nothing into a failure instead of letting it read as a pass.

create or replace function pg_temp.asked(claim text, truth boolean, detail text default null)
returns text[] language plpgsql as $fn$
begin
  perform set_config('zion.asked',
    (coalesce(nullif(current_setting('zion.asked', true), ''), '0')::int + 1)::text, false);
  -- `not truth` is null when truth is null, which is not true, so a claim that
  -- could not be evaluated must be refused rather than waved through. The same
  -- rule as a gate answering false and never null (22 December 2026).
  if coalesce(truth, false) then
    return '{}'::text[];
  end if;
  perform set_config('zion.failed',
    (coalesce(nullif(current_setting('zion.failed', true), ''), '0')::int + 1)::text, false);
  return array[coalesce(detail, claim)];
end $fn$;

create or replace function pg_temp.says(what text)
returns text[] language plpgsql as $fn$
declare
  v_asked integer := coalesce(nullif(current_setting('zion.asked', true), ''), '0')::int;
  v_failed integer := coalesce(nullif(current_setting('zion.failed', true), ''), '0')::int;
  v_was_asked integer := coalesce(nullif(current_setting('zion.group_asked', true), ''), '0')::int;
  v_was_failed integer := coalesce(nullif(current_setting('zion.group_failed', true), ''), '0')::int;
  v_n integer := v_asked - v_was_asked;
begin
  perform set_config('zion.group_asked', v_asked::text, false);
  perform set_config('zion.group_failed', v_failed::text, false);
  if v_n = 0 then
    return array[format('%s - nothing was asked, so this group cannot have passed', what)];
  end if;
  if v_failed > v_was_failed then
    -- The group's own failures are already in the script's array; this line
    -- would be the second half of the same sentence.
    return '{}'::text[];
  end if;
  raise notice 'ok %  - % asked', what, v_n;
  return '{}'::text[];
end $fn$;
