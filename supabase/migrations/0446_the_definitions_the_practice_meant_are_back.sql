-- Zion Vocational Rehab CRM — the definitions the practice meant are back
--
-- At 16:29 Mountain on 17 December 2026 — 23:29:07 to 23:29:08 UTC — four
-- statements ran against the live database, 1.6 seconds end to end. The
-- Postgres log is the only record of them, and they are copied verbatim into
-- `docs/briefs/2026-12-17-the-1629-re-run.md` because that log rotates:
--
--   1. 23:29:07.126  the whole text of migration 0323
--   2. 23:29:07.676  a default of 955900 put on invoices.number by hand
--   3. 23:29:08.189  the invoices_number trigger switched off by hand
--   4. 23:29:08.703  the whole text of migration 0324
--
-- The two middle statements are written out in prose rather than as SQL
-- because `check-invoice-numbers` reads these files as text and does not
-- strip comments, so quoting the first one verbatim here reads to it as a
-- migration putting the default back — it refused this file for saying what
-- went wrong. That is the check failing closed, which is the right
-- direction, and the brief is the place for the exact text.
--
-- Statements 2 and 3 exist nowhere in this repository — not in a migration,
-- not in a verify script, not in `scripts/`. Nothing here generates them,
-- and before this file and its brief the number 955900 appeared in no
-- tracked file anywhere. They were typed.
--
-- `create or replace` means re-running an old file reverts every newer
-- version of what it defines. What the live database was holding afterwards:
--
--   1. `invoices.number` carried a default of 955900, a bare literal. The
--      rule since 0323 is that the column has no default at all, because an
--      invoice number comes from the state's ledger. The highest number in
--      use is 957910 across 164 invoices, so that default sits *below* the
--      live range: it is a number the ledger has already spent. It goes
--      first here, because it is the one that can write a plausible wrong
--      number into a billing record.
--
--   2. The `invoices_number` trigger was switched off, which is the other
--      half of the same fault and the worse half. With it off, nothing
--      assigns a number from the ledger, so an invoice raised without one
--      does not fail and does not get the next number — it quietly takes
--      955900. The second one then fails on `invoices_number_unique`. It was
--      off for two hours and thirty-six minutes. No invoice was raised in
--      that window, none carries 955900, and the highest number is still
--      957910, so nothing was written wrong; this is a near miss and not a
--      repair of data.
--
--   3. `invoice_number_from_the_ledger` was back to 0323's version, which
--      reads only this practice's own invoices. 0327 added the warrant
--      stubs, because a stub prints the invoice number it pays and so
--      carries numbers the counselor used that nobody here ever entered.
--      Without that half, such a number can be handed out a second time.
--      Restored from 0327, the newest file that defines it.
--
--   4. `authorization_transition` was back to a version older than 0324 —
--      it carries `when new.status = 'Paid' then nullif(new.warrant, '')`,
--      which wrote bare warrant numbers into the status log that a Billing
--      seat reads, and it has no `closed_reason` clearing at all. Note that
--      this is older than *either* file that ran: 0324's own replacement did
--      not stick, so what is live matches 0156, 0160, 0190 or 0315 rather
--      than 0324. Restored from 0364, the newest file that defines it and
--      the only one without that branch.
--
--   5. The missing clearing is why a closed authorization could not be
--      marked Paid: `authorizations_reason_means_closed` refused the row
--      because nothing emptied the reason it was closed. Fixed by the same
--      restore — 0364's version clears it on any move off Closed.
--
-- 0324's data write was re-run too. It clears `closed_reason` on two
-- authorizations that are not Closed, and it matched no rows: both rows
-- exist, neither is Closed, neither carries a reason. No client data was
-- changed by the re-run, and none is changed here.
--
-- This is a forward migration built from the current definitions in this
-- repository. It deliberately re-runs no old file: re-running old files is
-- what caused this, and a repair that worked the same way would revert
-- whatever has landed since.
--
-- Tolerates the old code: every definition here is the one production ran
-- against from 0364 until 16:29 this afternoon, so the live code was built
-- for it and has been asking for it all day. Dropping a default and turning
-- a trigger back on refuse nothing; they stop a number being invented when
-- the screen sends none, which is what the screens have always sent.

begin;

-- ── 1. the default goes first ─────────────────────────────────

alter table public.invoices alter column number drop default;

-- ── 2. and the trigger that should have been assigning it ─────

alter table public.invoices enable trigger invoices_number;

-- ── 3. invoice_number_from_the_ledger, from 0327 ──────────────
create or replace function public.invoice_number_from_the_ledger()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_floor bigint;
begin
  if new.number is not null then
    return new;
  end if;

  -- Two people raising an invoice in the same second must not be handed the
  -- same number. A sequence is the usual answer and was the wrong one here:
  -- it is deliberately not rolled back, and every verification script builds
  -- its fixtures inside a transaction that is thrown away, so forty runs of
  -- the suite spent a hundred and thirty-eight claim numbers (0323).
  perform pg_advisory_xact_lock(hashtext('public.invoices.number'));

  /*
   * The highest number anybody can point at.
   *
   * The ledger, and the warrant stubs. A stub prints the invoice number it
   * pays in the description - "954423-C Sample-V1037901-360.00" - so every
   * invoice USOR has ever paid us against is on one, whether or not this
   * practice ever recorded it. Reading both means a number Margaret used and
   * nobody entered still cannot be handed out a second time.
   *
   * A query inside a volatile function takes a fresh snapshot, so it sees the
   * rows its own statement has already written: two invoices raised by one
   * statement take two different numbers. Measured 6 November, and asserted
   * in verify_invoice_numbers so it will be noticed if it ever stops being
   * true.
   */
  select greatest(
           coalesce((select max(i.number) from public.invoices i), 0),
           coalesce((select max(l.client_code::bigint) from public.warrant_lines l
                      where l.client_code ~ '^[0-9]{6}$'), 0)
         ) + 1
    into v_floor;

  new.number := v_floor;
  return new;
end;
$$;

-- ── 4. authorization_transition, from 0364 ────────────────────

CREATE OR REPLACE FUNCTION public.authorization_transition()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_staff   uuid := public.current_staff_id();
  v_name    text;
  v_legal   boolean;
  v_missing text;
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    -- Forward, or Closed, or the two ways reality goes backwards.
    v_legal := case
      when new.status = 'Closed' then true
      when old.status = 'Authorized' and new.status = 'Due' then true
      when old.status = 'Due' and new.status = 'Submitted' then true
      when old.status = 'Submitted' and new.status = 'Paid' then true
      /**
       * Paid without a submission of ours (owner, 14 Oct 2026).
       *
       * Money arrived for something the practice never formally submitted
       * through this system - the backlog, and every item billed before the
       * CRM existed. Refusing this is what made a queue of settled work
       * unclearable, and stepping it through Submitted to get around the
       * refusal would have meant lying about a packet going out.
       */
      when old.status in ('Due', 'Authorized') and new.status = 'Paid' then true
      -- Returned for correction: the submission did not stand.
      when old.status = 'Submitted' and new.status = 'Due' then true
      -- A payment undone, which the ledger reverses off this very move.
      when old.status = 'Paid' and new.status = 'Submitted' then true
      -- Reopened from Closed, which is Admin's doing and recorded below.
      when old.status = 'Closed' then true
      -- Due back to Authorized: somebody marked it due too early.
      when old.status = 'Due' and new.status = 'Authorized' then true
      else false
    end;

    if not v_legal then
      raise exception 'An authorization does not go from % to %', old.status, new.status
        using hint = 'Authorized, Due, Submitted, Paid, and Closed from any of them.',
              errcode = 'check_violation';
    end if;

    /**
     * Reopening a closed authorization is Billing's as well as Admin's
     * (owner, 3 November 2026, part 3b).
     *
     * It was Admin's alone, and the person who closes an authorization in
     * error is almost always the person billing it. billing_hands() is the
     * same test record_payment and the corrections use, so "who may touch the
     * money" has one answer rather than three.
     */
    if old.status = 'Closed' and not public.billing_hands() then
      raise exception 'Reopening a closed authorization is Billing''s, or an Admin''s.'
        using errcode = 'check_violation';
    end if;

    /**
     * What stops a submission, and what only warns (§4, owner 7 Oct).
     *
     * Hard: the work has to have happened inside the authorization's own
     * period. That is the rule USOR actually enforces, and billing work
     * done outside the authorized dates is the mistake that gets a whole
     * submission returned.
     *
     * Hard: more than the grace past the end date. Ninety days by default,
     * and the owner's to change.
     *
     * Warning only: past the end date but inside the grace, and a missing
     * end date. Both go on the record and the worklist; neither stands in
     * front of the person billing. A wall built on inherited data stops the
     * close over something nobody at the practice did.
     *
     * None of this guards a payment being recorded. A packet that is going
     * out has to be right; money that already came in is a fact, and a
     * record that refuses to hold a fact is the bug.
     */
    if new.status = 'Submitted' then
      if new.start_date is not null and new.service_start is not null
         and new.service_start < new.start_date then
        raise exception 'The work started % and the authorization starts %',
          new.service_start, new.start_date
          using hint = 'Service dates have to sit inside the authorized period.',
                errcode = 'check_violation';
      end if;
      if new.end_date is not null and new.service_end is not null
         and new.service_end > new.end_date then
        raise exception 'The work ran to % and the authorization ends %',
          new.service_end, new.end_date
          using hint = 'Service dates have to sit inside the authorized period.',
                errcode = 'check_violation';
      end if;
      -- A coaching month is its own service period.
      if new.period is not null and new.end_date is not null
         and new.period > date_trunc('month', new.end_date)::date then
        raise exception 'That month is after the authorization ends on %', new.end_date
          using errcode = 'check_violation';
      end if;

      /**
       * The USOR forms, refused only if the practice has asked for that.
       *
       * The test is real and it is on the checklist either way; the block
       * waits for the forms to live in the system. Both sides read
       * authorization_missing_forms().
       */
      if (select require_forms_to_submit from public.org_settings where id) then
        v_missing := public.authorization_missing_forms(new.id);
        if v_missing is not null then
          raise exception 'Not ready to send: % still outstanding for %',
            v_missing, coalesce(nullif(new.number, ''), new.service_type)
            using hint = 'Finish and sign the USOR forms, then submit.',
                  errcode = 'check_violation';
        end if;
      end if;

      if public.authorization_blocked_from(new.stale_date) is not null
         and public.authorization_blocked_from(new.stale_date) < public.practice_today() then
        raise exception 'That authorization ended % and is more than % days past it',
          new.stale_date,
          (select stale_grace_days from public.org_settings where id)
          using hint = 'Enter the new authorization, or move the end date and say why.',
                errcode = 'check_violation';
      end if;
    end if;

    -- The stamps the flow is defined by, so no screen has to remember them.
    if new.status = 'Submitted' and new.submitted_on is null then
      new.submitted_on := public.practice_today();
    end if;
    if new.status = 'Submitted' then
      new.submitted_by := coalesce(new.submitted_by, v_staff);
      -- §6: fourteen days, then it is chased.
      new.followup_due := coalesce(new.followup_due, public.practice_today() + 14);
    end if;
    if new.status = 'Paid' then
      new.paid_on := coalesce(new.paid_on, public.practice_today());
      new.followup_due := null;
    end if;
    if new.status = 'Closed' then
      new.closed_at := coalesce(new.closed_at, now());
      new.closed_by := coalesce(new.closed_by, v_staff);
      new.followup_due := null;
    end if;

    /**
     * And it stops saying why it is closed when it stops being closed
     * (0324).
     *
     * V1028168 and V1041336 were Paid and still carried the reason they had
     * been closed with, because the warrant reader moved them and had
     * nothing to say about this field. Cleared here rather than asked about:
     * the event row written below holds the reason the close happened, so
     * there is nothing here to keep.
     */
    if new.status <> 'Closed' then
      new.closed_reason := '';
    end if;

    select name into v_name from public.staff where id = v_staff;
    insert into public.authorization_events (auth_id, staff_id, staff_name, was, became, note)
    values (new.id, v_staff, v_name, old.status, new.status,
            -- Paid used to write `new.warrant` here and nothing else, so
            -- thirteen rows of this log were a bare warrant number that
            -- Billing could read (0364). The number is on the payment, where
            -- Admin reads it; what belongs here is whatever somebody said.
            case when new.status = 'Closed' then new.closed_reason
                 else nullif(new.correction_note, '') end);
  end if;

  /**
   * And it is not given a closing reason while it is not closed.
   *
   * The Closed reason is an editable field on the Billing form, so this is a
   * path a person is on rather than one only the system takes - which is why
   * it is a sentence and not a silent correction like the one above.
   */
  if tg_op = 'UPDATE'
     and new.status is not distinct from old.status
     and new.status <> 'Closed'
     and coalesce(btrim(new.closed_reason), '') <> '' then
    raise exception 'That authorization is %, so there is no reason it is closed', lower(new.status)
      using hint = 'Close it, and say why as you do.',
            errcode = 'check_violation';
  end if;

  /**
   * Changing the stale date is a decision, and decisions are written down.
   *
   * §2: "yes, with logged reason". The reason is required at the moment the
   * date moves, not asked for afterwards, because afterwards nobody
   * remembers and the field stays empty forever.
   */
  if tg_op = 'UPDATE' and new.stale_date is distinct from old.stale_date then
    if coalesce(btrim(new.stale_reason), '') = '' then
      raise exception 'Moving the stale date needs a reason'
        using hint = 'Somebody will ask why this was billed after it expired.',
              errcode = 'check_violation';
    end if;
    new.stale_changed_by := coalesce(v_staff, new.stale_changed_by);
    new.stale_changed_at := now();
    select name into v_name from public.staff where id = v_staff;
    insert into public.authorization_events (auth_id, staff_id, staff_name, was, became, note)
    values (new.id, v_staff, v_name, 'stale ' || coalesce(old.stale_date::text, 'none'),
            'stale ' || coalesce(new.stale_date::text, 'none'), new.stale_reason);
  end if;

  return new;
end;
$function$;

commit;
