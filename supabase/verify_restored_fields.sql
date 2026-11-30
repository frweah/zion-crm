-- verify_restored_fields.sql
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/verify_restored_fields.sql
--
-- 0413 put back what the collapsed Details save emptied: the caseload, the
-- schedule, the target jobs, the WSA tier and the WSA dates, on the clients
-- whose log says they held a value and that the same save emptied.
--
-- This asks two things of the data, and the second matters as much as the
-- first: **everything the log says was emptied is back**, and **nothing else
-- moved**. A restore that put a value somewhere it had never been, or that
-- wrote over something somebody typed since, would be a second loss wearing
-- the clothes of a fix.
--
-- It names no client and prints no value. The counts are the evidence.
--
-- Rollback-wrapped: it writes a fault, proves the rule catches it, and
-- rolls back.

begin;

do $$
declare
  v_reason    constant text := 'restored after collapsed-save loss, 2026-11-29';
  v_outstanding int;
  v_restored    int;
  v_rows        int;
  v_bad         int;
  v_clients     int;
begin
  -- ── 1. nothing the log says was emptied is still empty ────
  --
  -- Asked of the rule rather than of the number 26: the same question the
  -- migration asked, which should now have no answers. A number written in
  -- here would pass the day somebody empties a twenty-seventh.
  with cols as (
    select unnest(array['caseload','schedule','target_jobs',
                        'wsa_tier','wsa_completed','wsa_submitted','wsa_paid']) as field
  ),
  last_change as (
    select distinct on (d.entity_key, f.field)
           d.entity_key as client_key, f.field,
           nullif(btrim(coalesce(d.changes -> f.field ->> 'from', '')), '') as was,
           nullif(btrim(coalesce(d.changes -> f.field ->> 'to', '')), '')   as became
      from public.directory_changes d
      cross join cols f
     where d.entity = 'Client' and d.changes ? f.field
       and d.reason is distinct from v_reason
     order by d.entity_key, f.field, d.seq desc
  )
  select count(*) into v_outstanding
    from last_change l
    join public.clients c on c.id::text = l.client_key
   where l.was is not null and l.became is null
     and nullif(btrim(coalesce(to_jsonb(c) ->> l.field, '')), '') is null;

  if v_outstanding > 0 then
    raise exception 'FAIL: % field(s) the log says were emptied are still empty', v_outstanding;
  end if;
  raise notice 'ok   every value the log says was emptied is back on the record';

  -- ── 2. the restore wrote those fields and only those ──────
  select count(*), count(distinct entity_key)
    into v_rows, v_clients
    from public.directory_changes where reason = v_reason;

  select count(*) into v_restored
    from public.directory_changes d, jsonb_object_keys(d.changes) k
   where d.reason = v_reason;

  select count(*) into v_bad
    from public.directory_changes d, jsonb_each(d.changes) as ch(field, move)
   where d.reason = v_reason
     and (
       -- a field outside the five the save could empty
       ch.field not in ('caseload','schedule','target_jobs',
                        'wsa_tier','wsa_completed','wsa_submitted','wsa_paid')
       -- or a write that did not fill an empty field
       or nullif(btrim(coalesce(move ->> 'from', '')), '') is not null
       or nullif(btrim(coalesce(move ->> 'to', '')), '') is null
     );

  if v_bad > 0 then
    raise exception 'FAIL: the restore moved % field(s) it had no business moving', v_bad;
  end if;
  raise notice 'ok   % values restored on % clients, each one an empty field filled, none of them anything else',
    v_restored, v_clients;

  -- ── 3. and it put back what was there, not something else ─
  --
  -- Every restored value read against the value the log recorded before the
  -- emptying. This is the assertion that a restore from the wrong row, or a
  -- value put on the wrong client, cannot survive.
  with restored as (
    select d.entity_key as client_key, ch.field, ch.move ->> 'to' as now_is, d.seq
      from public.directory_changes d, jsonb_each(d.changes) as ch(field, move)
     where d.reason = v_reason
  ),
  was as (
    select distinct on (d.entity_key, r.field)
           d.entity_key as client_key, r.field,
           nullif(btrim(coalesce(d.changes -> r.field ->> 'from', '')), '') as value
      from restored r
      join public.directory_changes d
        on d.entity_key = r.client_key and d.changes ? r.field and d.seq < r.seq
     where d.entity = 'Client' and d.reason is distinct from v_reason
     order by d.entity_key, r.field, d.seq desc
  )
  select count(*) into v_bad
    from restored r
    left join was w on w.client_key = r.client_key and w.field = r.field
   where w.value is null or btrim(w.value) is distinct from btrim(r.now_is);

  if v_bad > 0 then
    raise exception 'FAIL: % restored value(s) are not what the log says was there', v_bad;
  end if;
  raise notice 'ok   every restored value is the one the log recorded before it went';

  -- ── 4. the fault: empty one again and the first rule sees it ──
  perform set_config('zion.directory_reason', 'verification fault', false);
  update public.clients c
     set schedule = ''
   where c.id = (
     select d.entity_key::uuid
       from public.directory_changes d
      where d.reason = v_reason and d.changes ? 'schedule'
      limit 1
   );
  perform set_config('zion.directory_reason', '', false);

  with cols as (select unnest(array['schedule']) as field),
  last_change as (
    select distinct on (d.entity_key, f.field)
           d.entity_key as client_key, f.field,
           nullif(btrim(coalesce(d.changes -> f.field ->> 'from', '')), '') as was,
           nullif(btrim(coalesce(d.changes -> f.field ->> 'to', '')), '')   as became
      from public.directory_changes d
      cross join cols f
     where d.entity = 'Client' and d.changes ? f.field
       and d.reason is distinct from v_reason
     order by d.entity_key, f.field, d.seq desc
  )
  select count(*) into v_outstanding
    from last_change l
    join public.clients c on c.id::text = l.client_key
   where l.was is not null and l.became is null
     and nullif(btrim(coalesce(to_jsonb(c) ->> l.field, '')), '') is null;

  if v_outstanding = 0 then
    raise exception 'FAIL: a field emptied again was not noticed, so rule 1 proves nothing';
  end if;
  raise notice 'ok   a field emptied again is caught (fault held, % found)', v_outstanding;
end $$;

rollback;
