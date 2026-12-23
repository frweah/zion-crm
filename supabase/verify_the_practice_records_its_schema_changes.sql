-- Zion Vocational Rehab CRM — the practice records its schema changes (0467)
--
-- The Postgres log holds seven days. Measured on 22 December 2026, not looked
-- up: a 24-hour slice of 14 December returns 0 rows and one of 16 December
-- returns 1,683. The only record anywhere of the two bare statements of 16:29
-- Mountain on 17 December was that log, and it rotates. 0462's ledger records
-- migration files and those were not files; `definition_history` records
-- function bodies and those were a column default and a trigger.
--
-- So this asks four things of the live database, and the third is the one that
-- matters: not whether the table is there, but whether a statement shaped like
-- the ones it was written for is actually recorded. A recorder proved on a
-- CREATE and never on an ALTER is a recorder that answers a question near the
-- rule.
--
-- Everything here runs in a transaction that rolls back.

begin;

do $$
declare
  v_n        integer;
  v_before   bigint;
  v_tags     text;
  failures   text[] := '{}';
begin
  -- ── 1. the record exists and is shut ──────────────────────────
  if to_regclass('public.schema_changes') is null then
    raise exception 'public.schema_changes does not exist - 0467 is not applied';
  end if;

  -- Asked of the catalogue rather than of a list of names, which is the lesson
  -- 0464 taught by revoking two of the three functions it defined and passing a
  -- check that named two. Anything that touches this record, now or later.
  select count(*) into v_n
    from pg_proc pr
    join pg_namespace ns on ns.oid = pr.pronamespace and ns.nspname = 'public'
   where (pr.prosrc ~ 'schema_changes' or pr.proname ~ 'schema_change|dropped_object')
     and (has_function_privilege('anon', pr.oid, 'EXECUTE')
          or has_function_privilege('authenticated', pr.oid, 'EXECUTE'));
  if v_n > 0 then
    failures := failures || format('FAILED: %s function(s) that write the schema-change record are callable by a seat', v_n)::text;
  end if;

  -- The control. A count of zero is only evidence if it can be more than zero.
  select count(*) into v_n
    from pg_proc pr
    join pg_namespace ns on ns.oid = pr.pronamespace and ns.nspname = 'public'
   where pr.prosrc ~ 'schema_changes' or pr.proname ~ 'schema_change|dropped_object';
  if v_n < 3 then
    failures := failures || format('FAILED: only %s function(s) of the record found - the search is not reading bodies', v_n)::text;
  end if;

  select count(*) into v_n
    from (values ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER'),('MAINTAIN')) p(priv)
   cross join (values ('anon'),('authenticated')) r(who)
   where has_table_privilege(r.who, 'public.schema_changes', p.priv);
  if v_n > 0 then
    failures := failures || format('FAILED: a seat holds %s privilege(s) on the schema-change record', v_n)::text;
  end if;

  -- The identity sequence is its own object and `revoke all on table` does not
  -- reach it. That is how 0464 left one open for a day.
  select count(*) into v_n
    from (values ('USAGE'),('SELECT'),('UPDATE')) p(priv)
   cross join (values ('anon'),('authenticated')) r(who)
   where has_sequence_privilege(r.who, 'public.schema_changes_id_seq', p.priv);
  if v_n > 0 then
    failures := failures || format('FAILED: a seat holds %s privilege(s) on the record''s identity sequence', v_n)::text;
  end if;

  if not has_table_privilege('service_role', 'public.schema_changes', 'SELECT') then
    failures := failures || 'FAILED: service_role cannot read the schema-change record'::text;
  end if;

  -- ── 2. both recorders are registered and on ───────────────────
  select count(*) into v_n from pg_event_trigger
   where evtname in ('a_schema_change_is_recorded', 'a_dropped_object_is_recorded')
     and evtenabled <> 'D';
  if v_n <> 2 then
    failures := failures || format('FAILED: %s of the 2 recorders are registered and enabled', v_n)::text;
  end if;

  select count(*) into v_n from pg_policy
   where polrelid = 'public.schema_changes'::regclass
     and polname in ('system_read_only_insert', 'system_read_only_update', 'system_read_only_delete')
     and polpermissive = false;
  if v_n <> 3 then
    failures := failures || format('FAILED: the record carries %s of the 3 restrictive system-account policies', v_n)::text;
  end if;

  if array_length(failures, 1) is null then
    raise notice 'ok  the record is append-only, shut to every seat, and both recorders are on';
  end if;

  -- ── 3. the fault put back: does it record what it was written for ──
  select count(*) into v_before from public.schema_changes;

  create table public.zz_verify_sc_probe (id int, invoice_no int default 1);
  create trigger zz_verify_sc_probe_t before insert on public.zz_verify_sc_probe
    for each statement execute function public.schema_changes_is_forward_only();
  -- The two shapes of 16:29 Mountain, 17 December 2026.
  alter table public.zz_verify_sc_probe alter column invoice_no set default 955900;
  alter table public.zz_verify_sc_probe disable trigger zz_verify_sc_probe_t;
  create policy zz_verify_sc_probe_p on public.zz_verify_sc_probe for select using (true);
  revoke all on table public.zz_verify_sc_probe from anon, authenticated;
  drop table public.zz_verify_sc_probe;

  select string_agg(distinct command_tag, ', ' order by command_tag) into v_tags
    from public.schema_changes where id > v_before;

  if v_tags is null then
    failures := failures || 'FAILED: seven DDL statements ran and the record holds none of them'::text;
  else
    if v_tags not like '%ALTER TABLE%' then
      failures := failures || format('FAILED: ALTER TABLE is not recorded, so the two statements of 17 December would still be invisible (saw: %s)', v_tags)::text;
    end if;
    if v_tags not like '%CREATE POLICY%' then
      failures := failures || format('FAILED: a change to who can see what is not recorded (saw: %s)', v_tags)::text;
    end if;
    if v_tags not like '%REVOKE%' then
      failures := failures || format('FAILED: a privilege change is not recorded (saw: %s)', v_tags)::text;
    end if;
    if v_tags not like '%DROP TABLE%' then
      failures := failures || format('FAILED: a drop is not recorded (saw: %s)', v_tags)::text;
    end if;
  end if;

  -- And it says who, from where, and through what. `application_name` is the
  -- half the Postgres log cannot answer at all - there is no `%a` in
  -- `log_line_prefix` - and it is null unless the tool that connected set one,
  -- which is why run-sql.mjs and verify-all.mjs now do.
  if exists (select 1 from public.schema_changes
              where id > v_before
                and (connected_as is null or ran_as is null
                     or database_name is null or backend_pid is null
                     or transaction_id is null or statement is null)) then
    failures := failures || 'FAILED: a recorded statement does not say who ran it, or what it was'::text;
  end if;
  if not exists (select 1 from public.schema_changes
                  where id > v_before and application_name like 'zion %') then
    failures := failures || 'FAILED: nothing records which tool sent the statement - the connection set no application_name'::text;
  end if;

  if array_length(failures, 1) is null then
    raise notice 'ok  an ALTER TABLE, a policy, a revoke and a drop are each recorded, with who sent them and through what';
  end if;

  -- ── 4. forward-only, the owner included ───────────────────────
  begin
    update public.schema_changes set command_tag = 'tampered'
     where id = (select min(id) from public.schema_changes);
    failures := failures || 'FAILED: the record accepted an UPDATE'::text;
  exception
    when restrict_violation then null;
  end;
  begin
    delete from public.schema_changes where id = (select min(id) from public.schema_changes);
    failures := failures || 'FAILED: the record accepted a DELETE'::text;
  exception
    when restrict_violation then null;
  end;
  if array_length(failures, 1) is null then
    raise notice 'ok  the record refuses UPDATE and DELETE, the owner included';
  end if;

  if array_length(failures, 1) is not null then
    raise exception '%', array_to_string(failures, E'\n');
  end if;
  raise notice '--- THE PRACTICE RECORDS ITS SCHEMA CHANGES VERIFIED ---';
end $$;

rollback;
