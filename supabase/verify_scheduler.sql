-- The scheduler, as the database actually holds it (0278)
--
-- `check-scheduler.mjs` asks the repository whether every cron route has a
-- schedule written down. This asks the database whether the schedule is
-- really there - which is the half that cannot be checked in prebuild, and the
-- half that goes wrong in the way nobody notices: an `enable_*.sql` that was
-- written, committed, reviewed and never run.
--
-- What has to hold:
--
--   Every job named in an enable script or a migration is in `cron.job`, and
--   active.
--
--   Every job posts to this app rather than to a placeholder somebody forgot
--   to replace.
--
--   The Monday health run is on a Monday, twice, so one of the two firings is
--   07:00 Mountain whichever half of the year it is.
--
--   And the health summary answers, because an email built on a function that
--   errors is an email nobody gets and nothing says so.
--
-- Read-only: it changes nothing and so needs no transaction. It is in the
-- suite rather than run by hand because the suite is what the Monday email
-- reports on, and a scheduler that has stopped is exactly what it should say.

do $$
declare
  r record;
  v_expected text[] := array[
    'zion-intake', 'zion-chase', 'zion-reports', 'zion-outlook-sync',
    'zion-messages-digest', 'zion-scheduled-texts', 'zion-sms-reminders',
    'zion-nightly-alerts', 'zion-nightly-digest', 'zion-monday-health',
    'zion-clock-sweep',
    -- Both scheduled on 6 Nov 2026 and neither added here until the suite
    -- was run again afterwards. The suite had been reported as 141 of 141
    -- that morning, before either job existed, and the second half of this
    -- check - a job running that no file accounts for - is precisely what
    -- that gap looks like.
    'zion-friday-week', 'zion-to-file',
    -- Every quarter hour since 14 Nov 2026 (0346): the recordings waiting to
    -- be sent to Azure, and the jobs waiting for an answer.
    'zion-recordings',
    -- Every five minutes since 18 December 2026 (0451): the per-table read
    -- counters, so a burst is noticed rather than stumbled on. Two went
    -- unnoticed in two days before it existed.
    'zion-read-rate',
    -- Scheduled by 0415 on the night of 30 Nov 2026 and left out of this
    -- roster, so this script failed from its first run the next morning and
    -- went on failing for two days. The second half of this check was doing
    -- its job - a job running that no file accounts for is exactly what it is
    -- for - and the file did account for it; the roster did not. Which is why
    -- `check-scheduler` now reads every `cron.schedule` in the repository and
    -- refuses a build whose names this array does not match.
    'zion-prune-cron-history',
    -- Scheduled by 0436 on 9 Dec 2026: the onboarding items of a record more
    -- than thirty days old, closed as completed by Admin. One firing rather
    -- than two, because it compares dates through practice_today() and does
    -- not care which hour in Utah it lands on - which is the opposite of the
    -- jobs above, and is why that is said out loud in the migration.
    'zion-onboarding-sweep',
    -- Scheduled by `enable_assistant_review.sql`, written 15 December 2026 and
    -- **not yet run**: there is no such job in `cron.job` tonight. It is named
    -- here because `check-scheduler` reads every `cron.schedule` in the
    -- repository and refuses a build whose names this array does not match,
    -- and because the alternative is the 30 November fault in reverse - a job
    -- the practice intends, accounted for nowhere, found by nobody.
    --
    -- So this script says out loud that it is not scheduled, and goes on
    -- saying it until somebody runs that enable script. That is the true state
    -- and it is for the owner to clear, because running it starts nightly work
    -- against the live database, which is a decision rather than a fix.
    --
    -- No apostrophe anywhere in this comment, and none in the comments above
    -- it: `check-scheduler` reads this array for quoted names and an
    -- apostrophe in prose reads as the start of one.
    'zion-assistant-review'
  ];
  /**
   * Jobs the practice has decided not to schedule yet, each one a dated
   * record rather than a comment:
   *
   *   'jobname | YYYY-MM-DD | who decided, and why'
   *
   * A job that is missing and is not held here fails, as it always did. A job
   * that is missing and is held passes, and says so every run. The point is
   * that a suite red on purpose hides the next real failure (owner, 17
   * December 2026) - twice in one week the only red line was one somebody
   * meant, and anything arriving behind it would have been read as the same
   * old news.
   *
   * It is deliberately outside `v_expected`: `check-scheduler` reads every
   * quoted string in that array as a job name and fails a name no file
   * schedules, so a hold written in there would read as a phantom job.
   *
   * A hold with no date, an impossible date or no reason fails, so this
   * cannot become a line of prose that waves a job through. A hold on a job
   * that is scheduled fails too - the decision has been overtaken, and the
   * suite goes red until the record is taken out, which is the smallest
   * honest cost of keeping it true.
   */
  v_held text[] := array[
    'zion-assistant-review | 2026-12-16 | the owner, until the data-handling policy is settled'
  -- Cast, so that emptying this list leaves a typed empty array rather than
  -- one Postgres refuses: taking the last hold out is what somebody does on
  -- the good day, and it broke this script with a type error until the fault
  -- was put back and watched.
  ]::text[];
  v_name text;
  v_entry text;
  v_hold text;
  v_when text;
  v_why text;
  v_dt date;
  v_notes integer := 0;
  v_want text;
  v_n integer;
  v_stuck integer;
  v_life numeric;
  failures text[] := '{}';
begin
  -- ── every job the practice expects is there, and active ───
  foreach v_name in array v_expected loop
    if not exists (select 1 from cron.job where jobname = v_name) then
      select h into v_hold from unnest(v_held) h
       where btrim(split_part(h, '|', 1)) = v_name limit 1;

      if v_hold is null then
        failures := failures || format(
          'FAILED: %s is not scheduled and nobody has recorded a decision not to. Run its enable script, or record the decision in v_held.', v_name);
      else
        v_when := btrim(split_part(v_hold, '|', 2));
        v_why  := btrim(split_part(v_hold, '|', 3));
        v_dt   := null;
        if v_when ~ '^\d{4}-\d{2}-\d{2}$' then
          -- The shape is not the date. 2026-13-45 passes the pattern and is
          -- not a day, so it is cast rather than trusted.
          begin
            v_dt := v_when::date;
          exception when others then
            v_dt := null;
          end;
        end if;
        if v_dt is null or v_why = '' then
          failures := failures || format(
            'FAILED: the decision not to schedule %s does not say when and why. The form is "jobname | YYYY-MM-DD | who decided, and why".', v_name);
        elsif current_date - v_dt > 30 then
          /*
           * A decision that never expires stops being a decision (owner,
           * 17 December 2026).
           *
           * The hold exists so that "not scheduled" can be a recorded choice
           * rather than a red line nobody reads. Left alone it becomes the
           * same thing it replaced: a job nothing runs, and a line everybody
           * has learned to scroll past. Thirty days is long enough to settle
           * a policy question and short enough that somebody has to look
           * again. Re-recording it is a decision; letting it sit is not.
           */
          failures := failures || format(
            'FAILED: the decision not to schedule %s was recorded on %s, %s days ago. Re-record it with today''s date, or act on it.',
            v_name, v_when, current_date - v_dt);
        else
          v_notes := v_notes + 1;
          raise notice 'note  % is not scheduled, and that was decided on %: %', v_name, v_when, v_why;
        end if;
      end if;
    elsif not (select active from cron.job where jobname = v_name) then
      failures := failures || format('FAILED: %s is scheduled and switched off', v_name);
    end if;
  end loop;

  -- A decision overtaken by the job being scheduled after all, and a decision
  -- about a job this roster does not carry: both are records that have stopped
  -- being true, and a check that keeps them is a check that lies later.
  foreach v_entry in array v_held loop
    v_name := btrim(split_part(v_entry, '|', 1));
    if exists (select 1 from cron.job where jobname = v_name) then
      failures := failures || format(
        'FAILED: %s is recorded as deliberately not scheduled and it is scheduled. Take the record out.', v_name);
    elsif not (v_name = any (v_expected)) then
      failures := failures || format(
        'FAILED: %s is recorded as deliberately not scheduled and the roster does not carry it at all.', v_name);
    end if;
  end loop;

  if array_length(failures, 1) is null then
    raise notice 'ok  % of the % jobs the practice expects are there and active', array_length(v_expected, 1) - v_notes, array_length(v_expected, 1);
    if v_notes > 0 then
      raise notice 'ok  and % is not, by a decision recorded above', v_notes;
    end if;
  end if;

  -- ── and nothing else is ───────────────────────────────────
  -- A job somebody added by hand and nobody wrote down is a thing that runs
  -- for years without appearing in any file.
  for r in select jobname from cron.job where jobname like 'zion-%' and not (jobname = any (v_expected)) loop
    failures := failures || format(
      'FAILED: %s is scheduled and is in no enable script or migration', r.jobname);
  end loop;

  -- ── no placeholders ───────────────────────────────────────
  -- The enable scripts ship with YOUR-APP-URL and YOUR-CRON-SECRET in them,
  -- which is right - they are not secrets in the repository - and a job
  -- scheduled with either still in it posts nowhere, successfully, for ever.
  select count(*) into v_n from cron.job
   where command like '%YOUR-APP-URL%' or command like '%YOUR-CRON-SECRET%';
  if v_n > 0 then
    failures := failures || format(
      'FAILED: %s job(s) still hold a placeholder instead of the address or the secret', v_n);
  else
    raise notice 'ok  no job posts to a placeholder';
  end if;

  -- ── and each one posts to the practice ──────────────
  --
  -- A placeholder is not the only address that goes nowhere.
  -- zion-monday-health was scheduled against http://localhost:3000, and there
  -- is no localhost from inside Supabase: it fired every Monday, reached
  -- nothing, and said nothing. This script checked that job's *schedule* and
  -- never its address - the fault CLAUDE.md names, a question asked merely
  -- near the rule, and it passed for as long as the job has existed.
  --
  -- Asked of every job that posts rather than of a list of the ones that
  -- should, so a tenth job added next month is covered without anybody
  -- remembering to add it here.
  for r in
    select jobname, (regexp_match(command, 'url\s*:=\s*''([^'']*)'''))[1] as url
      from cron.job
     where command like '%net.http_post%'
  loop
    if r.url is null then
      failures := failures || format(
        'FAILED: %s posts over http and no address can be read out of it', r.jobname);
    elsif r.url not like 'https://crm.zionvocrehab.com/%' then
      failures := failures || format(
        'FAILED: %s posts to %s, which is not the practice - it will fire and reach nothing',
        r.jobname, r.url);
    end if;
  end loop;
  if array_length(failures, 1) is null then
    raise notice 'ok  every scheduled job posts to crm.zionvocrehab.com';
  end if;

  -- ── the Monday run ────────────────────────────────────────
  --
  -- One variable holds what is expected, and the comparison, the failure and
  -- the notice all read it. Each of these two blocks used to write the
  -- schedule twice - once in the `if` and again inside the message - and on
  -- 3 Dec 2026, proving the Friday assertion could fail, the fault went into
  -- the comparison alone and the failure came out as: scheduled
  -- "0 20,21,22 * * 5" and not "0 20,21,22 * * 5". The rule held. The sentence
  -- said nothing, and the sentence is the half somebody acts on.
  if exists (select 1 from cron.job where jobname = 'zion-monday-health') then
    v_want := '0 13,14 * * 1';
    select schedule into v_name from cron.job where jobname = 'zion-monday-health';
    if v_name is distinct from v_want then
      failures := failures || format(
        'FAILED: the Monday health run is scheduled "%s" and not "%s", so it is not 07:00 Mountain all year',
        v_name, v_want);
    else
      raise notice 'ok  the Monday health run is scheduled "%", so one of its two firings is 07:00 Mountain either half of the year', v_want;
    end if;
  end if;

  -- ── and the Friday one, which fires three times ───────────
  -- Two hours in Utah are wanted on a Friday: the weekly updates are drafted
  -- at 14:00 and the email goes at 15:00 (9 Nov 2026). Utah is UTC-6 half the
  -- year and UTC-7 the other half, so those two hours are three UTC firings
  -- and the route acts on whichever one it is there.
  --
  -- Asked here because nothing asked it. The third hour went into the live job
  -- by hand the week the drafting was written, `enable_friday_week.sql` was
  -- left saying two firings, and for three weeks the file and the database
  -- disagreed with nothing anywhere to notice it. The owner noticed, on 3 Dec
  -- 2026. `check-scheduler` works the three hours out from the route and holds
  -- the enable file and this line to them; this holds the database to them.
  if exists (select 1 from cron.job where jobname = 'zion-friday-week') then
    v_want := '0 20,21,22 * * 5';
    select schedule into v_name from cron.job where jobname = 'zion-friday-week';
    if v_name is distinct from v_want then
      failures := failures || format(
        'FAILED: the Friday week email is scheduled "%s" and not "%s", so either the 14:00 drafting or the 15:00 email is unreachable half the year',
        v_name, v_want);
    else
      raise notice 'ok  the Friday week email is scheduled "%", so 14:00 and 15:00 in Utah are both reachable either half of the year', v_want;
    end if;
  end if;

  -- ── and the summary it is built on answers ────────────────
  begin
    perform public.practice_health_summary();
    raise notice 'ok  the health summary answers, so the Monday email has something to say';
  exception when others then
    failures := failures || format('FAILED: the health summary errors (%s): %s', sqlstate, sqlerrm);
  end;

  -- ── a threshold below what the thing it measures does ─────
  -- 0278 called a Graph subscription "expiring" with less than three days
  -- left. Microsoft's maximum lifetime for one is 70 hours, so that threshold
  -- sat above the longest a healthy subscription can live and reported all
  -- four as about to lapse - in the subject line of the first dry run.
  --
  -- Asserted against the subscriptions actually on file rather than against
  -- the number 70, so a change at Microsoft's end shows up here as a
  -- threshold that has stopped making sense rather than as a weekly false
  -- alarm nobody can explain.
  select max(extract(epoch from (expires_at - coalesce(renewed_at, created_at))) / 3600)
    into v_life from public.microsoft_subscriptions;
  select count(*) into v_n from public.microsoft_subscriptions;

  if v_n = 0 then
    raise notice 'note  no subscriptions on file, so the expiry threshold cannot be checked against one';
  elsif v_life is null then
    raise notice 'note  no subscription says how long it was given';
  else
    -- The function's own answer, not the same question asked again here.
    -- Written the second way first, and faulting the function to three days
    -- changed nothing: the assertion was measuring its own copy of the rule.
    select h.graph_expiring into v_stuck from public.practice_health_summary() h;
    if v_stuck = v_n and v_n > 1 then
      failures := failures || format(
        'FAILED: every one of the %s subscriptions counts as stuck, which means the threshold is above the %s-hour life they are given',
        v_n, round(v_life, 1));
    else
      raise notice 'ok  the expiry threshold is below the % hours a subscription is given, so a healthy one does not trip it',
        round(v_life, 1);
    end if;
  end if;

  -- ── the two things only a person can record ───────────────
  -- Not a failure: an empty record is a true answer on a new database, and
  -- the email reports its age. Said out loud so a reader of this suite knows
  -- which way round it is.
  for v_name in select k from unnest(array['verify', 'backup']) k loop
    if not exists (select 1 from public.practice_health where kind = v_name) then
      raise notice 'note  nothing has recorded a % run; the Monday email will say so', v_name;
    else
      raise notice 'ok  the last % run was recorded %', v_name,
        (select to_char(at, 'FMMon FMDD') from public.practice_health where kind = v_name);
    end if;
  end loop;

  if array_length(failures, 1) > 0 then
    raise exception '%', array_to_string(failures, E'\n');
  end if;
  raise notice '--- SCHEDULER VERIFIED ---';
end $$;
