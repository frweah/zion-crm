-- Zion Vocational Rehab CRM — who pays is a row, not a word
--
-- B1 of the client record brief, 28 November 2026. The entity only; no screen
-- changes with it.
--
-- Tolerates the old code: nothing refuses. `payers` is new, so no deployed
-- screen sends to it; `authorizations.payer_id` is nullable and filled by a
-- trigger when the insert leaves it out, which is what every live caller
-- does. The one branch that raises - an authorization pointed at another
-- client's payer - cannot be reached by code that never names the column.
--
-- ── what this replaces ───────────────────────────────────────
--
-- "Who pays" has been three columns on three tables and a word. A client
-- carries `funding_source`, which says 'Utah VR' for all 84 of them and so
-- says nothing; an authorization carries its own copy of the same word; and
-- the office a bill actually goes to is worked out at read time by
-- `client_billing_office`, from the client's counselor's office, else their
-- referring office. Nowhere is there a row that says *who the payer is*, and
-- so there is nowhere to put a second one.
--
-- That is the whole reason for this table. The practice is the USOR side of a
-- hybrid entity and every client on file today is paid for by the state
-- through one office. The moment one of them is paid for by somebody else -
-- and the owner's four payer types say that is expected - a word on the
-- client cannot hold it, because a client would need two.
--
-- ── rank, and the one that is current ────────────────────────
--
-- `rank` is the order the payers are billed in: rank 1 is who gets the bill.
-- A unique index allows exactly one *current* rank-1 row per client - current
-- meaning `effective_to is null` - so "who pays for this client" has one
-- answer by construction rather than by convention, and a payer that ends is
-- dated out rather than overwritten.
--
-- ── Medicaid is in the vocabulary and refused elsewhere ──────
--
-- The four types are the owner's: State VR, Medicaid, Private, Other. 0226
-- refuses an HCBS Medicaid *funding source* on a client, an authorization or
-- a rate, and that refusal is untouched here - it reads `funding_source`, not
-- the payer. So a Medicaid payer row can be written today and an
-- authorization under it would not be refused, which is a gap rather than a
-- rule: when the first one is written, one of the two has to become the
-- truth. Nothing to decide yet, because all 84 backfilled rows are State VR.
--
-- ── which way the facts flow, for now ───────────────────────
--
-- The counselor and the billing office are the client's today: they are
-- edited on the client's record and read everywhere else. So the payer row
-- *follows* the client - a trigger keeps the current State VR row's counselor
-- and office in step - rather than the other way round, because a copy that
-- goes stale is the two-truths problem the brief exists to end. B3 moves the
-- editing into the Billing section and B5 takes the old route away; the
-- trigger goes with it, and the arrow turns round once there is one place.

begin;

-- ── the payers ───────────────────────────────────────────────

create table if not exists public.payers (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  rank integer not null default 1,
  payer_type text not null,
  name text not null,
  -- Who the bill is actually sent to, where that is not the payer itself: a
  -- managed-care intermediary, a fiscal agent, a parent company. Empty for a
  -- State VR row, which is billed through its own office.
  bills_through text not null default '',
  -- The payer's own reference for this client - a member number, a case
  -- number. Never a warrant or a voucher number: those are Admin's and
  -- verify_no_warrant_in_prose asks this column like any other.
  reference text not null default '',
  effective_from date not null default public.practice_today(),
  effective_to date,
  -- Where a State VR bill goes, and the counselor who authorises the work.
  -- Both null for a payer that is not the state.
  billing_office_id uuid references public.billing_offices(id) on delete set null,
  counselor_id uuid references public.counselors(id) on delete set null,
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payers_type_known
    check (payer_type in ('State VR', 'Medicaid', 'Private', 'Other')),
  constraint payers_has_a_name check (btrim(name) <> ''),
  constraint payers_ranked_from_one check (rank >= 1),
  constraint payers_dates_in_order
    check (effective_to is null or effective_to >= effective_from)
);

comment on table public.payers is
  'Who pays for a client, in billing order. Rank 1 gets the bill. One current '
  'rank-1 row per client, enforced by an index rather than by habit; a payer '
  'that ends is dated out rather than overwritten.';

comment on column public.payers.rank is
  'The order the payers are billed in. 1 is who gets the bill.';

comment on column public.payers.effective_to is
  'The day this payer stopped paying. Null means current, and only one '
  'current rank-1 row per client is allowed.';

-- One current answer to "who pays for this client", by construction.
create unique index if not exists payers_one_current_first
  on public.payers (client_id)
  where rank = 1 and effective_to is null;

-- And one current row at each lower rank too, so a second payer cannot be
-- recorded twice over.
create unique index if not exists payers_one_current_per_rank
  on public.payers (client_id, rank)
  where effective_to is null;

create index if not exists payers_for_client on public.payers (client_id);
create index if not exists payers_by_office on public.payers (billing_office_id)
  where billing_office_id is not null;

-- ── who may read, and nobody writes directly ─────────────────

alter table public.payers enable row level security;

drop policy if exists payers_read on public.payers;
create policy payers_read on public.payers
  for select using ((select public.is_active_staff()));
select public.apply_system_read_only('public.payers');

-- `authenticated` is in the revoke because of Supabase's default
-- privileges: anything created in `public` on this project arrives with
-- INSERT, UPDATE and DELETE for the app role whether or not the migration
-- grants them. Revoking from public and anon alone leaves a table that
-- says read-only and is not, and verify_payers asks the catalog rather
-- than reading this migration - which is how this was found.
revoke all on public.payers from public, anon, authenticated;
grant select on public.payers to authenticated;
grant all on public.payers to service_role;

-- There is no insert, update or delete policy for a signed-in person, which
-- is deliberate and is the state B1 leaves this in: the only writer is the
-- trigger below, which is a definer. The door a person uses arrives with the
-- Billing section in B3, as a function, for the same reason every other write
-- in this schema is one.

-- ── the authorization says which payer ───────────────────────

alter table public.authorizations
  add column if not exists payer_id uuid references public.payers(id) on delete set null;

comment on column public.authorizations.payer_id is
  'Which of the client''s payers this authorization is billed to. Filled from '
  'the client''s current rank-1 payer when the insert leaves it out, so an '
  'authorization always says who is paying for it.';

create index if not exists authorizations_by_payer on public.authorizations (payer_id)
  where payer_id is not null;

/*
 * The column has to be granted by name.
 *
 * 0360 closed the warrant column on this table, and closing one column means
 * granting the rest one by one - so a column added later is readable by
 * nobody until somebody says otherwise, and a screen quietly losing a field
 * is the kind of breakage that gets blamed on anything but permissions.
 * verify_columns asks this both ways round.
 *
 * SELECT only. Nothing deployed sets a payer, and the write arrives in B3 as
 * a function, which is a definer and does not need the grant.
 */
grant select (payer_id) on public.authorizations to authenticated;

-- ── the payer row follows the client, for now ────────────────

create or replace function public.payer_follows_the_client()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_office uuid;
  v_agency text;
begin
  select b.billing_office_id into v_office
    from public.client_billing_office b
   where b.client_id = new.id;

  select coalesce(nullif(k.agency, ''), 'Utah State Office of Rehabilitation')
    into v_agency
    from public.counselors k
   where k.id = new.counselor_id;

  insert into public.payers (
    client_id, rank, payer_type, name, billing_office_id, counselor_id
  )
  values (
    new.id, 1, 'State VR',
    coalesce(v_agency, 'Utah State Office of Rehabilitation'),
    v_office, new.counselor_id
  )
  on conflict do nothing;

  -- Already there: keep the state's row in step with where those two facts
  -- are still edited. Only the State VR row, and only the current one - a
  -- payer that has been dated out is history and is not rewritten.
  update public.payers p
     set counselor_id = new.counselor_id,
         billing_office_id = v_office,
         name = coalesce(v_agency, p.name),
         updated_at = now()
   where p.client_id = new.id
     and p.rank = 1
     and p.effective_to is null
     and p.payer_type = 'State VR'
     and (p.counselor_id is distinct from new.counselor_id
          or p.billing_office_id is distinct from v_office);

  return null;
end;
$$;

comment on function public.payer_follows_the_client is
  'Gives a new client their rank-1 State VR payer, and keeps that row''s '
  'counselor and office in step with the client''s while those two facts are '
  'still edited on the client. B3 moves the editing to Billing and the arrow '
  'turns round.';

-- Called from a trigger and from nowhere else, so it is granted to nobody:
-- the trigger is a definer itself and calls with the owner's rights.
revoke all on function public.payer_follows_the_client() from public, anon, authenticated;

drop trigger if exists payer_follows_the_client on public.clients;
create trigger payer_follows_the_client
  after insert or update of counselor_id, referring_office on public.clients
  for each row execute function public.payer_follows_the_client();

-- ── an authorization inherits its client's payer ─────────────

create or replace function public.authorization_takes_a_payer()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_payer_client uuid;
begin
  select p.client_id into v_payer_client
    from public.payers p where p.id = new.payer_id;

  /*
   * Filed against the wrong person, and moved.
   *
   * An authorization that changes client takes its new client's payer with
   * it: the bill now goes to whoever pays for the person it is actually for.
   * The first version of this function refused the move instead, because it
   * saw a payer belonging to another client and could not tell the two cases
   * apart - and `verify_filing_by_filename` caught it, which is a script
   * about reading a filename off a document and nothing to do with payers.
   * Refiling a document onto the right record is routine; refusing it would
   * have been a screen somebody could not use.
   */
  if tg_op = 'UPDATE' and new.client_id is distinct from old.client_id then
    if new.payer_id is null or v_payer_client is distinct from new.client_id then
      select p.id into new.payer_id
        from public.payers p
       where p.client_id = new.client_id
         and p.rank = 1
         and p.effective_to is null
       limit 1;
    end if;
    return new;
  end if;

  if new.payer_id is null then
    select p.id into new.payer_id
      from public.payers p
     where p.client_id = new.client_id
       and p.rank = 1
       and p.effective_to is null
     limit 1;
    return new;
  end if;

  -- Somebody named a payer while the client stayed the same. It has to be
  -- this client's, or the bill would go to an office that has never heard of
  -- them. Unreachable by anything live, because nothing deployed names this
  -- column at all.
  if v_payer_client is distinct from new.client_id then
    raise exception 'That payer belongs to another client — pick one of this client''s payers.';
  end if;

  return new;
end;
$$;

comment on function public.authorization_takes_a_payer is
  'Fills an authorization''s payer from the client''s current rank-1 payer '
  'when the insert leaves it out, and refuses one that belongs to somebody '
  'else.';

revoke all on function public.authorization_takes_a_payer() from public, anon, authenticated;

drop trigger if exists authorization_takes_a_payer on public.authorizations;
create trigger authorization_takes_a_payer
  before insert or update of payer_id, client_id on public.authorizations
  for each row execute function public.authorization_takes_a_payer();

-- ── the backfill ─────────────────────────────────────────────

/*
 * Every client on file gets their rank-1 State VR row, merged-away records
 * included: a record outlives the client it was merged into (0-whatever the
 * rule is numbered), and a records request answered about one of them should
 * say who was paying.
 *
 * Counted first and reported to the owner before this ran: 84 clients not
 * merged, of which 68 resolve a billing office and 67 a counselor. The 17
 * with no counselor get a row with a null counselor rather than no row - the
 * payer is the state agency whether or not a counselor is named - and the 16
 * with no office resolved get a null office for the same reason.
 *
 * `effective_from` is the day the client was created, not today: the state
 * has been paying for them since they were referred, and dating every row to
 * the migration would claim 84 payers started on one afternoon.
 */
insert into public.payers (
  client_id, rank, payer_type, name, billing_office_id, counselor_id,
  effective_from, note
)
select c.id, 1, 'State VR',
       coalesce(nullif(k.agency, ''), 'Utah State Office of Rehabilitation'),
       b.billing_office_id,
       c.counselor_id,
       c.created_at::date,
       'Backfilled from the client''s counselor and referring office (0410).'
  from public.clients c
  left join public.counselors k on k.id = c.counselor_id
  left join public.client_billing_office b on b.client_id = c.id
 where not exists (
   select 1 from public.payers p
    where p.client_id = c.id and p.rank = 1 and p.effective_to is null
 );

-- And every authorization points at its client's row. All 180 of them are on
-- a client that is still there, so none is left without one.
update public.authorizations a
   set payer_id = p.id
  from public.payers p
 where p.client_id = a.client_id
   and p.rank = 1
   and p.effective_to is null
   and a.payer_id is null;

-- ── and it is disclosed ──────────────────────────────────────

/*
 * A records request is answered with what the practice holds. Who is paying
 * for somebody, which office the bills go to and under what reference is
 * held because of them, so it is theirs.
 *
 * Rebuilt from the definition the database has rather than from the migration
 * that last wrote it, because this function has been replaced four times and
 * re-stating an older body would quietly revert the newer one.
 */
CREATE OR REPLACE FUNCTION public.records_request_bundle(p_client uuid, p_purpose text DEFAULT 'Records request'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_bundle jsonb;
begin
  v_bundle := public.records_request_bundle_before_reports(p_client, p_purpose);

  return v_bundle
    || jsonb_build_object(
      /*
       * The other spellings of their own name (0303).
       *
       * A client's name as somebody else writes it is the client's data. The
       * practice holds these so a warrant or an invoice under one spelling
       * finds the record, and a records request that left them out would be
       * answered with less than the practice holds. Where each spelling was
       * seen is included, because that is the part that explains why it is
       * on file at all.
       */
      'other_spellings', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'spelling', a.name,
                 'seen_on', a.source,
                 'why', nullif(a.note, ''),
                 'added_by', nullif(a.added_by_name, ''),
                 'added_at', a.at
               ) order by a.name), '[]'::jsonb)
          from public.client_aliases a where a.client_id = p_client
      ),
      /*
       * The invoices sent about them (0306).
       *
       * A client's invoices are a record of what the practice billed the
       * state for work done with them, and theirs to see. The services on
       * each one come with it: a figure with no lines behind it is a number
       * somebody has to take on trust.
       */
      /*
       * What was noticed about them and not yet filed (0317).
       *
       * An item in somebody's "To file" inbox is not on the client's record -
       * that is the whole design, and it is why an unconfirmed appointment
       * cannot reach a report. It is still something the practice holds with
       * this client's name against it, and a records request is answered with
       * what the practice holds rather than with what it has decided to act
       * on. A discarded one is in here too: the row stays so the sweep does
       * not offer it again, and a row that stays is a row that is disclosed.
       */
      'noticed_not_filed', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'what', nullif(f.title, ''),
                 'where_from', f.source,
                 'when', f.happened_at,
                 'why_this_client', nullif(f.guess_why, ''),
                 'state', f.state,
                 'outcome', nullif(f.outcome, ''),
                 'about', f.category,
                 'what_was_written', nullif(f.note, ''),
                 'decided_by', nullif(f.decided_by_name, ''),
                 'decided_at', f.decided_at
               ) order by f.happened_at desc nulls last), '[]'::jsonb)
          from public.to_file f where f.client_id = p_client
      ),
      /*
       * The numbers the practice holds for them, and the people around them
       * (0330).
       *
       * A client's other phone numbers are the client's data, and so is the
       * fact that the practice holds their daughter-in-law's number, her
       * name, how she is related, and whether she gets the weekly update. A
       * records request is answered with what the practice holds about this
       * person, and a contact's details are held because of them.
       *
       * A contact who has come off the record is in here too. The row stays
       * so the texts they sent keep their name, and a row that stays is a row
       * that is disclosed.
       */
      'other_numbers', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'number', p.phone,
                 'what_it_is', p.label,
                 'note', nullif(p.note, ''),
                 'added_by', (select nullif(s.name, '') from public.staff s where s.id = p.added_by),
                 'added_at', p.created_at
               ) order by p.created_at), '[]'::jsonb)
          from public.client_phones p where p.client_id = p_client
      ),
      /*
       * The weekly updates drafted about them (0338).
       *
       * A text the practice wrote about this client and sent to their phone
       * is plainly theirs. So is one it drafted and decided not to send, and
       * the reason it gave - a record of what the practice was going to say
       * is as much about them as what it said.
       *
       * The facts the draft was assembled from come with it. They are the
       * answer to "where did that sentence come from", which is the question
       * somebody asks about a text months later.
       */
      /*
       * The recordings of meetings with them (0344).
       *
       * A recording of a client talking about their own life is theirs, and
       * so is a machine's transcript of it. So is one nobody confirmed: the
       * practice holds the audio and the transcript either way, and a
       * records request is answered with what the practice holds rather than
       * with what it decided to act on.
       *
       * The transcript goes in as it was read, speaker turns and all, and
       * the draft summary with it - including a draft that was never
       * confirmed, which is a thing the practice wrote about them and did
       * not use. What it became, where it was confirmed, is named by the
       * contact log entry and the note, both of which are disclosed in their
       * own sections above.
       */
      'recordings', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'recorded_on', (select a.document_date from public.attachments a
                                  where a.id = g.attachment_id),
                 'file', (select a.filename from public.attachments a where a.id = g.attachment_id),
                 'minutes', g.minutes,
                 'state', g.state,
                 'recorded_by', (select nullif(s.name, '') from public.staff s where s.id = g.staff_id),
                 'what_was_said', g.transcript,
                 'as_it_was_read', g.turns,
                 'what_was_drafted_or_confirmed', g.summary,
                 'confirmed_by', (select nullif(s.name, '') from public.staff s where s.id = g.confirmed_by),
                 'confirmed_at', g.confirmed_at,
                 'why_not_used', nullif(g.reason, ''),
                 'added_at', g.created_at
               ) order by g.created_at desc), '[]'::jsonb)
          from public.recordings g where g.client_id = p_client
      ),
      'weekly_updates', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'week_from', w.week_start,
                 'week_to', w.week_start + 6,
                 'to', case when w.contact_id is null then 'the client'
                            else (select t.name || ' (' || t.relationship || ')'
                                    from public.client_contacts t where t.id = w.contact_id) end,
                 'number', w.phone,
                 'what_it_said', w.body,
                 'what_it_was_made_from', w.facts,
                 'state', w.state,
                 'why_not_sent', nullif(w.reason, ''),
                 'drafted_at', w.drafted_at,
                 'changed_by', (select nullif(s.name, '') from public.staff s where s.id = w.edited_by),
                 'decided_by', (select nullif(s.name, '') from public.staff s where s.id = w.decided_by),
                 'sent_at', w.sent_at
               ) order by w.week_start desc), '[]'::jsonb)
          from public.weekly_updates w where w.client_id = p_client
      ),
      'contacts', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'name', t.name,
                 'relationship', t.relationship,
                 'number', t.phone,
                 'what_the_number_is', t.phone_label,
                 'email', nullif(t.email, ''),
                 'gets_the_weekly_update', t.receives_updates,
                 'may_speak_for_the_client', t.may_speak_for,
                 'on_the_record', t.active,
                 'note', nullif(t.note, ''),
                 'added_by', (select nullif(s.name, '') from public.staff s where s.id = t.added_by),
                 'added_at', t.created_at
               ) order by t.created_at), '[]'::jsonb)
          from public.client_contacts t where t.client_id = p_client
      ),
      'invoices', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'invoice', i.number,
                 'sent_on', i.submitted_on,
                 'sent_to', nullif(i.sent_to, ''),
                 'office', (select b.name from public.billing_offices b where b.id = i.office_id),
                 'sent_by', (select nullif(s.name, '') from public.staff s where s.id = i.submitted_by),
                 'authorization', (select nullif(a.number, '') from public.authorizations a where a.id = i.auth_id),
                 'claim', i.claim,
                 'amount', i.amount,
                 'status', i.status,
                 'paid_on', i.paid_on,
                 'amount_paid', i.amount_paid,
                 'note', nullif(i.note, ''),
                 'services', (
                   select coalesce(jsonb_agg(jsonb_build_object(
                            'on', l.on_date, 'what', nullif(l.description, ''),
                            'hours', l.hours, 'rate', l.rate, 'amount', l.amount
                          ) order by l.on_date), '[]'::jsonb)
                     from public.invoice_lines l where l.invoice_id = i.id)
               ) order by i.number), '[]'::jsonb)
          from public.invoices i where i.client_id = p_client
      ),
      'weekly_reports', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'week_from', w.week_start,
                 'week_to', w.week_start + 6,
                 'status', w.status,
                 'kept_by', (select nullif(s.name, '') from public.staff s where s.id = w.owner_id),
                 'confirmed_by', (select nullif(s.name, '') from public.staff s where s.id = w.confirmed_by),
                 'confirmed_at', w.confirmed_at,
                 'what_staff_wrote', nullif(w.note, ''),
                 'what_the_record_showed', w.content
               ) order by w.week_start), '[]'::jsonb)
          from public.client_weekly_reports w where w.client_id = p_client
      ),
      'reports', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'report', m.template,
                 'period', m.period,
                 'status', m.status,
                 'due_on', m.due_on,
                 'kept_by', (select nullif(s.name, '') from public.staff s where s.id = m.owner_id),
                 'signed_by', (select nullif(s.name, '') from public.staff s where s.id = m.signed_by),
                 'signed_at', m.signed_at,
                 'sent_at', m.sent_at,
                 'sent_to', nullif(m.sent_to, ''),
                 'reopened_because', nullif(m.reopen_reason, ''),
                 'what_staff_wrote', nullif(m.note, ''),
                 'what_the_record_showed', m.content,
                 'document', (select a.filename from public.attachments a
                               where a.id = m.pdf_attachment_id)
               ) order by m.period, m.template), '[]'::jsonb)
          from public.client_reports m where m.client_id = p_client
      ),
      /*
       * Who is paying for them, and who the bill goes to (0410).
       *
       * Held because of this client, so it is theirs. The counselor and the
       * office are named rather than given as ids, because a bundle is read
       * by a person. A payer that has been dated out is in here too: it is
       * part of what the practice holds about who paid for what.
       */
      'who_pays', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'billed_in_order', y.rank,
                 'payer', y.payer_type,
                 'who', y.name,
                 'billed_through', nullif(y.bills_through, ''),
                 'their_reference', nullif(y.reference, ''),
                 'paying_since', y.effective_from,
                 'paid_until', y.effective_to,
                 'office_the_bills_go_to',
                   (select nullif(b.name, '') from public.billing_offices b
                     where b.id = y.billing_office_id),
                 'counselor',
                   (select nullif(k.name, '') from public.counselors k
                     where k.id = y.counselor_id),
                 'why_this_is_on_file', nullif(y.note, '')
               ) order by y.rank, y.effective_from), '[]'::jsonb)
          from public.payers y where y.client_id = p_client
      ));
end;
$function$;

-- ── and the merge can read a partial unique index ────────────

/*
 * `merge_clients` moves every row that points at the merged-away record onto
 * the one that is kept, and where a unique key would collide it drops the
 * merged record's row first, because the two say the same thing and the kept
 * record's is the one that survives. It found those keys by asking the
 * catalogue for every unique index on the table - and only the ones with no
 * predicate, which was true of every unique index in this schema until this
 * migration added two.
 *
 * So the first version of 0410 broke every merge. The collision went unseen,
 * the blind move raised `unique_violation`, and that is not one of the two
 * errors the merge takes as an answer - so the whole merge failed, not just
 * the one table. Four verify scripts said so at once, none of them about
 * payers: client_aliases, client_corrections, client_merge, job_lead_status.
 *
 * A partial unique index is a collision like any other; it is just a
 * collision among the rows the predicate admits. So the index's own predicate
 * comes out of the catalogue with it and is applied to both sides, and a
 * payer that has been dated out - which the predicate excludes - moves across
 * as the history it is.
 *
 * Rebuilt from the definition the database has, not from the migration that
 * last wrote it.
 */

CREATE OR REPLACE FUNCTION public.merge_clients(p_from uuid, p_into uuid)
 RETURNS TABLE(moved text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_from public.clients;
  v_into public.clients;
  r record;
  v_n integer;
  v_log text[] := '{}';
  v_sets text;
  u record;
  v_match text;
  v_dropped integer;
  v_refused text;
begin
  if not public.is_admin() then
    raise exception 'Only Admin merges client records.' using errcode = 'insufficient_privilege';
  end if;
  if p_from is null or p_into is null or p_from = p_into then
    raise exception 'Name two different records to merge.';
  end if;

  select * into v_from from public.clients where id = p_from for update;
  if not found then raise exception 'The record to merge away does not exist.'; end if;
  select * into v_into from public.clients where id = p_into for update;
  if not found then raise exception 'The record to keep does not exist.'; end if;
  if v_from.merged_into is not null then raise exception 'That record was already merged.'; end if;
  if v_into.merged_into is not null then raise exception 'The record to keep was itself merged away.'; end if;

  -- ── private details: one row per client ────────────────────
  if exists (select 1 from public.client_private where client_id = p_into) then
    update public.client_private i
       set dob = coalesce(i.dob, f.dob),
           address = coalesce(nullif(i.address, ''), f.address)
      from public.client_private f
     where i.client_id = p_into and f.client_id = p_from;
    delete from public.client_private where client_id = p_from;
  else
    update public.client_private set client_id = p_into where client_id = p_from;
  end if;

  -- ── everything else that points at it ─────────────────────
  for r in
    select c.conrelid::regclass as tbl, a.attname as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
     where c.contype = 'f'
       and c.confrelid = 'public.clients'::regclass
       and array_length(c.conkey, 1) = 1
       and c.conrelid not in ('public.client_private'::regclass, 'public.access_log'::regclass, 'public.clients'::regclass)
  loop
    v_refused := null;

    /**
     * The move, and a refusal taken as an answer.
     *
     * A log that will not be changed is left where the thing happened. Which
     * logs those are is not read off their wording any more - it is found out
     * by asking them. The block has an exception clause, so it is a savepoint:
     * a refusal undoes this table's move and leaves the rest of the merge
     * standing.
     */
    begin
      -- A unique key that includes the client column collides the moment both
      -- records have a row with the same one: one weekly report per client
      -- per week, one monthly report per client per month, one of several
      -- others. Moving blindly raises unique_violation and takes the whole
      -- merge with it, which is the second thing that stopped a real merge on
      -- 29 October.
      --
      -- Where they collide, the kept record's row wins and the merged-away
      -- one goes. That is the only defensible way round: the two rows say the
      -- same thing about the same week, and the kept record's is the one on
      -- the record that survives. The count is reported rather than swallowed.
      for u in
        select array_agg(a.attname order by k.ord) as cols,
               coalesce(pg_get_expr(i.indpred, i.indrelid), 'true') as pred
          from pg_index i
          join unnest(i.indkey) with ordinality k(attnum, ord) on true
          join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
         where i.indrelid = r.tbl and i.indisunique
         group by i.indexrelid, i.indpred, i.indrelid
        having r.col = any (array_agg(a.attname))
      loop
        select coalesce(string_agg(format('i.%1$I is not distinct from f.%1$I', c), ' and '), 'true')
          into v_match
          from unnest(u.cols) c
         where c <> r.col;

        execute format(
          'delete from %1$s where ctid in ('
            || 'select f.ctid'
            || '  from (select ctid, * from %1$s where %2$I = $1 and %4$s) f'
            || '  join (select * from %1$s where %2$I = $2 and %4$s) i on %3$s)',
          r.tbl, r.col, v_match, u.pred) using p_from, p_into;
        get diagnostics v_dropped = row_count;
        if v_dropped > 0 then
          v_log := v_log || format('%s: %s dropped, the kept record already had them', r.tbl, v_dropped);
        end if;
      end loop;

      execute format('update %s set %I = $1 where %I = $2', r.tbl, r.col, r.col) using p_into, p_from;
      get diagnostics v_n = row_count;
      if v_n > 0 then
        v_log := v_log || format('%s: %s', r.tbl, v_n);
      end if;
    exception
      when check_violation or insufficient_privilege then
        v_refused := 'refused';
    end;

    if v_refused is not null then
      execute format('select count(*) from %s where %I = $1', r.tbl, r.col) into v_n using p_from;
      if v_n > 0 then
        v_log := v_log || format('%s: %s left on the merged record, which is where it happened', r.tbl, v_n);
      end if;
    end if;
  end loop;

  -- ── the record's own fields: blanks filled, nothing overwritten ──
  -- The unique identities are taken off the old record first, so they can
  -- go on the kept one.
  update public.clients set legacy_id = null, client_no = null, ghl_id = null where id = p_from;

  select string_agg(
           case when data_type in ('text', 'character varying')
                then format('%1$I = coalesce(nullif(i.%1$I, %2$L), f.%1$I)', column_name, '')
                else format('%1$I = coalesce(i.%1$I, f.%1$I)', column_name) end,
           ', ')
    into v_sets
    from information_schema.columns
   where table_schema = 'public' and table_name = 'clients'
     and column_name not in ('id', 'name', 'status', 'stage', 'created_at', 'updated_at', 'merged_into',
                             'legacy_id', 'client_no', 'ghl_id');
  execute format('update public.clients i set %s from (select ($1::public.clients).*) f where i.id = $2', v_sets)
    using v_from, p_into;

  update public.clients
     set legacy_id = coalesce(legacy_id, v_from.legacy_id),
         client_no = coalesce(client_no, v_from.client_no),
         ghl_id    = coalesce(ghl_id, v_from.ghl_id),
         -- The relationship began with the older record.
         created_at = least(created_at, v_from.created_at)
   where id = p_into;

  update public.clients set merged_into = p_into, status = 'Closed' where id = p_from;

  return query select unnest(v_log || array['merged'::text]);
end;
$function$;

commit;
