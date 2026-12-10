-- Billable hours stop at the authorization's stale date (0438).
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/verify_hours_stop_at_the_stale_date.sql
--
-- Asks the rule of the database rather than of the migration, and asks it
-- four ways: a date inside the window goes in, a date past the stale date is
-- refused, the same date goes in as non-billable, and a date past the end
-- date is still refused by the sentence it always was. Everything is built and
-- rolled back.
--
-- The window is in the past because `check_entry_hours` refuses a service
-- date that has not happened yet, in the practice's own time zone - which
-- is the first thing this script hit when its dates were a fortnight ahead.
--
-- Synthetic names only (ZQ), and the authorization is given its own client so
-- nothing counts against a real one even for the seconds the transaction is
-- open.

begin;

do $$
declare
  v_client uuid;
  v_auth   uuid;
  v_id     uuid;
  failures text := '';
  said     text;
begin
  insert into public.clients (name, status, stage)
  values ('ZQ Stale Date Fixture', 'Active', 'Job Coaching')
  returning id into v_client;

  /*
   * An hourly coaching authorization, open, with a stale date a fortnight
   * before its end date.
   *
   * Deliberately not equal, which is what every row in the practice has
   * today: the two dates being identical is why this rule refuses nothing on
   * the live data, and a fixture that copied that would prove nothing.
   */
  insert into public.authorizations
    (client_id, number, service_type, rate_type, rate, total_hours,
     start_date, end_date, stale_date, status)
  values
    (v_client, 'ZQ-STALE-1', 'Job Coaching', 'Hourly', 30, 100,
     date '2026-09-01', date '2026-10-31', date '2026-10-15', 'Authorized')
  returning id into v_auth;

  -- 1. inside the window
  begin
    insert into public.service_entries (auth_id, date, hours, primary_code)
    values (v_auth, date '2026-10-10', 2, '5')
    returning id into v_id;
    if v_id is null then
      failures := failures || E'\n  an entry inside the window was not written';
    end if;
  exception when others then
    failures := failures || E'\n  an entry inside the window was refused: ' || sqlerrm;
  end;

  -- 2. past the stale date, billable
  begin
    insert into public.service_entries (auth_id, date, hours, primary_code)
    values (v_auth, date '2026-10-20', 2, '5');
    failures := failures || E'\n  an entry after the stale date was allowed';
  exception when others then
    said := sqlerrm;
    if said not like '%went stale%' then
      failures := failures || E'\n  it was refused, but not by the stale rule: ' || said;
    end if;
    if said not like '%new authorization%' then
      failures := failures || E'\n  the refusal does not say what to do about it: ' || said;
    end if;
  end;

  -- 3. the same date, not billable
  begin
    insert into public.service_entries (auth_id, date, hours, non_billable)
    values (v_auth, date '2026-10-20', 2, true)
    returning id into v_id;
    if v_id is null then
      failures := failures || E'\n  a non-billable entry after the stale date was not written';
    end if;
  exception when others then
    failures := failures || E'\n  a non-billable entry after the stale date was refused: ' || sqlerrm;
  end;

  -- 4. past the end date as well, which is the older sentence
  begin
    insert into public.service_entries (auth_id, date, hours, primary_code)
    values (v_auth, date '2026-11-05', 2, '5');
    failures := failures || E'\n  an entry after the end date was allowed';
  exception when others then
    said := sqlerrm;
    if said not like '%outside it%' and said not like '%went stale%' then
      failures := failures || E'\n  it was refused by neither date rule: ' || said;
    end if;
  end;

  -- 5. and an authorization with no stale date is judged by its end date alone
  --
  -- The reason is given because the database asks for one whenever a stale
  -- date moves - "Somebody will ask why this was billed after it expired" -
  -- which is a rule of its own and was found by this script tripping it.
  update public.authorizations
     set stale_date = null, stale_reason = 'ZQ fixture: the no-stale-date case'
   where id = v_auth;
  begin
    insert into public.service_entries (auth_id, date, hours, primary_code)
    values (v_auth, date '2026-10-20', 2, '5')
    returning id into v_id;
    if v_id is null then
      failures := failures || E'\n  with no stale date, an entry inside the end date was not written';
    end if;
  exception when others then
    failures := failures || E'\n  with no stale date, an entry inside the end date was refused: ' || sqlerrm;
  end;

  if failures <> '' then
    raise exception 'verify_hours_stop_at_the_stale_date: %', failures;
  end if;
  raise notice 'ok  billable hours stop at the stale date, and non-billable ones do not';
end $$;

rollback;
