-- Zion Vocational Rehab CRM — turn on the nightly assistant review
--
-- RUN THIS ONCE THE APP IS DEPLOYED AND HAS A URL. Not before: the database
-- cannot post to a laptop.
--
-- The job reads threads needing a reply, asks the assistant which clients
-- have waited more than seven days, and writes a contact-log Note for each
-- one. No Admin action; no money; no warrant.
--
-- Before running, replace both placeholders:
--   YOUR-APP-URL       e.g. https://crm.zionvocrehab.com
--   YOUR-CRON-SECRET   the CRON_SECRET from .env.local, which must also be set
--                      in Vercel's environment variables

create extension if not exists pg_net;

do $$
begin
  perform cron.unschedule('zion-assistant-review');
exception when others then
  null;
end $$;

-- 02:00 Mountain — 08:00 UTC in summer (UTC-6), 09:00 UTC in winter (UTC-7).
-- Fires at both hours; the route is idempotent: source_key = today() so a
-- second run on the same date writes nothing new if the first already ran.
select cron.schedule(
  'zion-assistant-review',
  '0 8,9 * * *',
  $cron$
    select net.http_post(
      url     := 'YOUR-APP-URL/api/jobs/assistant-review',
      headers := jsonb_build_object(
                   'Authorization', 'Bearer YOUR-CRON-SECRET',
                   'Content-Type', 'application/json'
                 ),
      body    := '{}'::jsonb
    );
  $cron$
);

-- Check the job is scheduled:
--   select jobname, schedule, active from cron.job where jobname = 'zion-assistant-review';
--
-- And what it did on its last run:
--   select status, (response).status_code, (response).body
--     from net._http_response order by created desc limit 5;
