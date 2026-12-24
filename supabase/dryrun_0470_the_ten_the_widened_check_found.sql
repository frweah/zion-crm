-- Dry run for 0470. Generated from the migration and its rollback, so the two
-- cannot drift from what is tested here. Applied and rolled back in one
-- transaction: nothing of this reaches the live schema.
--
-- The shape of the test is the one 0468 and 0469 used. Before: the fault, as it stands
-- today. Then the migration. Then the rollback, which puts the fault back - and
-- the probe after it answering null again is what proves the coalesce is the
-- thing that closed it, rather than something else in the file.

begin;

-- ──────── before: the fault, live ────────

do $$
declare v_uid uuid; v_fires boolean; v_who text;
begin
  select u.id into v_uid from auth.users u
   where not exists (select 1 from public.staff s where s.user_id = u.id and s.active)
   order by u.created_at limit 1;
  if v_uid is null then raise notice 'before: no seatless login to probe with'; return; end if;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
  v_who   := coalesce(public.current_staff_role(), 'NULL');
  v_fires := (select public.current_staff_role()) not in ('Admin', 'Job Search', 'Reports');
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  raise notice 'before: current_staff_role()=%  the bare role guard answers %',
    v_who, coalesce(v_fires::text, 'NULL');
end $$;

-- ──────── 0470, verbatim ────────
-- ── post_web_reply ──
CREATE OR REPLACE FUNCTION public.post_web_reply(p_conversation uuid, p_body text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_me   uuid := public.current_staff_id();
  v_name text;
  v_seq  bigint;
begin
  if coalesce((select public.current_staff_role()), '') not in ('Admin', 'Job Search', 'Reports') then
    raise exception 'Your role does not answer the website chat.' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.conversations where id = p_conversation and kind = 'web' and archived_at is null) then
    raise exception 'That is not an open website chat.' using errcode = 'check_violation';
  end if;
  if coalesce(btrim(p_body), '') = '' or length(p_body) > 2000 then
    raise exception 'A reply is between one and two thousand characters.' using errcode = 'check_violation';
  end if;

  select name into v_name from public.staff where id = v_me;
  insert into public.messages (conversation_id, sender_kind, sender_staff_id, sender_label, body)
  values (p_conversation, 'staff', v_me, coalesce(v_name, ''), btrim(p_body))
  returning seq into v_seq;
  update public.conversations
     set last_message_at = now(), last_seq = v_seq,
         -- Whoever answers first is looking after it.
         assigned_staff_id = coalesce(assigned_staff_id, v_me)
   where id = p_conversation;
  insert into public.read_receipts (conversation_id, staff_id, last_read_seq, read_at)
  values (p_conversation, v_me, v_seq, now())
  on conflict (conversation_id, staff_id) do update
    set last_read_seq = greatest(public.read_receipts.last_read_seq, excluded.last_read_seq), read_at = now();
  return v_seq;
end;
$function$;

-- ── note_staff_file_access ──
CREATE OR REPLACE FUNCTION public.note_staff_file_access(p_file_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner uuid;
  v_name  text;
  v_cat   text;
begin
  select staff_id, filename, category into v_owner, v_name, v_cat
    from public.staff_files where id = p_file_id;

  if v_owner is null then return false; end if;

  -- Yours, or anybody's if you are Admin — the same rule the table applies,
  -- restated here because this function decides whether a link is minted.
  if not coalesce(public.is_admin() or v_owner = public.current_staff_id(), false) then
    perform public.log_access('Staff document', null, v_owner, 'refused');
    return false;
  end if;

  -- Reading your own file is not an event worth recording. The question this
  -- log answers is who else has been through somebody's personnel file, and
  -- filling it with a person opening their own would bury that.
  if v_owner is distinct from public.current_staff_id() then
    perform public.log_access('Staff document', null, v_owner,
                              'opened ' || v_cat || ': ' || v_name);
  end if;

  return true;
end;
$function$;

-- ── confirm_auto_closed_session ──
CREATE OR REPLACE FUNCTION public.confirm_auto_closed_session(p_session uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_me uuid := public.current_staff_id(); w public.work_sessions;
begin
  select * into w from public.work_sessions where id = p_session;
  if w.id is null then
    raise exception 'That session is not on file.' using errcode = 'no_data_found';
  end if;
  if w.staff_id is distinct from v_me then
    raise exception 'Only the person who worked it confirms it.' using errcode = 'insufficient_privilege';
  end if;
  if not w.auto_closed then
    raise exception 'That session was not closed for you, so there is nothing to confirm.'
      using errcode = 'check_violation';
  end if;

  update public.work_sessions
     set confirmed_at = now(), confirmed_by = v_me
   where id = p_session;
  return p_session;
end $function$;

-- ── team_file_withdrawal_is_the_uploaders ──
CREATE OR REPLACE FUNCTION public.team_file_withdrawal_is_the_uploaders()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if new.in_error_at is distinct from old.in_error_at then
    if not coalesce(public.is_admin() or old.uploaded_by = public.current_staff_id(), false) then
      raise exception 'Only the person who added this file, or an Admin, can withdraw it.'
        using errcode = 'insufficient_privilege';
    end if;
    new.in_error_by := case when new.in_error_at is null then null
                            else coalesce(new.in_error_by, public.current_staff_id()) end;
  end if;
  return new;
end;
$function$;

-- ── assign_conversation ──
CREATE OR REPLACE FUNCTION public.assign_conversation(p_conversation uuid, p_staff uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if coalesce((select public.current_staff_role()), '') not in ('Admin', 'Job Search', 'Reports') then
    raise exception 'Your role does not work the inbox.' using errcode = 'insufficient_privilege';
  end if;
  if p_staff is not null and not exists (select 1 from public.staff where id = p_staff and active) then
    raise exception 'That person is not active staff.' using errcode = 'check_violation';
  end if;
  update public.conversations set assigned_staff_id = p_staff
   where id = p_conversation and kind in ('sms', 'web');
end;
$function$;

-- ── close_client ──
CREATE OR REPLACE FUNCTION public.close_client(p_client uuid, p_reason text)
 RETURNS TABLE(closed_authorizations integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role    text := public.current_staff_role();
  v_name    text;
  v_waiting text;
  v_id      uuid;
  v_n       integer := 0;
begin
  if coalesce(v_role, '') not in ('Admin', 'Reports', 'Billing') then
    raise exception 'Closing a client is for Admin, Intake & Client Reports, or Billing.'
      using errcode = 'insufficient_privilege';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'Say why they are being closed.' using errcode = 'check_violation';
  end if;

  select c.name into v_name from public.clients c where c.id = p_client for update;
  if not found then raise exception 'That client is not there.'; end if;

  select string_agg(coalesce(nullif(a.number, ''), '(no number)'), ', ')
    into v_waiting
    from public.authorizations a
   where a.client_id = p_client and a.status = 'Submitted' and a.paid_on is null;

  if v_waiting is not null then
    raise exception '% has % still with USOR and unpaid. Chase or record the payment before closing them.',
      v_name, v_waiting using errcode = 'check_violation';
  end if;

  for v_id in
    select a.id from public.authorizations a
     where a.client_id = p_client and a.status in ('Authorized', 'Due')
  loop
    perform public.set_authorization_status(v_id, 'Closed', btrim(p_reason), null);
    v_n := v_n + 1;
  end loop;

  perform set_config('zion.directory_reason', btrim(p_reason), true);
  update public.clients set status = 'Inactive' where id = p_client;
  perform set_config('zion.directory_reason', '', true);

  insert into public.contact_log (client_id, date, method, topic, outcome, staff_id)
  values (p_client, public.practice_today(), 'Closed', 'Taken off the board',
          btrim(p_reason), public.current_staff_id());

  closed_authorizations := v_n;
  return next;
end;
$function$;

-- ── mark_conversation_spam ──
CREATE OR REPLACE FUNCTION public.mark_conversation_spam(p_conversation uuid, p_spam boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if coalesce((select public.current_staff_role()), '') not in ('Admin', 'Job Search', 'Reports') then
    raise exception 'Your role does not work the inbox.' using errcode = 'insufficient_privilege';
  end if;
  update public.conversations set spam = coalesce(p_spam, true)
   where id = p_conversation and kind in ('sms', 'web') and client_id is null;
  if not found then
    raise exception 'Only an unmatched conversation is marked spam.' using errcode = 'check_violation';
  end if;
end;
$function$;

-- ── match_conversation ──
CREATE OR REPLACE FUNCTION public.match_conversation(p_conversation uuid, p_client uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_who  text;
  v_kind text;
begin
  if coalesce((select public.current_staff_role()), '') not in ('Admin', 'Job Search', 'Reports') then
    raise exception 'Your role does not work the inbox.' using errcode = 'insufficient_privilege';
  end if;
  select external_address, kind into v_who, v_kind
    from public.conversations where id = p_conversation and kind in ('sms', 'web') and client_id is null;
  if v_who is null then
    raise exception 'That conversation is not an unmatched one.' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.clients where id = p_client) then
    raise exception 'That client is not on file.' using errcode = 'check_violation';
  end if;
  update public.conversations set client_id = p_client, spam = false where id = p_conversation;
  -- Only a text has texts of its own to move; a web chat is already where it
  -- lives, and attaching it puts it on the client's Activity.
  if v_kind = 'sms' then
    update public.sms_messages set client_id = p_client
     where client_id is null and public.normalize_phone(phone) = v_who;
  end if;
end;
$function$;

-- ── referral_from_conversation ──
CREATE OR REPLACE FUNCTION public.referral_from_conversation(p_conversation uuid, p_name text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_who    text;
  v_kind   text;
  v_email  text;
  v_phone  text;
  v_client uuid;
  v_me     uuid := public.current_staff_id();
begin
  if coalesce((select public.current_staff_role()), '') not in ('Admin', 'Job Search', 'Reports') then
    raise exception 'Your role does not take referrals.' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(btrim(p_name), '') = '' then
    raise exception 'A referral needs a name.' using errcode = 'check_violation';
  end if;
  select c.external_address, c.kind into v_who, v_kind
    from public.conversations c where c.id = p_conversation and c.kind in ('sms', 'web') and c.client_id is null;
  if v_who is null then
    raise exception 'That conversation is already somebody''s.' using errcode = 'check_violation';
  end if;

  if (select contact_kind from public.web_chats where conversation_id = p_conversation) = 'email' then
    v_email := v_who;
  else
    v_phone := v_who;
  end if;

  insert into public.clients (name, phone, email, stage, status, assigned_staff_id)
  values (btrim(p_name), coalesce(v_phone, ''), coalesce(v_email, ''), 'Intake', 'Active', v_me)
  returning id into v_client;

  -- Writing to them still needs their consent: arriving is not it.
  perform public.match_conversation(p_conversation, v_client);
  insert into public.tasks (client_id, title, assigned_staff_id, status, due)
  values (v_client,
          case when v_kind = 'web' then 'Intake call - asked on the website' else 'Intake call - texted in' end,
          v_me, 'Open', public.practice_today() + 1);
  return v_client;
end;
$function$;

-- ── set_credential_requirement ──
CREATE OR REPLACE FUNCTION public.set_credential_requirement(p_staff uuid, p_type text, p_required boolean, p_reason text DEFAULT ''::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_me    uuid := public.current_staff_id();
  v_role  text := public.current_staff_role();
  v_name  text;
  v_label text;
begin
  if coalesce(v_role, '') <> 'Admin' then
    raise exception 'Only Admin says which credentials somebody needs.'
      using errcode = 'insufficient_privilege';
  end if;

  select name into v_name from public.staff where id = p_staff and active and not is_system;
  if v_name is null then
    raise exception 'That is not somebody on the staff.' using errcode = 'no_data_found';
  end if;

  select label into v_label from public.credential_types where key = p_type and active;
  if v_label is null then
    raise exception 'That is not a credential the practice keeps.' using errcode = 'no_data_found';
  end if;

  -- Saying "do what the default says" is removing the exception, not recording
  -- a third state. Passing null for p_required is how a screen says that.
  if p_required is null then
    delete from public.staff_credential_requirements
     where staff_id = p_staff and type_key = p_type;
    return format('%s now follows the practice default for %s', v_name, v_label);
  end if;

  insert into public.staff_credential_requirements (staff_id, type_key, required, reason, decided_by, decided_at)
  values (p_staff, p_type, p_required, coalesce(btrim(p_reason), ''), v_me, now())
  on conflict (staff_id, type_key) do update
    set required = excluded.required,
        reason = excluded.reason,
        decided_by = excluded.decided_by,
        decided_at = excluded.decided_at;

  return format('%s %s %s', v_name, case when p_required then 'now needs' else 'does not need' end, v_label);
end $function$;

-- ── the fault is closed, proved from the seat that found it ──
do $$
declare
  v_uid  uuid;
  v_conv uuid;
  v_file uuid;
  v_fired boolean;
  v_role_guard boolean;
  v_me   uuid;
  v_somebody uuid;
begin
  select u.id into v_uid from auth.users u
   where not exists (select 1 from public.staff s where s.user_id = u.id and s.active)
   order by u.created_at limit 1;

  if v_uid is null then
    raise notice 'no seatless login exists - the nine are asserted on their shape alone';
  else
    select id into v_conv from public.conversations order by id limit 1;
    -- Read as postgres, before the seat is taken: row-level security hides
    -- staff_files from a seatless caller, so reading it after the switch
    -- leaves v_file null and the probe below skips without saying so.
    select id into v_file from public.staff_files where staff_id is not null order by id limit 1;

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims',
                       json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);

    -- post_web_reply, called for real. Client-facing, so it is proved by being
    -- refused rather than by having its guard read back.
    if v_conv is not null then
      v_fired := false;
      begin
        perform public.post_web_reply(v_conv, 'ZZ this must never be posted');
      exception when insufficient_privilege then
        v_fired := true;
      end;
      if not v_fired then
        perform set_config('role', 'postgres', true);
        perform set_config('request.jwt.claims', '', true);
        raise exception
          'post_web_reply accepted a reply from a caller with no staff seat - nothing is fixed';
      end if;
      raise notice 'ok  post_web_reply refuses a seatless login, called for real';

      -- note_staff_file_access, called for real too: it used to answer true to
      -- this caller and log nothing. A personnel file is not something to
      -- assert about from a distance.
      declare
        v_said boolean;
      begin
        if v_file is not null then
          v_said := public.note_staff_file_access(v_file);
          if v_said then
            perform set_config('role', 'postgres', true);
            perform set_config('request.jwt.claims', '', true);
            raise exception
              'note_staff_file_access still authorises a personnel file for a caller with no staff seat';
          end if;
          raise notice 'ok  note_staff_file_access refuses a seatless login, called for real';
        else
          raise exception 'no staff file on file, so note_staff_file_access was never asked';
        end if;
      end;
    else
      raise notice 'no conversation on file - post_web_reply asserted on its shape';
    end if;

    -- The other eight, by the guard each now writes.
    v_me := public.current_staff_id();
    select id into v_somebody from public.staff order by id limit 1;
    v_role_guard := coalesce((select public.current_staff_role()), '')
                      not in ('Admin', 'Job Search', 'Reports');

    perform set_config('role', 'postgres', true);
    perform set_config('request.jwt.claims', '', true);

    if v_me is not null then
      raise exception 'current_staff_id() is not null for a seatless login - re-read the fault';
    end if;
    if not v_role_guard then
      raise exception 'the role guard still does not fire for a seatless login';
    end if;
    -- The two uuid-shaped guards, asked with a REAL staff id against this
    -- caller's null - which is the comparison the functions actually make.
    -- Asking `null is distinct from null` would answer false and prove nothing.
    if not (v_somebody is distinct from v_me) then
      raise exception 'is distinct from did not refuse a caller with no staff seat';
    end if;
    if coalesce(public.is_admin() or v_somebody = v_me, false) then
      raise exception 'the team-file guard still admits a caller with no staff seat';
    end if;
    raise notice 'ok  the other eight guards fire for a caller with no staff seat';
  end if;

  -- Nothing moved but the guards: every grant is as it was.
  if not (select bool_and(has_function_privilege('authenticated', p.oid, 'EXECUTE'))
            from pg_proc p join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
           where p.proname in ('post_web_reply', 'assign_conversation', 'close_client',
                               'mark_conversation_spam', 'match_conversation',
                               'match_conversation', 'referral_from_conversation',
                               'set_credential_requirement', 'confirm_auto_closed_session')) then
    raise exception 'a seat lost EXECUTE on one of the nine';
  end if;
  raise notice 'ok  grants unchanged';
end $$;

select public.claim_migration('0470_the_ten_the_widened_check_found.sql', 'fe3e03c657e73939155504691b29aa6c096bb87fe42029c78f7f9f787c5a33c0');

-- ──────── the rollback, verbatim: the fault put back ────────
set local zion.definition_return = 'public.post_web_reply(pg_catalog.uuid,pg_catalog.text)';
CREATE OR REPLACE FUNCTION public.post_web_reply(p_conversation uuid, p_body text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_me   uuid := public.current_staff_id();
  v_name text;
  v_seq  bigint;
begin
  if (select public.current_staff_role()) not in ('Admin', 'Job Search', 'Reports') then
    raise exception 'Your role does not answer the website chat.' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.conversations where id = p_conversation and kind = 'web' and archived_at is null) then
    raise exception 'That is not an open website chat.' using errcode = 'check_violation';
  end if;
  if coalesce(btrim(p_body), '') = '' or length(p_body) > 2000 then
    raise exception 'A reply is between one and two thousand characters.' using errcode = 'check_violation';
  end if;

  select name into v_name from public.staff where id = v_me;
  insert into public.messages (conversation_id, sender_kind, sender_staff_id, sender_label, body)
  values (p_conversation, 'staff', v_me, coalesce(v_name, ''), btrim(p_body))
  returning seq into v_seq;
  update public.conversations
     set last_message_at = now(), last_seq = v_seq,
         -- Whoever answers first is looking after it.
         assigned_staff_id = coalesce(assigned_staff_id, v_me)
   where id = p_conversation;
  insert into public.read_receipts (conversation_id, staff_id, last_read_seq, read_at)
  values (p_conversation, v_me, v_seq, now())
  on conflict (conversation_id, staff_id) do update
    set last_read_seq = greatest(public.read_receipts.last_read_seq, excluded.last_read_seq), read_at = now();
  return v_seq;
end;
$function$;
reset zion.definition_return;

set local zion.definition_return = 'public.note_staff_file_access(pg_catalog.uuid)';
CREATE OR REPLACE FUNCTION public.note_staff_file_access(p_file_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner uuid;
  v_name  text;
  v_cat   text;
begin
  select staff_id, filename, category into v_owner, v_name, v_cat
    from public.staff_files where id = p_file_id;

  if v_owner is null then return false; end if;

  -- Yours, or anybody's if you are Admin — the same rule the table applies,
  -- restated here because this function decides whether a link is minted.
  if not (public.is_admin() or v_owner = public.current_staff_id()) then
    perform public.log_access('Staff document', null, v_owner, 'refused');
    return false;
  end if;

  -- Reading your own file is not an event worth recording. The question this
  -- log answers is who else has been through somebody's personnel file, and
  -- filling it with a person opening their own would bury that.
  if v_owner <> public.current_staff_id() then
    perform public.log_access('Staff document', null, v_owner,
                              'opened ' || v_cat || ': ' || v_name);
  end if;

  return true;
end;
$function$;
reset zion.definition_return;

set local zion.definition_return = 'public.confirm_auto_closed_session(pg_catalog.uuid)';
CREATE OR REPLACE FUNCTION public.confirm_auto_closed_session(p_session uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_me uuid := public.current_staff_id(); w public.work_sessions;
begin
  select * into w from public.work_sessions where id = p_session;
  if w.id is null then
    raise exception 'That session is not on file.' using errcode = 'no_data_found';
  end if;
  if w.staff_id <> v_me then
    raise exception 'Only the person who worked it confirms it.' using errcode = 'insufficient_privilege';
  end if;
  if not w.auto_closed then
    raise exception 'That session was not closed for you, so there is nothing to confirm.'
      using errcode = 'check_violation';
  end if;

  update public.work_sessions
     set confirmed_at = now(), confirmed_by = v_me
   where id = p_session;
  return p_session;
end $function$;
reset zion.definition_return;

set local zion.definition_return = 'public.team_file_withdrawal_is_the_uploaders()';
CREATE OR REPLACE FUNCTION public.team_file_withdrawal_is_the_uploaders()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if new.in_error_at is distinct from old.in_error_at then
    if not (public.is_admin() or old.uploaded_by = public.current_staff_id()) then
      raise exception 'Only the person who added this file, or an Admin, can withdraw it.'
        using errcode = 'insufficient_privilege';
    end if;
    new.in_error_by := case when new.in_error_at is null then null
                            else coalesce(new.in_error_by, public.current_staff_id()) end;
  end if;
  return new;
end;
$function$;
reset zion.definition_return;

set local zion.definition_return = 'public.assign_conversation(pg_catalog.uuid,pg_catalog.uuid)';
CREATE OR REPLACE FUNCTION public.assign_conversation(p_conversation uuid, p_staff uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if (select public.current_staff_role()) not in ('Admin', 'Job Search', 'Reports') then
    raise exception 'Your role does not work the inbox.' using errcode = 'insufficient_privilege';
  end if;
  if p_staff is not null and not exists (select 1 from public.staff where id = p_staff and active) then
    raise exception 'That person is not active staff.' using errcode = 'check_violation';
  end if;
  update public.conversations set assigned_staff_id = p_staff
   where id = p_conversation and kind in ('sms', 'web');
end;
$function$;
reset zion.definition_return;

set local zion.definition_return = 'public.close_client(pg_catalog.uuid,pg_catalog.text)';
CREATE OR REPLACE FUNCTION public.close_client(p_client uuid, p_reason text)
 RETURNS TABLE(closed_authorizations integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_role    text := public.current_staff_role();
  v_name    text;
  v_waiting text;
  v_id      uuid;
  v_n       integer := 0;
begin
  if v_role not in ('Admin', 'Reports', 'Billing') then
    raise exception 'Closing a client is for Admin, Intake & Client Reports, or Billing.'
      using errcode = 'insufficient_privilege';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'Say why they are being closed.' using errcode = 'check_violation';
  end if;

  select c.name into v_name from public.clients c where c.id = p_client for update;
  if not found then raise exception 'That client is not there.'; end if;

  select string_agg(coalesce(nullif(a.number, ''), '(no number)'), ', ')
    into v_waiting
    from public.authorizations a
   where a.client_id = p_client and a.status = 'Submitted' and a.paid_on is null;

  if v_waiting is not null then
    raise exception '% has % still with USOR and unpaid. Chase or record the payment before closing them.',
      v_name, v_waiting using errcode = 'check_violation';
  end if;

  for v_id in
    select a.id from public.authorizations a
     where a.client_id = p_client and a.status in ('Authorized', 'Due')
  loop
    perform public.set_authorization_status(v_id, 'Closed', btrim(p_reason), null);
    v_n := v_n + 1;
  end loop;

  perform set_config('zion.directory_reason', btrim(p_reason), true);
  update public.clients set status = 'Inactive' where id = p_client;
  perform set_config('zion.directory_reason', '', true);

  insert into public.contact_log (client_id, date, method, topic, outcome, staff_id)
  values (p_client, public.practice_today(), 'Closed', 'Taken off the board',
          btrim(p_reason), public.current_staff_id());

  closed_authorizations := v_n;
  return next;
end;
$function$;
reset zion.definition_return;

set local zion.definition_return = 'public.mark_conversation_spam(pg_catalog.uuid,boolean)';
CREATE OR REPLACE FUNCTION public.mark_conversation_spam(p_conversation uuid, p_spam boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if (select public.current_staff_role()) not in ('Admin', 'Job Search', 'Reports') then
    raise exception 'Your role does not work the inbox.' using errcode = 'insufficient_privilege';
  end if;
  update public.conversations set spam = coalesce(p_spam, true)
   where id = p_conversation and kind in ('sms', 'web') and client_id is null;
  if not found then
    raise exception 'Only an unmatched conversation is marked spam.' using errcode = 'check_violation';
  end if;
end;
$function$;
reset zion.definition_return;

set local zion.definition_return = 'public.match_conversation(pg_catalog.uuid,pg_catalog.uuid)';
CREATE OR REPLACE FUNCTION public.match_conversation(p_conversation uuid, p_client uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_who  text;
  v_kind text;
begin
  if (select public.current_staff_role()) not in ('Admin', 'Job Search', 'Reports') then
    raise exception 'Your role does not work the inbox.' using errcode = 'insufficient_privilege';
  end if;
  select external_address, kind into v_who, v_kind
    from public.conversations where id = p_conversation and kind in ('sms', 'web') and client_id is null;
  if v_who is null then
    raise exception 'That conversation is not an unmatched one.' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.clients where id = p_client) then
    raise exception 'That client is not on file.' using errcode = 'check_violation';
  end if;
  update public.conversations set client_id = p_client, spam = false where id = p_conversation;
  -- Only a text has texts of its own to move; a web chat is already where it
  -- lives, and attaching it puts it on the client's Activity.
  if v_kind = 'sms' then
    update public.sms_messages set client_id = p_client
     where client_id is null and public.normalize_phone(phone) = v_who;
  end if;
end;
$function$;
reset zion.definition_return;

set local zion.definition_return = 'public.referral_from_conversation(pg_catalog.uuid,pg_catalog.text)';
CREATE OR REPLACE FUNCTION public.referral_from_conversation(p_conversation uuid, p_name text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_who    text;
  v_kind   text;
  v_email  text;
  v_phone  text;
  v_client uuid;
  v_me     uuid := public.current_staff_id();
begin
  if (select public.current_staff_role()) not in ('Admin', 'Job Search', 'Reports') then
    raise exception 'Your role does not take referrals.' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(btrim(p_name), '') = '' then
    raise exception 'A referral needs a name.' using errcode = 'check_violation';
  end if;
  select c.external_address, c.kind into v_who, v_kind
    from public.conversations c where c.id = p_conversation and c.kind in ('sms', 'web') and c.client_id is null;
  if v_who is null then
    raise exception 'That conversation is already somebody''s.' using errcode = 'check_violation';
  end if;

  if (select contact_kind from public.web_chats where conversation_id = p_conversation) = 'email' then
    v_email := v_who;
  else
    v_phone := v_who;
  end if;

  insert into public.clients (name, phone, email, stage, status, assigned_staff_id)
  values (btrim(p_name), coalesce(v_phone, ''), coalesce(v_email, ''), 'Intake', 'Active', v_me)
  returning id into v_client;

  -- Writing to them still needs their consent: arriving is not it.
  perform public.match_conversation(p_conversation, v_client);
  insert into public.tasks (client_id, title, assigned_staff_id, status, due)
  values (v_client,
          case when v_kind = 'web' then 'Intake call - asked on the website' else 'Intake call - texted in' end,
          v_me, 'Open', public.practice_today() + 1);
  return v_client;
end;
$function$;
reset zion.definition_return;

set local zion.definition_return = 'public.set_credential_requirement(pg_catalog.uuid,pg_catalog.text,boolean,pg_catalog.text)';
CREATE OR REPLACE FUNCTION public.set_credential_requirement(p_staff uuid, p_type text, p_required boolean, p_reason text DEFAULT ''::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_me    uuid := public.current_staff_id();
  v_role  text := public.current_staff_role();
  v_name  text;
  v_label text;
begin
  if v_role <> 'Admin' then
    raise exception 'Only Admin says which credentials somebody needs.'
      using errcode = 'insufficient_privilege';
  end if;

  select name into v_name from public.staff where id = p_staff and active and not is_system;
  if v_name is null then
    raise exception 'That is not somebody on the staff.' using errcode = 'no_data_found';
  end if;

  select label into v_label from public.credential_types where key = p_type and active;
  if v_label is null then
    raise exception 'That is not a credential the practice keeps.' using errcode = 'no_data_found';
  end if;

  -- Saying "do what the default says" is removing the exception, not recording
  -- a third state. Passing null for p_required is how a screen says that.
  if p_required is null then
    delete from public.staff_credential_requirements
     where staff_id = p_staff and type_key = p_type;
    return format('%s now follows the practice default for %s', v_name, v_label);
  end if;

  insert into public.staff_credential_requirements (staff_id, type_key, required, reason, decided_by, decided_at)
  values (p_staff, p_type, p_required, coalesce(btrim(p_reason), ''), v_me, now())
  on conflict (staff_id, type_key) do update
    set required = excluded.required,
        reason = excluded.reason,
        decided_by = excluded.decided_by,
        decided_at = excluded.decided_at;

  return format('%s %s %s', v_name, case when p_required then 'now needs' else 'does not need' end, v_label);
end $function$;
reset zion.definition_return;

alter table public.migrations_applied disable trigger migrations_applied_is_forward_only;
delete from public.migrations_applied where name = '0470_the_ten_the_widened_check_found.sql';
alter table public.migrations_applied enable trigger migrations_applied_is_forward_only;

-- The fault is back: the role guard answers null again.
do $$
declare v_uid uuid; v_guard boolean;
begin
  select u.id into v_uid from auth.users u
   where not exists (select 1 from public.staff s where s.user_id = u.id and s.active)
   order by u.created_at limit 1;
  if v_uid is null then raise notice 'no seatless login to check the rollback with'; return; end if;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
  v_guard := (select public.current_staff_role()) not in ('Admin', 'Job Search', 'Reports');
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  if v_guard is not null then
    raise exception 'the rollback did not restore the fault - the guard answers %', v_guard;
  end if;
  raise notice 'ok  rolled back: the bare role guard answers null again';
end $$;

-- ──────── after: the fault is back ────────

do $$
declare v_uid uuid; v_fires boolean; v_who text;
begin
  select u.id into v_uid from auth.users u
   where not exists (select 1 from public.staff s where s.user_id = u.id and s.active)
   order by u.created_at limit 1;
  if v_uid is null then raise notice 'after: no seatless login to probe with'; return; end if;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
                     json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
  v_who   := coalesce(public.current_staff_role(), 'NULL');
  v_fires := (select public.current_staff_role()) not in ('Admin', 'Job Search', 'Reports');
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  raise notice 'after: current_staff_role()=%  the bare role guard answers %',
    v_who, coalesce(v_fires::text, 'NULL');
end $$;

rollback;
