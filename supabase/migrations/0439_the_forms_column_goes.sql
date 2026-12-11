-- The forms column goes; one table says which services ask for which form.
--
-- Ruled 9 December 2026 and approved 10 December, with step 4 of the forms
-- brief: `form_templates.services` is the authority, Admin's to edit on
-- Settings -> Forms, and 538f005 took the code's copy out and pointed every
-- reader at the table. `authorizations.requires_forms` is the last copy -
-- free text, typed once per authorization, which fourteen of two hundred and
-- one rows ever carried and no screen has displayed for some time.
--
-- Of those fourteen: eight said exactly what the table says, one said less,
-- two contradicted it and were both dead, and three carried a work schedule
-- and an hours range that no table holds. The one live row of those three had
-- its text moved to `note` on 10 December
-- (once_2026-12-10_the_forms_note_becomes_a_note.sql). Nothing else in the
-- column is being carried anywhere, because everything else in it is either
-- what the table already says or wrong.
--
-- Tolerates the old code: the live code stopped sending and reading the column
-- in 538f005, which is what production is serving. The code one deploy back
-- sent it through `add_authorization`'s `p_requires_forms`, and that parameter
-- is kept and ignored here, so a rollback writes nothing and breaks nothing.
--
-- `p_requires_forms` stays in the signature for the reason 0361 found the hard
-- way: taking a defaulted parameter out of a function does not change that
-- function, it creates a second one beside it, with default grants, open to
-- everybody. The parameter is cheaper than the second function.
--
-- The view has to be dropped and made again rather than replaced, because
-- `create or replace view` cannot drop a column. Which means its grants and
-- its `security_invoker` go with it and are put back by hand below - Supabase
-- grants every new view to everybody, so the revoke is not optional.
--
-- Six functions copied the column from a parent authorization to a monthly
-- child, or named it in a list of fields a correction may carry. All six are
-- replaced. `authorization_correction_log` and `edit_authorization` lose
-- 'Forms required' from their field lists, so a correction can no longer be
-- recorded against a column that does not exist.

-- ── add_authorization ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.add_authorization(p_client uuid, p_number text, p_service_type text, p_rate_type text, p_rate numeric, p_total_hours numeric DEFAULT NULL::numeric, p_start date DEFAULT NULL::date, p_end date DEFAULT NULL::date, p_requires_forms text DEFAULT ''::text, p_funding_source text DEFAULT 'Utah VR'::text, p_note text DEFAULT NULL::text, p_received_on date DEFAULT NULL::date, p_paid_on date DEFAULT NULL::date, p_paid_amount numeric DEFAULT NULL::numeric, p_warrant text DEFAULT ''::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid;
begin
  if not (public.current_staff_role() in ('Admin', 'Billing')
          or public.staff_has_area('billing', 'edit')
          -- The intake, which runs as the service role with nobody signed in
          -- (0182). What it creates is unconfirmed; a person still confirms it.
          or coalesce(public.filing_caller_role(), '') = 'service_role') then
    raise exception 'Only Admin and Billing add authorizations.'
      using errcode = 'insufficient_privilege';
  end if;
  -- Said here as well as in `record_payment`, which this calls with the
  -- warrant: a form that offered the field would otherwise write the client
  -- and the authorization before refusing the warrant at the end.
  if coalesce(btrim(p_warrant), '') <> '' and not public.warrant_hands() then
    raise exception 'A warrant number goes on in Admin -> Warrants, not here.'
      using errcode = 'insufficient_privilege';
  end if;
  if p_client is null then
    raise exception 'Choose a client.' using errcode = 'check_violation';
  end if;

  -- Said before anything is written, because "it is already paid" and "it has
  -- no payment date" together is somebody half way through the form.
  if p_paid_on is not null and p_paid_on > public.practice_today() then
    raise exception 'A payment cannot have been received in the future.'
      using errcode = 'check_violation';
  end if;

  -- `p_requires_forms` is still in the signature and is now ignored. The
  -- column it wrote went with this migration: which forms a service asks for is
  -- `form_templates.services`, Admin's to edit. The parameter stays because
  -- taking a defaulted parameter out does not change this function, it
  -- creates a second one beside it with default grants (0361).
  insert into public.authorizations
    (client_id, number, service_type, funding_source, rate_type, rate, total_hours,
     start_date, end_date, note, received_on)
  values
    (p_client, coalesce(p_number, ''), p_service_type,
     coalesce(nullif(p_funding_source, ''), 'Utah VR'),
     p_rate_type, p_rate,
     case when p_rate_type = 'Hourly' then p_total_hours end,
     p_start, p_end, btrim(coalesce(p_note, '')),
     p_received_on)
  returning id into v_id;

  -- ── already paid ──────────────────────────────────────────
  if p_paid_on is not null then
    -- Due first: `record_payment` records against something that is Submitted
    -- or Due, which is the rule for a payment arriving at any other time and
    -- there is no reason for this to be the exception.
    update public.authorizations set status = 'Due' where id = v_id;

    perform public.record_payment(v_id, p_paid_on, p_paid_amount, p_warrant, null);
  end if;

  return v_id;
end;
$function$;


-- ── authorization_correction_log ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.authorization_correction_log()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  -- field, the name a person reads, whether a change to it needs a reason
  k_fields constant text[][] := array[
    ['number',         'Number',          'yes'],
    ['service_type',   'Service',         'no' ],
    ['funding_source', 'Funding source',  'no' ],
    ['total_hours',    'Authorized hours','yes'],
    ['rate_type',      'Rate type',       'yes'],
    ['rate',           'Rate',            'yes'],
    -- 'no' since 0292: paid_amount is derived from the payment rows and is not
    -- a field anybody edits any more. It is still logged - a total changing is
    -- worth seeing - but demanding a reason for it would mean demanding one
    -- from the trigger that recomputes it, which has nothing to say beyond
    -- "the payments changed". The reason now belongs on the payment: see
    -- remove_payment, which writes one.
    ['paid_amount',    'Amount paid',     'no' ],
    ['start_date',     'Starts',          'no' ],
    ['end_date',       'Ends',            'no' ],
    ['received_on',    'Received',        'no' ],
    ['bill_by',        'Bill by',         'no' ],
    -- Likewise: no payments, no paid date, decided by the same trigger.
    ['paid_on',        'Paid on',         'no' ],
    -- The day the packet went to USOR (17 Nov 2026). Typed on the board now,
    -- so a change to it is somebody's act and belongs in the log. 'no': the
    -- submit flow sets it without anybody writing a sentence, and demanding
    -- one from a trigger means demanding it from the flow.
    ['submitted_on',   'Submitted on',    'no' ],
    ['warrant',        'Warrant',         'no' ],
    ['recipient',      'Recipient',       'no' ],
    ['closed_reason',  'Closed reason',   'no' ],
    -- Status, added with the reopen (0315). 'no' means an ordinary step
    -- through the flow is not logged - only a change somebody gave a reason
    -- for, which is what a reopen and a payment on an unsubmitted
    -- authorization both do.
    ['status',         'Status',          'no' ],
    -- The day the work was done (0325). A first entry is somebody writing
    -- down what they did; a change to a day already there is a different
    -- claim about when a service was delivered, and the bill follows from
    -- it, so somebody will ask which of the two was right.
    ['delivered_on',   'Service delivered', 'yes'],
    ['note',           'Note',            'no' ]
  ];
  v_old    jsonb := to_jsonb(old);
  v_new    jsonb := to_jsonb(new);
  v_reason text := coalesce(btrim(nullif(current_setting('zion.correction_reason', true), '')), '');
  v_staff  uuid := public.current_staff_id();
  v_name   text;
  v_col    text;
  v_label  text;
  v_needs  boolean;
  v_was    text;
  v_now    text;
  v_rows   jsonb := '[]'::jsonb;
  n        integer;
begin
  for n in 1 .. array_length(k_fields, 1) loop
    v_col   := k_fields[n][1];
    v_label := k_fields[n][2];
    v_needs := k_fields[n][3] = 'yes';

    if (v_old -> v_col) is distinct from (v_new -> v_col) then
      v_was := coalesce(v_old ->> v_col, '');
      v_now := coalesce(v_new ->> v_col, '');

      /**
       * A reason for a correction, not for a first entry.
       *
       * Filling in a number that was blank, or an amount paid that was null,
       * is recording what the paperwork says - there is nothing to explain.
       * Changing a number that was already there is a correction, and
       * somebody will ask which of the two was right.
       *
       * This distinction is load-bearing: warrant reconciliation writes
       * paid_amount where there was none, and requiring a reason for that
       * would have stopped every payment the warrant reader records.
       */
      if v_needs and v_was <> '' and v_reason = '' then
        raise exception 'Changing % from % to % needs a reason',
          lower(v_label), v_was, coalesce(nullif(v_now, ''), 'nothing')
          using hint = 'Somebody will ask which of the two was right.',
                errcode = 'check_violation';
      end if;

      /**
       * And it is logged when it is a correction.
       *
       * Which is: a change to one of the fields somebody will be asked
       * about, where there was already a value - or any change somebody
       * gave a reason for, because a reason means they meant it to be read.
       *
       * Everything else is left to the record itself. A correction log that
       * also holds every date the flow stamped buries the four rows somebody
       * opened it to find, and - since the table requires a reason and those
       * writes have none - could not hold them anyway.
       */
      if (v_needs and v_was <> '') or v_reason <> '' then
        v_rows := v_rows || jsonb_build_object('field', v_label, 'was', v_was, 'new', v_now);
      end if;
    end if;
  end loop;

  if v_rows = '[]'::jsonb then
    return null;
  end if;

  select name into v_name from public.staff where id = v_staff;

  insert into public.authorization_corrections
    (auth_id, auth_number, field, was_value, new_value, reason, staff_id, staff_name)
  select new.id, old.number, r ->> 'field', r ->> 'was', r ->> 'new',
         v_reason, v_staff, coalesce(v_name, 'the system')
    from jsonb_array_elements(v_rows) as r;

  return null;
end;
$function$;


-- ── edit_authorization ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.edit_authorization(p_auth uuid, p_fields jsonb, p_reason text DEFAULT NULL::text)
 RETURNS TABLE(field text, was_value text, new_value text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  k_text   constant text[] := array['number', 'funding_source', 'rate_type', 'recipient',
                                    'note', 'warrant', 'closed_reason'];
  -- `paid_amount` was here until 0375. It is the sum of the payment rows and
  -- the table has refused any other figure since 0292, so the box offering it
  -- could only ever fail.
  k_num    constant text[] := array['total_hours', 'rate'];
  -- `submitted_on` joined the list on 17 November 2026, so the board can
  -- take the day the packet went out as a typed date. It is gated below: a
  -- submission date on an authorization with no invoice number is a claim
  -- nobody can act on.
  --
  -- `paid_on` left it on 19 November 2026. A paid date is what a payment
  -- leaves behind, not a field.
  k_date   constant text[] := array['start_date', 'end_date', 'received_on', 'bill_by',
                                    'service_start', 'service_end', 'submitted_on'];
  v_auth   public.authorizations%rowtype;
  v_before jsonb;
  v_after  jsonb;
  v_key    text;
  v_sets   text[] := '{}';
  v_svc    text;
  v_client uuid;
begin
  if not public.billing_hands() then
    raise exception 'Editing an authorization is Billing''s, or an Admin''s.'
      using errcode = 'insufficient_privilege';
  end if;

  /*
   * The money is not typed here (owner, 19 November 2026).
   *
   * Refused rather than ignored, and refused with the next move in it: a
   * caller still sending these is a screen that has not been changed, and
   * silence would leave somebody believing they had recorded a payment.
   *
   * With the preconditions rather than beside the write, so nothing has
   * happened when it raises.
   */
  if p_fields ? 'paid_on' then
    raise exception 'A paid date goes on by recording the payment - use Record a payment, or Date paid to move one already there.'
      using errcode = 'check_violation';
  end if;
  if p_fields ? 'paid_amount' then
    raise exception 'The amount paid is the sum of the payments - record or remove a payment rather than typing the figure.'
      using errcode = 'check_violation';
  end if;

  /*
   * A submission date needs an invoice number to be about.
   *
   * The board lets somebody type into Submitted on, and the rule there is the
   * rule here rather than only on the screen: the number comes off the stub
   * through `raise_invoice`, and until it does there is nothing submitted to
   * USOR for the date to describe. Said as a sentence with the next move in
   * it, because the person typing is looking at a cell that just refused.
   */
  if p_fields ? 'submitted_on'
     and nullif(btrim(coalesce(p_fields ->> 'submitted_on', '')), '') is not null
     and not exists (select 1 from public.invoices i
                      where i.auth_id = p_auth and i.number is not null) then
    raise exception 'Raise the invoice first - a submission date needs the number that went with it.'
      using errcode = 'check_violation';
  end if;

  /*
   * And the other way: a Submitted authorization keeps its date.
   *
   * `authorizations_submitted_has_a_date` already refuses this, in the words
   * the constraint was given - "new row for relation ... violates check
   * constraint". A person who has just emptied a cell on the board should be
   * told what to do instead, so the refusal is made here where there is a
   * sentence to give it.
   */
  if p_fields ? 'submitted_on'
     and nullif(btrim(coalesce(p_fields ->> 'submitted_on', '')), '') is null
     and (select a.status from public.authorizations a where a.id = p_auth) = 'Submitted' then
    raise exception 'That is Submitted, so it keeps the day it went - move the status back first.'
      using errcode = 'check_violation';
  end if;

  -- The warrant stays in the logged fields above, because a warrant change is
  -- worth a log row. Setting one is Admin's.
  if p_fields ? 'warrant' and not public.warrant_hands() then
    raise exception 'A warrant number goes on in Admin -> Warrants, not here.'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_auth from public.authorizations where id = p_auth for update;
  if not found then
    raise exception 'That authorization does not exist.' using errcode = 'no_data_found';
  end if;
  v_before := to_jsonb(v_auth);

  -- The reason goes in first, so the correction log sees it whichever field
  -- below turns out to have moved.
  perform set_config('zion.correction_reason', coalesce(btrim(p_reason), ''), true);

  -- The service and the client are the other function's, because they move
  -- the papers. Done first, and the same reason covers them.
  v_svc    := nullif(btrim(coalesce(p_fields ->> 'service_type', '')), '');
  v_client := nullif(p_fields ->> 'client_id', '')::uuid;
  if (v_svc is not null and v_svc <> v_auth.service_type)
     or (v_client is not null and v_client <> v_auth.client_id) then
    perform public.correct_authorization(p_auth, coalesce(btrim(p_reason), ''), v_svc, v_client);
    -- Re-read: the row moved, and what follows must build on that.
    perform set_config('zion.correction_reason', coalesce(btrim(p_reason), ''), true);
    select * into v_auth from public.authorizations where id = p_auth for update;
  end if;

  foreach v_key in array k_text loop
    if p_fields ? v_key then
      v_sets := v_sets || format('%I = %L', v_key, coalesce(p_fields ->> v_key, ''));
    end if;
  end loop;

  foreach v_key in array k_num loop
    if p_fields ? v_key then
      -- An empty string is "no figure", which is null for the nullable ones
      -- and refused by the table for rate. Said here rather than by a
      -- constraint violation nobody can read.
      if nullif(btrim(coalesce(p_fields ->> v_key, '')), '') is null then
        if v_key = 'rate' then
          raise exception 'A rate of nothing is a rate of zero. Type 0 if that is what it is.'
            using errcode = 'invalid_parameter_value';
        end if;
        v_sets := v_sets || format('%I = null', v_key);
      else
        if (p_fields ->> v_key) !~ '^-?\d+(\.\d+)?$' then
          raise exception '% is not a number.', p_fields ->> v_key
            using errcode = 'invalid_parameter_value';
        end if;
        v_sets := v_sets || format('%I = %L::numeric', v_key, p_fields ->> v_key);
      end if;
    end if;
  end loop;

  foreach v_key in array k_date loop
    if p_fields ? v_key then
      if nullif(btrim(coalesce(p_fields ->> v_key, '')), '') is null then
        if v_key = 'received_on' then
          raise exception 'Every authorization has a day it came in.'
            using errcode = 'invalid_parameter_value';
        end if;
        v_sets := v_sets || format('%I = null', v_key);
      else
        if (p_fields ->> v_key) !~ '^\d{4}-\d{2}-\d{2}$' then
          raise exception '"%" is not a date.', p_fields ->> v_key
            using errcode = 'invalid_parameter_value';
        end if;
        v_sets := v_sets || format('%I = %L::date', v_key, p_fields ->> v_key);
      end if;
    end if;
  end loop;

  if array_length(v_sets, 1) is not null then
    execute format('update public.authorizations set %s, updated_at = now() where id = %L',
                   array_to_string(v_sets, ', '), p_auth);
  end if;

  perform set_config('zion.correction_reason', '', true);

  select to_jsonb(a) into v_after from public.authorizations a where a.id = p_auth;

  -- What actually moved, read back off the row rather than echoed from the
  -- form: a field the database rounded, defaulted or stamped is reported as
  -- the database left it.
  return query
    select k,
           coalesce(v_before ->> k, ''),
           coalesce(v_after  ->> k, '')
      from jsonb_object_keys(v_after) as k
     where (v_before -> k) is distinct from (v_after -> k)
       and k not in ('updated_at')
     order by k;
end;
$function$;


-- ── open_coaching_months_for ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.open_coaching_months_for(p_month date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_month   date := date_trunc('month', p_month)::date;
  v_made    integer := 0;
  v_parent  record;
  v_hours   numeric;
  v_child   uuid;
begin
  for v_parent in
    select a.*,
           coalesce(a.total_hours, 0) as authorized,
           coalesce(a.carried_used, 0)
             + coalesce((select sum(e.hours) from public.service_entries e
                          join public.authorizations c on c.id = e.auth_id
                         where (c.id = a.id or c.parent_id = a.id) and not e.non_billable), 0) as used
      from public.authorizations a
     where a.service_type = 'Job Coaching'
       and a.parent_id is null
       and a.status <> 'Closed'
  loop
    -- §5: no new months once the hours are gone or the parent is stale.
    v_hours := v_parent.authorized - v_parent.used;
    if v_parent.authorized > 0 and v_hours <= 0 then
      continue;
    end if;
    if v_parent.stale_date is not null and v_parent.stale_date < v_month then
      continue;
    end if;
    -- Nor before it started.
    if v_parent.start_date is not null
       and date_trunc('month', v_parent.start_date)::date > v_month then
      continue;
    end if;

    insert into public.authorizations (
      client_id, number, service_type, funding_source, rate_type, rate,
      total_hours, carried_used, start_date, end_date, stale_date,
      parent_id, period, received_on, bill_by, status
    )
    values (
      v_parent.client_id, '', v_parent.service_type, v_parent.funding_source,
      v_parent.rate_type, v_parent.rate,
      null, 0, v_parent.start_date, v_parent.end_date, v_parent.stale_date,
      v_parent.id, v_month,
      (v_month + interval '1 month')::date,
      public.bill_by_for(v_parent.service_type, (v_month + interval '1 month')::date, v_month, null),
      'Authorized'
    )
    on conflict (parent_id, period) do nothing
    returning id into v_child;

    if v_child is not null then
      v_made := v_made + 1;
    end if;
  end loop;

  return v_made;
end;
$function$;


-- ── route_entry_to_month ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.route_entry_to_month()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a        public.authorizations;
  rule     public.billing_service_rules;
  v_period date;
  v_child  uuid;
begin
  select * into a from public.authorizations where id = new.auth_id;
  if not found or a.parent_id is not null then
    return new;                       -- already on a month, or nothing to do
  end if;
  select * into rule from public.billing_service_rules where service = a.service_type;
  if coalesce(rule.recurrence, 'One-time') <> 'Monthly' then
    return new;                       -- a one-off service has no months
  end if;

  v_period := date_trunc('month', new.date)::date;

  select id into v_child from public.authorizations
   where parent_id = a.id and period = v_period;

  if v_child is null then
    insert into public.authorizations
      (client_id, number, service_type, funding_source, rate_type, rate,
       start_date, end_date, status, parent_id, period, note)
    values
      (a.client_id, '', a.service_type, a.funding_source, a.rate_type, a.rate,
       a.start_date, a.end_date, 'Authorized', a.id, v_period,
       'Opened when hours were logged for ' || to_char(v_period, 'FMMonth YYYY') || '.')
    returning id into v_child;
  end if;

  new.auth_id := v_child;
  return new;
end;
$function$;


-- ── submit_authorization_on_send ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.submit_authorization_on_send(p_auth uuid, p_month text, p_recipient text, p_staff uuid, p_sent date DEFAULT NULL::date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a        public.authorizations;
  rule     public.billing_service_rules;
  v_period date;
  v_target uuid;
  v_me     uuid := public.current_staff_id();
begin
  if v_me is null then
    perform public.refuse_elevated('submit_authorization_on_send',
      'Only a member of staff marks a packet as sent.');
  end if;

  select * into a from public.authorizations where id = p_auth;
  if not found then return null; end if;
  select * into rule from public.billing_service_rules where service = a.service_type;

  if coalesce(rule.recurrence, 'One-time') = 'Monthly' then
    v_period := date_trunc('month',
      coalesce(to_date(nullif(p_month, ''), 'YYYY-MM'), public.practice_today()))::date;

    select id into v_target from public.authorizations
     where parent_id = coalesce(a.parent_id, a.id) and period = v_period;

    if v_target is null then
      insert into public.authorizations
        (client_id, number, service_type, funding_source, rate_type, rate,
         start_date, end_date, status, parent_id, period, note)
      select a.client_id, '', a.service_type, a.funding_source, a.rate_type, a.rate,
             a.start_date, a.end_date, 'Due', coalesce(a.parent_id, a.id), v_period,
             'Opened when the signed packet for ' || to_char(v_period, 'FMMonth YYYY') || ' was sent.'
        returning id into v_target;
    end if;
  else
    v_target := coalesce(a.parent_id, a.id);
  end if;

  -- Due first when it is still only Authorized: the flow does not skip a step
  -- just because the packet went out quickly.
  update public.authorizations set status = 'Due'
   where id = v_target and status = 'Authorized';

  /**
   * And Submitted, with the day it went out in the same statement.
   *
   * `authorization_transition` stamps `submitted_on` with today the moment
   * this row becomes Submitted, and only when it is still null, so a date
   * given here is kept and a call that gives none still gets today.
   * `post_authorization` dates the AR posting from the same column, so
   * setting it here is what keeps the ledger and the authorization saying
   * the same thing about the same event.
   */
  update public.authorizations
     set status = 'Submitted',
         recipient = coalesce(nullif(p_recipient, ''), recipient),
         submitted_on = coalesce(p_sent, submitted_on),
         -- The caller's own id, not the one they handed in.
         submitted_by = coalesce(submitted_by, v_me)
   where id = v_target and status = 'Due';

  /**
   * And the invoice, which is the whole point of Phase 3 (0306).
   *
   * Tolerant where the by-hand route refuses, because this is a side effect of
   * a status move that somebody may repeat: an authorization that already has
   * one outstanding keeps it, and one with nothing to bill yet - no hours
   * logged, no flat fee - gets its invoice when there is something on it. The
   * packet having gone out is the fact being recorded either way.
   */
  if not exists (select 1 from public.invoices i
                  where i.auth_id = v_target and i.status in ('Submitted', 'Short-paid')) then
    begin
      perform public.raise_invoice(v_target, null, null, null, v_me);
    exception when invalid_parameter_value or unique_violation then
      null;
    end;
  end if;

  return v_target;
end;
$function$;


-- ── client_authorizations ───────────────────────────
--
-- Its grants today: postgres and service_role hold everything, and
-- `authenticated` holds SELECT and nothing else. `anon` holds nothing at
-- all, which is the half a default grant would quietly undo.

drop view public.client_authorizations;

create view public.client_authorizations with (security_invoker = true) as
 SELECT id,
    client_id,
    number,
    has_usor_number,
    service_type,
    status,
    period,
    start_date,
    end_date,
    received_on,
    paid_on,
    paid_amount,
    closed_reason,
    rate_type,
    rate,
    total_hours,
    is_placeholder,
    parent_id,
    funding_source,
    bill_by,
    service_start,
    service_end,
    recipient,
    note,
    authorization_amount(id) AS amount,
        CASE
            WHEN status = ANY (ARRAY['Paid'::text, 'Closed'::text]) THEN 'Past'::text
            WHEN start_date IS NOT NULL AND start_date > practice_today() THEN 'Upcoming'::text
            ELSE 'Current'::text
        END AS bucket
   FROM authorizations a
  WHERE ( SELECT reader_may_answer() AS reader_may_answer)
;

revoke all on public.client_authorizations from anon, authenticated;
grant select on public.client_authorizations to authenticated;
grant all on public.client_authorizations to service_role;

-- ── and the column ──────────────────────────────────

alter table public.authorizations drop column requires_forms;
