-- Zion Vocational Rehab CRM — 0466: what 0464 left open
--
-- 0464 was written to enforce the December rules and broke one of them twice,
-- found the next day while triaging the grants nobody asked for. Its own verify
-- script was green on both.
--
--   definition_history_id_seq            USAGE, SELECT, UPDATE  anon, authenticated
--   definition_history_is_forward_only() EXECUTE                authenticated
--
-- Neither exposes anything, which is why this is a tidy-up and not an incident.
-- The column is `generated always as identity`, so Postgres performs the
-- `nextval` itself without checking privileges and nothing needs the USAGE; the
-- sequence grants are pure residue. And a trigger function called directly
-- raises "can only be called as a trigger" whoever calls it. What they are is
-- the two shapes the rule now names, sitting in the file that was supposed to
-- teach it:
--
-- 1. **`revoke all on table` does not reach an identity column's sequence.**
--    The sequence is its own object with its own default privilege. 0464
--    revoked everything on the table and read the table's privileges back from
--    the catalogue, and both were right, and the sequence was never named.
--    Seventeen older sequences in this schema stand open for the same reason.
-- 2. **A trigger function is a function.** 0464 defines three and revokes two.
--    `verify_a_definition_does_not_come_back.sql` asserts that "neither new
--    function" is executable by a seat, and there are three — the check asked
--    about the ones whoever wrote it had in mind.
--
-- `revoke all` rather than a list of privilege names, which is the 22 December
-- ruling: a list satisfies the rule while leaving whatever nobody thought of,
-- which is how `read_rate_samples` kept four privileges after its revoke named
-- three. `check-new-object-grants` now fails a file shaped like either fault,
-- and this is the first migration it judges.
--
-- The verify script is amended in the same push to ask about every function the
-- ledger owns rather than two of them, and to ask about the sequence.
--
-- Tolerates the old code: nothing in the application reads that sequence or
-- calls that function. The event trigger writes the ledger as its owner, which
-- is not `authenticated`, and an identity column needs no privilege on its own
-- sequence. The screens it could break: none.

begin;

revoke all on sequence public.definition_history_id_seq from anon, authenticated;
revoke all on function public.definition_history_is_forward_only() from anon, authenticated;

do $$
declare
  v_open text;
begin
  -- Read back from the catalogue. The migration says what was asked for.
  select string_agg(format('%s on %s to %s', priv, obj, who), ', ')
    into v_open
    from (
      select p.priv, 'definition_history_id_seq' as obj, r.who
        from (values ('USAGE'), ('SELECT'), ('UPDATE')) as p(priv)
       cross join (values ('anon'), ('authenticated')) as r(who)
       where has_sequence_privilege(r.who, 'public.definition_history_id_seq', p.priv)
      union all
      select 'EXECUTE', 'definition_history_is_forward_only()', r.who
        from (values ('anon'), ('authenticated')) as r(who)
       where has_function_privilege(r.who, 'public.definition_history_is_forward_only()', 'EXECUTE')
    ) still_open;
  if v_open is not null then
    raise exception 'still open to a seat: %', v_open;
  end if;
  raise notice 'ok  the ledger''s sequence and all three of its functions are shut to anon and authenticated';

  -- And the two 0464 closed on purpose are still closed, so this did not read as
  -- green by having lost track of them.
  if has_function_privilege('authenticated', 'public.definition_hash(oid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.a_definition_does_not_come_back()', 'EXECUTE') then
    raise exception 'one of the two functions 0464 closed is executable by a seat again';
  end if;
  raise notice 'ok  the two 0464 closed are still closed';

  -- Nothing was taken from the roles that do the work.
  if not has_sequence_privilege('service_role', 'public.definition_history_id_seq', 'USAGE') then
    raise exception 'service_role lost USAGE on the ledger sequence';
  end if;
  raise notice 'ok  service_role still holds the sequence';
end $$;

-- The guard still records, with the sequence shut. An identity column asks
-- Postgres for the next value rather than asking the caller's privileges, and
-- this is the statement that proves it rather than the comment that claims it.
do $$
declare
  v_before bigint;
  v_after bigint;
begin
  select count(*) into v_before from public.definition_history;
  create or replace function public.zz_0466_probe() returns text
    language sql immutable as $probe$ select 'first' $probe$;
  select count(*) into v_after from public.definition_history;
  if v_after <= v_before then
    raise exception 'the guard stopped recording when the sequence was shut';
  end if;
  raise notice 'ok  the guard still records with the sequence shut (% rows)', v_after;
  drop function public.zz_0466_probe();
end $$;

select public.claim_migration('0466_what_0464_left_open.sql', '67587045b489ea8242a929315391ac89b183491a3bf6fde8d34c129304a9a09a');

commit;
