# The monthly report fills the forms, and a barrier is a note

> Briefed 9 December 2026, from the owner's rulings of that evening. Six
> steps, a push each, renumbered on 10 December (see step 4). It follows the reporting rebuild
> (`2026-12-09-reporting-rebuild.md`), whose four phases are live, and it is
> the phase that ruling (3) deferred the brief for.

No client, colleague or counselor is named in this file. Where a step is about
particular people the identities stay in the conversation and are supplied
when the step runs, and the step says so.

## What this phase is for

The practice owes USOR three monthly forms, and **the CRM has never produced
one of them**. Asked of the live database on 9 December: `usor96` has never
been created once, no form of any kind has ever been completed, the last form
of any kind was made on 10 November, and the whole `forms` table holds seven
rows. The forms are marked required for billing and 164 invoices exist, so
the practice is filling them somewhere that is not this system.

The reporting rebuild has just finished assembling a month — the authorized
services, the items of activity with their audiences, the dates, the
outcomes — and the forms ask for very nearly that. So the ruling: **the
monthly report fills the USOR 96, 93 and 95, as one report in the counselor's
shape.** Not three readers of the record that each decide for themselves what
a month was.

Three facts shape every step, and all three were measured rather than assumed:

**USOR 96's autofill pastes a staff note into a form that goes to USOR.**
`lib/form-autofill.ts` fills the Job Development activity table's *Outcome*
column with `notes.text`. That is the prose route §2 of the reporting spec
closed everywhere else — the assembler does not select the prose columns at
all, and `check-weekly-report` and `check-reports` hold it to that. The form
path is older and was not changed with them. Closing it is the first thing
this phase does, and it is the reason the ruling's shape is the right one:
a form filled from the one assembled month cannot paste a note, because the
month does not hold one.

**USOR 93 is barely fillable and USOR 95 already is.** 93 asks for an
employer, a supervisor, two worksite observation dates and six ratings each,
an appraisal, the problems, the interventions used and the interventions
recommended; its autofill fills three fields — the month, today's date and
the employer. (Step 1 counted them: 23 fields and 12 ratings, where this
paragraph first guessed twenty-eight and twenty.) Nothing in the database holds a worksite rating. 95, by
contrast, is filled completely from `service_entries` against the
authorization, and has been for months: it is empty only because
**`service_entries` has never held a row**. Which ruling (2) settles — a
client's hours are `service_entries`, logged from the client record against
the authorization, and the staff clock stays staff time.

**Hours on a form are not hours in a report.** §5 keeps service hours out of
the monthly counselor report, and these three forms are largely made of
hours: 95 is a coaching log, 96 asks for total development hours. There is no
contradiction to resolve. A progress report that opens with a figure invites
the counselor to read the figure as the account of the service; a form that
USOR requires an hour count on is a form. The figure stays on the report row,
which is what billing reconciles against, and the forms read it from there.

## The rulings of that evening, after step 1 reported

Step 1 asked three questions and the owner answered five. Recorded here
because the answers change what steps 4 and 5 are, and because a question
answered in a conversation is a question nobody can look up.

**1. A month owes a form when the authorization is open *and* something was
delivered under that service in the month** — a confirmed week with a line
under it, or logged hours once step 3 exists. An open authorization with
nothing delivered owes nothing, and shows on the board as *no service this
month* rather than as a missing form. Which settles step 1's open question
the narrow way, and the consequence is worth saying plainly: no week has ever
been confirmed and `service_entries` holds no rows, so **today the rule says
December owes no forms at all**. The first month that can owe one is December,
once the week of 15 December is confirmed. A board that said "70 forms
missing" on the strength of 190 open authorizations would have been wrong
about every one of them.

**2. The free text is retired. What a service requires comes from one
Admin-editable table.** Which turns out to need less building than the ruling
assumes, and the brief says so rather than building to the assumption: the
table **already exists**. `form_templates` carries `services` as an array
against each form, is read by `authenticated` and written by Admin alone, and
`templatesForService` in `lib/form-templates.ts` is the code half of the same
mapping. What is missing is the screen for Admin to edit it, and the
retirement of `authorizations.requires_forms` — which, asked of the live
database, holds something on **11 of 190** open authorizations in nine
spellings, and all but two of those say what the table already says. *Form
94* on a WSA authorization is the WSA form; *148* on a Life Skills one is the
148. The two that carry anything the table cannot are an hours range and a
work-schedule attachment, and the second of those is already USOR 95's own
instruction. So the migration is mostly a deletion, and what does not map is
two notes rather than a vocabulary.

**3. USOR 95's ratio is asked of the person, never derived from the scheduled
week.** Settled and already true: nothing computes it today, which is what
step 1 recommended and is now the rule rather than an absence. Recorded so
that a later step does not helpfully derive it from `placements.hours_week`,
which is a week somebody was scheduled for and not a week they worked.

**4. USOR 93 is deferred, and the shape of its capture is ruled.** A tenth —
now eleventh — note type, `Worksite visit`, carrying the six ratings and the
two dated observations, and the form fills from those notes where they exist.
Briefed after the hours door, which is step 3. It is step 6 below.

**5. "Take it back" on the portal stands.** The label the labels push changed
without being asked to, on a request sent to a client rather than a record
being hidden.

## Steps

- [x] **1. Report first: what each monthly form can be filled from, and what
  it cannot.** Before any code. Every field of USOR 96, 93 and 95, and
  against each one the structured source that answers it or the word nothing.

  **Reported in `c4645dd`.** Forty-one fields across the three forms: 8 on USOR
  96, 23 on USOR 93 and 10 on USOR 95. Sixteen of the forty-one have a
  structured source. The three tables below are the report; what they add up
  to is underneath them.

  **USOR 96, Job Development Monthly Report - 5 of 8 answered**

  | Field | Source |
  | --- | --- |
  | `month` | the month asked for |
  | `goal` | `clients.target_jobs` - filled today |
  | `totalHours` | `service_entries` on the Job Development authorization - **step 3** |
  | `rows.day` | the assembled month, each item dated |
  | `rows.hours` | `service_entries` - **step 3** |
  | `rows.activity` | the item kind, from the classifier |
  | `rows.outcome` | **`notes.text` today**; the classifier's sentence after step 2 |
  | `rows.next` | nothing. Next steps are a judgment and stay a person's |
  | `summary` | nothing by design - a person writes it, offered the month's barriers after step 4 |
  | `contact`, `contactPhone`, `contactEmail` | a tick, and `ORG` - filled today |

  **USOR 93, Ongoing Supports - 4 of 23 answered**

  | Field | Source |
  | --- | --- |
  | `month`, `date`, `employer` | the month, today, the latest placement - filled today |
  | `contact` | a tick |
  | `supervisor` | nothing. `placements` has no such column |
  | `obs1`, `obs2` | nothing. No table records a worksite visit |
  | 12 ratings (`o1_*`, `o2_*`) | nothing. No column anywhere holds a rating |
  | `appraisal`, `problems`, `interventionsUsed`, `interventionsRecommended` | nothing |

  **USOR 95, Job Coaching Tracker - 7 of 10 answered**

  | Field | Source |
  | --- | --- |
  | `month`, `employer` | the month, the latest placement |
  | `coachingHours`, `authorized`, `used`, `remaining` | `service_entries` and the authorization's `total_hours` and `carried_used` |
  | `rows` (day, coach, hours, primary, secondary) | `service_entries` against the authorization |
  | `clientHours` | nothing. See below |
  | `ratio` | nothing, because `clientHours` is nothing |
  | `schedule` | a person ticks it, having attached the schedule |

  **So 93 is not a form this phase fills.** Nineteen of its twenty-three
  fields have no structured source, and the form says why in its own
  instruction: *complete twice per month during worksite visits*. It is the
  record of a visit that nobody records. It gets the month, the date and the
  employer, and a person writes the rest - which is what happens today. The
  brief's deferral of worksite capture stands, and is now measured rather than
  guessed: two dated observations, six ratings each and four written
  judgments, which is a screen and a table of its own.

  **USOR 95 is already written and empty for one reason.** Seven of its ten
  fields have been filled from `service_entries` for months. The table has
  never held a row, so every number comes out blank or zero. Step 3 is the
  whole of what 95 needs.

  **The ratio USOR asks for cannot be computed, in any month.** 95 wants the
  client's *total hours worked* and coaching hours as a percentage of it, and
  nothing in the database records hours a client worked for their employer:
  `placements.hours_week` is a scheduled week rather than a worked one,
  `client_job_history.schedule` is text, and `staff_capacity.client_hours_90`
  counts our hours and not theirs. So the honest form asks the person for that
  one number and computes the percentage from what they type. Deriving it from
  the scheduled week would be presenting an estimate to USOR as a measurement.

  **What makes a month owe a form, and nobody has stated it.** On the live
  database: 42 clients hold an open Job Development authorization, 26 hold an
  open Job Coaching one, and 14 of those are December monthly children. Read
  as *every open authorization owes one*, December owes about seventy monthly
  forms. Read as *every authorization the practice delivered service against*,
  the number is unknown, because service delivery is `service_entries` and
  that table is empty. **Step 5 waits on step 3**, and which of the two
  readings is the rule is the owner's to state. It is not a thing to infer
  from a count.

  **The list somebody keeps disagrees with itself.**
  `authorizations.requires_forms` is free text, and holds eight spellings of
  what an authorization owes: *Form 93, Form 95* · *USOR 96* · *Work
  Schedule, Form 93, Form 95 (hours 211-230)* · *Form 92* · *USOR 92, CIE 60*
  · *Form 94* · *148* · *WSA* · and an empty string. It is good evidence of
  what the practice believes, and it cannot be read by anything. `service_type`
  is the clean vocabulary - ten values across the open authorizations - and it
  is what step 5 reads. The free text stays as a note for whoever is filling
  the form, which is what it has always been.

  **One ordering consequence.** Step 2 does not wait for step 3. The USOR 96
  activity table's day, activity and outcome need no hours, so the prose route
  closes on its own push and the hour columns fill in later.

  This is a step rather than a paragraph because of what the counting is
  likely to show. 93 has twenty-eight fields and twenty of them are worksite
  ratings; if the answer is that two thirds of this form cannot be filled from
  anything the practice records, then the honest version of this phase fills
  two forms and says so, and capturing a worksite visit is a separate piece of
  work with its own brief. **The report decides how much of the rest of this
  brief is real**, and it is cheap: the templates are declared in
  `lib/form-templates.ts` and the sources are the tables the assembler
  already reads.

  It also answers two questions the forms raise and the report does not.
  USOR 95 wants the client's *total hours worked* and the coaching-to-work
  ratio, which is the employer's schedule and not ours. And all three are due
  by the 15th of the following month, which nothing in the CRM counts towards:
  `authorization_missing_forms`, the view that would have flagged a month with
  no form, is declared in the generated types and **is not in the live
  database**.

- [x] **2. The forms read the one assembled month.** Done in `0b3f6f8`. The autofill for USOR 96
  takes the month's `counselor` items from the assembler instead of querying
  `notes` itself: the day, the activity and the outcome built by the
  classifier's own sentence for that item, the way the weekly and monthly
  reports build theirs. 95 keeps the reader it has, which is already
  structured and already correct. 93 fills whatever step 1 says it can.

  The prose route closes as a consequence rather than as a rule bolted on,
  which is the point: there is no column to paste from once the form reads the
  month. A check asks it the way the reporting checks ask theirs — no form
  autofill selects a prose column, no form autofill reads `notes` or
  `contact_log` directly, and the fault put back and watched to fail.

  Worth saying because it is the kind of thing that gets lost: the Personal
  category and the `in_error_at` exclusion that the current USOR 96 branch
  applies by hand are already the assembler's behaviour, so this removes two
  hand-written filters rather than two safeguards.

  **What it closed, measured.** The old query matched **74 notes in November,
  every one of them carrying prose, mean 282 characters**, and put each body
  in the Outcome column of a form that goes to the state. What the form says
  now, from a read-only dry run of the same month: 7 of 42 clients with an
  open Job Development authorization would get a form with anything on it, 99
  activity rows in all — 82 applications, 16 employer responses, one
  interview — each a fixed sentence naming the employer, the title and the
  date. The 16 employer responses never appeared on the old form at all,
  because it read notes and an outcome is in `job_status_history`.

  **One behaviour difference, deliberate.** The old form took notes by their
  *type* and never read the category, so nine of November's 74 were
  job-search-typed notes categorised as coaching or placement and all nine
  went on the Job Development report. The new filter is the authorized
  service, which comes from the category, so those nine go where their
  category says. A note whose category names no service family reaches no
  form, which is the assembler's refusal to invent a grouping and not a gap
  this step should paper over.

  **USOR 148 had the same fault, and the check found it rather than the
  brief.** `service_entries.notes` was the Activity column of another form
  that goes to USOR — the same column `buildPeriodContent` says in as many
  words it no longer reads. The service codes say what the hour was billed
  under, which is what that column asks, and the observations beside it stay
  a person's. Two checks had to change with the step: `check-reports`
  asserted the *old* behaviour, that the autofill holds
  `neq("category", PERSONAL)`, and now asks that the form reads the month and
  queries nothing, which is what makes the Personal rule hold.

- [x] **3. Hours are logged from the client record against the
  authorization** (ruling 2). Reported in `df26556`, built in `93a07a8`. The write path that makes `service_entries`
  real: logged from the client's record, against the authorization that paid
  for it, with the staff clock left alone.

  Everything on 95 and the hour columns of 96 are blank today for one reason
  and it is this one. The table is right and empty, and all 128 rows of the
  staff clock carry no client, so no existing figure can be migrated into it.
  There is nothing to backfill and nothing to correct: the first entry is the
  first entry.

  This step writes data, so it reports what it would write before it writes
  anything.

  ### The report, asked of the live database on 9 December 2026

  **The door is already built, three times over, and the brief was wrong to
  say nothing had ever written to the table from the record.** What exists:

  | Where | Action | What it writes |
  | --- | --- | --- |
  | Client record → Overview, "Log a visit" | `logVisit` | the seven columns |
  | Client record → Billing, "Log hours" | `logServiceEntry` | the same seven |
  | "+" → "Log hours" | the same billing action | the same seven |

  The dashboard's and the calendar tab's "Log hours" are links to the second
  of those. Both actions check the same role list, both insert
  `auth_id, date, hours, notes, non_billable, primary_code, secondary_code,
  staff_id`, and the same four triggers answer both. So step 3 is **a
  correction of what is offered, not the building of a door** — and the one
  genuinely new rule is the stale date.

  **The service codes USOR 148 uses: none.** The question the ruling asked
  has a flat answer and it changes the design. USOR 148's table is
  `day, hours, activity, obs` — an activity in words, with no code column
  anywhere on the form. The fifteen codes in `COACHING_CODES` are **USOR 95's**
  job-coaching service codes, verbatim from that form ("Attend employer
  training", "Perform onsite follow-up checks with client", and thirteen
  more), and 95 is Job Coaching's form alone. `SERVICE_CODE` — JC, JD, WSA1 —
  is a different thing again: a display handle for an authorization's label,
  not anything a form asks for.

  So there is no per-service code to default from, and the proposed
  read-only-unless-several does not apply to anything:

  | Service | Codes it has | What the field should be |
  | --- | --- | --- |
  | Job Coaching | the fifteen on USOR 95 | a pick-list, primary and an optional secondary, as 95 asks |
  | WSA Tier 1, WSA Tier 2 | none | not shown |
  | Life Skills, Job Readiness, CRP Group Training, Supported Employment | none | not shown |
  | everything else | none | not shown, and not offered at all — see below |

  Today the fifteen coaching codes are offered against **every**
  authorization, with "Not stated" as the default. A WSA visit can be filed
  as "Develop work conditioning and hardening", and a coaching visit can be
  filed as nothing.

  > **Corrected while building it, 9 December.** Two of the recommendations
  > below were wrong, and the live data says so. The rule is the
  > authorization's **own `rate_type`**, not its service's default: the two
  > disagree on 55 of the 190 open authorizations, and the row is the one that
  > is true. Every WSA Tier 1 and Tier 2 is marked flat fee on the row though
  > the service rule calls the service hourly, and four Life Skills and one
  > Job Readiness are marked hourly though their rule calls them flat fee. The
  > counselor authorizes a tier at a price and a life-skills course by the
  > hour, and the row is where that was written down. Reading the row also
  > settles the 148 question below without a ruling: it admits exactly the
  > five flat-fee-service authorizations that are marked hourly, which are the
  > ones the 148 needs. 38 authorizations take hours, and that is the list
  > Billing's own log has offered all along.

  **Which services are hourly is already written down, in a third table.**
  `billing_service_rules` holds `billing_type` and `recurrence` per service,
  and it is what `route_entry_to_month` already reads. Hourly: **Job Coaching,
  WSA Tier 1, WSA Tier 2** — 95 of the 190 open authorizations. Monthly:
  Job Coaching alone, which is why the roll-up to a coaching month already
  works. Everything else is Flat Fee.

  Which raises the one thing the ruling's "only open coaching/hourly ones
  offered" would break: **USOR 148 is the CRP *Billable Hours* Form, and all
  four of its services are Flat Fee.** Six open authorizations are affected —
  Life Skills 5, Job Readiness 1 — and the form has a total-hours field and
  an hours log. Offering only hourly authorizations closes the door on the
  second of the two forms this step is meant to feed. The recommendation is
  to read the rule as *the service is hourly, or its form is an hours log* —
  `billing_type = 'Hourly' or '148' = any(usor_forms)` — which is one
  expression over the table that already holds both facts. **The owner's to
  overrule.**

  **The stale date is already enforced, under another column's name.** The
  guard `check_entry_in_dates` refuses a billable entry outside
  `start_date`–`end_date`. Of the 190 open authorizations: 119 have both an
  end date and a stale date and **they are the same date on every one of
  them**, 3 have an end date alone, 0 have a stale date alone, and **68 have
  neither**. So naming `stale_date` in the guard changes no row's behaviour
  today and makes the rule say what the owner said; the real exposure is the
  68 with no date at all, which no date rule can close.

  **And 43 of the 95 open hourly authorizations are already past their dates**
  — Job Coaching 15, WSA Tier 2 15, WSA Tier 1 13. Billable hours cannot be
  logged against any of them now, and that is the thing most likely to be met
  on 15 December when somebody first uses this door in anger.

  **Corrected 12 December 2026** (owner). Of those 43, **40 are Paid, 28 are
  flat fee, and one is hourly and unpaid.** The sentence above was right
  about the count and wrong about what it meant: these are not 43
  authorizations that have run out and need renewing or closing, they are
  overwhelmingly work that is finished and settled, and the hours door would
  never be pointed at them. **One** is hourly, unpaid and out of date, and
  that one is the whole of the problem.

  The count also cannot be re-derived from this file, which is the other
  half of the correction: "open hourly" was never written down here as a
  filter, so there is nothing to re-run. Asked of the live database on 15
  December, 53 hourly authorizations are not closed and 21 of those are past
  their dates, with 2 hourly and unpaid; all 202 authorizations give 104
  past their dates. Those are different questions asked six days apart
  rather than a contradiction — and a number in a brief needs the query
  beside it or nobody can check it later.

  **What the four triggers already refuse**, so the build adds to them rather
  than restating them: a date in the future (`practice_today()`, in Mountain
  time); a year before 1990; a billable date outside the authorization's
  dates, with the message naming the authorization and offering non-billable;
  and an entry that would take the root authorization past its authorized
  hours, counted under a row lock so two people logging at once cannot both
  fit through. Row-level security refuses a Job Coach any authorization that
  is not coaching. Nothing refuses a stale one by that name, and nothing
  refuses a service that is not billed by the hour.

  ### What the build does, then

  1. **One word for one act.** "Log a visit" and "Log hours" are the same
     thing in two places; both become **Log hours**.
  2. **Only authorizations that take hours are offered** — hourly, or a form
     that is an hours log, read from `billing_service_rules`. A Job Coach's
     coaching-only filter stays on top of it.
  3. **The code field follows the service.** Job Coaching gets the fifteen as
     a required primary and an optional secondary; every other service gets
     no code field, and no code is written.
  4. **The note becomes one line**, and its placeholder stops saying "in the
     words USOR should read" — step 2 took that column off both forms, so the
     screen must stop promising it.
  5. **The stale date joins the dates guard** (the migration), with the
     authorization's own words in the refusal.
  6. **USOR 148's Activity column stops printing the codes** that its services
     never have, and prints what the hour was billed under.

  Quarter-hour steps, the signed-in person as the author, and the roll-up to
  the coaching month are already how it works and are left alone.

  ### What the build did, and the three faults it found

  The door was corrected rather than created, and every correction was a
  disagreement between two doors that each worked:

  **The three rules are `lib/hours-door.ts` now**, read by three screens and
  two actions. They had disagreed about all three questions. Which
  authorizations may be logged against: Billing offered the 38 marked hourly,
  the client record offered all 190 that are open. Which codes a visit may
  carry: Billing offered USOR 95's fifteen for coaching and none for anything
  else, the record offered the fifteen against everything with "Not stated" as
  the default. And **what a code is written as**: Billing wrote the number,
  which is what the form's own cell is a pick-list of; the record wrote the
  whole sentence, so every hour it logged would have shown USOR 95 a blank
  where the service goes. None of the three was visible from a screen.

  **The "+" door had no code field at all**, and sends to the same action, so
  a coaching hour logged there would have been refused the moment the action
  started asking. It has the two pick-lists now, and its list - which it has
  to filter in SQL rather than in TypeScript - asks `onlyHoursAuthorizations`
  rather than spelling the three conditions out a fourth time.

  **The stale date reads the root authorization.** The first version of 0438
  read `new.auth_id`, and the month trigger runs first and re-points the entry
  at the month's child - which is created with the parent's start and end
  dates and **no stale date at all**. So the rule sat in the function and
  refused nothing: the verify script allowed an entry three weeks past the
  stale date. Coaching is the only monthly service, which is to say the only
  service this door logs hours against, so that was the whole of it. Reading
  the root is also the better answer for the start and end dates, because a
  child keeps whatever dates it was created with.

  One thing found and not fixed: **a monthly child authorization is created
  without its parent's stale date.** Nothing else reads a child's dates today.

  `scripts/check-hours-door.mjs` holds the shape, in `prebuild`. It asks the
  rule rather than counting the doors - every action that writes an entry asks
  `takesHours` and `needsCode`, every screen that builds a list asks the rule,
  no door file decides for itself which service carries codes or what a code
  is written as - and it was narrowed four times by naming things that merely
  look like this door: a reports page that imports `SendReport` from the same
  file as `LogVisit`, a layout two hops above the "+" button, the counselors
  screen's request for *more authorized hours*, and four screens that compare
  `rate_type` with "Hourly" to ask whether something is *priced* by the hour,
  which is a different question. Every one of the five faults was put back and
  watched to fail; two passed the first time it was asked and the holes they
  came through are written down in the file.

  ### Two things for the owner

  The first of these is **settled by the data and needs no ruling** - see the
  correction above. The second stands.

  **The 148 question above** — whether a flat-fee service whose form is an
  hours log may still be logged against. Built as recommended unless
  overruled.

  **Which table is the authority on what a service requires.** Ruling 2 said
  one table, and there are now three: `billing_service_rules.usor_forms`
  (form numbers per service, and what the billing gate reads),
  `form_templates.services` (services per template, and what the screens
  read), and `authorizations.requires_forms` (the free text, to be retired).
  The first two agree on every service either of them names. They are the same
  relation written twice, and step 5 should keep one — the recommendation is
  `billing_service_rules`, because the gate already reads it and a form
  number is what a counselor says.

- [x] **4. One table says which services ask for which form, and the free
  text goes** (ruling 2). Reported and built in `538f005`.

  > **The steps were renumbered on 10 December 2026**, on the owner's
  > instruction, and the numbers below are the ones to use. The Barrier note
  > was step 4 and is now half of step 6: both of the remaining pieces of
  > ruling 4 are note types, and one push builds the pair. What was step 5 is
  > split, because its two halves answer to different rulings and one of them
  > cannot be built until the other is live.

  ### The report, asked of the live database on 10 December 2026

  **The mapping was written twice, and the screens split between the copies.**
  Which is the finding, and it changes what this step is:

  | Reader | Where it looked |
  | --- | --- |
  | Billing → Authorizations → one authorization | the table, `form_templates.services` |
  | Client record, the forms an authorization owes (two places) | the code, `FORM_TEMPLATES[].services` |
  | USOR 96's autofill, choosing the month's rows | the code |

  They agreed — on all eight forms, exactly — and the only thing holding them
  to each other was `check-form-templates`, which needs database credentials
  and so runs by hand. A check outside `prebuild` is a check that drifts, and
  this one had no way of being noticed if it had: nothing about the two copies
  disagreeing would show on a screen. The first sign would have been a USOR
  form that came out short, weeks later.

  So an Admin screen over the table alone would have been worse than nothing.
  Admin ticks a service, the authorization screen changes, the client record
  does not, and there is no way to tell which of the two is lying. The ruling
  is taken literally instead: the table is the authority, the array is gone,
  and the three readers that used it read the table.

  **There was a third copy, and it was dead.** `lib/crp-pathway.ts`
  transcribes USOR's published billing pathway, and each of its five stages
  carried a `forms` array beside its `services` array — service to form by
  another route, agreeing with the table on all five while nothing checked
  that it did. Its only reader, `stageForTemplate`, had no callers at all. It
  is out, and the file says why: the pathway's answer to that question was
  never the enforced one, and a dead array that looks authoritative is how a
  screen comes to read the wrong copy.

  **The service vocabulary is three lists and none of them is equal.**

  | List | Count | What only it has |
  | --- | --- | --- |
  | `SERVICE_TYPES`, in code | 15 | HQ Indicator, Temporary Work Experience, Follow-Along |
  | `billing_service_rules.service` | 13 | Job Search |
  | `form_templates.services`, across the eight forms | 11 distinct | — |

  Ten service types appear on a real authorization and all ten are in
  `SERVICE_TYPES`, which is why that is the list the screen offers: it is what
  an authorization's service is actually chosen from. Job Search has no
  authorization, no form, and exists only in the billing rules. Other has six
  authorizations and asks for no form, correctly. Whether the three lists
  should be reconciled is a separate question and is nobody's today.

  **`authorizations.requires_forms`, every row of it.** 14 of 201
  authorizations carry anything; 11 are not Closed; 4 are live. Eight
  spellings, and no correction has ever been recorded against the field:

  | What it says | Rows | Against the table |
  | --- | --- | --- |
  | Form 94 · USOR 96 · USOR 92, CIE 60 · Form 93, Form 95 · 148 · WSA *(on a WSA Tier 2)* | 8 | the same thing |
  | Form 92 *(on a Job Placement)* | 1 | less — the table says 60 **and** 92 |
  | WSA *(on a Job Coaching, and on a Job Placement)* | 2 | contradicts it; both rows dead |
  | Work Schedule, Form 93, Form 95 (hours 211–230) | 3 | the forms agree; the work schedule and the hours range are what no table holds. Two Closed children, **one live** |

  Two app files read the column — the Billing new-authorization form's input,
  and the argument that carries it — plus six database functions, the
  `client_authorizations` view, and the column. Nothing had put it on a screen
  for some time.

  ### What the build did

  1. **The table is the authority.** `services` left `lib/form-templates.ts`
     entirely; `lib/form-services.ts` is the one answer, and the client
     record, the form detail screen, the USOR 96 autofill and Billing's
     authorization detail all read it. What a form *looks like* stays in code,
     because that is the form USOR publishes; which services ask for it is the
     practice's policy, changes without a deploy, and is a row.
  2. **Settings → Forms**, for Admin, eight forms with the services that ask
     for each. The write policy `form_templates_admin_write` has existed since
     the table did and nothing had ever exercised it. An update RLS refuses
     raises nothing and returns no rows, so the action reads the row back
     rather than saying "Saved" to somebody whose change never happened.
  3. **`check-form-services` in `prebuild`**, twelve assertions, every one of
     them with the fault put back and watched to fail. Two of the first draft's
     assertions passed their faults — one asked whether a file *mentioned*
     `loadServiceForms` when the question was whether it *called* it, and one
     asked whether the action mentioned `SERVICE_TYPES` within a hundred
     characters of an `includes(`, which was true of the line that sorts them
     as well as the line that refuses a stranger. The second of those is why
     the vocabulary rule moved into `pickServices`, a function the check runs
     instead of reading.
  4. **Billing's input stopped claiming to be a list of forms.** "Required
     forms before payment" was the only free text on that screen and `note`
     was not offered at all, so the field became **Note** rather than being
     removed. The live row's work-schedule-and-hours text moves to `note` in
     `supabase/once_2026-12-10_the_forms_note_becomes_a_note.sql`, which
     refuses rather than guessing if the rule that finds that row picks a
     different number of them than this report did.
  5. **A monthly form with no service ticked now refuses.** Admin can untick
     the last service on USOR 96 from today, and an empty monthly form reads
     exactly like a month in which nothing was done. The autofill says so
     instead of producing the blank, and
     `verify_a_form_knows_who_asks_for_it` asks the same of the table —
     together with the two halves nothing had ever asked: that no form wants a
     service the practice does not bill, and that the write really is Admin's.
  6. **`CLAUDE.md` stopped stating how big the verify suite is.** It said 91
     scripts and 172 questions; it was 183 of each on the night of 9 December.
     `verify-all` prints the number when it runs.

  **Not in this push: the column drop.** Migrations go in by hand *before* the
  push that needs them, and dropping `requires_forms` means replacing the
  `client_authorizations` view and six functions while the live code is still
  calling `add_authorization` with `p_requires_forms`. That is the ordering
  the definition of done forbids, with no rollback. It goes at the front of
  step 5.

- [x] **5. The column goes, the month hands the forms over, and a board says
  who owes one.** Built in `8da9c03`. Three things in one step because the first is the tail of
  step 4 and the other two are one screen.

  **The drop, first.** `authorizations.requires_forms`, once step 4 is live:
  the `client_authorizations` view and the six functions that name the column
  — `add_authorization`, `edit_authorization`, `authorization_correction_log`,
  `open_coaching_months_for`, `route_entry_to_month`,
  `submit_authorization_on_send` — then the column. `add_authorization` keeps
  `p_requires_forms` and ignores it, or the live code's call breaks; a
  defaulted parameter removed is a second function left open to everybody,
  which is the trap of 0361. The view needs `security_invoker` and its grants
  put back by hand, because Supabase grants every new view to everybody.

  **Then the month.** From the monthly report screen, the forms that month
  needs: created, filled from step 2, and named by what the client is
  authorized for — which from step 4 means read from `form_templates`, with
  nothing else to consult.

  **Ruling 1 is the rule the board reads**: open authorization *and* something
  delivered under that service in the month, which is a confirmed week with a
  line under it or logged hours. Two states where there would otherwise have
  been one, and the quiet one is the point — *no service this month* is not *a
  form is missing*.

  > **Correction, 10 December 2026, and the board counts the smaller number.**
  > "190 open authorizations" in the step 1 and step 3 reports means *not
  > Closed*, which includes the 150 already Paid. Live by status — Authorized,
  > Due or Submitted — is **40**: Job Coaching 22, Job Placement 6, WSA Tier 2
  > 4, Job Development 3, Other 3, Life Skills 2, and 14 of the 22 coaching
  > ones are December monthly children. The board counts the 40. A board built
  > on 190 would have put a hundred and fifty settled authorizations on
  > somebody's list of things to chase.

  The deadline half is the same rule read forward, and the view that was meant
  to answer it, `authorization_missing_forms`, is in the generated types and
  not in the database; whether it becomes a view, a tile or a line on the
  month screen is this step's to pick, and it cannot be a count of open
  authorizations.

  Nothing in this step sends anything. A form is completed and signed by a
  person, and the sending is theirs, the way the monthly report's signature
  already is.

  Both migrations are applied, 0440 before the push and 0439 by hand ahead
  of it, on the owner's `ZION_DAYTIME_OK=1` rather than at 7pm. What the
  work turned up:

  **The drop.** Seven objects named the column, not six — the sixth function
  in the list above is right, and the `client_authorizations` view is the
  seventh. Each of the six functions was dumped live with
  `pg_get_functiondef` and edited mechanically rather than retyped, because
  the files that read most like the rule are the oldest ones. The view is
  dropped and recreated with `security_invoker` and its grants restated, as
  the step said it would have to be; `create or replace view` cannot take a
  column away.

  The census that made the drop safe: of 201 authorizations, 14 ever carried
  anything in the column. Eight said exactly what `form_templates` says, one
  said less, two contradicted the table and were on dead rows, and three
  carried a work schedule and an hours range rather than a form at all. One
  of those three was live, and its text was moved to `note` by hand on 10
  December before anything was dropped.

  **The board, and the number nobody would have questioned.** Asked of
  December, `forms_owed_board` is **34 rows** — the 40 live authorizations
  less the six coaching parents whose monthly children are what get billed —
  and every one of them says *no service this month*. **30 of the 34 have a
  required form outstanding, 52 forms between them.** That is the list a board
  written the obvious way would have handed somebody to chase, and ruling 1
  says not one of them is owed: nothing has been delivered under those
  services this month, because `service_entries` is empty and no week has been
  confirmed. Nothing on a screen would have looked wrong either way, which is
  why the rule is a database function with a verify script rather than a query
  on a screen.

  Three things the ruling did not settle, settled in 0440 and written into it:
  a monthly child answers for its own month and a parent with children answers
  for none; a standing line says where something stands and is not delivery;
  and the `hours` column is billable hours while the question of whether
  anything was delivered counts any logged hour.

  **`authorization_missing_forms` was not missing.** It is a function, live
  since 0161 and already read by the authorization record, and the step's
  worry about a view in the generated types that is not in the database was
  about a name, not a gap. So the board wraps it rather than restating it, and
  the set behind it moved into `authorization_missing_form_ids` — one function
  that works out what is wanted, two renderings of it. Returning only the
  `+`-joined labels would have made the screen parse ids back out of prose.

  **Two places the screens could not go.** A Billing → Forms tab is one of the
  five §9 cut, so the board is a section on Billing → Overview, under a line
  saying how many live authorizations had no service this month — without that
  line an empty table reads as a broken query. And a form-choosing control on
  the month screen would have contradicted §13.10 and the deliberate removal
  of "Start a form" from the client record: the panel asks nothing, each row
  names one form, one authorization and one month, and the button calls the
  one maker.

  Which turned out to be two makers. `check-forms-owed`, asked whether
  anything but `createForm` made a form, found `startBilling` on the client
  record holding its own copy of the insert — same columns, same
  restricted-content sentence, same redirect — and the copies had already come
  apart: step 4 put the refusal sentence around `createForm`'s call to the
  autofill and not around that one, so a monthly form with no service asking
  for it would have thrown there instead of saying so. One maker now, and the
  draft-reuse that only `startBilling` had is the half that was kept.

  The check also caught the panel spelling a state by hand rather than reading
  it from the module, and `check-nav` caught the panel pointing at a client tab
  that moved two consolidations ago. Both were in code written the same hour.

  The verify script was refused three times before it passed, each time by a
  rule the fixture had got wrong rather than by the board: `rate_type` is
  'Flat Fee' and not 'Flat', and confirming a week is three facts or none —
  the status, `confirmed_at` and `confirmed_by`, tied together by two check
  constraints. The second of those was invisible to a catalog query that
  filtered constraint definitions for the words it expected, which is the
  same mistake as a check that asks a question merely near the rule. All
  fifteen assertions pass now, the last of them through
  `route_entry_to_month`, which is one of the six functions 0439 replaced.

  Three faults in the check itself were found by putting faults back: it read
  the injector's `.bak` copy as a migration and so waved four migration faults
  through; it tested for `rec.period` anywhere in a file that writes
  `const period = rec.period ?` two hundred lines above the line that matters;
  and a fault injected as a comment is stripped before the check sees it, so
  the injection proved nothing. All ten faults are caught now.

- [x] **6. Two note types: a barrier, and a worksite visit** (ruling 4). Reported and built in `6d87e7f`. One
  push for the pair, because they are the same kind of change — the eleventh
  and twelfth entries in one vocabulary, with the five readers of it, and in
  both cases a form reads the notes where they exist.

  `notes.type` has **no check constraint** — asked of `pg_constraint` on 9
  December — so the types themselves are a code change: `NOTE_TYPES` in
  `lib/constants.ts`, and the five readers of that vocabulary, which include
  the classifier, the notes tab, the "+" and the note-templates screen.
  `notes.category` is constrained to its eight values and neither of these is
  one of them, which is consistent with the ruling: this is what a note *is*,
  not what it is *about*.

  **Barrier**, carrying what was done about it. The classifier has to place
  it, and that is the judgment call: a barrier is the counselor's business and
  not the client's — USOR 96 asks for "barriers to CIE" in the summary a
  person signs, and §4's weekly barriers section, the one with no structured
  source until now, is read by staff. So `counselor`, not `client`, and a
  sentence that names the barrier and the date rather than the staff member's
  account of it, because §2 keeps staff prose out of what a counselor reads.
  **The USOR 96 summary stays a person's to write**, offered the month's
  barriers and their dates rather than having a note pasted into it. Both of
  those are the owner's to overrule, and the second is the half worth arguing
  about: a form field that asks a human for prose is not the same risk as a
  report that sends itself.

  **Worksite visit**, carrying the six ratings and the two dated observations
  USOR 93 asks for, with the form filled from those notes where they exist.
  Step 1 counted what the form needs — two dated observations, twelve ratings,
  four written judgments — and a rating is not a thing any table in this
  database holds today, so it is a screen, a shape for the note, and a column
  or a JSON field to put twelve numbers in.

  Neither type exists yet, so this step has no backlog to classify and nothing
  to re-read.

  **Reported and built on 11 December 2026.** What the report found, and the
  three decisions it needed:

  **`notes.type` has no check constraint**, as this step said — re-asked of
  `pg_constraint` on 11 December, not read off a migration. Only `category`,
  `method` and `dated_from` are constrained. The vocabulary was ten entries,
  nine of them in use across 1,120 live notes, and the two new ones are the
  eleventh and twelfth.

  **Both of the triggers that could have refused these notes are already
  tolerant**, so the two types alone needed no migration at all:
  `notes_need_a_category` derives the category from the client's stage when
  none is sent, and `notes_say_how` lets through any type `note_is_contact`
  does not name.

  **Six readers, not five**, and three of them are vocabularies derived from
  the first, each needing its own answer: the three screens that offer the
  list, the template validator, `CONTACT_NOTE_TYPES` (which types must say how
  it happened), and the classifier's `CLIENT_`/`COUNSELOR_NOTE_TYPES`. Adding a
  type is four answers, not one, and `check-note-types` now asks for all four
  of every type — which the ten existing ones already had.

  **The ratings had nowhere to live.** `notes` is nineteen scalar columns with
  no jsonb and no structured field, so the owner chose a child table over a
  `data jsonb`: a rating is a number from 1 to 10 and a constraint can say so.
  `worksite_observations` is keyed by the note and carries **no `client_id` and
  no observation date**, because the note already says whose visit it was and
  when, and two copies of either are two things that can disagree.

  **One visit is one observation, not two.** `WORKSITE_ROWS` is six rows and
  USOR 93 prints two observations of them (`o1_*`, `o2_*`), which is where
  ruling 4's six and step 1's twelve both come from. That list already served
  USOR 93 twice and the WSA form's `w_*`, so it is now exported and read in
  four places rather than copied; `check-worksite-visits` holds the table's
  columns, the screen's rows and the form's fields to it, because a seventh row
  added to the form would otherwise be asked of a coach, typed in, and dropped
  on the way to a table with no column for it, with nothing looking broken.

  **A worksite visit is not a contact** (owner, 11 December). Making it one
  would have meant a second migration to `note_is_contact` and would have
  changed the threads board and the client's monthly contact count, which
  nobody asked for. A visit is service delivery that happens to be in person.

  **A barrier reaches a counselor because somebody put it there** (owner, 11
  December), which is the half this step said was worth arguing about. So
  `NEEDS_READING_NOTE_TYPE` became `NEEDS_READING_NOTE_TYPES`, a list, rather
  than letting the classifier's unknown-type fallback give the right answer by
  accident: both new types would have behaved correctly while nothing said they
  should, and the first person to move one into `COUNSELOR_NOTE_TYPES` thinking
  it had been forgotten would have started a month's barriers rendering
  themselves. A worksite visit is on the same list for a plainer reason — its
  body is six ratings of somebody's attendance and grooming, which is exactly
  what §2 keeps out of anything rendered automatically. USOR 93 reads the
  numbers, which is a different path and a form a person signs.

  **One correction to this step as written.** It said there is "no backlog to
  classify and nothing to re-read". Asked of the live notes: **87 mention a
  worksite, 42 of those filed as Coaching sessions, and 64 mention a barrier,
  11 of them since 1 November.** The types are new; the work they describe is
  not, and whether any of it is reclassified is a one-time script and the
  owner's call, not part of this push.

  **Two faults the checks found in the hour's own work.** The action wrote to
  `worksite_observations` directly, which `check-worksite-visits` refused — the
  write belongs beside the read, so the table is named in one file. And the
  ratings box was marked `data-layout="why"` on its card rather than on the
  table, which `check-copy` refused: six rows of one question each is not a
  list of records, and it has to say so where the rule can read it.

  **A records request discloses the ratings with the note.** `notes=notes` is
  already in the bundle, so six numbers about a client's attendance and
  grooming that a request could not see would have been a hole this step dug.
  `records_request_bundle_before_billing` was dumped live and edited rather
  than retyped, `to_jsonb(n)` kept so a new note column still flows through,
  and an unrated note reads exactly as it did before.

  **The note's id is settled in the action rather than read back.**
  `notes_read` asks that the reader's own role be in `visible_roles`, so a
  coach filing a note for Admin alone can write it and cannot read it back — a
  `RETURNING` would have failed for exactly the notes most worth writing.

  `verify_a_worksite_visit` passes thirteen assertions, among them that the
  read rule goes through the note rather than restating `visible_roles`, that
  the two write rules test the same things as each other, that 0 and 11 are
  refused at both ends, that one note takes one observation, and that the
  ratings go when the note goes. `verify_records_request`, `verify_mail`,
  `verify_portal_rls` and `verify_client_deletion` were run before the push
  because a new table and a replaced bundle function are what disturbs them;
  all four pass.

## What this phase does not do

**It does not capture a worksite visit yet.** Twenty — twelve, counted —
of USOR 93's fields are ratings taken standing in a workplace, and inventing
a screen for them inside a phase about reports would be the third thing this
brief is trying to be. Step 1 says plainly how much of 93 is left unfilled,
and ruling 4 made that the shape of step 6 rather than a gap to paper over:
a note type, and the form reading it. Step 6 is briefed after step 3.

**It does not retire the form feature.** Ruled on 9 December: the forms stay.
That question is settled and this phase does not reopen it.

**It does not decide the deadline behaviour on its own.** Something should
say a month owes a form, and the view that was meant to is missing from the
database. Whether that becomes a scheduled job, a tile, or a line on the
month screen is step 1's to recommend and the owner's to pick.

## Two things that bound the testing

**The first real week is 15 December 2026** (ruling 1): weeks are confirmed
on the Monday by whoever did the work, from their own board, and the 155 old
drafts are superseded. A month is built from confirmed weeks alone, so the
first monthly report with anything in it is December's, and until then every
step here is proved on fixtures and on read-only dry runs rather than on a
month with content in it. That is not a reason to wait: a form filled from an
empty month is exactly the case that must not produce a form that looks
filled.

**A step is a push, and a push waits for its window.** The hours are
`PUSH_DAY` for a push with no migration and `PRACTICE_DAY` for one that
carries a migration, and step 3 is the one most likely to carry a migration.
One push at a time, each verdict read, and the verify suite after the
evening's last push.
