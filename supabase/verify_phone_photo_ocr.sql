-- A phone photo is read like a scan (0343)
--
-- The state takes only its three answers; nothing already on a record is
-- suddenly "not read yet"; the documents list carries the state with every
-- column it had, in order; and a restricted photo's state says nothing more
-- than that it is waiting. Read-only apart from one row it rolls back.
--
-- This was the one script in the suite that said nothing at all when it
-- passed (owner, 30 December 2026, ruling 5). Five assertions, no notices, so
-- its whole contribution to a log was the `ok` verify-all prints for anything
-- that finishes - true of a run that asked all five and of a run whose first
-- query came back empty. It says them through the shared helper now
-- (supabase/_says.sql), which counts the asks rather than taking a number
-- somebody typed, and turns a group that asked nothing into a failure.

begin;

do $$
declare
  v_cols text;
  v_waiting integer;
  v_took_a_fourth boolean := false;
  failures text[] := '{}';
begin
  select string_agg(column_name, ',' order by ordinal_position) into v_cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'client_documents';
  failures := failures || pg_temp.asked(
    'client_documents carries the state with every column it had, in order',
    v_cols = 'id,client_id,document_date,created_at,category,restricted,uploaded_by,uploaded_by_name,can_open,filename,note,storage_path,mime_type,size_bytes,auth_id,form_id,ocr_state',
    format('client_documents is %s', v_cols));
  failures := failures || pg_temp.says('the documents list');

  select count(*) into v_waiting from public.attachments
   where ocr_state = 'not read yet' and created_at < now() - interval '1 day';
  -- Only phone photos are ever marked, and none existed before 0343.
  failures := failures || pg_temp.asked(
    'nothing from before the phone is waiting to be read',
    v_waiting = 0 or exists (select 1 from public.phone_receipts),
    format('%s documents from before the phone are waiting to be read', v_waiting));

  begin
    update public.attachments set ocr_state = 'maybe' where id = (select id from public.attachments limit 1);
    v_took_a_fourth := true;
  exception when check_violation then null;
  end;
  failures := failures || pg_temp.asked(
    'ocr_state refuses a value outside its three',
    not v_took_a_fourth,
    'ocr_state took a value outside its three');
  failures := failures || pg_temp.says('what the state can say');

  failures := failures || pg_temp.asked(
    'anon cannot read client_documents',
    not has_table_privilege('anon', 'public.client_documents', 'select'));
  failures := failures || pg_temp.asked(
    'staff still have the documents list',
    has_table_privilege('authenticated', 'public.client_documents', 'select'),
    'staff lost the documents list');
  failures := failures || pg_temp.says('who can read it');

  if array_length(failures, 1) > 0 then
    raise exception E'\n%', array_to_string(failures, E'\n');
  end if;
end $$;

rollback;
