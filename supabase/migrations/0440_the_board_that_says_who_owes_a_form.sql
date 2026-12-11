-- Who owes a form this month, and who delivered nothing.
--
-- The owner's ruling 1, 9 December 2026: a month owes a form when the
-- authorization is open *and* something was delivered under that service in
-- the month - a confirmed week with a line under it, or logged hours. An open
-- authorization with nothing delivered owes nothing, and reads as "no service
-- this month" rather than as a missing form.
--
-- It is a function rather than a query on a screen for the reason the threads
-- board is one: three screens answered "who needs a reply" three different
-- ways and none of them was the practice's answer. The same trap is set here.
-- "Open" alone gives 190 authorizations, 150 of which are already paid; live
-- by status gives 40; of those 40, six are coaching parents whose monthly
-- children are the rows that get billed, so the month's real list is 34. A
-- board written on a screen would have picked one of those numbers and
-- nothing would have said which.
--
-- What it wraps rather than re-states: `authorization_missing_forms`, which
-- has answered "which required form is this authorization still missing" since
-- 0160 and already reads `form_templates` - the table step 4 made the only
-- authority. The gate that refuses a submission reads that function too, and
-- is deliberately left alone: ruling 1 is about what a board shows, and
-- putting the delivery test into the gate would let an authorization through
-- with no form on the grounds that nothing was delivered, which nobody asked
-- for.
--
-- Three decisions the ruling leaves open, settled here and written down:
--
--   * A monthly child answers for its own month; a parent that has children
--     answers for no month at all. The child is what gets billed (the parent
--     of a Job Coaching authorization is never paid or invoiced), so counting
--     both would put the same month's coaching on the list twice.
--
--   * A standing line does not count as delivery. `report_shape` says what a
--     standing line is in as many words - "where something stands, rather than
--     something that happened" - and a placement's hire date from September is
--     not a service delivered in December.
--
--   * `hours` is billable hours, and delivery is any logged hour. They are
--     different questions: an hour logged non-billable is still an hour of
--     service somebody has to report, and it is not an hour anybody may bill.
--
-- Gated with `reader_may_answer()`, the same gate as the fact it aggregates. A
-- stricter gate on the sum of a fact every active staff member can already see
-- on an authorization would be a second answer to one question. Who reaches
-- the screen is the screen's business, and the screen is Billing's.

-- One more thing had to move for the board to exist without a second answer.
--
-- The board needs the *ids* of the forms still wanted, so a button can produce
-- one; `authorization_missing_forms` returns their USOR labels joined with a
-- plus, for a sentence on a screen. Reading ids back out of that sentence
-- would be the thing `report_shape` warns about in as many words - a month
-- that re-parses its own prose is a month that will one day add up a sentence
-- - and computing the set twice would be two answers to one question.
--
-- So the set moves into `authorization_missing_form_ids`, and
-- `authorization_missing_forms` is replaced by a reading of it. Same signature,
-- so its grants and its comment stay where 0160 put them, and the submission
-- gate that calls it goes on calling it. Asked of all 201 authorizations before
-- the replacement, the old function and the new expression disagreed about
-- none of them.

create or replace function public.authorization_missing_form_ids(p_auth uuid)
returns text[]
language sql
stable
security definer
set search_path to 'public'
as $function$
  select case when public.reader_may_answer() then (
    select array_agg(t.id order by t.sort_order)
      from public.authorizations a
      join public.form_templates t
        on t.required_for_billing and a.service_type = any (t.services)
     where a.id = p_auth
       and not exists (
         select 1 from public.forms f
          where f.auth_id = a.id and f.template_id = t.id and f.status <> 'Draft')
       and not exists (
         select 1 from public.attachments x
          where x.auth_id = a.id and x.category = 'Signed USOR form')
  ) end;
$function$;

comment on function public.authorization_missing_form_ids(uuid) is
  'The required forms an authorization has neither on file nor signed, as '
  'template ids. The set; authorization_missing_forms is the sentence.';

revoke all on function public.authorization_missing_form_ids(uuid) from anon, authenticated;
grant execute on function public.authorization_missing_form_ids(uuid) to authenticated;

create or replace function public.authorization_missing_forms(p_auth uuid)
returns text
language sql
stable
security definer
set search_path to 'public'
as $function$
  select string_agg(t.usor, ' + ' order by t.sort_order)
    from public.form_templates t
   where t.id = any (public.authorization_missing_form_ids(p_auth));
$function$;

-- The board itself. Dropped first rather than replaced: a returns-table
-- function whose column list changes cannot be replaced, and the grants go
-- with the drop, which is why they are put back below.

drop function if exists public.forms_owed_board(date);

create or replace function public.forms_owed_board(p_month date)
returns table (
  auth_id uuid,
  client_id uuid,
  client_name text,
  service_type text,
  status text,
  period date,
  owed text,
  owed_ids text[],
  hours numeric,
  week_lines integer,
  state text
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  with asked as (
    select date_trunc('month', p_month)::date as from_day,
           (date_trunc('month', p_month) + interval '1 month')::date as to_day
  ),
  live as (
    select a.id, a.client_id, a.service_type, a.status, a.period
      from public.authorizations a
     cross join asked m
     where public.reader_may_answer()
       and a.status in ('Authorized', 'Due', 'Submitted')
       and case
             when a.period is not null then a.period = m.from_day
             else not exists (
               select 1 from public.authorizations k where k.parent_id = a.id)
           end
  ),
  counted as (
    select l.id as auth_id,
           coalesce((
             select sum(e.hours) from public.service_entries e
              cross join asked m
              where e.auth_id = l.id
                and not coalesce(e.non_billable, false)
                and e.date >= m.from_day and e.date < m.to_day), 0) as hours,
           exists (
             select 1 from public.service_entries e
              cross join asked m
              where e.auth_id = l.id
                and e.date >= m.from_day and e.date < m.to_day) as any_hours,
           (
             select count(*) from public.client_weekly_reports w
              cross join asked m
              cross join lateral jsonb_array_elements(
                case when jsonb_typeof(w.content -> 'sections') = 'array'
                     then w.content -> 'sections' else '[]'::jsonb end) s
              cross join lateral jsonb_array_elements(
                case when jsonb_typeof(s -> 'lines') = 'array'
                     then s -> 'lines' else '[]'::jsonb end) ln
              where w.client_id = l.client_id
                and w.status = 'Confirmed'
                and s ->> 'service' = l.service_type
                and not coalesce((ln ->> 'standing')::boolean, false)
                and ln ->> 'on' ~ '^\d{4}-\d{2}-\d{2}$'
                and (ln ->> 'on')::date >= m.from_day
                and (ln ->> 'on')::date < m.to_day) as week_lines
      from live l
  )
  select l.id, l.client_id, c.name, l.service_type, l.status, l.period,
         public.authorization_missing_forms(l.id),
         coalesce(public.authorization_missing_form_ids(l.id), '{}'::text[]),
         n.hours, n.week_lines::integer,
         case
           when not n.any_hours and n.week_lines = 0 then 'No service this month'
           when public.authorization_missing_form_ids(l.id) is null then 'Nothing owed'
           else 'Owes a form'
         end
    from live l
    join public.clients c on c.id = l.client_id
    join counted n on n.auth_id = l.id;
$function$;

comment on function public.forms_owed_board(date) is
  'Ruling 1, 9 December 2026: a month owes a form when the authorization is '
  'live and something was delivered under that service in the month. One row '
  'per authorization that can owe one - a monthly child for its own month, an '
  'authorization standing alone for any month, and never a parent whose '
  'children are what get billed.';

revoke all on function public.forms_owed_board(date) from anon, authenticated;
grant execute on function public.forms_owed_board(date) to authenticated;
