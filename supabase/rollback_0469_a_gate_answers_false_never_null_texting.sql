-- Rollback for 0469.
--
-- 0464's guard refuses restoring a superseded body, so each return is declared
-- deliberately by object identity, one at a time, and recorded as such.

begin;

set local zion.definition_return = 'public.cancel_scheduled_text(pg_catalog.uuid)';
CREATE OR REPLACE FUNCTION public.cancel_scheduled_text(p_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare m public.sms_messages; v_who text := public.filing_caller_role();
begin
  if v_who not in ('service_role', 'Admin', 'Job Search', 'Reports') then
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
reset zion.definition_return;

set local zion.definition_return = 'public.record_text_failed(pg_catalog.uuid,pg_catalog.text)';
CREATE OR REPLACE FUNCTION public.record_text_failed(p_id uuid, p_error text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare m public.sms_messages; v_who text := public.filing_caller_role();
begin
  if v_who not in ('service_role', 'Admin', 'Job Search', 'Reports') then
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
reset zion.definition_return;

set local zion.definition_return = 'public.record_text_sent(pg_catalog.uuid,pg_catalog.text,pg_catalog.text)';
CREATE OR REPLACE FUNCTION public.record_text_sent(p_id uuid, p_provider_id text DEFAULT NULL::text, p_carrier text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare m public.sms_messages; v_who text := public.filing_caller_role();
begin
  if v_who not in ('service_role', 'Admin', 'Job Search', 'Reports') then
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
reset zion.definition_return;

alter table public.migrations_applied disable trigger migrations_applied_is_forward_only;
delete from public.migrations_applied
 where name = '0469_a_gate_answers_false_never_null_texting.sql';
alter table public.migrations_applied enable trigger migrations_applied_is_forward_only;

-- The fault is back: a seatless login is waved through again.
do $$
declare v_uid uuid; v_fires boolean;
begin
  select u.id into v_uid from auth.users u
   where not exists (select 1 from public.staff s where s.user_id = u.id and s.active)
   order by u.created_at limit 1;
  if v_uid is null then raise notice 'no seatless login to check the rollback with'; return; end if;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
  v_fires := public.filing_caller_role() not in ('service_role', 'Admin', 'Job Search', 'Reports');
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  if v_fires is not null then
    raise exception 'the rollback did not restore the fault - the guard answers %', v_fires;
  end if;
  raise notice 'ok  rolled back: the guard answers null again for a seatless login';
end $$;

commit;
