-- No automated account touches the money (owner, 11 December 2026).
--
-- The tables have refused an automated seat since 0295: every one of the 181
-- under RLS carries a restrictive system_read_only_insert/_update/_delete on
-- current_staff_is_system(), the six ledger tables included. The money
-- functions are SECURITY DEFINER, so RLS never applied to them at all, and
-- billing_hands() asked only what role somebody holds. The practice has an
-- active system seat whose role is Billing, which is how an automated account
-- could record a payment, close an authorization and reopen a closed one.
-- Proved before this was written, against the live database in a rolled-back
-- transaction: as that seat, record_payment, set_authorization_status and
-- edit_authorization all reached their row lookup and answered "That
-- authorization does not exist" - the gate let them past.
--
-- So billing_hands() asks both questions now: the role, and whether the caller
-- is a person. It is the one place to change, because thirteen functions and
-- one policy read it, and a rule written in thirteen places is a rule that
-- holds in twelve.
--
-- Tolerates the old code: nothing deployed sends a new field or a new shape.
-- The only caller whose answer changes is an automated seat, which has no
-- screen to refuse; every human seat gets the same answer as before, which was
-- also proved in that transaction against the real Billing seat. The screens
-- do not read this gate - no TypeScript calls billing_hands - so there is no
-- render that can disagree with it.
--
-- The scheduled close is the one automated caller that must still get through,
-- and it goes through the front door to do it: close_empty_coaching_months now
-- calls set_authorization_status rather than updating the table behind it, so
-- a month is closed by the same function, with the same reason required, as
-- when a person closes one. What lets it through is writing_as_the_database(),
-- which is current_user = 'postgres' and no staff seat: true inside a definer
-- function the scheduler called, false for the system Billing seat, which has
-- a seat. A write gate is still never what decides a read.
--
-- And it signs its work. The transition trigger writes the event row from
-- current_staff_id(), and this job has no staff seat, so its closes carried no
-- person - which is why four of the eleven closed authorizations cannot say
-- who closed them. Those four are left exactly as they are (owner): only the
-- row this job has just written is named, and only when it is still blank.
CREATE OR REPLACE FUNCTION public.billing_hands()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select (public.current_staff_role() in ('Admin', 'Billing')
          or public.staff_has_area('billing', 'edit'))
     and not public.current_staff_is_system();
$function$;

CREATE OR REPLACE FUNCTION public.set_authorization_status(p_auth uuid, p_status text, p_reason text DEFAULT NULL::text, p_received date DEFAULT NULL::date)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_auth public.authorizations%rowtype;
begin
  if not (public.billing_hands() or public.writing_as_the_database()) then
    raise exception 'Changing an authorization''s status is Billing''s, or an Admin''s.'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_auth from public.authorizations where id = p_auth for update;
  if not found then
    raise exception 'That authorization does not exist.' using errcode = 'no_data_found';
  end if;
  if v_auth.status = p_status then
    return format('It was already %s.', lower(p_status));
  end if;

  if p_status = 'Paid' then
    perform public.record_payment(p_auth, p_received, null, null, null);
    return 'Paid, and the payment is on the record.';
  end if;

  if p_status = 'Closed' then
    if coalesce(btrim(p_reason), '') = '' then
      raise exception 'Say why it is being closed. Somebody will ask.' using errcode = 'check_violation';
    end if;
    update public.authorizations
       set status = 'Closed', closed_reason = btrim(p_reason) where id = p_auth;
    return 'Closed, with the reason on the record.';
  end if;

  /*
   * Submitted means the packet went to USOR, and a packet carries an invoice
   * number.
   *
   * The board's pill offers "Waiting on payment" and gates it on there being
   * a number (owner, 17 November 2026). Asked here rather than only there:
   * the pill is one caller, the authorization record is another, and a rule
   * that lives on a screen holds until somebody uses the other screen. The
   * number comes off the stub through `raise_invoice`, which is still the
   * only thing that makes one.
   *
   * Measured before it was added: nothing on file was Due or Submitted with
   * an invoice number, and the status moved to Submitted with no number at
   * all without complaint.
   */
  if p_status = 'Submitted'
     and not exists (select 1 from public.invoices i
                      where i.auth_id = p_auth and i.number is not null) then
    raise exception 'Raise the invoice first - waiting on payment means a number has gone to USOR.'
      using errcode = 'check_violation';
  end if;

  if p_status not in ('Authorized', 'Due', 'Submitted') then
    raise exception '"%" is not a status an authorization has.', p_status using errcode = 'check_violation';
  end if;

  -- The state machine decides whether this move is legal, and says so itself.
  perform set_config('zion.correction_reason', coalesce(btrim(p_reason), ''), true);
  update public.authorizations set status = p_status where id = p_auth;
  perform set_config('zion.correction_reason', '', true);
  return format('Now %s.', lower(p_status));
end;
$function$;

CREATE OR REPLACE FUNCTION public.close_empty_coaching_months(p_today date DEFAULT NULL::date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_today  date := coalesce(p_today, public.practice_today());
  v_closed integer := 0;
  v_auth   uuid;
begin
  for v_auth in
    select a.id
      from public.authorizations a
     where a.parent_id is not null
       and a.status in ('Authorized', 'Due')
       and a.period is not null
       -- The month has finished.
       and (a.period + interval '1 month')::date <= v_today
       and a.zero_hours_confirmed_by is null
       and not exists (
         select 1 from public.service_entries e
          where e.auth_id = a.id and not e.non_billable and e.hours > 0)
     order by a.id
  loop
    -- The same door a person closes a month through, so the reason is
    -- required of this job too and the stamps come from one place.
    perform public.set_authorization_status(v_auth, 'Closed', 'Zero hours', null);
    v_closed := v_closed + 1;

    -- Named on the row it has just written, and only while that row is still
    -- blank. Addressed by id rather than by auth_id so that an older close
    -- carrying no person is not backfilled by this.
    update public.authorization_events e
       set staff_name = 'The scheduler'
     where e.id = (
             select x.id
               from public.authorization_events x
              where x.auth_id = v_auth
              order by x.at desc, x.id desc
              limit 1)
       and e.staff_id is null
       and e.staff_name is null
       and e.became = 'Closed';
  end loop;

  return v_closed;
end;
$function$;
