-- The packet records the day it went out, not the day somebody noticed.

-- Tolerates the old code: `p_sent` is defaulted and last, so the live call in
-- clients/[id]/forms/actions.ts, which posts the same four named arguments it
-- always has, resolves to this function and behaves exactly as before - no
-- date given, the trigger stamps today, which is right for a form emailed
-- now. The packets screen is unchanged too: it still posts `p_doc`, `p_auth`
-- and `p_month`, and the date is read off the paper the queue is already
-- asking about, so one click is still one click.

-- Intake step 3 asked for a packet to be moved to Submitted "with the sent
-- date". Everything else was built in 1dee770. The date was not, and it is
-- not where it looks.
--
-- `authorizations.submitted_on` already exists and is already the right
-- column: billing/board-actions.ts calls it the day the packet went to USOR
-- and lets a Billing seat type it on the board. Of 150 paid parent
-- authorizations, 6 carry a date and all 17 that are Due carry none, so it
-- reads like a column nothing fills.
--
-- It is filled, and that is the bug. `authorization_transition` is a BEFORE
-- trigger holding "the stamps the flow is defined by, so no screen has to
-- remember them", and one of them is `submitted_on := practice_today()` the
-- moment a row becomes Submitted. So a packet filed on 18 November and
-- answered on 8 December was recorded as sent on the 8th. The first draft of
-- this migration updated the column after the send door returned, under a
-- `submitted_on is null` guard, and that guard can never fire - the verify
-- script caught it by reading 2026-12-08 where the paper said 2026-12-06.
--
-- Updating it afterwards would have been worse than useless. `post_authorization`
-- posts the AR journal entry dated `coalesce(new.submitted_on, practice_today())`,
-- so the posting is made as the status moves. A later correction to the column
-- leaves the ledger dated the day of the click and the authorization dated the
-- day of the packet, disagreeing about the same event, with the money already
-- posted to the wrong day.
--
-- So the date is set in the statement that moves the status. The trigger's
-- guard is `new.submitted_on is null`, which means a date supplied by the
-- caller survives it untouched, and the journal entry takes that same date.
-- One value, set once, read by both.
--
-- The paper knows the date. `attachments.document_date` is read off the
-- document and falls back to the day it was filed, and the agent files a copy
-- within fifteen minutes of it landing in the client folder.
--
-- What this deliberately does not change:
--
--   * `invoices.submitted_on`, which `raise_invoice` sets to
--     `practice_today()`. That is the invoice's own date and it feeds
--     `ledger_payment_lag`, so backdating it would move financial reporting
--     on 164 invoices. A packet answered late now leaves an authorization
--     dated the paper's day and an invoice dated the click's. Reported rather
--     than changed.
--   * the by-hand send route, which supplies no date and so still stamps
--     today. A form emailed from a client record is going out as it is sent,
--     so today is the truth there.

-- The signature changes, so the old one goes rather than being left beside it.
-- A defaulted parameter added to a `create or replace` makes a second
-- function, not a replacement, and the 4-argument call would then be
-- ambiguous between them.
drop function if exists public.submit_authorization_on_send(uuid, text, text, uuid);

create function public.submit_authorization_on_send(
  p_auth      uuid,
  p_month     text,
  p_recipient text,
  p_staff     uuid,
  p_sent      date default null
)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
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
         start_date, end_date, status, parent_id, period, requires_forms, note)
      select a.client_id, '', a.service_type, a.funding_source, a.rate_type, a.rate,
             a.start_date, a.end_date, 'Due', coalesce(a.parent_id, a.id), v_period,
             a.requires_forms,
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

-- The grants the dropped function held, restated. A new function is open to
-- everybody until this runs, and the ACL it had named authenticated and
-- service_role and not PUBLIC.
revoke all on function public.submit_authorization_on_send(uuid, text, text, uuid, date) from public;
grant execute on function public.submit_authorization_on_send(uuid, text, text, uuid, date)
  to authenticated, service_role;

-- And the packet door hands the paper's date over. Same signature, so its own
-- grants are untouched.
create or replace function public.that_packet_went_out(p_doc uuid, p_auth uuid, p_month text default ''::text)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_staff uuid := public.current_staff_id();
  v_paper public.attachments%rowtype;
  v_auth  public.authorizations%rowtype;
  v_moved uuid;
  v_sent  date;
begin
  if not public.billing_hands() then
    raise exception 'Marking a packet as sent is Billing''s, or an Admin''s.'
      using errcode = 'insufficient_privilege';
  end if;
  if v_staff is null then
    raise exception 'Only a member of staff marks a packet as sent.'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_paper from public.attachments where id = p_doc;
  if not found then
    raise exception 'There is no such document.' using errcode = 'no_data_found';
  end if;
  if v_paper.packet_said is not null then
    raise exception 'That paper has been answered already.' using errcode = 'check_violation';
  end if;

  select * into v_auth from public.authorizations where id = p_auth;
  if not found then
    raise exception 'There is no such authorization.' using errcode = 'no_data_found';
  end if;
  if v_auth.client_id is distinct from v_paper.client_id then
    raise exception 'That authorization belongs to a different client.'
      using errcode = 'check_violation';
  end if;
  if v_auth.status not in ('Authorized', 'Due') then
    raise exception 'That authorization is already %.', lower(v_auth.status)
      using errcode = 'check_violation';
  end if;

  -- The day the packet went out is the paper's own, and the click is only
  -- when somebody confirmed it.
  v_sent := coalesce(v_paper.document_date, v_paper.created_at::date);

  v_moved := public.submit_authorization_on_send(p_auth, coalesce(p_month, ''), '', v_staff, v_sent);
  if v_moved is null then
    raise exception 'The authorization did not move.' using errcode = 'check_violation';
  end if;

  update public.attachments
     set packet_said = 'Submitted', packet_said_by = v_staff, packet_said_at = now()
   where id = p_doc and packet_said is null;

  return 'Submitted, sent ' || to_char(v_sent, 'FMMon FMDD') || ', and the invoice is raised.';
end;
$function$;
