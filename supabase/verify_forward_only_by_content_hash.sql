-- Forward-only by content hash
--
--   node --env-file=.env.local scripts/run-sql.mjs supabase/verify_forward_only_by_content_hash.sql
--
-- The standing check for 0462. Re-running a migration silently reverts every
-- later version of everything it replaces, because almost every function here is
-- `create or replace`. The ledger refuses the same bytes twice; this asks
-- whether it still does.
--
-- What it asks of the live database rather than of the migration: that the
-- refusal is the table's own primary key and not a function anybody can route
-- around, that the record cannot be quietly removed to permit a re-run, that a
-- row says which of its facts it actually knows, and that the whole thing is
-- shut to every signed-in seat. Each is asked with its own fault put to it: a
-- repeat, an edit, a delete, an update, a backfilled row claiming a date.

begin;

do $$
declare
  v_msg    text;
  v_rows   int;
  v_seen   int;
  v_blocked boolean;
  v_hash   text;
begin
  -- ── 1. the ledger is there, and knows the practice's migrations ──
  if to_regclass('public.migrations_applied') is null then
    raise exception '1: there is no migration ledger';
  end if;
  select count(*) into v_rows from public.migrations_applied;
  if v_rows < 400 then
    raise exception '1: the ledger holds only % rows; the repository has over four hundred migrations, so something emptied it', v_rows;
  end if;
  raise notice '1: the ledger holds % applied migrations', v_rows;

  -- ── 2. the refusal is the KEY, not the function ────────────
  --
  -- This is the half that holds against a client nobody thought of. A rule kept
  -- only inside claim_migration would be a rule that run-sql.mjs keeps and the
  -- management API does not.
  if not exists (
    select 1 from pg_constraint c
     where c.conrelid = 'public.migrations_applied'::regclass
       and c.contype = 'p'
       and (select array_agg(attname::text order by attnum) from pg_attribute
             where attrelid = c.conrelid and attnum = any (c.conkey)) = array['content_hash']
  ) then
    raise exception '2: content_hash is not the primary key, so a repeat is refused by nothing but a function';
  end if;
  raise notice '2: the hash is the primary key, so a repeat is refused whoever sends it';

  -- ── 3. and a repeat really is refused ──────────────────────
  select content_hash into v_hash from public.migrations_applied
   where recorded = 'claimed' order by applied_at limit 1;
  if v_hash is null then
    select content_hash into v_hash from public.migrations_applied limit 1;
  end if;
  begin
    perform public.claim_migration('zz_sent_again.sql', v_hash);
    raise exception '3: the same bytes were applied a second time';
  exception when others then
    v_msg := sqlerrm;
    if v_msg like '%applied a second time%' then raise exception '%', v_msg; end if;
    if v_msg not like '%already applied%' then
      raise exception '3: a repeat was refused for the wrong reason: %', v_msg;
    end if;
  end;
  raise notice '3: the same bytes under another name are refused';

  -- ── 4. an edited migration is refused, and told apart ───────
  --
  -- A different sentence, because the remedy is different: this is somebody
  -- editing history rather than repeating it, and a check that accepted either
  -- message would pass a function that had stopped telling them apart.
  begin
    perform public.claim_migration(
      (select name from public.migrations_applied limit 1), repeat('a', 64));
    raise exception '4: a migration was re-applied under a name it already went in under';
  exception when others then
    v_msg := sqlerrm;
    if v_msg like '%already went in under%' then raise exception '%', v_msg; end if;
    if v_msg not like '%different content%' then
      raise exception '4: an edit was refused with the repeat sentence rather than its own: %', v_msg;
    end if;
  end;
  raise notice '4: the same name with different bytes is refused, and says so differently';

  -- ── 5. a new migration still goes in ───────────────────────
  --
  -- Asked because every assertion above is a refusal, and a function that
  -- refused everything would pass all of them.
  perform public.claim_migration('zz_verify_fixture.sql', repeat('b', 64));
  if not exists (select 1 from public.migrations_applied where name = 'zz_verify_fixture.sql') then
    raise exception '5: a migration nobody has applied was not recorded, so the rule refuses everything';
  end if;
  raise notice '5: a migration nobody has applied is still recorded';

  -- ── 6. forward-only: no delete, no update, owner included ───
  begin
    v_blocked := false;
    delete from public.migrations_applied where name = 'zz_verify_fixture.sql';
  exception when others then
    v_blocked := true;
    v_msg := sqlerrm;
  end;
  if not v_blocked then
    raise exception '6: a row was deleted from the ledger, so a hash can be removed to permit a re-run';
  end if;
  if v_msg not like '%forward-only%' then
    raise exception '6: the delete failed for a reason other than the rule: %', v_msg;
  end if;
  begin
    v_blocked := false;
    update public.migrations_applied set name = 'something else' where name = 'zz_verify_fixture.sql';
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception '6: a row was updated in the ledger';
  end if;
  raise notice '6: the record cannot be changed or removed, to the owner included';

  -- ── 7. a row says which of its facts it knows ───────────────
  --
  -- The four hundred and seventy backfilled rows know only what they hash to.
  -- If a backfilled row could carry a date, every refusal would tell a person
  -- those files were applied on the day of the backfill.
  begin
    v_blocked := false;
    insert into public.migrations_applied (content_hash, name, recorded, applied_at)
    values (repeat('e', 64), 'zz_backfilled_with_a_date.sql', 'backfilled', now());
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception '7: a backfilled row carried a date it cannot know';
  end if;
  begin
    v_blocked := false;
    insert into public.migrations_applied (content_hash, name, recorded, applied_at, sent_by)
    values (repeat('e', 64), 'zz_claimed_without_a_date.sql', 'claimed', null, 'postgres');
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception '7: a claimed row was recorded without the date it must know';
  end if;
  if exists (select 1 from public.migrations_applied where recorded = 'backfilled' and applied_at is not null) then
    raise exception '7: a backfilled row on the record carries a date';
  end if;
  raise notice '7: a claimed row knows when and who, a backfilled one says it does not';

  -- ── 8. shut to every signed-in seat ────────────────────────
  --
  -- Exercised as the seat, not asked of the catalog: claims alone never apply a
  -- grant, so the role is set and then reset before the fixtures go.
  begin
    set local role authenticated;
    perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
    begin
      select count(*) into v_seen from public.migrations_applied;
      if v_seen > 0 then
        reset role;
        raise exception '8: a signed-in seat read % rows of the ledger', v_seen;
      end if;
    exception when insufficient_privilege then
      null;
    end;
    begin
      perform public.claim_migration('zz_from_a_seat.sql', repeat('c', 64));
      reset role;
      raise exception '8: a signed-in seat claimed a migration';
    exception when insufficient_privilege then
      null;
    end;
    reset role;
  end;
  if has_table_privilege('anon', 'public.migrations_applied', 'SELECT')
     or has_table_privilege('authenticated', 'public.migrations_applied', 'INSERT') then
    raise exception '8: the ledger is granted to a seat';
  end if;
  raise notice '8: the ledger and its claim function are shut to every seat';

  -- ── 9. 0462 claimed itself ─────────────────────────────────
  --
  -- The only migration in the repository that proves the claim line works, and
  -- the one a future migration is copied from.
  if not exists (
    select 1 from public.migrations_applied
     where name = '0462_forward_only_by_content_hash.sql'
       and recorded = 'claimed' and applied_at is not null
  ) then
    raise exception '9: 0462 is not recorded as having claimed itself';
  end if;
  raise notice '9: 0462 claimed itself, which is the rule proving itself';
end $$;

select 'FORWARD ONLY BY CONTENT HASH VERIFIED' as verified;

rollback;
