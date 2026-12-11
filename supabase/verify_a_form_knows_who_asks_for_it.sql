-- Zion Vocational Rehab CRM — a form knows which services ask for it
--
-- The owner's ruling of 9 December 2026: what a service requires comes from
-- one Admin-editable table. From 10 December that table is the only answer -
-- `FORM_TEMPLATES[].services` is out of the code, and `form_templates.services`
-- is what every screen reads.
--
-- Which moves two questions out of `prebuild` and into here, because they are
-- now questions about data rather than about source text:
--
--   A monthly form with no service ticked fills with nothing, and an empty
--   USOR 96 reads exactly like a month in which nothing was done. That used to
--   be impossible - the array was in the code and a check read it - and it is
--   now one unticked box away. The autofill refuses rather than producing the
--   blank; this asks the table so that nobody has to reach the autofill to
--   find out.
--
--   A service nobody can authorize, written into that column, makes a form no
--   authorization can ever owe. `pickServices` refuses one at the screen. This
--   asks whether one got in another way.
--
-- And one question that was never asked anywhere: whether the write policy is
-- what the ruling says. `form_templates_admin_write` has existed since the
-- table did and nothing had ever exercised it, which is the same shape as the
-- warrant finding of 14 November - a gate nobody had asked.
--
-- An update RLS refuses raises nothing and changes no row, so a test that only
-- looked for an error would pass a policy that let everybody write. Each write
-- below is asked for by its effect: the row is read back.
--
-- Everything is rolled back.

begin;

do $$
declare
  failures text[] := '{}';

  v_staff    record;
  v_admin    record;
  v_n        integer;
  v_bad      text;
  v_before   text[];
  v_after    text[];
begin
  -- ── 1. every form that gates a bill names a service ─────────
  --
  -- usor98 is left out by name and by rule: it is the referral the counselor
  -- sends in, is not required for billing, and asks for nothing.
  select string_agg(t.id, ', ' order by t.sort_order), count(*)
    into v_bad, v_n
    from public.form_templates t
   where t.required_for_billing
     and coalesce(array_length(t.services, 1), 0) = 0;

  if v_n > 0 then
    failures := failures || format(
      'FAILED: %s gate a bill and no service asks for them', v_bad)::text;
  else
    raise notice 'ok  every form that gates a bill names at least one service';
  end if;

  select string_agg(t.id, ', ' order by t.sort_order), count(*)
    into v_bad, v_n
    from public.form_templates t
   where t.monthly
     and coalesce(array_length(t.services, 1), 0) = 0;

  if v_n > 0 then
    failures := failures || format(
      'FAILED: %s are monthly and would fill with nothing', v_bad)::text;
  else
    raise notice 'ok  every monthly form names at least one service';
  end if;

  -- ── 2. no form asks for a service that does not exist ───────
  --
  -- Asked against `billing_service_rules`, which is the database's own list of
  -- the practice's services. It is not the same list as the code's
  -- `SERVICE_TYPES` - it holds a Job Search that no authorization has ever
  -- used, and lacks three that the code offers - and that disagreement is
  -- somebody else's to settle. What matters here is the direction: a form may
  -- not ask for a service the billing rules have never heard of.
  select string_agg(distinct s, ', '), count(distinct s) into v_bad, v_n
    from public.form_templates t, unnest(t.services) as s
   where not exists (select 1 from public.billing_service_rules r where r.service = s);

  if v_n > 0 then
    failures := failures || format(
      'FAILED: %s is asked for by a form and is not a service the practice bills', v_bad)::text;
  else
    raise notice 'ok  every service a form asks for is a service the practice bills';
  end if;

  -- ── 3. the write is Admin's, and it is a write ──────────────
  select s.id, s.user_id into v_admin
    from public.staff s
   where s.active and s.user_id is not null and s.role = 'Admin'
     and not coalesce(s.is_system, false)
   order by s.created_at limit 1;

  select s.id, s.user_id, s.role into v_staff
    from public.staff s
   where s.active and s.user_id is not null and s.role <> 'Admin'
     and not coalesce(s.is_system, false)
   order by s.created_at limit 1;

  select t.services into v_before from public.form_templates t where t.id = 'usor95';

  if v_staff.user_id is null then
    raise notice 'ok  (nobody but Admin has a login today, so there is nobody to refuse)';
  else
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_staff.user_id::text, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);

    -- Readable: every member of staff has to see which forms a client owes.
    select count(*) into v_n from public.form_templates;
    if v_n = 0 then
      failures := failures || format(
        'FAILED: %s cannot read the form templates at all', v_staff.role)::text;
    else
      raise notice 'ok  % reads all % form templates', v_staff.role, v_n;
    end if;

    update public.form_templates set services = '{}' where id = 'usor95';

    perform set_config('request.jwt.claims', '', true);
    perform set_config('role', 'postgres', true);

    select t.services into v_after from public.form_templates t where t.id = 'usor95';
    if v_after is distinct from v_before then
      failures := failures || format(
        'FAILED: %s changed which services ask for USOR 95', v_staff.role)::text;
    else
      raise notice 'ok  % cannot change which services ask for a form', v_staff.role;
    end if;
  end if;

  if v_admin.user_id is null then
    failures := failures || 'FAILED: no Admin has a login, so the write policy cannot be asked'::text;
  else
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_admin.user_id::text, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);

    update public.form_templates
       set services = array['Job Coaching', 'Life Skills']
     where id = 'usor95';

    perform set_config('request.jwt.claims', '', true);
    perform set_config('role', 'postgres', true);

    select t.services into v_after from public.form_templates t where t.id = 'usor95';
    if v_after is distinct from array['Job Coaching', 'Life Skills'] then
      failures := failures || format(
        'FAILED: Admin could not change which services ask for USOR 95 - it is now %s',
        coalesce(array_to_string(v_after, ', '), 'null'))::text;
    else
      raise notice 'ok  Admin changes which services ask for a form';
    end if;
  end if;

  if array_length(failures, 1) > 0 then
    raise exception '%', array_to_string(failures, E'\n');
  end if;

  raise notice 'ok  a form knows which services ask for it, and Admin alone says so';
end $$;

rollback;
