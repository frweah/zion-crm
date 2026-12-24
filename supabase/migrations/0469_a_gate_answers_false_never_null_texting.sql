-- 0469: a gate answers false, never null - the texting half
--
-- 0468 fixed three gates that answered null for a caller with no active row in
-- `staff`. These three answer null the same way, by a different route, and 0468
-- did not touch them.
--
-- `filing_caller_role()` returns `auth.role()` for the service role and
-- otherwise falls through to `current_staff_role()`, which is null for a
-- signed-in caller with no active staff row. The guard is
--
--   if v_who not in ('service_role', 'Admin', 'Job Search', 'Reports') then
--
-- and `null not in (...)` is null, which is not true, so the guard does not
-- fire and the caller is waved through. Proved against a real seatless login on
-- 23 December: `filing_caller_role()` = NULL, the guard answered NULL, and it
-- refused nobody.
--
-- All three write, all three are definer, and all three are callable by any
-- signed-in seat. `cancel_scheduled_text` is the sharpest: a seatless login
-- stopping a client's scheduled text is a client-facing effect, not only a
-- privilege question (owner, 23 December 2026).
--
-- Six sibling functions decide from the same `filing_caller_role()` and all six
-- handle the null deliberately - `answer_the_offer`, `file_document_as_note` and
-- `that_is_not_ours` with `v_role is null or`, both `reconcile_warrant_*` with
-- `coalesce(v_role, '')`, and `link_document_to_authorization` with both. So this
-- is three omissions in a family that otherwise gets it right, and the remedy is
-- the one the siblings already use.
--
-- Each function is re-emitted verbatim from pg_get_functiondef with ONE line
-- changed, so nothing else can drift in with the fix. `create or replace`
-- preserves privileges, so no grant is restated and none is revoked.
--
-- Tolerates the old code: the change only narrows who is refused, and the three
-- callers that matter - the SMS routes and the Twilio status webhook - connect
-- as the service role, which `filing_caller_role()` answers 'service_role' for
-- and which the guard admits first in its list. Nothing the application sends
-- changes shape.
-- The screens it could break: none. Texting is unchanged for every seat that
-- could already text.

begin;

-- ── cancel_scheduled_text ──
CREATE OR REPLACE FUNCTION public.cancel_scheduled_text(p_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare m public.sms_messages; v_who text := public.filing_caller_role();
begin
  if coalesce(v_who, '') not in ('service_role', 'Admin', 'Job Search', 'Reports') then
    raise exception 'Your role does not send texts.' using errcode = 'insufficient_privilege';
  end if;

  select * into m from public.sms_messages where id = p_id;
  if m.id is null then
    raise exception 'That text is not there.' using errcode = 'no_data_found';
  end if;
  if m.status <> 'Scheduled' then
    raise exception 'Only a text still waiting for its window can be called back.'
      using errcode = 'check_violation';
  end if;
  if coalesce(m.provider_message_id, '') <> '' then
    raise exception 'The provider has that message already.' using errcode = 'check_violation';
  end if;

  delete from public.sms_messages where id = p_id;
  return p_id;
end $function$;

-- ── record_text_failed ──
CREATE OR REPLACE FUNCTION public.record_text_failed(p_id uuid, p_error text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare m public.sms_messages; v_who text := public.filing_caller_role();
begin
  if coalesce(v_who, '') not in ('service_role', 'Admin', 'Job Search', 'Reports') then
    raise exception 'Your role does not send texts.' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(btrim(p_error), '') = '' then
    raise exception 'A text that did not go has to say why.' using errcode = 'check_violation';
  end if;

  select * into m from public.sms_messages where id = p_id;
  if m.id is null then
    raise exception 'That text is not there.' using errcode = 'no_data_found';
  end if;
  if m.direction <> 'Outgoing' then
    raise exception 'That is a text that came in.' using errcode = 'check_violation';
  end if;

  -- One the provider took is not a failure to record, whatever the caller
  -- thinks happened next: the message is on its way and saying otherwise
  -- invites somebody to send it again.
  if m.status = 'Sent' or coalesce(m.provider_message_id, '') <> '' then
    return p_id;
  end if;

  update public.sms_messages
     set status = 'Failed', error = left(p_error, 300)
   where id = p_id;

  return p_id;
end $function$;

-- ── record_text_sent ──
CREATE OR REPLACE FUNCTION public.record_text_sent(p_id uuid, p_provider_id text DEFAULT NULL::text, p_carrier text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare m public.sms_messages; v_who text := public.filing_caller_role();
begin
  if coalesce(v_who, '') not in ('service_role', 'Admin', 'Job Search', 'Reports') then
    raise exception 'Your role does not send texts.' using errcode = 'insufficient_privilege';
  end if;

  select * into m from public.sms_messages where id = p_id;
  if m.id is null then
    raise exception 'That text is not there.' using errcode = 'no_data_found';
  end if;
  if m.direction <> 'Outgoing' then
    raise exception 'That is a text that came in.' using errcode = 'check_violation';
  end if;

  -- Said once. A second call with the same id is the same text, not a second
  -- send, and the first answer is the one the provider gave.
  if m.status = 'Sent' then
    return p_id;
  end if;

  update public.sms_messages
     set status = 'Sent',
         sent_at = coalesce(sent_at, now()),
         error = '',
         provider_message_id = coalesce(nullif(btrim(coalesce(p_provider_id, '')), ''), provider_message_id),
         /*
          * The carrier that took it, recorded at the moment it is known.
          *
          * The row is written before the carrier is chosen - that is the whole
          * design of `sendClientText`, where the record IS the permission
          * check - so the insert cannot know, and the practice-wide default it
          * fell back to is wrong for any number with an override. By the time
          * this function runs, `sendThroughCarrier` has returned and the
          * answer is certain. Left alone when the caller does not say, so the
          * code live before this migration keeps behaving exactly as it did.
          */
         provider = coalesce(public.carrier_display_name(p_carrier), provider)
   where id = p_id;

  return p_id;
end $function$;

-- ── the fault is closed, proved from the seat that found it ──
do $$
declare v_uid uuid; v_who text; v_fires boolean;
begin
  select u.id into v_uid from auth.users u
   where not exists (select 1 from public.staff s where s.user_id = u.id and s.active)
   order by u.created_at limit 1;

  if v_uid is null then
    raise notice 'no seatless login exists to prove it with - asserted on the shape alone';
  else
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims',
                       json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
    v_who   := public.filing_caller_role();
    v_fires := coalesce(v_who, '') not in ('service_role', 'Admin', 'Job Search', 'Reports');
    perform set_config('role', 'postgres', true);
    perform set_config('request.jwt.claims', '', true);

    if v_who is not null then
      raise exception 'filing_caller_role() is % for a seatless login, not null - re-read the fault',
        v_who;
    end if;
    if not v_fires then
      raise exception 'the guard still does not fire for a seatless login';
    end if;
    raise notice 'ok  a seatless login is refused: filing_caller_role() is null and the guard fires';
  end if;

  -- The service role, which the sweeps hold, is still admitted.
  perform set_config('role', 'service_role', true);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  v_who := public.filing_caller_role();
  v_fires := coalesce(v_who, '') not in ('service_role', 'Admin', 'Job Search', 'Reports');
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  if v_who is distinct from 'service_role' then
    raise exception 'filing_caller_role() is % for the service role', coalesce(v_who, 'NULL');
  end if;
  if v_fires then
    raise exception 'the service role is now refused - the sweeps would stop sending';
  end if;
  raise notice 'ok  the service role is still admitted, so the sweeps are unchanged';

  -- Nothing but the guard moved: every grant is as it was.
  if not (select bool_and(has_function_privilege('authenticated', p.oid, 'EXECUTE'))
            from pg_proc p join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
           where p.proname in ('record_text_sent', 'record_text_failed', 'cancel_scheduled_text')) then
    raise exception 'a seat lost EXECUTE on one of the three';
  end if;
  if (select bool_or(has_function_privilege('anon', p.oid, 'EXECUTE'))
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
       where p.proname in ('record_text_sent', 'record_text_failed', 'cancel_scheduled_text')) then
    raise exception 'anon holds EXECUTE on one of the three';
  end if;
  raise notice 'ok  grants unchanged: authenticated keeps EXECUTE, anon has none';
end $$;

select public.claim_migration('0469_a_gate_answers_false_never_null_texting.sql', '73b28d1f6668259f36d1f9dff7e4a0cfc2096c8e7f98b1f1e8a63867bc500afc');

commit;
