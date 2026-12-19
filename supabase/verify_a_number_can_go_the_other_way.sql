-- A number can go the other way
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/verify_a_number_can_go_the_other_way.sql
--
-- The standing check for 0450. The dry run proved the migration before it was
-- applied and is finished with; this is the question the suite asks every
-- night from now on, of whatever the database has become since.
--
-- Two halves, deliberately. The first builds a fixture and asks what the rule
-- does; the second asks the same rule of the rows actually on file, because a
-- fixture only ever proves the case somebody thought of. It never prints a
-- number it found: a check that reports a client's phone number by quoting it
-- has published it into a log.
--
-- Every number built here is synthetic (the 555 range), and the whole thing
-- rolls back.

begin;

do $$
declare
  v_switch text;
  v_other  text;
  v_a      text;
  v_b      text;
  v_secdef boolean;
  v_polcmd int;
  v_using  text;
  v_bad    int;
  v_rows   int;
begin
  -- ── 1. the routing answer cannot depend on who is asking ───
  --
  -- The table is Admin's to read. If this function ever stops answering as
  -- its owner, every seat that is not Admin is told the practice-wide switch
  -- and a text leaves by the wrong company while the screen says it has gone.
  select p.prosecdef into v_secdef
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'sms_provider_for';

  if v_secdef is null then
    raise exception '1: sms_provider_for does not exist, so nothing routes by number at all';
  end if;
  if not v_secdef then
    raise exception '1: sms_provider_for is not SECURITY DEFINER — a seat that cannot read an override is told the wrong carrier';
  end if;
  if not has_function_privilege('authenticated', 'public.sms_provider_for(text)', 'execute') then
    raise exception '1: authenticated cannot execute sms_provider_for, so every send would refuse';
  end if;
  raise notice '1: sms_provider_for answers as its owner and every signed-in seat may ask it';

  -- ── 2. and the table is not a new place to read phone numbers ──
  if not (
    select c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname = 'sms_number_carrier'
  ) then
    raise exception '2: row level security is off on sms_number_carrier';
  end if;

  select count(*) into v_polcmd
    from pg_policy p join pg_class c on c.oid = p.polrelid
   where c.relname = 'sms_number_carrier' and p.polcmd = 'r';
  if v_polcmd <> 1 then
    raise exception '2: sms_number_carrier has % select policies rather than one', v_polcmd;
  end if;

  select pg_get_expr(p.polqual, p.polrelid) into v_using
    from pg_policy p join pg_class c on c.oid = p.polrelid
   where c.relname = 'sms_number_carrier' and p.polcmd = 'r';
  if v_using not like '%Admin%' then
    raise exception '2: the read on sms_number_carrier is no longer Admin only — it reads %', v_using;
  end if;
  raise notice '2: row level security is on and only Admin reads the overrides';

  -- -- 2b. and the function tells a stranger nothing (0452) --------
  --
  -- This script connects as the migration runner, which is not a seat and
  -- carries no JWT. Before 0452 it got a routing answer anyway, which is the
  -- hole `verify_portal_rls` found: an elevated function over an Admin-only
  -- table, answering anybody who asked. It is asserted here rather than left
  -- to the other script, because this is the script somebody will read when
  -- they change this function.
  if public.sms_provider_for('+13605550111') is not null then
    raise exception '2b: a caller who is neither staff nor the service role was given a carrier';
  end if;
  raise notice '2b: a caller who is neither staff nor the service role is told nothing';

  -- Everything below asks as the sweeps ask. They send without anybody
  -- watching, they connect as the service role, and they are the callers whose
  -- routing must never stop working - so they are the caller this script uses.
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);

  -- ── 3. an empty override table changes nothing ─────────────
  select public.sms_provider() into v_switch;
  v_other := case when v_switch = 'twilio' then 'ghl' else 'twilio' end;

  select public.sms_provider_for('+13605550111') into v_a;
  if v_a is distinct from v_switch then
    raise exception '3: a number with no override reads % while the practice switch reads %', v_a, v_switch;
  end if;
  raise notice '3: a number with no override follows the practice switch (%)', v_switch;

  -- ── 4. one number moves, and only that one ─────────────────
  insert into public.sms_number_carrier (phone, provider, note)
  values ('+13605550111', v_other, 'Verify fixture for 0450, rolled back');

  select public.sms_provider_for('+13605550111') into v_a;
  select public.sms_provider_for('+13605550222') into v_b;

  if v_a is distinct from v_other then
    raise exception '4: the override did not take; the number reads %', v_a;
  end if;
  if v_b is distinct from v_switch then
    raise exception '4: a number with no override moved as well, to %', v_b;
  end if;
  if public.sms_provider() is distinct from v_switch then
    raise exception '4: the practice-wide switch moved, to %', public.sms_provider();
  end if;
  raise notice '4: one number reads % while every other number and the switch stay on %', v_a, v_switch;

  -- ── 5. found from the number as somebody types it ──────────
  if public.sms_provider_for('(360) 555-0111') is distinct from v_other then
    raise exception '5: the override is missed when the same number is typed by hand';
  end if;
  raise notice '5: the override is found from the same number typed as (360) 555-0111';

  -- ── 6. a row that could never match is refused ─────────────
  begin
    insert into public.sms_number_carrier (phone, provider, note)
    values ('3605550333', v_other, 'An override that could never match');
    raise exception '6: a number not in its normal form was accepted';
  exception when check_violation then
    raise notice '6: a number not in its normal form is refused';
  end;

  begin
    insert into public.sms_number_carrier (phone, provider, note)
    values ('+13605550444', 'Twilio', 'Spelled the way a person spells it');
    raise exception '6: a carrier the application cannot read was accepted';
  exception when check_violation then
    raise notice '6: a carrier the application cannot read is refused';
  end;

  begin
    insert into public.sms_number_carrier (phone, provider, note)
    values ('+13605550555', v_other, 'test');
    raise exception '6: an override with no reason on it was accepted';
  exception when check_violation then
    raise notice '6: an override with nothing said about why is refused';
  end;

  -- ── 7. and the same rule asked of the rows on file ─────────
  --
  -- The constraints above are what should make this impossible, which is
  -- exactly why it is asked separately: a later migration can drop a
  -- constraint, and the rows it was holding stay.
  select count(*) into v_rows from public.sms_number_carrier;

  select count(*) into v_bad
    from public.sms_number_carrier
   where phone is distinct from public.normalize_phone(phone);
  if v_bad > 0 then
    raise exception '7: % override row(s) on file can never match the number they name', v_bad;
  end if;

  select count(*) into v_bad
    from public.sms_number_carrier
   where provider not in ('ghl', 'twilio');
  if v_bad > 0 then
    raise exception '7: % override row(s) on file name a carrier the application cannot read', v_bad;
  end if;

  select count(*) into v_bad
    from public.sms_number_carrier
   where length(btrim(coalesce(note, ''))) < 10;
  if v_bad > 0 then
    raise exception '7: % override row(s) on file say nothing about why they are there', v_bad;
  end if;

  raise notice '7: all % override row(s) on file are matchable, name a known carrier and say why', v_rows - 1;

  perform set_config('request.jwt.claims', '', true);
end $$;

select 'A NUMBER CAN GO THE OTHER WAY VERIFIED' as verified;

rollback;
