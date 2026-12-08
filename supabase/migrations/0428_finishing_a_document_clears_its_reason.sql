-- ─────────────────────────────────────────────────────────────
-- 0428 — a door says what it does to the reason, rather than relying on it
--
-- The table has said since 0426 that a finished document has nothing in its
-- way:
--
--   check (not (state = 'Filed' and stopped_because is not null))
--
-- and 0427's two doors set state to 'Filed' while leaving `stopped_because`
-- where it was. Read on the constraint alone that is a door refused on every
-- row it was written for, because all 193 of them carry 'No client match'.
-- It is not, and the reason is two migrations away: 0426 also installed
-- `inbox_document_clears_the_way`, a before-update trigger that nulls the
-- reason whenever a document stops waiting. So the constraint was never
-- going to bite and 0427 worked.
--
-- What is written here is the same thing said out loud at the point it
-- happens. Two reasons for it rather than one, neither of them a bug fix:
-- a door that finishes a document and does not mention the reason only works
-- while that trigger is there, and `verify_the_sorting` now asks the trigger
-- its own question instead of proving it by accident through a door.
--
-- Tolerates the old code: both functions already exist and are callable, and
-- this changes only which columns they name. Nothing a screen sends changes,
-- and the result is what the trigger was already producing.
-- ─────────────────────────────────────────────────────────────

create or replace function public.answer_the_offer(p_doc uuid, p_answer text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_role  text := public.filing_caller_role();
  v_staff uuid := public.current_staff_id();
  v_what  text;
  v_state text;
begin
  if v_role is null or v_role not in ('service_role', 'Admin', 'Reports') then
    raise exception 'Answering an offer is Admin''s and Reports''.'
      using errcode = 'insufficient_privilege';
  end if;
  if coalesce(p_answer, '') not in ('Responded', 'Declined') then
    raise exception 'An offer is answered Responded or Declined.' using errcode = 'check_violation';
  end if;

  select what_it_is, state into v_what, v_state
    from public.inbox_documents where id = p_doc;
  if not found then
    raise exception 'There is no such document.' using errcode = 'no_data_found';
  end if;
  if v_what is distinct from 'An offer' then
    raise exception 'That is not an offer from USOR.' using errcode = 'check_violation';
  end if;
  if v_state <> 'Pending' then
    raise exception 'That offer has been answered already.' using errcode = 'check_violation';
  end if;

  update public.inbox_documents
     set state = 'Filed',
         outcome = p_answer,
         stopped_because = null,
         decided_by = v_staff,
         decided_at = now()
   where id = p_doc and state = 'Pending';
end;
$$;
revoke execute on function public.answer_the_offer(uuid, text) from public, anon;
grant execute on function public.answer_the_offer(uuid, text) to authenticated, service_role;

create or replace function public.that_is_not_ours(p_doc uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_role  text := public.filing_caller_role();
  v_staff uuid := public.current_staff_id();
  v_doc   public.inbox_documents%rowtype;
begin
  if v_role is null or v_role not in ('service_role', 'Admin', 'Reports') then
    raise exception 'Only Admin and Reports sort the document queue.'
      using errcode = 'insufficient_privilege';
  end if;

  select * into v_doc from public.inbox_documents where id = p_doc;
  if not found then
    raise exception 'There is no such document.' using errcode = 'no_data_found';
  end if;
  if v_doc.state <> 'Pending' then
    raise exception 'That document has been dealt with already.' using errcode = 'check_violation';
  end if;
  if v_doc.client_id is not null then
    raise exception 'That document is on a client''s folder, so it is not a circular.'
      using errcode = 'check_violation';
  end if;

  update public.inbox_documents
     set what_it_is = 'Not ours',
         state = 'Filed',
         outcome = 'Not ours — a circular to every provider',
         stopped_because = null,
         decided_by = v_staff,
         decided_at = now()
   where id = p_doc and state = 'Pending';
end;
$$;
revoke execute on function public.that_is_not_ours(uuid) from public, anon;
grant execute on function public.that_is_not_ours(uuid) to authenticated, service_role;
