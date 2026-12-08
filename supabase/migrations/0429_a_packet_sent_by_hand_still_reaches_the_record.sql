-- ─────────────────────────────────────────────────────────────
-- 0429 — a packet sent by hand still reaches the record
--
-- There is one door in this application that marks an authorization
-- submitted, and it is the one that sends the packet: a signed USOR form
-- emailed from the client's record calls `submit_authorization_on_send`,
-- which moves Authorized → Due → Submitted, raises the invoice, and starts
-- the fourteen-day chase (0162, 0306).
--
-- Billing does not always send it from here. A packet put together in Word
-- and emailed from Outlook leaves the record untouched, and the only trace
-- it leaves anywhere is the copy filed in the client's OneDrive folder,
-- which the agent brings in and files as paper. Nothing then asks the
-- question the send door asks for itself.
--
-- Measured before this was written, on 8 December 2026:
--
--   * 134 invoice documents are on file and 91 of them sit on an
--     authorization. 89 of those authorizations are Paid, which is the whole
--     of the evidence that this path used to be worked by hand and caught up
--     with later.
--   * the newest invoice document arrived on 3 November, five weeks ago.
--   * four signed USOR 148s — the CRP billable hours form, which is what a
--     packet is built around — have arrived since 1 October: 6 October, 2
--     and 10 November, 4 December. Three of the four are on clients holding
--     an authorization that is still Authorized, so three packets' worth of
--     work is on file with nothing on the money side to show for it.
--   * one Due authorization has an invoice document on it and no invoice
--     number at all.
--
-- So this is not a backlog of two hundred. It is a trickle, and a trickle
-- with no one watching it is exactly how the 42 authorizations of 0426 were
-- lost. What goes in here is the question, addressed to the person who can
-- answer it, with the answer recorded either way.
--
-- ── it asks rather than decides ──────────────────────────────
--
-- A 148 on file does not prove a packet went out. It proves the client
-- signed the hours, which is the step before. So nothing here moves an
-- authorization on its own: the paper raises a question with two answers —
-- the packet went out, or this was not a submission — and both are recorded
-- on the paper so the question is asked once.
--
-- The month is asked rather than guessed where the service is monthly. Job
-- Coaching bills on a monthly child authorization, and a month read wrongly
-- off a document filed in December for November's hours would open a child
-- for the wrong period and pay the wrong one.
--
-- Tolerates the old code: the column is nullable and no deployed code writes
-- it, the constraint permits null, and the two functions are new, so nothing
-- live can be refused by anything in this file.
-- ─────────────────────────────────────────────────────────────

-- ── the answer, kept on the paper that raised the question ───
--
-- On the attachment rather than on the inbox row, because the attachment is
-- what every seat with billing hands can already read: the document queue
-- deliberately shows Billing nothing but authorizations (0103, and the
-- policy 0427 rewrote), and widening that to ask a billing question would be
-- opening the whole queue to answer one.
alter table public.attachments
  add column if not exists packet_said text,
  add column if not exists packet_said_by uuid references public.staff(id),
  add column if not exists packet_said_at timestamptz;

alter table public.attachments
  drop constraint if exists attachments_packet_said_known;
alter table public.attachments
  add constraint attachments_packet_said_known
  check (packet_said is null or packet_said in ('Submitted', 'Not a submission'));

-- ── the question, one row per piece of paper ─────────────────
--
-- The authorization is proposed only when there is exactly one it could be:
-- one open authorization on that client, with no invoice already submitted
-- against it. Where the client has two, the row still appears and the person
-- picks — a guess between two authorizations is a bill against the wrong one,
-- and that is found at the end of a month when the payment is short.
--
-- `choices` is the count, so the screen can tell the two cases apart without
-- asking a second question.
create or replace view public.packets_to_confirm as
with paper as (
  select t.id, t.client_id, t.filename, t.created_at, t.document_date,
         case when t.category = 'Invoice' then 'An invoice'
              else 'A signed USOR 148' end as what_arrived
    from public.attachments t
   where t.packet_said is null
     and t.client_id is not null
     and (t.category = 'Invoice'
          or t.filename ~* '(^|[^a-z0-9])(148|billable)([^a-z0-9]|$)')
     -- Far enough back to cover a quarter, so a packet filed in September
     -- and never recorded is still asked about, and not so far back that the
     -- paper of a practice that worked this by hand all year comes with it.
     and t.created_at > now() - interval '120 days'
),
open_auths as (
  -- A monthly service is a family, and the family is what a packet goes
  -- against. The parent carries the authorization; a child carries each
  -- month; and the send door resolves the family itself from whichever of
  -- them it is handed, finding or opening the child for the month it is
  -- given. So the parent is proposed and the children are not choices.
  --
  -- The first version of this asked for open authorizations without saying
  -- which of the two a monthly one is, and the live answer on 8 December 2026
  -- said what that costs: 52 of the 64 rows proposed a child, every one of
  -- them December's, to answer paper filed in September and October — ten
  -- children of one client reading as ten authorizations to choose between.
  select a.id, a.client_id, a.number, a.service_type, a.status,
         coalesce(r.recurrence, 'One-time') = 'Monthly' as monthly
    from public.authorizations a
    left join public.billing_service_rules r on r.service = a.service_type
   where a.parent_id is null
     and not a.is_placeholder
     and case
           when coalesce(r.recurrence, 'One-time') = 'Monthly'
             -- Every month is a submission of its own, so a family with
             -- months already billed is still what this month's packet goes
             -- against. It stops being one when its dates run out.
             then a.status <> 'Closed' and a.end_date >= public.practice_today()
             -- A one-time authorization is answered once, and one already
             -- submitted or paid is not what newly filed paper was for.
             else a.status in ('Authorized', 'Due')
                  and not exists (select 1 from public.invoices i
                                   where i.auth_id = a.id
                                     and i.status in ('Submitted', 'Short-paid', 'Paid'))
         end
),
counted as (
  select client_id, count(*) as choices from open_auths group by client_id
)
select p.id                                   as document_id,
       p.client_id,
       c.name                                 as client_name,
       p.filename                             as what,
       p.what_arrived,
       p.created_at                           as filed_at,
       coalesce(p.document_date, p.created_at::date) as dated,
       to_char(coalesce(p.document_date, p.created_at::date), 'YYYY-MM') as suggested_month,
       n.choices,
       o.id                                   as auth_id,
       nullif(o.number, '')                   as auth_number,
       o.service_type,
       o.status                               as auth_status,
       o.monthly,
       public.business_days_between(p.created_at, now()) as working_days_waiting,
       public.business_days_between(p.created_at, now()) > 1 as late
  from paper p
  join public.clients c on c.id = p.client_id
  join counted n on n.client_id = p.client_id
  left join open_auths o on o.client_id = p.client_id and n.choices = 1;

alter view public.packets_to_confirm set (security_invoker = true);
revoke all on public.packets_to_confirm from authenticated;
grant select on public.packets_to_confirm to authenticated;

-- ── the packet went out ──────────────────────────────────────
--
-- The same door the send uses, so there is still one way an authorization
-- becomes Submitted and one place the invoice is raised. This adds the
-- recording of the answer and nothing else about what submitting means.
create or replace function public.that_packet_went_out(
  p_doc uuid,
  p_auth uuid,
  p_month text default ''
)
returns text
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_staff uuid := public.current_staff_id();
  v_paper public.attachments%rowtype;
  v_auth  public.authorizations%rowtype;
  v_moved uuid;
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

  v_moved := public.submit_authorization_on_send(p_auth, coalesce(p_month, ''), '', v_staff);
  if v_moved is null then
    raise exception 'The authorization did not move.' using errcode = 'check_violation';
  end if;

  update public.attachments
     set packet_said = 'Submitted', packet_said_by = v_staff, packet_said_at = now()
   where id = p_doc and packet_said is null;

  return 'Submitted, and the invoice is raised.';
end;
$$;
revoke execute on function public.that_packet_went_out(uuid, uuid, text) from public, anon;
grant execute on function public.that_packet_went_out(uuid, uuid, text) to authenticated, service_role;

-- ── or it was never a submission ─────────────────────────────
--
-- The signed hours form arrives before the packet does, and a second copy of
-- an invoice already paid arrives after. Both are ordinary, and both have to
-- be answerable, or the list becomes the thing nobody reads.
create or replace function public.that_was_not_a_submission(p_doc uuid)
returns text
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_staff uuid := public.current_staff_id();
  v_said  text;
begin
  if not public.billing_hands() then
    raise exception 'Answering a packet is Billing''s, or an Admin''s.'
      using errcode = 'insufficient_privilege';
  end if;
  if v_staff is null then
    raise exception 'Only a member of staff answers a packet.'
      using errcode = 'insufficient_privilege';
  end if;

  select packet_said into v_said from public.attachments where id = p_doc;
  if not found then
    raise exception 'There is no such document.' using errcode = 'no_data_found';
  end if;
  if v_said is not null then
    raise exception 'That paper has been answered already.' using errcode = 'check_violation';
  end if;

  update public.attachments
     set packet_said = 'Not a submission', packet_said_by = v_staff, packet_said_at = now()
   where id = p_doc and packet_said is null;

  return 'Recorded.';
end;
$$;
revoke execute on function public.that_was_not_a_submission(uuid) from public, anon;
grant execute on function public.that_was_not_a_submission(uuid) to authenticated, service_role;

comment on view public.packets_to_confirm is
  'Paper that may mean a packet went out by hand: the question, with the authorization proposed where there is only one it could be.';
comment on function public.that_packet_went_out(uuid, uuid, text) is
  'Marks the authorization submitted through the send door and records the answer on the paper.';
comment on function public.that_was_not_a_submission(uuid) is
  'Records that this paper is not a packet that went out, so it is asked about once.';
