-- Zion Vocational Rehab CRM — one door to a bill (0168)
--
-- §10: "a verify script asserts there is exactly one write path that creates a
-- billable record (add_authorization)".
--
-- What has to hold, each tried from the direction that would break it:
--
--   There is one table a bill can live in. The billing item is gone - table,
--   views, events and all - and nothing can recreate it by accident because
--   nothing refers to it.
--
--   The invoice came back on 6 November 2026 (Phase 3, 0306), and §10 still
--   holds where it mattered: an invoice is a record of a claim against a bill,
--   not a second way to create one. So the table exists, a signed-in person
--   cannot write to it at all, and the only function that inserts into it is
--   raise_invoice - which is itself revoked from everybody and reachable only
--   from sending the packet or from Billing raising one by hand.
--
--   add_authorization() is the only way a row gets into it. A signed-in person
--   has no insert on authorizations, so a screen that tried to go round the
--   door would be refused by the database rather than by a code review.
--
--   The door still enforces who. Billing and Admin go through it; nobody else.
--
--   The functions that also create an authorization row are only the ones that
--   enter an authorization, or open a month of one already entered: the
--   calendar, a confirmed PDF, a packet sent for a month not opened yet, and
--   hours logged in one. Anything else appearing in that list is a second door.
--
--   A payment is still written only by reconciliation, and nothing is Paid
--   without one behind it.
--
--   Service hours create nothing. The log records time; it does not bill.
--
-- Everything is rolled back.

begin;

do $$
declare
  v_client  uuid;
  v_auth    uuid;
  v_doors   text;
  v_sig     text;
  v_uid     uuid;
  v_n       int;
  failures  text[] := '{}';
begin
  -- ── one table, and the old ones gone ──────────────────────
  foreach v_doors in array array['billing_items', 'billing_item_events',
                                 'billing_item_rows', 'billing_items_undated'] loop
    if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                where n.nspname = 'public' and c.relname = v_doors) then
      failures := failures || format('FAILED: %s still exists', v_doors);
    end if;
  end loop;
  if failures = '{}' then
    raise notice 'ok  the billing item is gone, with its views and its events';
  end if;

  -- ── the invoice exists, and is nobody's to write ──────────
  if not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = 'public' and c.relname = 'invoices') then
    failures := failures || 'FAILED: the invoice ledger is not there'::text;
  elsif has_table_privilege('authenticated', 'public.invoices', 'insert')
     or has_table_privilege('authenticated', 'public.invoices', 'update')
     or has_table_privilege('authenticated', 'public.invoices', 'delete')
     or has_table_privilege('authenticated', 'public.invoice_lines', 'insert') then
    failures := failures || 'FAILED: a signed-in person can write the invoice ledger directly'::text;
  else
    raise notice 'ok  the invoice ledger exists and a signed-in person cannot write a row of it';
  end if;

  -- And exactly one function puts a row in it. Asked of the catalogue rather
  -- than from a list, so a second one added later fails here.
  select string_agg(p.proname, ', ' order by p.proname) into v_doors
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and pg_get_functiondef(p.oid) ~ 'insert\s+into\s+public\.invoices\M'
     and p.proname <> 'raise_invoice';
  if v_doors is not null then
    failures := failures || format('FAILED: these also create an invoice: %s', v_doors);
  else
    raise notice 'ok  raise_invoice is the only thing that creates an invoice';
  end if;

  -- ── nothing names them any more ───────────────────────────
  -- A function still naming a removed table is a path that fails the first time
  -- somebody walks it, which is how warrant reconciliation was found broken.
  select string_agg(p.proname, ', ' order by p.proname) into v_doors
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and pg_get_functiondef(p.oid) ~ '\mpublic\.(billing_items|billing_item_events|billing_item_rows|billing_item_gate|billing_gate_met|invoice_date_for)\M';
  if v_doors is not null then
    failures := failures || format('FAILED: these still read a record that no longer exists: %s', v_doors);
  else
    raise notice 'ok  no function still reads the billing item';
  end if;

  -- ── the door is the only way in ───────────────────────────
  if has_table_privilege('authenticated', 'public.authorizations', 'insert') then
    failures := failures || 'FAILED: a signed-in person can insert an authorization without going through add_authorization'::text;
  else
    raise notice 'ok  a bill cannot be created except through add_authorization';
  end if;
  /**
   * The door, found rather than named.
   *
   * Its eleven argument types were written out here as a string, and 0254
   * added four more - so this stopped asking about add_authorization and
   * started asking about a function that no longer existed, which is a
   * question nothing can fail.
   *
   * And there must be exactly one of it. `create or replace` with a new
   * defaulted parameter leaves the old function in place and creates a
   * second one with a second one''s grants, executable by anybody (0235) -
   * and a check that asks after one signature by name would never see it.
   */
  select count(*)::int, min(p.oid::regprocedure::text) into v_n, v_sig
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = 'add_authorization';

  if v_n <> 1 then
    failures := failures || format('FAILED: there are %s add_authorization functions, and only one of them is a door', v_n)::text;
  elsif not has_function_privilege('authenticated', v_sig, 'execute') then
    failures := failures || 'FAILED: staff cannot reach the one door'::text;
  elsif has_function_privilege('anon', v_sig, 'execute') then
    failures := failures || 'FAILED: somebody not signed in can create a bill'::text;
  else
    raise notice 'ok  one door, %, reachable by staff and by nobody else', v_sig;
  end if;

  /**
   * ── and no view is a door either ──────────────────────
   *
   * Supabase''s default privileges grant every new view in `public` to
   * `authenticated` in full, so thirteen views onto this table carry INSERT,
   * UPDATE and DELETE that nobody asked for. Those grants are the owner''s to
   * remove and are left alone here.
   *
   * What this asks is whether any of them is a door somebody could walk
   * through, which needs three things at once: the grant, a view simple
   * enough for Postgres to write through, and no `security_invoker` - because
   * without it the write runs as the view''s owner and the base table''s
   * privileges and policies are never consulted.
   *
   * Two of these views are auto-updatable, `billed_work` and
   * `client_authorizations`, and both set `security_invoker`, so a write
   * through either is refused as the person rather than allowed as postgres.
   * The day somebody adds a third and forgets, this says so.
   */
  for v_doors in
    select c.relname
      from pg_class c
      join pg_namespace ns on ns.oid = c.relnamespace
      join information_schema.views v
        on v.table_schema = ns.nspname and v.table_name = c.relname
      join information_schema.view_table_usage u
        on u.view_schema = ns.nspname and u.view_name = c.relname
     where ns.nspname = 'public' and c.relkind = 'v'
       and u.table_schema = 'public' and u.table_name = 'authorizations'
       and (v.is_insertable_into = 'YES' or v.is_updatable = 'YES')
       and not coalesce(c.reloptions::text like '%security_invoker=true%', false)
       and (has_table_privilege('authenticated', c.oid, 'insert')
         or has_table_privilege('authenticated', c.oid, 'update')
         or has_table_privilege('authenticated', c.oid, 'delete'))
  loop
    failures := failures || format(
      'FAILED: the view %s can be written through as its owner, which is a second door',
      v_doors)::text;
  end loop;

  -- And the check is reading something: there are auto-updatable views onto
  -- this table, and every one of them sets security_invoker.
  select count(*)::int into v_n
    from pg_class c
    join pg_namespace ns on ns.oid = c.relnamespace
    join information_schema.views v
      on v.table_schema = ns.nspname and v.table_name = c.relname
    join information_schema.view_table_usage u
      on u.view_schema = ns.nspname and u.view_name = c.relname
   where ns.nspname = 'public' and c.relkind = 'v'
     and u.table_schema = 'public' and u.table_name = 'authorizations'
     and (v.is_insertable_into = 'YES' or v.is_updatable = 'YES');
  if v_n = 0 then
    failures := failures ||
      'FAILED: no view onto authorizations is writable at all, so this asks nothing'::text;
  elsif array_length(failures, 1) is null then
    raise notice 'ok  and all % writable views onto it answer to the person, not to postgres', v_n;
  end if;

  -- ── and nothing else creates one ──────────────────────────
  --
  -- Every function that inserts into authorizations, named. Each one on this
  -- list is entering an authorization: the door itself, a coaching month
  -- opening on the calendar or on a send, a PDF confirmed from the documents
  -- folder, and a placeholder replaced in place by its real USOR number.
  select string_agg(p.proname, ', ' order by p.proname) into v_doors
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and pg_get_functiondef(p.oid) ~ 'insert\s+into\s+public\.authorizations'
     and p.proname <> 'add_authorization';
  -- replace_placeholder_authorization is not on this list: it replaces the
  -- number on an authorization that is already there, in place, rather than
  -- creating a second one. That is the point of it.
  if v_doors is distinct from
     'confirm_authorization_document, open_coaching_months_for, route_entry_to_month, submit_authorization_on_send' then
    failures := failures || format('FAILED: the write paths into authorizations are now %s', coalesce(v_doors, 'none'));
  else
    raise notice 'ok  the only other writers are a coaching month, a confirmed PDF and a packet sent early';
  end if;

  -- ── the door works, and enforces who ──────────────────────
  insert into public.clients (name, stage, status) values ('ZZ One Door', 'Job Placement', 'Active')
  returning id into v_client;

  -- The door refuses a caller with no seat. This is asserted before the door
  -- is used, because until 0468 it did not: current_staff_role() was null,
  -- add_authorization's own guard reads `if not (... in ('Admin','Billing')
  -- or ...)`, `not null` is null, and the caller went straight through. This
  -- fixture called the door as postgres and passed for exactly that reason -
  -- it was testing the hole, and calling it "the door works".
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  -- unseated: asserting the refusal, which is the point of this call
  begin
    perform public.add_authorization(
      v_client, 'V0000971', 'Job Development', 'Flat Fee', 560);
    failures := failures || 'FAILED: the door let through a caller with no seat'::text;
  exception
    when insufficient_privilege then
      raise notice 'ok  the door refuses a caller with no seat';
  end;

  -- And then as Admin, which is who actually walks through it.
  select user_id into v_uid from public.staff
   where role = 'Admin' and active and not is_system and user_id is not null
   order by created_at limit 1;
  if v_uid is null then
    failures := failures || 'FAILED: there is no Admin with a login to open the door as'::text;
  end if;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);

  v_auth := public.add_authorization(
    v_client, 'V0000970', 'Job Development', 'Flat Fee', 560, null,
    public.practice_today() - 10, public.practice_today() + 50);
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  if v_auth is null then
    failures := failures || 'FAILED: the door did not create an authorization'::text;
  elsif (select status from public.authorizations where id = v_auth) <> 'Authorized' then
    failures := failures || 'FAILED: a new authorization did not start as Authorized'::text;
  elsif (select bill_by from public.authorizations where id = v_auth) is null then
    failures := failures || 'FAILED: the insert trigger did not fill in the bill-by date'::text;
  else
    raise notice 'ok  the door creates one authorization, Authorized, with its own dates filled in';
  end if;

  -- ── service hours open a month, and nothing else ──────────
  --
  -- Logging hours in a coaching month opens that month if it is not there
  -- (§§5, 12.5), which is a month of an authorization somebody already
  -- entered - not a new bill. What must not happen is a second
  -- authorization: the test is that nothing new appears at the top level.
  select count(*) into v_n from public.authorizations
   where client_id = v_client and parent_id is null;
  insert into public.authorizations
    (client_id, number, service_type, rate_type, rate, total_hours, start_date, end_date)
  values (v_client, 'V0000971', 'Job Coaching', 'Hourly', 45, 20,
          public.practice_today() - 10, public.practice_today() + 50);
  insert into public.service_entries (auth_id, date, hours)
  select id, public.practice_today() - 1, 3 from public.authorizations
   where client_id = v_client and number = 'V0000971';
  if (select count(*) from public.authorizations
       where client_id = v_client and parent_id is null) <> v_n + 1 then
    failures := failures || 'FAILED: logging hours created an authorization of its own'::text;
  elsif not exists (
    select 1 from public.authorizations ch
      join public.authorizations p on p.id = ch.parent_id
     where p.number = 'V0000971' and ch.period = date_trunc('month', public.practice_today() - 1)::date) then
    failures := failures || 'FAILED: the hours did not open the month they were worked in'::text;
  else
    raise notice 'ok  logging hours opens the month it was worked in, and bills nothing new';
  end if;

  -- ── a payment comes only from a warrant ───────────────────
  if has_table_privilege('authenticated', 'public.payments', 'insert') then
    failures := failures || 'FAILED: a signed-in person can write a payment directly'::text;
  end if;
  if exists (select 1 from public.authorizations a
              where a.status = 'Paid'
                and not exists (select 1 from public.payments p where p.auth_id = a.id)) then
    failures := failures || 'FAILED: something is marked Paid with no payment behind it'::text;
  else
    raise notice 'ok  a payment comes only from a warrant, and nothing is Paid without one';
  end if;

  if array_length(failures, 1) > 0 then
    raise exception '%', array_to_string(failures, E'\n');
  end if;
end $$;

rollback;
