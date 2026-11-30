-- 0413  What the collapsed save emptied, put back
--
-- Tolerates the old code: it writes values, not rules. No screen has to send
-- anything new, and nothing it does can refuse a write.
--
-- Saving the client record's Details card with "Show more details" collapsed
-- emptied the caseload, the schedule, the target jobs, the WSA tier and the
-- WSA dates. The boxes were unmounted until somebody pressed the toggle, a
-- form sends the boxes that are mounted, and `update_client` wrote every
-- column it knew about from whatever arrived. Twenty-six values went that way
-- between 23 October and 6 November 2026, across nine clients, in nine saves.
-- 197a00b fixed the screen; this puts the values back.
--
-- **It is applied only once 197a00b is live and its deploy check has passed.**
-- On the code before it, the next Details save would empty them again.
--
-- No client, no value and no id is written into this file. It reads the last
-- change the log recorded for each field, and where that change emptied a
-- value that is still empty, it writes the value back. Asking the log rather
-- than carrying a list means this says what the rule is, and a value somebody
-- has typed since is left alone rather than overwritten by a stale copy.
--
-- Every write goes through the same log, with the reason below, so the record
-- shows what was put back and why. `verify_restored_fields.sql` asserts that
-- nothing else moved.

do $$
declare
  r        record;
  v_type   text;
  v_done   int := 0;
  v_fields text := '';
  c        record;
begin
  perform set_config('zion.directory_reason',
                     'restored after collapsed-save loss, 2026-11-29', false);

  for r in
    with cols as (
      select unnest(array[
        'caseload', 'schedule', 'target_jobs',
        'wsa_tier', 'wsa_completed', 'wsa_submitted', 'wsa_paid'
      ]) as field
    ),
    -- The last thing the log says about each field of each client.
    last_change as (
      select distinct on (d.entity_key, f.field)
             d.entity_key as client_key,
             f.field,
             nullif(btrim(coalesce(d.changes -> f.field ->> 'from', '')), '') as was,
             nullif(btrim(coalesce(d.changes -> f.field ->> 'to', '')), '')   as became
        from public.directory_changes d
        cross join cols f
       where d.entity = 'Client'
         and d.changes ? f.field
       order by d.entity_key, f.field, d.seq desc
    )
    select l.client_key, l.field, l.was
      from last_change l
      join public.clients cl on cl.id::text = l.client_key
     where l.was is not null          -- there was something there
       and l.became is null           -- and that change emptied it
       -- and it is still empty, so nothing typed since is overwritten
       and nullif(btrim(coalesce(to_jsonb(cl) ->> l.field, '')), '') is null
  loop
    -- The column's own type, so a date goes back as a date and a tier as a
    -- number. The log keeps every value as text.
    select format_type(a.atttypid, a.atttypmod) into v_type
      from pg_attribute a
     where a.attrelid = 'public.clients'::regclass
       and a.attname = r.field;

    execute format(
      'update public.clients set %1$I = $1::%2$s '
      ' where id = $2::uuid '
      '   and nullif(btrim(coalesce(%1$I::text, '''')), '''') is null',
      r.field, v_type)
      using r.was, r.client_key;

    v_done := v_done + 1;
  end loop;

  perform set_config('zion.directory_reason', '', false);

  -- Counts only. A notice naming a client or a value would put client data in
  -- the deploy log, which is the one place it must never be.
  raise notice 'restored % values', v_done;
  for c in
    select d.field, count(*) as n
      from (
        select jsonb_object_keys(changes) as field
          from public.directory_changes
         where reason = 'restored after collapsed-save loss, 2026-11-29'
      ) d
     group by 1 order by 2 desc
  loop
    v_fields := v_fields || format('%s=%s ', c.field, c.n);
  end loop;
  raise notice 'by field: %', v_fields;
end $$;
