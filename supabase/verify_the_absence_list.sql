-- Zion Vocational Rehab CRM — the absence list (0472)
--
-- `delivery_not_recorded` is what has been authorized with no delivery
-- recorded against it, and from 29 December 2026 Billing's landing page draws
-- it. Four things about it have to stay true, and every one of them fails
-- quietly rather than loudly: a list that is wrong is still a list.
--
--   1. It answers two cases and no others. The screen branches on them — one
--      gets an hours door, one gets a completion date, one gets neither — so a
--      third arm lands as a row nobody can clear.
--   2. A monthly child never gets a row of its own. Months carry no money and
--      `authorization_amount_for` overstates one by lending it the parent's
--      ceiling, so a row per month buries the aged few under invented figures.
--   3. Nothing on the list has delivery recorded, and nothing recorded is on
--      it. Asked both ways: a list that drops a gap is the failure, and a list
--      that keeps a cleared row is the one that gets ignored.
--   4. It is read with the caller's rights and a seat holds SELECT alone.
--
-- Read-only: rolled back, and it asks the practice's own records rather than
-- a fixture, because the question is what the live list is saying today.

begin;

do $$
declare
  n_months int := 0;
  r        record;
  v_inv    text;
  v_priv   text;
  v_held   text[] := '{}';
  n        bigint;
  n_wrong  bigint;
  arms     text[];
  failures text[] := '{}';
begin
  -- ── 1. two cases, and no others ─────────────────────────
  select array_agg(distinct the_case order by the_case)
    into arms
    from public.delivery_not_recorded;

  if arms is null then
    raise notice 'ok  the list is empty today, so it says nothing wrong';
  elsif arms <@ array['No delivery recorded', 'Paid, no invoice recorded'] then
    raise notice 'ok  the list answers %, and nothing the screen cannot draw', array_to_string(arms, ' and ');
  else
    failures := failures || format(
      'FAILED: the list answers %s, and the screen only knows two of those',
      array_to_string(arms, ', '))::text;
  end if;

  -- ── 2. a monthly child is never a row ───────────────────
  select count(*) into n_wrong
    from public.delivery_not_recorded d
    join public.authorizations a on a.id = d.auth_id
   where a.parent_id is not null;

  if n_wrong > 0 then
    failures := failures || format(
      'FAILED: %s monthly child/children have a row of their own, each carrying a ceiling it does not have',
      n_wrong)::text;
  else
    raise notice 'ok  every row is a parent, which is the thing that carries the money';
  end if;

  -- ── 3. on the list if and only if nothing is recorded ───
  --
  -- The same question the view asks, asked again from the records rather than
  -- from the view, so a rewrite of either has to agree with the other. Only
  -- the delivery case: a paid authorization with no invoice is on the list for
  -- a different reason and may well have hours against it.
  select count(*) into n_wrong
    from public.delivery_not_recorded d
    join public.authorizations a on a.id = d.auth_id
   where d.the_case = 'No delivery recorded'
     and case
           -- A parent carrying months is asked about its months, since 0476:
           -- it belongs on the list while any one of them has nothing
           -- recorded, and it is wrong only when every month is recorded.
           when exists (select 1 from public.authorizations ch where ch.parent_id = a.id)
             then not exists (select 1
                                from public.authorizations ch
                               where ch.parent_id = a.id
                                 and not exists (select 1
                                                   from public.service_entries e
                                                  where e.auth_id = ch.id))
           when a.rate_type = 'Flat Fee'
             then exists (select 1 from public.completions c
                           where c.auth_id = a.id and c.completion is not null)
           else exists (select 1 from public.service_entries e where e.auth_id = a.id)
         end;
  if n_wrong > 0 then
    failures := failures || format(
      'FAILED: %s row(s) say no delivery is recorded and have it all recorded', n_wrong)::text;
  else
    raise notice 'ok  nothing on the list has its delivery fully recorded';
  end if;

  -- And the other way: a live parent with nothing recorded that the list
  -- leaves out. This is the half that matters, because its failure is silence.
  select count(*) into n_wrong
    from public.authorizations a
   where a.parent_id is null
     and a.status in ('Authorized', 'Due', 'Submitted')
     and case
           when exists (select 1 from public.authorizations ch where ch.parent_id = a.id)
             then exists (select 1
                            from public.authorizations ch
                           where ch.parent_id = a.id
                             and not exists (select 1
                                               from public.service_entries e
                                              where e.auth_id = ch.id))
           when a.rate_type = 'Flat Fee'
             then not exists (select 1 from public.completions c
                               where c.auth_id = a.id and c.completion is not null)
           else not exists (select 1 from public.service_entries e where e.auth_id = a.id)
         end
     and not exists (select 1 from public.delivery_not_recorded d where d.auth_id = a.id);
  if n_wrong > 0 then
    failures := failures || format(
      'FAILED: %s live authorization(s) have a month with nothing recorded and are not on the list',
      n_wrong)::text;
  else
    raise notice 'ok  every live authorization with a month unrecorded is on it';
  end if;

  /*
   * A parent with some months recorded and some not.
   *
   * Counted out loud because the owner asked for it to be: "the day it reports
   * more than zero is the day recording started, which is the good news, and
   * the check should be the thing that notices." It reported zero on 29
   * December, which is what let 0476 go out knowing it moved no rows.
   *
   * Since 0476 every one of these is ON the list rather than hidden by it,
   * which is asserted rather than noted — the count below is the news, and the
   * assertion after it is the rule.
   */
  select count(*) into n
    from public.authorizations a
   where a.parent_id is null
     and a.status in ('Authorized', 'Due', 'Submitted')
     and exists (select 1 from public.authorizations ch where ch.parent_id = a.id)
     and exists (select 1 from public.authorizations ch
                   join public.service_entries e on e.auth_id = ch.id
                  where ch.parent_id = a.id)
     and exists (select 1 from public.authorizations ch
                  where ch.parent_id = a.id
                    and not exists (select 1 from public.service_entries e where e.auth_id = ch.id));
  if n > 0 then
    raise notice 'note  % parent(s) have some months recorded and some not - recording has started', n;
    select count(*) into n_wrong
      from public.authorizations a
     where a.parent_id is null
       and a.status in ('Authorized', 'Due', 'Submitted')
       and exists (select 1 from public.authorizations ch
                     join public.service_entries e on e.auth_id = ch.id
                    where ch.parent_id = a.id)
       and exists (select 1 from public.authorizations ch
                    where ch.parent_id = a.id
                      and not exists (select 1 from public.service_entries e where e.auth_id = ch.id))
       and not exists (select 1 from public.delivery_not_recorded d where d.auth_id = a.id);
    if n_wrong > 0 then
      failures := failures || format(
        'FAILED: %s part-recorded parent(s) are not on the list, which is what 0476 was for', n_wrong)::text;
    else
      raise notice 'ok  every part-recorded parent is on the list, saying how many months are missing';
    end if;
  else
    raise notice 'ok  no parent is part-recorded yet, so 0476 has no rows to show';
  end if;

  -- ── 4. read with the caller's rights, SELECT alone ──────
  select coalesce((select option_value from pg_options_to_table(c.reloptions)
                    where option_name = 'security_invoker'), 'not set')
    into v_inv
    from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
   where ns.nspname = 'public' and c.relname = 'delivery_not_recorded';

  if v_inv is distinct from 'true' then
    failures := failures || format(
      'FAILED: the list is read with its owner''s rights (security_invoker is %s), so it answers a portal client as well',
      coalesce(v_inv, 'missing'))::text;
  else
    raise notice 'ok  the list is read as the person asking';
  end if;

  foreach v_priv in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']
  loop
    begin
      if has_table_privilege('authenticated', 'public.delivery_not_recorded'::regclass, v_priv) then
        v_held := v_held || v_priv;
      end if;
    exception when others then null;
    end;
  end loop;
  if v_held = array['SELECT']::text[] then
    raise notice 'ok  a seat holds SELECT on it and nothing else';
  else
    failures := failures || format(
      'FAILED: a seat holds %s on the list, and should hold SELECT alone',
      array_to_string(v_held, ', '))::text;
  end if;

  /*
   * What the list means by amount (0477).
   *
   * An hourly parent whose months carry its delivery read $0 here, because
   * `authorization_amount_for` answers 0 for that shape to keep a parent and
   * its children out of one total. No month has ever appeared on this list, so
   * there was no double count to avoid and six real authorizations - $8,100 of
   * work nobody has billed for - sat on a money screen reading nothing.
   *
   * Asked of the records rather than of the view's text: for every such parent
   * on the list, is its amount the figure its own records carry? And the
   * question is asked the other way too, because a zero is the fault this
   * exists for and a list with no such parents on it would pass an assertion
   * that only checked the ones it found.
   */
  for r in
    select l.auth_id,
           l.amount,
           case
             when coalesce(a.total_hours, 0) > 0 then round(coalesce(a.rate, 0) * a.total_hours, 2)
             else coalesce((select round(sum(coalesce(ch.rate, a.rate, 0) * coalesce(ch.total_hours, 0)), 2)
                              from public.authorizations ch
                             where ch.parent_id = a.id
                               and not exists (select 1
                                                 from public.service_entries e
                                                where e.auth_id = ch.id)), 0)
           end as from_the_records
      from public.delivery_not_recorded l
      join public.authorizations a on a.id = l.auth_id
     where l.months > 0
       and a.rate_type is distinct from 'Flat Fee'
       and not exists (select 1 from public.invoices i where i.auth_id = a.id)
       and not exists (select 1 from public.service_entries e where e.auth_id = a.id)
  loop
    n_months := n_months + 1;
    if r.amount is distinct from r.from_the_records then
      failures := failures || format(
        'FAILED: a parent carrying months is on the list for %s, and its own records say %s',
        r.amount, r.from_the_records)::text;
    end if;
    if r.amount = 0 and r.from_the_records > 0 then
      failures := failures || 'FAILED: a parent whose records carry a figure is on the list for nothing'::text;
    end if;
  end loop;
  if n_months = 0 then
    raise notice 'note  no parent carrying months is on the list today, so its amount was not tested';
  else
    raise notice 'ok  all % parent(s) carrying months are on the list for what their own records say', n_months;
  end if;

  if array_length(failures, 1) > 0 then
    raise exception E'\n%', array_to_string(failures, E'\n');
  end if;
  raise notice '--- THE ABSENCE LIST VERIFIED ---';
end $$;

rollback;
