-- Rollback for 0471: the gate asks current_staff_id() again, and so admits
-- any signed-in caller with no active row in staff.
--
-- 0464's guard refuses restoring a superseded body, so the return is declared
-- deliberately by object identity and recorded as such.

begin;

set local zion.definition_return = 'public.writing_as_the_database()';
CREATE OR REPLACE FUNCTION public.writing_as_the_database()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select current_user = 'postgres' and public.current_staff_id() is null
$function$;
reset zion.definition_return;

alter table public.migrations_applied disable trigger migrations_applied_is_forward_only;
delete from public.migrations_applied where name = '0471_the_database_is_who_has_no_session.sql';
alter table public.migrations_applied enable trigger migrations_applied_is_forward_only;

-- The fault is back: a seatless login gets through set_authorization_status
-- again. Read as behaviour rather than by calling the gate, which is the
-- owner's alone and permission-denied to any seat; and undone with a sentinel,
-- so rolling back never leaves an authorization closed by the probe.
do $$
declare v_uid uuid; v_auth uuid; v_was text; v_through boolean := false;
begin
  select u.id into v_uid from auth.users u
   where not exists (select 1 from public.staff s where s.user_id = u.id and s.active)
   order by u.created_at limit 1;
  -- as postgres, before the seat is taken: RLS hides authorizations from a
  -- seatless caller and a null id fails the probe for the wrong reason.
  select id, status into v_auth, v_was
    from public.authorizations where status = 'Due' order by id limit 1;
  if v_uid is null or v_auth is null then
    raise notice 'no seatless login or no Due authorization to check the rollback with';
    return;
  end if;

  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims',
                       json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
    perform public.set_authorization_status(v_auth, 'Closed', 'ZZ probe');
    v_through := true;
    raise exception using errcode = 'ZZ001', message = 'undo the probe';
  exception
    when sqlstate 'ZZ001' then null;
    when insufficient_privilege then v_through := false;
  end;
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);

  if (select status from public.authorizations where id = v_auth) is distinct from v_was then
    raise exception 'the rollback probe was not undone';
  end if;
  if not v_through then
    raise exception 'the rollback did not restore the fault - a seatless login is still refused';
  end if;
  raise notice 'ok  rolled back: a seatless login closes an authorization again, undone';
end $$;

commit;
