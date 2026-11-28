-- Zion Vocational Rehab CRM — who pays is a row (0410)
--
-- B1 of the client record brief. The entity, the backfill and the two
-- triggers that keep it true after the backfill.
--
-- The two assertions the owner asked for are the first two below, and they
-- are made about the practice's own rows rather than about a fixture: every
-- live authorization has a payer, and every client has exactly one current
-- rank-1 payer. A fixture cannot outvote the practice, so they run before
-- anything is inserted.
--
-- Runs inside a transaction that is rolled back. Nothing is left behind.

begin;

do $$
declare
  v_admin uuid;
  v_adm_uid uuid;
  v_client uuid;
  v_other uuid;
  v_counselor uuid;
  v_payer uuid;
  v_other_payer uuid;
  v_auth uuid;
  v_bundle jsonb;
  v_merged uuid;
  v_merged_auth uuid;
  v_n integer;
  v_text text;
  failures text[] := '{}';
begin
  select id, user_id into v_admin, v_adm_uid from public.staff
   where role = 'Admin' and active order by created_at limit 1;

  -- ── 1. every live authorization says who is paying ─────────

  select count(*) into v_n
    from public.authorizations a
    join public.clients c on c.id = a.client_id
   where a.payer_id is null;
  if v_n > 0 then
    failures := failures || format(
      'FAILED: %s authorization(s) on a live client have no payer', v_n);
  else
    select count(*) into v_n from public.authorizations;
    raise notice 'ok  all % authorizations say which payer they are billed to', v_n;
  end if;

  -- And the payer each one names is their own client's, never somebody
  -- else's: a bill to an office that has never heard of the person is the
  -- failure this column exists to prevent.
  select count(*) into v_n
    from public.authorizations a
    join public.payers p on p.id = a.payer_id
   where p.client_id <> a.client_id;
  if v_n > 0 then
    failures := failures || format(
      'FAILED: %s authorization(s) point at another client''s payer', v_n);
  else
    raise notice 'ok  — and at a payer of their own client';
  end if;

  -- ── 2. every client has exactly one current rank-1 payer ───

  select count(*) into v_n
    from public.clients c
   where not exists (
     select 1 from public.payers p
      where p.client_id = c.id and p.rank = 1 and p.effective_to is null);
  if v_n > 0 then
    failures := failures || format(
      'FAILED: %s client(s) have no current rank-1 payer', v_n);
  else
    select count(*) into v_n from public.clients;
    raise notice 'ok  all % clients have a current rank-1 payer', v_n;
  end if;

  select count(*) into v_n from (
    select p.client_id from public.payers p
     where p.rank = 1 and p.effective_to is null
     group by p.client_id having count(*) > 1) x;
  if v_n > 0 then
    failures := failures || format(
      'FAILED: %s client(s) have more than one current rank-1 payer', v_n);
  else
    raise notice 'ok  — and exactly one, which an index rather than a habit enforces';
  end if;

  -- The switch that settles 0226, and where it stands (0411). Off is what
  -- keeps this database outside the practice's covered component, so the
  -- state of it is asserted rather than assumed.
  if public.medicaid_payers_allowed() then
    failures := failures || 'FAILED: Medicaid payers are switched on, so this CRM may hold waiver records'::text;
  else
    raise notice 'ok  Medicaid payers are off, which is what keeps this database the USOR side';
  end if;

  select count(*) into v_n from public.payers where payer_type = 'Medicaid';
  if v_n > 0 then
    failures := failures || format('FAILED: %s Medicaid payer row(s) exist while the switch is off', v_n);
  else
    raise notice 'ok  — and no Medicaid payer is on file';
  end if;

  -- One gate, which means the three constraints 0226 wrote no longer carry
  -- the refusal themselves. Asked of the catalogue, because a constraint that
  -- still refused the word would be a second gate the switch cannot retire.
  select count(*) into v_n
    from pg_constraint
   where conname in ('clients_funding_source_check',
                     'authorizations_funding_source_check',
                     'rate_schedule_funding_source_check')
     and pg_get_constraintdef(oid) not like '%HCBS Medicaid%';
  if v_n > 0 then
    failures := failures || format(
      'FAILED: %s funding-source constraint(s) still refuse Medicaid themselves, so the switch cannot retire the rule', v_n);
  else
    raise notice 'ok  the funding-source constraints hold the vocabulary and the gate holds the rule';
  end if;

  -- ── 3. nobody writes a payer directly ──────────────────────

  if not has_table_privilege('authenticated', 'public.payers', 'select') then
    failures := failures || 'FAILED: a signed-in person cannot read the payers'::text;
  elsif has_table_privilege('authenticated', 'public.payers', 'insert')
     or has_table_privilege('authenticated', 'public.payers', 'update')
     or has_table_privilege('authenticated', 'public.payers', 'delete') then
    failures := failures || 'FAILED: a signed-in person may write a payer directly'::text;
  else
    raise notice 'ok  a payer is readable by staff and writable by nobody but the trigger';
  end if;

  if has_table_privilege('anon', 'public.payers', 'select') then
    failures := failures || 'FAILED: payers are readable without a session'::text;
  else
    raise notice 'ok  — and by nobody at all without a session';
  end if;

  if not (select relrowsecurity from pg_class where oid = 'public.payers'::regclass) then
    failures := failures || 'FAILED: row level security is off on payers'::text;
  else
    raise notice 'ok  row level security is on';
  end if;

  -- The column on authorizations had to be granted by name, because 0360
  -- closed the warrant column and closing one means granting the rest.
  if not has_column_privilege('authenticated', 'public.authorizations', 'payer_id', 'select') then
    failures := failures || 'FAILED: a signed-in person cannot read which payer an authorization is billed to'::text;
  elsif has_column_privilege('authenticated', 'public.authorizations', 'payer_id', 'update') then
    failures := failures || 'FAILED: a signed-in person may move an authorization to another payer with a direct update'::text;
  else
    raise notice 'ok  payer_id is readable by name and set only through a definer';
  end if;

  -- ── 4. a new client arrives with a payer ───────────────────

  insert into public.clients (name, stage, status, assigned_staff_id, agency_id)
  values ('ZZ Payer Testperson', 'Intake', 'Active', v_admin, 'ZZ-0410')
  returning id into v_client;

  select p.id into v_payer from public.payers p
   where p.client_id = v_client and p.rank = 1 and p.effective_to is null;
  if v_payer is null then
    failures := failures || 'FAILED: a new client arrives with no payer, so the rule above is true only until somebody adds one'::text;
  else
    select payer_type into v_text from public.payers where id = v_payer;
    if v_text is distinct from 'State VR' then
      failures := failures || format('FAILED: a new client''s payer is "%s" rather than State VR', v_text);
    else
      raise notice 'ok  a new client arrives with a rank-1 State VR payer';
    end if;
  end if;

  -- ── 5. the payer follows the client, while it should ───────

  insert into public.counselors (name, agency) values ('ZZ Payer Counselor', 'ZZ State Agency')
  returning id into v_counselor;

  update public.clients set counselor_id = v_counselor where id = v_client;

  select counselor_id, name into v_other, v_text from public.payers where id = v_payer;
  if v_other is distinct from v_counselor then
    failures := failures || 'FAILED: naming the client''s counselor left the payer row pointing somewhere else'::text;
  elsif v_text is distinct from 'ZZ State Agency' then
    failures := failures || format('FAILED: the payer is called "%s" rather than the counselor''s own agency', v_text);
  else
    raise notice 'ok  the payer row follows the client''s counselor while that is where it is edited';
  end if;

  -- A payer that has been dated out is history and is not rewritten.
  update public.payers set effective_to = public.practice_today() where id = v_payer;
  insert into public.payers (client_id, rank, payer_type, name)
  values (v_client, 1, 'Private', 'ZZ Private Payer') returning id into v_other_payer;
  update public.clients set counselor_id = null where id = v_client;
  select counselor_id into v_other from public.payers where id = v_payer;
  if v_other is distinct from v_counselor then
    failures := failures || 'FAILED: a payer that had been dated out was rewritten when the client changed'::text;
  else
    raise notice 'ok  — and leaves a payer that has been dated out alone';
  end if;

  -- Nor does it touch a current payer that is not the state's.
  select name into v_text from public.payers where id = v_other_payer;
  if v_text is distinct from 'ZZ Private Payer' then
    failures := failures || 'FAILED: the trigger rewrote a payer that is not State VR'::text;
  else
    raise notice 'ok  — or one that is not the state';
  end if;

  -- ── 6. two current rank-1 payers are impossible ────────────

  begin
    insert into public.payers (client_id, rank, payer_type, name)
    values (v_client, 1, 'Other', 'ZZ Second First Payer');
    failures := failures || 'FAILED: a client was given two current rank-1 payers'::text;
  exception when unique_violation then
    raise notice 'ok  a second current rank-1 payer is refused';
  end;

  -- An unknown kind of payer is refused, so the four words stay four.
  begin
    insert into public.payers (client_id, rank, payer_type, name)
    values (v_client, 2, 'Insurance', 'ZZ Unknown Kind');
    failures := failures || 'FAILED: a payer of an unknown kind was recorded'::text;
  exception when check_violation then
    raise notice 'ok  a payer kind outside the four is refused';
  end;

  -- And a payer that stopped before it started.
  begin
    insert into public.payers (client_id, rank, payer_type, name, effective_from, effective_to)
    values (v_client, 2, 'Other', 'ZZ Backwards',
            public.practice_today(), public.practice_today() - 10);
    failures := failures || 'FAILED: a payer was recorded as ending before it began'::text;
  exception when check_violation then
    raise notice 'ok  a payer cannot stop before it starts';
  end;


  -- ── 6b. Medicaid is refused while the switch is off ────────

  /*
   * The owner's ruling of 28 November 2026: the payer is the truth, not
   * `funding_source`. One rule, written once, read from the payer - and when
   * the switch goes on, 0226's refusal retires rather than becoming a second
   * gate that disagrees with the first.
   *
   * Both halves are asked here, because a rule that is only ever tested in
   * its refusing state is a rule nobody knows how to turn off.
   */
  begin
    insert into public.payers (client_id, rank, payer_type, name)
    values (v_client, 3, 'Medicaid', 'ZZ Waiver Payer');
    failures := failures || 'FAILED: a Medicaid payer was recorded while the switch is off'::text;
  exception when check_violation then
    raise notice 'ok  a Medicaid payer is refused while the switch is off';
  end;

  begin
    update public.clients set funding_source = 'HCBS Medicaid' where id = v_client;
    failures := failures || 'FAILED: an HCBS Medicaid funding source was accepted while the switch is off'::text;
  exception when check_violation then
    raise notice 'ok  — and so is the word 0226 refused, by the same gate';
  end;

  update public.org_settings set medicaid_payers = true where id;

  begin
    insert into public.payers (client_id, rank, payer_type, name)
    values (v_client, 3, 'Medicaid', 'ZZ Waiver Payer');
    raise notice 'ok  with the switch on, a Medicaid payer is recorded';
  exception when check_violation then
    failures := failures || 'FAILED: a Medicaid payer is still refused with the switch on, so the switch does nothing'::text;
  end;

  begin
    update public.clients set funding_source = 'HCBS Medicaid' where id = v_client;
    raise notice 'ok  — and 0226''s refusal retires with it, rather than disagreeing';
  exception when check_violation then
    failures := failures || 'FAILED: the funding source is still refused with the switch on, so there are two gates'::text;
  end;

  update public.org_settings set medicaid_payers = false where id;
  delete from public.payers where client_id = v_client and payer_type = 'Medicaid';
  update public.clients set funding_source = 'Utah VR' where id = v_client;

  begin
    insert into public.payers (client_id, rank, payer_type, name)
    values (v_client, 3, 'Medicaid', 'ZZ Waiver Payer Again');
    failures := failures || 'FAILED: turning the switch back off did not put the refusal back'::text;
  exception when check_violation then
    raise notice 'ok  turning it back off puts the refusal back';
  end;

  -- ── 7. an authorization inherits, and cannot be misdirected ─

  insert into public.authorizations (client_id, number, service_type, total_hours, rate_type, rate, status)
  values (v_client, 'ZZ-PAYER-1', 'Job Coaching', 10, 'Hourly', 45, 'Authorized')
  returning id into v_auth;

  select payer_id into v_other from public.authorizations where id = v_auth;
  if v_other is distinct from v_other_payer then
    failures := failures || 'FAILED: an authorization added without a payer did not take the client''s current rank-1 one'::text;
  else
    raise notice 'ok  an authorization added without a payer takes the client''s current one';
  end if;

  -- Somebody else's payer, named outright. Nothing deployed names this
  -- column, so this branch is reachable only from here - which is the point
  -- of asking it here.
  select p.id into v_payer from public.payers p
    join public.clients c on c.id = p.client_id
   where c.id <> v_client and p.rank = 1 and p.effective_to is null
   limit 1;
  if v_payer is null then
    failures := failures || 'FAILED: no other client has a payer, so the cross-client rule was not asked'::text;
  else
    begin
      insert into public.authorizations (client_id, number, service_type, total_hours, rate_type, rate, status, payer_id)
      values (v_client, 'ZZ-PAYER-2', 'Job Coaching', 10, 'Hourly', 45, 'Authorized', v_payer);
      failures := failures || 'FAILED: an authorization was billed to another client''s payer'::text;
    exception when raise_exception then
      raise notice 'ok  an authorization billed to another client''s payer is refused';
    end;
  end if;

  -- ── 8. and it is disclosed ─────────────────────────────────

  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_adm_uid, 'role', 'authenticated')::text, true);

  v_bundle := public.records_request_bundle(v_client, 'Asked for by the client');

  if not (v_bundle ? 'who_pays') then
    failures := failures || 'FAILED: a records request does not say who was paying'::text;
  elsif jsonb_array_length(v_bundle->'who_pays') < 2 then
    failures := failures || format(
      'FAILED: the bundle discloses %s payer(s) where the client has had two',
      jsonb_array_length(v_bundle->'who_pays'));
  elsif not (v_bundle->'who_pays')::text like '%ZZ Private Payer%' then
    failures := failures || 'FAILED: the bundle does not name who is paying now'::text;
  elsif not (v_bundle->'who_pays')::text like '%ZZ State Agency%' then
    failures := failures || 'FAILED: the bundle leaves out a payer that has been dated out'::text;
  else
    raise notice 'ok  a records request says who pays, in billing order, and who used to';
  end if;

  if not (v_bundle->'who_pays')::text like '%ZZ Payer Counselor%' then
    failures := failures || 'FAILED: the disclosed payer does not name the counselor it was authorised by'::text;
  else
    raise notice 'ok  — naming the counselor rather than handing over an id';
  end if;


  -- ── 9. and a merge leaves one payer, not two ───────────────

  /*
   * Two records for one person, merged. The kept record's payer wins and the
   * merged record's row goes, the same way its weekly reports do - and the
   * authorizations that come across with it are re-pointed at the payer of
   * the record they are now on.
   *
   * This is here because the first version of 0410 broke every merge: the
   * collision was behind a partial unique index, which is the one kind
   * `merge_clients` could not see.
   */
  insert into public.clients (name, stage, status, assigned_staff_id, agency_id)
  values ('ZZ Payer Duplicate', 'Intake', 'Active', v_admin, 'ZZ-0410B')
  returning id into v_merged;

  insert into public.authorizations (client_id, number, service_type, total_hours, rate_type, rate, status)
  values (v_merged, 'ZZ-PAYER-3', 'Job Coaching', 10, 'Hourly', 45, 'Authorized')
  returning id into v_merged_auth;

  perform public.merge_clients(v_merged, v_client);

  select count(*) into v_n from public.payers
   where client_id = v_client and rank = 1 and effective_to is null;
  if v_n <> 1 then
    failures := failures || format(
      'FAILED: a merged record leaves %s current rank-1 payer(s) on the record that was kept', v_n);
  else
    raise notice 'ok  a merge leaves the kept record with one current rank-1 payer';
  end if;

  select payer_id into v_other from public.authorizations where id = v_merged_auth;
  if v_other is null then
    failures := failures || 'FAILED: an authorization brought across by a merge has no payer'::text;
  elsif v_other is distinct from (select p.id from public.payers p
                                   where p.client_id = v_client and p.rank = 1
                                     and p.effective_to is null) then
    failures := failures || 'FAILED: an authorization brought across by a merge still points at the merged record''s payer'::text;
  else
    raise notice 'ok  — and the authorizations it brought with it are billed to that payer';
  end if;

  if array_length(failures, 1) > 0 then
    raise exception E'\n%', array_to_string(failures, E'\n');
  end if;
  raise notice 'ok  0410 holds: who pays is a row, every client has one, and every authorization says which';
end $$;

rollback;
