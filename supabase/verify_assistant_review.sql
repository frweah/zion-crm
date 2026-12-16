-- Verifies that any contact-log lines written by the assistant-review job
-- are well-formed: no staff_id, valid client, method is 'Note'.
--
-- Passes trivially when no assistant-review rows exist yet.

begin;

do $$
declare
  v_bad_staff  int;
  v_bad_client int;
  v_bad_method int;
begin
  -- Every row written by the assistant review must have staff_id IS NULL.
  select count(*) into v_bad_staff
    from public.contact_log
   where source = 'assistant-review'
     and staff_id is not null;
  if v_bad_staff > 0 then
    raise exception 'FAIL: % assistant-review row(s) have a non-null staff_id', v_bad_staff;
  end if;

  -- Every row must reference a client that exists.
  select count(*) into v_bad_client
    from public.contact_log cl
   where cl.source = 'assistant-review'
     and cl.client_id is not null
     and not exists (
           select 1 from public.clients c where c.id = cl.client_id
         );
  if v_bad_client > 0 then
    raise exception 'FAIL: % assistant-review row(s) reference a client that does not exist', v_bad_client;
  end if;

  -- Method must always be 'Note' — the value that leaves these lines out of
  -- monthly contact counts, so they are visible without inflating the figures.
  select count(*) into v_bad_method
    from public.contact_log
   where source = 'assistant-review'
     and method is distinct from 'Note';
  if v_bad_method > 0 then
    raise exception 'FAIL: % assistant-review row(s) have an unexpected method (not "Note")', v_bad_method;
  end if;

  raise notice 'ok  verify_assistant_review (% rows checked)',
    (select count(*) from public.contact_log where source = 'assistant-review');
end;
$$;

rollback;
