-- A payment is not recorded twice, and a second claim is not a duplicate
--
-- Detection, not refusal. The refusal belongs in `record_payment` and waits
-- for a screen that can send the billing letter - step 2 of the by-hand brief,
-- and the 23 November rule: a migration never ships a refusal nobody can
-- answer. This script is what stands in the meantime, and it runs with the
-- rest of the suite every night.
--
-- The rule, as the owner gave it: same authorization, same amount and same
-- warrant - or same amount and same day where the warrant is blank - is a
-- duplicate, UNLESS the rows say which claim each one is. USOR settles one
-- authorization in more than one remittance, and `payments.claim` is the
-- practice's own name for which of them this is. Two rows both called B say
-- nothing; a row called A and a row called B say exactly what happened.
--
-- So a group is EXCLUDED when every row in it carries a billing letter and no
-- two of them carry the same one. The output says how many groups were
-- excluded and by which letters, because an exclusion nobody can see is an
-- exclusion that quietly grows: the next duplicate to arrive under a reused
-- letter would be hidden by the same clause that correctly hides this one.
--
-- It also puts the fault back. A check that reports "none found" against data
-- that happens to be clean is indistinguishable from a check that cannot find
-- anything, which the read-rate alarm demonstrated the same evening it was
-- installed. So after asking the live question, this builds an unexplained
-- duplicate and asserts that the rule catches it, and an explained one and
-- asserts that it does not.

begin;

do $$
declare
  failures  text[] := '{}';
  v_groups  int;
  v_rows    bigint;
  v_excl    int;
  v_letters text;
  v_staff   uuid;
  v_client  uuid;
  v_auth    uuid;
  v_caught  int;
begin
  -- ── 1. the live question, asked before any fixture exists ───
  create temporary table zz_dupes on commit drop as
  select p.auth_id,
         p.amount,
         nullif(btrim(coalesce(p.warrant_no, '')), '')                     as warrant,
         case when nullif(btrim(coalesce(p.warrant_no, '')), '') is null
              then p.received_on end                                       as day_when_blank,
         count(*)                                                          as n,
         count(distinct upper(btrim(coalesce(p.claim, ''))))               as distinct_letters,
         count(*) filter (where nullif(btrim(coalesce(p.claim, '')), '') is null) as without_letter,
         string_agg(distinct coalesce(nullif(btrim(p.claim), ''), '(none)'), '/'
                    order by coalesce(nullif(btrim(p.claim), ''), '(none)')) as letters
    from public.payments p
   group by 1, 2, 3, 4
  having count(*) > 1;

  select count(*), coalesce(sum(n), 0) into v_groups, v_rows from zz_dupes;
  select count(*), string_agg(letters || ' (' || n || ' payments)', ', ')
    into v_excl, v_letters
    from zz_dupes where without_letter = 0 and distinct_letters = n;

  raise notice 'ok  % duplicate group(s) on the record, % payment(s) in them', v_groups, v_rows;
  if v_excl > 0 then
    raise notice 'ok  % excluded as genuine second claims, by distinct billing letters: %', v_excl, v_letters;
  end if;

  if exists (select 1 from zz_dupes where without_letter > 0 or distinct_letters < n) then
    failures := failures || format(
      'FAILED: %s duplicate payment group(s) that no billing letter explains - same authorization, same amount, and the same warrant or the same day with none.',
      (select count(*) from zz_dupes where without_letter > 0 or distinct_letters < n))::text;
  else
    raise notice 'ok  nothing is recorded twice that the letters do not explain';
  end if;

  -- ── 2. and the rule can fail: an unexplained duplicate ──────
  insert into public.staff (name, email, role, active)
  values ('ZZ Dupe Clerk', 'zz-dupe-clerk@example.test', 'Billing', true) returning id into v_staff;
  insert into public.clients (name, stage, status)
  values ('ZZ Dupe Client', 'Job Placement', 'Active') returning id into v_client;
  insert into public.authorizations (client_id, number, service_type, rate_type, rate,
                                     total_hours, start_date, end_date, received_on)
  values (v_client, 'ZZ-A-DUPE', 'WSA Tier 1', 'Hourly', 50, 10,
          date '2026-09-01', date '2026-12-31', date '2026-10-01') returning id into v_auth;

  insert into public.payments (auth_id, amount, warrant_no, warrant_date, received_on,
                               voucher, source, recorded_by, recorded_by_name, claim)
  values (v_auth, 125, 'ZZ-W-DUPE', date '2026-10-10', date '2026-10-10', '', 'By hand',
          v_staff, 'ZZ Dupe Clerk', null),
         (v_auth, 125, 'ZZ-W-DUPE', date '2026-10-10', date '2026-10-10', '', 'By hand',
          v_staff, 'ZZ Dupe Clerk', null);

  select count(*) into v_caught from (
    select 1 from public.payments p
     where p.auth_id = v_auth
     group by p.amount, nullif(btrim(coalesce(p.warrant_no, '')), ''),
              case when nullif(btrim(coalesce(p.warrant_no, '')), '') is null then p.received_on end
    having count(*) > 1
       and (count(*) filter (where nullif(btrim(coalesce(p.claim, '')), '') is null) > 0
            or count(distinct upper(btrim(coalesce(p.claim, '')))) < count(*))
  ) caught;
  if v_caught <> 1 then
    failures := failures || 'FAILED: two identical payments with no letter were not caught, so this check cannot find anything'::text;
  else
    raise notice 'ok  two identical payments with no letter are caught - the fault, put back and seen';
  end if;

  -- ── 3. and a genuine second claim is not caught ─────────────
  update public.payments set claim = 'A'
   where auth_id = v_auth and claim is null
     and id = (select id from public.payments where auth_id = v_auth order by id limit 1);
  update public.payments set claim = 'B'
   where auth_id = v_auth and claim is null;

  select count(*) into v_caught from (
    select 1 from public.payments p
     where p.auth_id = v_auth
     group by p.amount, nullif(btrim(coalesce(p.warrant_no, '')), ''),
              case when nullif(btrim(coalesce(p.warrant_no, '')), '') is null then p.received_on end
    having count(*) > 1
       and (count(*) filter (where nullif(btrim(coalesce(p.claim, '')), '') is null) > 0
            or count(distinct upper(btrim(coalesce(p.claim, '')))) < count(*))
  ) caught;
  if v_caught <> 0 then
    failures := failures || 'FAILED: a genuine second claim, lettered A and B, was reported as a duplicate'::text;
  else
    raise notice 'ok  the same two payments lettered A and B are not a duplicate';
  end if;

  -- ── 4. and the same letter twice is still a duplicate ───────
  update public.payments set claim = 'A' where auth_id = v_auth;
  select count(*) into v_caught from (
    select 1 from public.payments p
     where p.auth_id = v_auth
     group by p.amount, nullif(btrim(coalesce(p.warrant_no, '')), ''),
              case when nullif(btrim(coalesce(p.warrant_no, '')), '') is null then p.received_on end
    having count(*) > 1
       and (count(*) filter (where nullif(btrim(coalesce(p.claim, '')), '') is null) > 0
            or count(distinct upper(btrim(coalesce(p.claim, '')))) < count(*))
  ) caught;
  if v_caught <> 1 then
    failures := failures || 'FAILED: two payments both lettered A were treated as explained'::text;
  else
    raise notice 'ok  two payments both lettered A are still a duplicate - a reused letter explains nothing';
  end if;

  if array_length(failures, 1) > 0 then
    raise exception '%', array_to_string(failures, E'\n');
  end if;
end $$;

select 'NO PAYMENT IS RECORDED TWICE VERIFIED' as verified;

rollback;
