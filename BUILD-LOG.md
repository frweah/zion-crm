# Build log

What each block of work shipped, what was left out and why, and anything that
needs the owner. Newest at the bottom, so the file reads in the order the work
happened.

Written as each block deploys, so that picking the work up later means reading
the last entry rather than reconstructing it.

---

## Design language, step 1 — the bell, the person, Home as tiles

Deployed `e4603ec`, 5 Oct 2026.

**Shipped**

- A notifications bell in the header on every screen: unread texts, website
  chats, staff chat, mail, tasks due today or overdue, and alerts raised for
  the person's role — four tables in one list, in time order. Fetched when it
  is opened rather than polled.
- The two actions it offers are the two the dashboard already had: mark a
  conversation read, put an alert aside until tomorrow.
- An avatar menu top right: initials, name, role, their paperwork, their
  hours, sign out. These were at the foot of the sidebar among the screens.
- Home opens as tiles — work session, waiting for a reply, tasks due, today's
  appointments, caseload, alerts — one number each and a tap to the thing.
  Two columns on a phone.

**Chosen against**

- No new read-state table for the bell. It reads what the practice already
  keeps, so the bell and the screens cannot drift apart.
- Mail is wrapped so a stale Outlook token cannot empty the bell.

**Needs the owner** — nothing.

---

## Design language, step 2 — hubs, hub pages, the phone bar

Deployed `4cdf2ff`, 5 Oct 2026.

**Shipped**

- Six sidebar entries: **Home · Work · Communication · Billing · HR · Admin**.
  Work holds clients, their tasks, the jobs and the counselors;
  Communication holds mail, texts, chat, the website chat and the calendar.
- Each hub opens on a page of feature cards (`/work`, `/communication`,
  `/hr`) built from the hub's own navigation entries, so a screen added to a
  hub appears on its card page without anybody remembering to add it.
- A bottom bar on a phone — Home · Work · Communication · HR · More — with
  the unread badge on Communication. Hidden above 760px, where the sidebar
  does the job.
- `/hr` was a redirect to `/hours`; it is a hub page now. `/my-work` points at
  the hub. Every other old path still redirects.
- `check-nav` asserts the new six, that each hub's page exists, and where each
  screen lives; `check-screens` now accepts a page whose header comes from a
  shared body one directory up.

**Chosen against**

- Time clock, Updates, Directory and the knowledge base are named in the
  brief's hub lists but are steps 3, 4 and 6. Adding navigation entries for
  screens that do not exist would fail `check-nav` and the deploy check, so
  each joins its hub as it is built.

**Needs the owner** — nothing.

---

## Design language, step 3 — the time clock and My day

Deployed `8e3dd0c`, 5 Oct 2026.

**Shipped**

- **Time clock** (`/time-clock`, HR hub): clocked-in-since, today's total and
  this period's total as three tiles, with the clock in / clock out control
  under them. What is asked at clock-out is unchanged — the hours from the
  clock, the category, what the time was spent on — because it was already
  right; the categories offered are the person's role's (0134).
- **My day** (`/my-day`, Home): today in one column. Appointments at their
  time; tasks due and clients with something due under them, because a task
  due today does not happen at nine o'clock and pretending it does invents a
  schedule nobody agreed to.
- Every hub card now carries one line saying what the screen is for.

**Chosen against**

- The time clock does not repeat the session list or the statements; those are
  on Hours, one click away, and a screen that shows everything is a screen
  nobody reads.

**Needs the owner** — nothing.

---

## Design language, step 4 — Updates, Directory, and the two-pane Inbox

Deployed `8e07116`, 5 Oct 2026.

**Shipped**

- **Updates** (`/updates`): Admin posts a heading, what it says, an optional
  link, and who it is for — a role or everybody. A post can require
  acknowledgement and stay pinned until the person reads it. Reading is a
  button, not a scroll position. Admin sees how many have read each post and
  **who has not**, by name, which is the reason the feature exists.
- **Directory** (`/directory`): colleagues and counselors, with initials, role
  or office, and one tap to message, call or email.
- **The Inbox opens two panes** on a desk: the thread, and the client's card
  beside it — stage, who works them, who bills them, their counselor, their
  number, and what is next. Where there is no client, the same space offers
  the three things to do with an unknown number. One column on a phone,
  thread first.
- `verify_updates.sql`: only an Admin posts; a role's update is invisible to
  another role; a person records their own reading and nobody else's; Admin
  sees who has read and a colleague sees only themselves.

**Chosen against**

- No photographs in the directory. The practice holds none, and a page of
  grey circles says less than initials do — the same initials the avatar menu
  draws, so a person looks the same wherever they appear.
- No reactions on updates yet (the brief marks them optional). Read or not
  read is the question being asked; a thumbs-up would blur it.
- Attachments on an update have their columns but no upload yet: the
  `_Bills`-style folder work in E3 brings the same file plumbing, and doing it
  once is better than twice.

**Found while building** — the mail privacy check refuses any column that
could hold a message body, and read `updates.body` as one. It is an
announcement written in the CRM rather than a copy of anybody's message, but
the column was renamed to `text` (what `notifications` already uses) rather
than given an exception: a privacy rule with a list of exceptions is one
somebody will add to without thinking.

**Needs the owner** — nothing.

---

## Design language, step 5 — tasks as checklists

Deployed `42af989`, 5 Oct 2026.

**Shipped**

- **Steps.** A task can have steps, and a step is a task: same rules, same
  inline editing, same history. The database refuses a step of a step and
  refuses to let a step repeat — the task it belongs to does that.
- **Notes.** A word about why something slipped or what to try next, which
  was going in the title. A note cannot be edited afterwards: one somebody can
  rewrite is not a record of what was said.
- **Repeating.** Week, month, quarter, 90 days, year. Finishing one opens the
  next, **dated from the one just finished**, so a report sent a fortnight
  late does not push every future month a fortnight late — and the new one
  carries the steps, unfinished.
- The list is a checklist: a finished row strikes, goes grey and drops to the
  bottom; steps sit under their task rather than loose among the others.
- `verify_task_checklists.sql` covers all of it, including that a one-off
  opens nothing and a repeat stops when told to.

**Chosen against**

- Repeating is a database trigger rather than a nightly job, because a task is
  finished from four different screens and all four should behave the same.
- Attachments on a task are not built. The file plumbing arrives with E3's
  `_Bills` folder, and doing it once is better than twice.

**Needs the owner** — nothing.

---

## The timing check, corrected

Deployed `b4da89b`, 5 Oct 2026.

Step 5's deploy failed the timing check and the screens were fine — the smoke
check passed and production stayed up, which is why the timing check runs as
a job of its own. What it caught was Communication taking over eight seconds
to go quiet on the **first** click after a deploy; measured again warm, same
walk, same place: 548 ms.

The first request to a screen after a deploy wakes a serverless function.
That is Vercel's cold start, nobody can act on it, and a check that fails on a
slow morning is one somebody turns off. Each screen is now clicked once to
warm it and timed on the second visit. Ceiling stays at 8 s, target at 2 s.

---

## Design language, step 6 — the knowledge base, and the practice's own forms

Deployed `ffb5a24`, 5 Oct 2026.

**Shipped**

- **Knowledge base** (the old SOPs screen): articles as cards on shelves, with
  a search that reads the articles and not only their titles. "Where do I…?"
  is the first shelf, because it is the question people arrive with — they
  want a screen, not a procedure.
- **Forms and checklists** (`/forms-and-checklists`, HR hub): the practice's
  own three — a client visit, a worksite check, an incident — filled in on a
  phone and saved against the client. One field per line, real keyboards for
  numbers and dates, the camera for a photograph, and the photograph shrunk in
  the browser by the same helper the paperwork uploads use.
- A filled form is append-only, like a note. `verify_practice_forms.sql`
  proves it cannot be rewritten, cannot be filed as somebody else, is offered
  by role, and that a used template cannot be deleted out from under its
  entries.
- A client's filled forms join their records-request bundle (0140), which the
  bundle check demanded the first time it ran.

**Chosen against**

- USOR's forms are untouched. They are somebody else's document with somebody
  else's rules, they live on Billing, and they work.
- The signature field records that the filer signed rather than drawing a
  second signature pad: the practice already holds each person's signature
  from Paperwork, and two places to keep one is one too many.

**Needs the owner** — nothing.

---

## Design language, step 7 — settings, one feature at a time

Deployed `f7f62fa`, 5 Oct 2026.

**Shipped**

- **Settings** (`/admin/settings-hub`, Admin hub): a card per feature — the
  practice, website chat, work and hours, note headings, shared mailboxes,
  tax years — each on its own page.
- **System** keeps what it is actually for: the access log, and the records
  the system keeps about itself. It points at Settings for the rest.
- The work-and-hours page shows the categories with the roles each is offered
  to, which was invisible until now.

**Chosen against**

- Nothing about billing moved. The brief leaves billing, authorizations,
  forms and warrants alone, and so does this.
- Categories are shown rather than edited on the settings page. They are rows
  (0134), the practice has changed them twice in a year, and a form for
  something changed twice a year is one nobody remembers how to use.

**Needs the owner** — nothing.

---

## Design language, step 8 — label, number, button

Deployed `531ace3`, 6 Oct 2026.

**Shipped**

- `scripts/check-words.mjs`, in `prebuild`: an empty state is one sentence,
  and no working screen carries more than 200 characters of explanation. The
  rule was already agreed and already being lost, so it is checked rather
  than remembered.
- Fifteen screens rewritten to meet it. Empty states became one sentence by
  joining the second clause on rather than deleting it — "Nothing yet — add
  the first job this client has applied for" says what the two sentences
  said. Four paragraphs of explanation on working screens were cut to the
  one fact somebody acts on: the staff-invite screen now says people are
  emailed an invitation and the CRM opens when they finish, instead of
  listing the seven onboarding steps they are about to be walked through.
- The timing check now reports what it found as a commit annotation, not only
  in its log.

**Chosen against**

- Billing, authorizations, forms and warrants are exempt from the check, as
  the brief exempts them (§4). Judging screens by a rule the brief tells us
  to leave alone would be rewriting what was asked to stay put.
- The hint bar, the knowledge base, onboarding and the policy screens are
  exempt too: they exist to explain things, and a word limit on them is a
  limit on the place the explanations were moved to.
- The check reads only static prose. Anything assembled from an expression at
  runtime is skipped, because what a text extractor pulls out of one is a
  fragment of code, not a sentence worth judging.

**Needs the owner** — nothing.

---

## The timing check, read without a token

Deployed with step 8.

Step 7 went live and its timing job failed, and the finding was in a GitHub
job log, which needs a token to read: the check knew which screen was stuck
and nobody else could. Three changes, so the next failure says what it is
where the failure is seen:

- Every finding — a slow screen, a sign-in that did not work, a sidebar with
  no links, an error the walk did not expect — is now emitted as an `::error`
  annotation, which shows on the commit and in the Checks list.
- An unexpected error is collected as a finding instead of ending the run as
  a stack trace.
- A click waits the ceiling (8 s), not Playwright's default half-minute, and
  names the link it was waiting on.

It said it on the first try. Step 8's run reported `the walk stopped:
page.goto: Timeout 30000ms exceeded` — the fault was the check's own: the
warm pass returned to the dashboard between every link, which is 24 loads of
the heaviest screen in the app, and one of them took longer than half a
minute. The walk is now two laps of the sidebar, clicking on from wherever
the last link left it, which is both how a person moves and one load per
screen instead of four.

**Needs the owner** — nothing. Step 7's own finding is not recoverable; its
screens are re-timed on every deploy from here.

---

## ERP E1 — the ledger and the books

Deployed `922c645`, 6 Oct 2026, live with `70d70c8` (below).

Migrations 0141-0145, two verification scripts, nine screens. The books open
on **1 January 2027** and every posting below is live from this deploy and
does nothing at all until then, which is what lets the whole module be built
and verified in October without touching the operational year still running.

**Shipped**

- **Chart of accounts** (0141), seeded from the brief: bank, undeposited
  funds, receivables, payables, contractor payables, equity, one revenue
  account per service the practice actually bills, and the cost lines. Rows,
  not code - the practice and its CPA change these without a deploy. An
  account that holds postings is retired, never deleted. What the CRM posts
  to automatically is a *role* on the account rather than a name, so renaming
  "Accounts receivable (USOR)" cannot quietly break a posting.
- **Double-entry journals** with three rules the database keeps rather than
  trusts: debits equal credits (a deferred constraint, so no route commits an
  unbalanced entry), the ledger is append-only (a mistake is reversed with a
  reason, never edited), and a closed month refuses postings.
- **Postings made automatically** from what the practice already records: an
  item submitted is receivable against its service's revenue; an item paid is
  cash in hand; a statement approved is contractor cost owed; each claim on
  it is its own expense, mileage at the rate on the day driven; a payout
  clears what was owed and leaves the bank. Each carries a link to the event
  that caused it, and source-plus-event is unique, so "every source event
  posts exactly once" is a rule and not a hope.
- **Manual journals** (Admin, with a reason, optionally an attachment) and
  **opening balances**, entered once and dated the day the books open. The
  owner's answer is that they are zero, which makes this a mechanism used
  once that has to be right anyway.
- **Bank statements** (0143): CSV or OFX, parsed by name rather than by
  column position; importing the same file twice adds nothing; each line is
  matched to a posting, posted as one, or set aside with a reason; and a
  statement **cannot be marked reconciled while a difference remains** -
  refused, not warned about.
- **Eleven reports** (0144) on one screen with one period picker: Profit &
  Loss on either basis, balance sheet, cash flow, trial balance, payables
  aging, revenue by service, office and counselor, contractor cost, the
  general ledger, and the 1099 tie-out. Every figure is a sum of postings,
  asked for when the screen opens: nothing stored, so no report can drift
  from the ledger and there is no totals table to rebuild.
- **Period close**, Admin only, with reopening written into the access log,
  and a **year-end package**: every report for the year as a CSV plus a
  covering note, in one zip for the CPA.
- `verify_ledger.sql` (19 assertions) and `verify_bank_import.sql` (10). The
  suite is 78 scripts, 0 failed.

**Chosen against**

- **A warrant is paid into Undeposited funds, not straight into Bank.** A
  warrant is a cheque: it exists before it is at the bank, and the deposit is
  a separate event the statement will show. Posting it straight to Bank would
  make the ledger disagree with the statement by however many days the cheque
  sat in a drawer, and bank reconciliation is the one report that cannot be
  allowed to be approximately right.
- **Cash comes from the billing item, not from `payments`.** `payments` is
  what the warrant-stub reader writes when a warrant PDF is uploaded -
  useful, optional, not always there. The billing item is what Margaret
  always touches. Posting from both would count the same money twice.
- **Cash basis is carried on the posting, not inferred.** A payment credits
  receivables, not revenue, so a cash-basis Profit & Loss cannot be read off
  the accounts. Each cash posting names the revenue or expense account it
  belongs to, and both bases then come from one ledger rather than two.
- **An automatic posting into a closed month moves to the next open month and
  says on its face what day it happened.** A warrant that arrives after the
  month was closed is still money that arrived; breaking the billing action
  that caused it would be worse, and losing it worse still. A journal
  somebody writes by hand into a closed month is refused outright.
- **Eleven reports on one screen, not eleven screens.** A report is chosen
  and a period is chosen, the same two controls every time; eleven pages
  would be eleven places to fix the date picker.
- **`/books`, not `/insights/books`.** check-nav holds Insights to Admin
  alone (owner, 14 Sept 2026) and the people who read the books are the two
  already in the Billing group all day. The sidebar entry is Billing's, with
  posting and closing still Admin's wherever somebody arrives from.
- **A sixty-line zip writer instead of a dependency.** The year-end package
  is the only thing the app will ever zip. Stored entries only; a CPA's
  unzipper does not care that CSVs were not deflated.
- **The entity dimension is here from the start**, defaulting to Zion Voc
  Rehab, though consolidated reporting is E5's. Retro-fitting a dimension
  onto a year of postings is exactly the rebuild the brief says to avoid.
- **PDF is the browser's print**, not a generated document. Every report
  screen is already laid out for printing, and a second rendering path for
  the same table is a second thing to keep in step.
- **The two-person rule is not built.** The brief makes it optional - Admin
  posts, Billing drafts - and until somebody asks for it a draft is simply a
  journal Admin has not posted yet. Building a draft state nobody uses would
  mean a second shape for every entry screen to handle, for a control the
  practice has not asked for. It is a setting to add, not a rewrite.

**Two things the verification suite caught that would have shipped**

- `journal_lines` carries a client_id, so `verify_records_request` refused the
  ledger the moment it existed. The answer was to include it (0145) rather
  than to add a reason to a skipped list - the same argument that settled
  `updates.text`: a privacy rule with a list of exceptions is one somebody
  will add to without thinking. A records request now returns the postings
  that name the person, in words rather than in debits and credits.
- The eleven new tables did not refuse writes from the automated accounts.
  `verify_system_account` named all eleven; 0143 now sweeps them.

**Needs the owner**

- **The CPA confirms the chart and the basis before 1 January 2027.** Cash is
  the default, as agreed, and the toggle is on the report. Nothing here needs
  a deploy to change.
- **The bank account.** One ledger account is seeded as "Operating account";
  add the real ones and their last four digits on Books, Bank statements.
- Opening balances are zero, as agreed. If that changes, they are entered
  once, on the day the books open.

---

## ERP E2 — budget and forecast

Deployed `dfcd915`, 6 Oct 2026, live with `70d70c8` (below).

Migrations 0146-0147, one verification script, two screens.

**Shipped**

- **A budget by account and month** (0146), typed by a person, against
  actuals that come from the ledger. The variance is signed so positive is
  good either way: revenue above budget and cost below it both read as a
  gain. A column that means "more", leaving the reader to work out whether
  more is good, is a column misread every month by everybody.
- **A forecast in three bands, never summed into one number by the
  database.** Committed work (an item in the pipeline, placed in the month
  its service bills), authorized and not yet earned (spread to the
  authorization's end date), and an estimate from the referral trend. Those
  are three different degrees of certainty, and the month a forecast matters
  is the month somebody needs to know which part was which.
- **A cost forecast** of what is already owed, which is a fact, kept separate
  from the average of the last three finished months, which is a guess.
- **Ninety days of cash by week**, carrying the balance forward, using the
  lag the practice actually experiences - the median days from submitting an
  item to being paid for it, measured from its own history rather than
  assumed. Thirty days until there is history.
- **Two nightly alerts**: an account past its budget by more than a
  tolerance the owner sets, and the cash forecast dropping below a floor the
  owner sets. Both are off until somebody sets a number.
- `verify_budget_forecast.sql`, 13 assertions. The suite is 79 scripts, 0
  failed, and `verify_notifications.sql` still trips all eleven older rules.

**Chosen against**

- **An account nobody budgeted is never over budget.** A zero somebody never
  typed is not a promise, and treating it as one would fill the alert list
  with accounts that are "over" by whatever they happen to cost.
- **A tolerance, not a threshold in dollars.** An account a few dollars over
  on the second of the month is noise, and an alert that is noise is one
  people learn to click past - which costs exactly the alert that mattered.
- **One cash alert naming the first week it happens**, not one per week.
  Thirteen alerts saying the same thing is the same thing said thirteen
  times.
- **Nothing about the forecast is stored.** Every figure is recomputed when
  the screen opens, so a forecast cannot go stale in a table somebody forgot
  to refresh. A budget is stored, because somebody typed it.
- **The budget form is one account and its twelve months**, with a "the same
  every month" box, rather than a thirty-by-twelve grid of six hundred
  fields with one save button and no way to tell what changed.
- **The whole notification generator was recreated to add two rules**, as
  0121 did, because a function body cannot be amended in place. That is only
  safe because `verify_notifications.sql` builds a situation that trips every
  rule and asserts each kind by name: a rule lost in the copy fails a script
  rather than going quietly missing from somebody's evening. The eleven
  existing rules were read out of the live database rather than retyped.

**Needs the owner**

- **The cash floor**, on Books, Forecast. Empty means no warning.
- **The budget itself**, when the CPA has confirmed the chart. Nothing here
  needs the budget to exist: the variance report simply shows actuals with no
  budget beside them.

---

## ERP E3 — vendors, bills and purchasing

Deployed `70d70c8`, 6 Oct 2026.

Vercel's build failed on E1 and again on E2, and succeeded on this one with
no change to the cause. Both commits build clean from a fresh clone with
`npm ci`, which was checked rather than assumed, so the fault was not in the
code; the most likely explanation is Vercel's build cache. Worth knowing the
shape of it: production sat two commits behind for half an hour and the only
sign was the deployment status, because a failed build never reaches the
smoke test at all.

Migrations 0148-0149, one verification script, three screens and two tiles on
the owner's Home.

**Shipped**

- **Vendors** (`/books/vendors`): who the practice pays, their terms, the
  account their bills usually land in, and whether they get a 1099.
- **Bills with a life** (`/books/bills`): entered, approved, scheduled, paid.
  Each step posts on its own - approved is money owed, paid has left the bank
  - so what the books say the practice owes is what the bills say, always,
  without anybody reconciling the two. Voiding reverses what was posted.
- **Approval is a threshold, not a role.** Under the number the owner sets,
  whoever does the billing approves a bill; over it, only an Admin. The
  database decides it, not the screen.
- **Recurring bills**: rent, software, insurance. The nightly job writes the
  ones that fall due, awaiting approval like any other.
- **Payables age by vendor** as well as by person, oldest cleared first, and
  the owner's Home gained two tiles: bills due this week, with how many are
  late, and the total owed to contractors and vendors.
- **Purchase requests** (`/requests`): somebody asks, an Admin decides.
  Everybody can reach it, unlike the rest of the books.
- **Vendor 1099s join the existing run.** A recipient is a contractor or a
  vendor, exactly one of the two; one run, one threshold, one list of what is
  not ready, one tie-out.
- `verify_vendors.sql`, 17 assertions. The suite is 80 scripts, 0 failed.

**Chosen against**

- **No vendor tax number is kept.** A 1099-able vendor has a W-9, the W-9 is
  a document, and what the CRM stores is that it is on file and the last four
  digits - which is exactly what a 1099 snapshot records anyway. A second
  place to hold tax numbers is a second thing to protect, for no gain.
- **A recurring bill is created, not posted.** The month the rent changes is
  the month an automatic posting would be wrong and nobody would notice.
- **A second 1099 pipeline for vendors.** Two pipelines would mean two places
  to discover in February that a W-9 was missing.
- **Purchase requests are not inside Books.** Books is for the two people who
  keep them; asking to buy a laptop is everybody's, and a screen only Billing
  can open is one the person who needs it cannot reach. Off until the owner
  sets an amount, and the screen says so in a sentence.
- **The document agent filing bills from a `_Bills` folder** is not in this
  block. The bill table carries the document path it will need, and the
  agent's folder rules are their own piece of work; a half-wired agent that
  files some bills and not others would be worse than entering them by hand
  for now.

**One thing found on the way, and the owner should know**

The migration history's copy of `generate_1099_run` named a column the
database no longer has - `contractor_profiles.e_delivery_consent`, renamed to
`e_delivery_consent_on`. The live function worked, so it had been changed in
the database at some point without a migration, and the history alone could
not have rebuilt it. The function is reconstructed and held to
`verify_1099.sql`, which pins the threshold rules, the not-ready list, the
freezing and the foreign-person rule, and all of them pass. It is worth
knowing that this can happen: a change made in the Supabase SQL editor is
invisible to the history until something like this trips over it.

**Needs the owner**

- **The bill approval limit** and **the amount people ask above**, both on
  `/requests`. Empty means Admin approves everything and nobody has to ask.
- The vendors themselves: the landlord, the software, the insurance, the
  accountant, with the W-9 status for any that get a 1099.

---

## ERP E4 — the asset register

Deployed `1c5a397`, 6 Oct 2026.

Migrations 0150-0151, one verification script, one screen, one column on the
offboarding checklist.

**Shipped**

- **The register** (`/books/assets`): tag, what it is, serial, cost, when it
  was bought, warranty end, who has it, and what it is worth now. The book
  value is not stored - it is the cost less what has been depreciated, and
  the depreciation is postings, so this screen and the balance sheet cannot
  disagree.
- **Assignment history.** Handing a laptop from one person to another is a
  return and an assignment in one act, because a screen that did them
  separately would eventually do only one. One person holds a thing at a
  time, and who had it before stays written down.
- **The offboarding checklist reads the register.** "Equipment to hand back"
  is a count of real things with real tags, on the same view that already
  answers what else is still attached to somebody.
- **Straight-line depreciation**, posted by the nightly job for each of the
  last three finished months, every night. Posting is idempotent - a row per
  asset per month is what stops a second one - so a night that does nothing
  costs three queries, and a night the job did not run is caught by the next
  one. Gating it on the first of the month would have meant one missed night
  losing a month of depreciation with nothing to say so. The lives are the CPA's to
  set. The last month takes the rounding, so nothing is left on the books
  forever; a month already posted is never rewritten.
- **Disposal**: the cost and the depreciation come off together, what was got
  for it goes in, and what is left is a gain or a loss. One function, because
  a disposal recorded on a screen and posted later is a disposal posted
  wrongly.
- `verify_assets.sql`, 15 assertions.

**Chosen against**

- **Depreciation calculated on the fly.** It is a real monthly expense, and a
  report that worked it out each time would stop agreeing with the trial
  balance the moment a life changed.
- **A month that has not finished.** Refused outright, rather than
  pro-rated: a part-month posting that gets topped up later is two entries
  for one month and a reconciliation nobody can follow.
- **Automatic capitalisation.** A bill posts to whichever account the person
  choosing it picks; the register records what the practice owns. Wiring the
  two together would mean the CRM deciding what is an asset, and the
  threshold for that is the CPA's judgement, not a rule in code.

**Needs the owner** — the lives, with the CPA, on Books, Equipment. The
seeded ones are the usual 36, 24, 84, 60 and 36 months; they post nothing
until the books open.

---

## ERP E5 — more than one set of books

Deployed `1c5a397`, 6 Oct 2026.

Migration 0152, one verification script. **Nothing here changes a single
figure while there is one entity.** That is the point: it is the groundwork,
verified now, so that adding the PCA is an afternoon rather than a quarter.

**Shipped**

- **Every report takes an entity**, or none, which means every set of books
  the reader may see. Today that is one and every answer is identical. The
  same account code in two charts consolidates to one line, which is what
  "sum the entities" means to somebody reading a report.
- **A second set of books with the first one's chart**: `create_entity` copies
  the accounts, the roles and the settings, so the two can be read side by
  side without mapping one onto the other.
- **Transfers between entities post both sides in one transaction**, through
  a "Due from related entity" account that nets to nothing when the two are
  consolidated. A transfer from a set of books to itself is refused.
- **A posting cannot mix entities.** A deferred constraint refuses an entry
  whose lines reach into another entity's chart - the mistake that leaves
  consolidated figures right and each entity's own figures wrong, and is
  invisible until somebody files.
- **Access is per entity.** An Admin sees all of them; everybody else sees
  the entities named for them, and with none named, the default one - which
  is what they saw before the table existed, so nobody is locked out by its
  arrival. A CPA brought in for one entity is given one row.
- `verify_entities.sql`, 14 assertions, including that one entity's report
  shows one entity's money and a consolidated one sums both.

**Chosen against**

- **An Admin scoped to entities.** The brief says access is per entity, and
  it is - but an Admin who adds the PCA's books and then cannot open them
  until somebody grants access is a trap, and the person who would fall into
  it is the owner.
- **An entity picker on every screen.** It appears only when there is more
  than one set of books. A choice with one option is a control that teaches
  people to ignore controls.
- **Consolidating by mapping charts.** The second chart is a copy of the
  first, so consolidation is a sum rather than a translation table somebody
  has to maintain.

**What still has no entity, and why that is right for now**

A billing item, a contractor statement and an expense claim have no entity
of their own, so everything they post goes to the default set of books. That
is correct today: Zion does the work and Zion bills it. When the PCA starts
billing, those three tables gain an entity column and the posting functions
read it - which is a column and a default, not a rebuild, because the ledger
underneath already carries the dimension. Saying so here is cheaper than
rediscovering it.

**Needs the owner** — nothing until the PCA exists. When it does: Books,
add the entity, and the chart comes with it.

---

## The deploy watcher, and a token

Deployed with the smoke change above.

Three times today this session read "checks not started" for a deploy whose
checks had passed. The cause was its own: unauthenticated, GitHub allows
sixty API requests an hour for the whole machine, and the watcher asked
every twenty seconds - sixty requests per watch, the entire budget.

- The site's own `/api/version` is asked every twenty seconds, because it
  costs nothing; GitHub is asked every two minutes, and only once the commit
  is actually live, since there is nothing for the checks to say before then.
- A rate limit now reports itself as not knowing, which exits 3, rather than
  as a failure. "I could not find out" and "it failed" are different answers
  and were being given the same way.
- One line per change instead of one line every twenty seconds.
- `GITHUB_TOKEN` or `GH_TOKEN` is used when either is set.

**Needs the owner** — a read-only GitHub token in `.env.local`, as
`GITHUB_TOKEN`. A fine-grained token with read access to this repository's
Actions and Deployments is enough; it raises the limit from sixty requests
an hour to five thousand, and the watcher stops guessing. Nothing breaks
without it.

---

## The cash forecast waits for the books

Deployed `<pending>`, 6 Oct 2026.

Found while reading the Books screens back in the state they will actually be
in for the next three months: before the books open there are no postings at
all, and the cash forecast read that as no money. It would have shown the
practice running to nothing all through the autumn - and worse, if the owner
set a cash floor now, the nightly alert would have fired in red every night
about a balance nobody is keeping yet. An alert that is wrong for three
months running is an alert nobody reads on the day it is right.

- The cash forecast returns nothing until the books open, and the screen says
  so in a sentence.
- The revenue and cost forecasts are deliberately left alone: they are built
  from billing items and authorizations, which are real today, so they are
  worth reading before the ledger exists. Only the cash side needs a starting
  balance, and only the cash side waits.
- `verify_budget_forecast.sql` gained the assertion, and is now 14.

**Needs the owner** — nothing.

---

## What the ERP brief asked to be verified, and where it is

The brief lists six things the books must be held to. Each one is a script
that builds the situation and tries to break it, and the whole suite is 82
scripts with nothing failing. Written out here so somebody - the owner, the
CPA, whoever is reading this in a year - can check the list rather than take
it on trust.

| What the brief asks | Where it is held to it |
| --- | --- |
| Debits equal credits on every posting | `verify_ledger.sql` — a one-sided entry and an unbalanced one, both refused at commit, through the deferred constraint rather than through code |
| The trial balance balances | `verify_ledger.sql` — after a month of items, statements, claims and payouts |
| Every source event posts exactly once | `verify_ledger.sql` — an item submitted, touched again, and submitted again |
| Bank reconciliation cannot close with a difference | `verify_bank_import.sql` — an unsettled line, a statement that does not add up, and a ledger that disagrees: three refusals |
| The 1099 tie-out equals payables | `verify_vendors.sql` — money recorded paid and never posted shows as a difference; a bill paid the proper way round ties out exactly |
| Closed periods refuse writes | `verify_ledger.sql` — a journal by hand refused, and one the CRM makes for itself moved to the next open month, saying what day it happened |

And the things the brief did not think to ask for, which the suite found
anyway: `journal_lines` carries a client_id and so belongs in a records
request; eleven new tables did not refuse writes from the automated
accounts; and the migration history's copy of `generate_1099_run` named a
column the database no longer has.

---

## Who opens the books, settled

Deployed `5c84d7d`, 6 Oct 2026.

I had this the wrong way round for an hour and the correction is the useful
part, so it stays written down.

The deploy check signs in as the automated-check account, which is Job
Search, and the books are Billing's - so I concluded that none of the
fourteen new screens had been opened by anything, and said so here in those
words. It was a reasonable inference and it was wrong: the second account's
secrets **are** set, the Billing pass does run, and the books were opened on
this deploy like every other screen.

What settled it was the annotation that went in with this change. It fires
only when `SMOKE_BILLING_EMAIL` is missing, and on `a3029b3` it did not
fire, while the run's other annotations came back normally - so the branch
that reports the gap never ran. Writing the check to say something out loud
is what made its own silence informative.

**What this change is worth keeping for**

- The deploy check follows each hub's own cards. The navigation lists hubs,
  not the screens inside them, so without this the eleven screens under
  Books would have been reachable only through a list somebody maintained by
  hand - which is the fault this check exists for, from the day Clients to
  Jobs crashed on production after a route moved.
- It opens a bank statement's own screen the way it already opens a client
  and a billing item, so the moment a statement is imported that screen is
  covered too.
- If those secrets are ever removed, the gap is now a warning annotation on
  the commit naming every screen nobody opened, counting the ones inside a
  hub rather than naming the hub and meaning eleven things.

**And the timings.** Design language step 8 asked for the clicks to be
re-measured. On `a3029b3` the idle check raised no slow-screen warning at
all, which means every screen went quiet inside the two-second target rather
than merely inside the eight-second ceiling it fails on.

**Needs the owner** — nothing.

---

## Closing a paid item is not undoing it

Deployed `<pending>`, 6 Oct 2026.

Found by reading the posting trigger back against Margaret's statuses rather
than against the test that passes. It reversed the cash whenever an item left
Paid for anything else, which is right for every status but one: **Closed**
is an ending, not a correction. An item that was paid and is then closed off
has still been paid, and the money is still in the practice's hands.

Left alone, closing a paid item would have taken a real receipt off the
books, with a reversal nobody would read until a month would not reconcile -
and the month it first mattered would be a month somebody had already
reported on.

The reversal now happens only for the statuses that mean the payment came
undone: back to Submitted, Pending, Correction needed, Billing review or
Ready for billing. **Submitted** is deliberately unchanged - an item
submitted and then closed has been refused or abandoned, and what was owed
should come off.

`verify_ledger.sql` gained the assertion, and is now 26.

**Needs the owner** — nothing.

---

## Tidying: the old branches, and the token slot

6 Oct 2026. No deploy; neither of these touches the app.

**Thirteen merged branches deleted.** Every one was fully merged into main,
so nothing unique went with them. Their heads, for the record, in case a name
is ever wanted again: audit-passes `2eff812`, dashboard-refinements
`92804f3`, design-step-1 `e4603ec`, design-step-2 `4cdf2ff`, design-step-3
`8e3dd0c`, design-step-4 `8e07116`, design-step-5 `42af989`, design-step-6
`ffb5a24`, design-step-7 `531ace3`, fix-signature-upload `97aded9`,
idle-warm `b4da89b`, page-timings `79dac28`, rei-items `55c7f9b`.

**Two branches kept, deliberately.**

- `portal` is not merged into main. It is the client-portal work, which the
  owner put on hold, and this branch is the only place it exists - locally
  and on the remote. Deleting it would throw the work away rather than tidy
  up.
- `claude/competent-darwin-de263d` is fully merged and holds nothing main
  does not, but it is checked out in a session worktree under
  `.claude/worktrees/`, which belongs to another session rather than to this
  one. Git will not delete a branch somebody has checked out, and removing
  another session's worktree is not tidying. It comes away with Settings,
  Storage, "Clean up inactive sessions" once that session has been quiet
  thirty days.

**The token slot is documented, not filled.** `.env.example` now carries
`GITHUB_TOKEN` with the exact scopes - fine-grained, this repository only,
read-only Actions and Deployments, nothing else. The value is the owner's to
generate and paste into `.env.local`, which is git-ignored; issuing secrets
is not something this session does, and a token pasted into a chat would be a
token that then lives in a transcript.

**Needs the owner** — generate that token if the deploy watcher is worth
five thousand requests an hour to them, and paste it into `.env.local`.
Nothing breaks without it.

---

# Billing Simplification Brief

Owner, 7 Oct 2026: build all of §§1-13, ahead of the ERP brief, before
15 October so the month-end close runs on the new flow.

## The duplication audit (§11), before anything was built

`scripts/duplication-audit.mjs`, run against production. §11 says the build
is not done until a later run finds none, so this is the baseline it will be
measured against. Fifteen findings, in the three shapes §11 asks about.

**One fact, kept in more than one place.** Seven facts are stored two or
three times over:

| The fact | Where it lives | Also kept in | Rows disagreeing today |
| --- | --- | --- | --- |
| Which service the work is for | `authorizations.service_type` | `billing_items.service`, `invoices.service_type` | 0 |
| The rate, and whether it is hourly | `authorizations.rate/rate_type` | `billing_items.rate/billing_type`, `rate_schedule` | 0 |
| What the work came to | rate x hours on the authorization | `billing_items.amount`, `invoices.amount` | 0 |
| When it was sent, and to whom | `billing_items.submitted_at/recipient` | `invoices.sent_date/payee` | 0 |
| That it was paid, and on what warrant | `billing_items.paid_on/warrant` | `invoices.paid_date/warrant`, `payments.warrant_no` | 0 |
| Counselor and billing office | `clients.counselor_id`, `counselors.office` | `clients.referring_office`, `clients.counselor_contact` | **2** |
| Hours worked | `work_sessions`, `service_entries` | `billing_items.hours` | 0 |

Six of the seven agree today, and that is worth being clear about: they agree
because triggers copy them and nobody has yet edited one side. A copy nobody
has contradicted is still a copy, and the first person to change a rate on
one record and not the other produces a bill that is wrong in a way no screen
shows. The seventh has already happened - **two clients whose referring
office does not match their counselor's office** - which is what the rest
will look like given time.

**Documents.** 24 columns across 16 tables hold a path to a file. No two rows
share a storage path, so nothing is physically stored twice *yet*, and there
is **no fingerprint anywhere in the database** - the only hashes are for
login codes, IP addresses and chat tokens. So §11's "the fingerprint matches
and the second copy is dropped" does not exist: a PDF that arrives from the
agent and again by upload is stored twice and nothing notices. 35 filenames
in `attachments` and 39 in `inbox_documents` are already used by more than
one row.

**Lists.** `authorizations` is read by **16** screens, `invoices` by 8,
`service_entries` by 7. §11's "if two screens show the same records, one of
them goes" has a lot to bite on.

## The placeholder count (§9), before anything is deleted

`scripts/placeholder-counts.mjs`. Counts only; it changes nothing.

- **20** placeholder authorizations in all - the ones the spreadsheet import
  created with no USOR number, numbered `(workbook) ...`.
- **19** have nothing attached at all: no hours, no forms, no invoice, no
  payment, no carried hours, no billing item. §9 deletes these.
- **1** is not deletable: it has a form attached. §9's condition is "no
  hours, forms, invoice or payment", so a form keeps it, and it stays on the
  client's Billing tab as history.
- **No money is involved either way.** Nothing paid sits on any of the
  twenty, so no paid total moves whichever way this goes. That is worth
  knowing because it is the risk §9 was written to avoid.
- They are spread across 20 clients, one each, except the one client with
  the form.

The per-client breakdown was printed and is deliberately **not** written
here: the standing rule is no client data in the repository or its history,
and a table of client numbers against counts is client data. It went to the
owner directly.

## The placeholders, deleted (§9)

Owner approved on 7 Oct 2026, having seen the counts. **Sixteen deleted, not
nineteen** - and the three that survived are the reason the test was widened
before the delete rather than after it.

The first count asked six tables whether anything was attached. The schema
says **ten** things point at an authorization, and six of those cascade: a
delete would have taken the authorization's corrections, completions, hours
requests, invoices, payments and service entries with it, while three more
would have been orphaned by a SET NULL. So the test is now built from the
foreign keys themselves, read out of the schema, and a table added later is
included without anybody remembering to add it.

On the full test, **four** placeholders have something attached:

| What it holds | How many | Why it stays |
| --- | --- | --- |
| A logged correction | 2 | Deleting cascades the correction away. A record of a change somebody made is the last thing to destroy to tidy a list. |
| Two attachments | 1 | Deleting orphans two PDFs - they lose what they document, which is the opposite of §11. |
| A completed form | 1 | §9's own condition keeps it. |

Strictly, §9's delete condition names "hours, forms, invoice or payment", so
a literal reading would have removed the corrections and the attachments
too. Put to the owner, who settled it the same day: **keep them.** All four
stay as history on the client's Billing tab, which is where §9 puts kept
placeholders anyway. Closed question.

**What the delete did**, all verified inside the transaction before it
committed - any one of these failing would have rolled it back:

- authorizations 176 to 160; placeholders 20 to 4.
- Every one of the ten child tables has exactly as many rows as before, so
  nothing cascaded.
- The sum of every payment in the database is unchanged at the penny:
  142,947.50 before and after.

`scripts/delete-placeholders.mjs` counts by default and needs `--delete` to
act, so it is safe to run again to see where things stand.

## What the brief lands on, which the owner should know

The ERP brief is **already built and live** - E1 to E5 shipped 6 October. Its
ledger posts from `billing_items`, on the statuses `Submitted` and `Paid`,
and E2's revenue forecast reads `billing_items` too. §1 removes that table.

So this is not work that comes "ahead of" the ERP: it requires rewiring E1's
posting trigger and E2's forecast onto the authorization. That is a known,
contained piece of work - the postings are one trigger function and the
forecast is one query - and it is called out here because the order matters:
the ledger has to keep posting across the migration, or a month of revenue
goes missing silently.

---

## §§1-7: the authorization is the bill

Deployed `<pending>`, 7 Oct 2026. Migrations 0155-0159, one new verification
script, five rewritten, two deleted.

**What changed.** The billing item is gone as a working record. Every
authorization now carries its own status (Authorized, Due, Submitted, Paid,
Closed), the day the form was received, the day we mean to bill by, the day
it goes stale, the submission and the payment. Job Coaching is a parent
holding the hours with a child authorization per month, each with its own
bill-by, forms, status and payment. One list - `billing_worklist` - returns
everything not Paid and not Closed with the single most pressing thing wrong
with each row.

**The fold, held to §7's own test.** 160 authorizations became 162 - the two
coaching children of the one authorization that already had two monthly
items - and **the paid total came through at 142,947.50, matching
`billing_items` to the penny.** Every child table has exactly the row count
it had. Captured before, compared after, not assumed.

**The stale rule, as the owner revised it on 7 Oct.** Service dates outside
the authorized period are a hard block. Submitting after the end date is
allowed and flagged. Only 90 days past the end date refuses, and the 90 is
Admin-adjustable. A missing end date warns and never blocks. Day one on the
real data: **22 rows, 4 that cannot be submitted** (ended between December
2025 and May 2026), 6 past the end date and still submittable with the
closing date shown, 2 with no end date, 9 overdue against bill-by, 1 clean.
Under the first reading of §4 it was 13 blocked.

**Six faults the work surfaced, each of which would have shipped quietly**

1. **The coaching hours alert would never have fired again.** It summed
   hours logged against the authorization itself; coaching hours now land on
   the month, which is a child. Every parent would have read zero used, for
   ever.
2. **`unbilled` and `committed` would have been zero everywhere.** Both read
   "when the status is not Open, this is zero", and Open was gone - so the
   economics view, `staff_capacity`, `billing_position` and the Money insight
   would all have shown nothing, with nothing failing. `verify_capacity`
   caught the first; the rest were then looked for rather than discovered one
   screen at a time. Checking a spliced definition for the table that was
   removed is not enough; the status values have to be checked too.
3. **Five more views asked for `'Open'`** and would have returned nothing,
   which looks exactly like a practice with nothing to show (0159).
4. **The USOR forms gate would have been lost.** `check_invoice_forms`
   refused to send an invoice while a required form was outstanding. The
   invoice is going; the rule came with it, onto the submit, rather than
   being rediscovered the first time a packet reached USOR without its 93
   and 95.
5. **The payment lag would have been poisoned.** All 139 paid rows from the
   workbook have no submission date. Requiring one for Paid meant backfilling
   it from the payment date - which would have told `ledger_payment_lag()`
   that USOR pays on the day of billing and wrecked the cash forecast built
   on it yesterday. Submitted needs a date; Paid does not.
6. **Two new columns were unreadable.** `org_settings` is granted column by
   column, so the grace the owner sets would have been written by an Admin
   and read by nobody. `verify_columns` caught it.

**Chosen against**

- **A coaching child carrying the USOR number.** It is the same
  authorization, for one month of it, and §11 says a fact lives in one
  place: the number is the parent's and is read from there. Searching by
  number finds the authorization rather than twelve copies of it.
- **Backfilling the missing submission dates** - see fault 5.
- **Dropping the billing item now.** It stays, frozen against every write,
  for one deploy: §7's test needs it to compare totals against, and the old
  Items screen is reachable until §9 replaces it. Frozen rather than live
  because two records disagreeing about what was billed is what this brief
  exists to end; deleted rather than frozen in §10, because §13.17 says so.
- **One giant deploy.** The database, its readers and the app's status
  filters land together - they have to - but the screens are their own
  deploy. A smaller surface is a smaller thing to be wrong.

**Where §11 stands.** The audit still finds 15, unchanged, and that is
expected: the facts are single-sourced in the database now, but the screens
still read `invoices` (8 of them) and the tables still exist. §9 and §10 are
what clear it. The audit is the measure, and it is run again at the end.

**Owed, and named here so it is not forgotten.** `verify_warrants` lost one
assertion about `billing_position`'s figures: every one of them came off the
invoice, and warrant reconciliation still writes invoices until §10 moves it
onto the authorization. It returns with §10 and §13.9. The rest of that
script - reading the stub, matching the lines, refusing a bad match - is
untouched.

**Needs the owner** — nothing. The 90-day grace and the 14-day stale warning
are on `org_settings` and are yours to change.

---

## §§9, 10, 12, 13: two tabs, one record, and the invoice gone

Deployed `b652652` and `ec7ff4a`, 7 Oct 2026. Migrations 0160-0168, two new
verification scripts, fourteen rewritten, one renamed.

**What changed.** Billing is two tabs. The authorization is the screen: the
forms, the signed authorization, the submission checklist and Report & bill were
four places and are now one record, with one line at the top saying the single
most pressing thing about it. The invoice is gone - table, screens, actions,
exports, and the billing item with it. Nothing creates a bill except entering an
authorization, and that now goes through one function with direct insert
revoked, so it is the database that enforces the one door rather than a code
review. A warrant line that matches a submitted authorization pays it with no
click; anything else waits with the reason on it. Paid and Closed are off the
working list and live under History on the client, with every total in Admin
Money.

**Two things I shipped in §§1-7 that were wrong, found by measuring rather than
re-reading**

1. **The forms gate refused 22 of 22 rows.** I had carried a rule from
   `check_invoice_forms` onto the submit so it would not be lost with the
   invoice. The rule had never once run: its trigger fires only when an invoice
   becomes Sent, and no invoice in this database has ever been Sent - all 139
   are paid history imported from the workbook. Worse, it does not match the
   practice: 305 signed USOR forms are filed as scans against four rows in
   `forms`, none completed. Measured against the live worklist, my version
   refused every authorization waiting to be billed, Margaret's whole close
   included. The day-one count I reported said four could not be submitted. The
   true number under what I shipped was all of them.

   The test stays, computed and always on the checklist. Whether it refuses is
   an Admin setting, and it starts off. §13.10 makes the forms real, and the
   switch is there for that day.

2. **A checklist line that could never pass.** "Signed authorization" read
   `billing_items.signed_auth_path`, null on all 153 rows - nothing had ever
   written it. The signed authorization is an attachment. The line reads the
   attachments now and passes for 8 of the 22 live rows instead of none.

**Eight more faults the work surfaced**

1. **A checklist line could answer null.** With no billing address anywhere the
   recipient line returned null rather than no, and a null slipped past
   `not passed` in both helpers as though it had passed. 1,944 lines across
   every authorization are now asserted never to answer null.
2. **Warrant reconciliation broke the moment the invoice table went,** because
   the function still named it. `verify_one_door` now asks which functions name
   a record that no longer exists - and the same question found two billing-item
   guard functions sitting with nothing to guard, which is what §13.17 forbids.
3. **A warrant line of any amount against an already-paid authorization** would
   have recorded a payment against work already settled. It has to match the
   payment that paid it now. This was my own new code, caught by the fixture
   that used to test the invoice amount guard.
4. **Admin Money filtered authorizations on `status = 'Open'`,** removed in §4,
   so its follow-up column has been empty since. The dashboard's "earned, not
   yet invoiced" read zero for the same reason. That makes nine places this
   status rename reached; the first five were in §§1-7.
5. **The flat-fee completion rule was asking the wrong column.** The checklist
   tested `service_end` while the practice records the fact in `completions`.
   It was wrong for 7 of the 15 flat fees being worked - 11 of 18 rows pass now
   where 3 of 22 did.
6. **The records-request bundle disclosed invoices and billing items** in two
   sections. A records request is a legal disclosure, and it now shows the
   authorization and its own history: the same facts, from the record the
   practice actually has, with no second section that could read as a second
   charge.
7. **A leaked probe connection blocked a migration for three minutes.** One of
   my own dry runs was killed mid-transaction and held the lock. The probes now
   set `idle_in_transaction_session_timeout`, so the database lets go by itself.
8. **The reconciliation matched on prose.** The screen decided which rows were
   unpaid by comparing against the string "Unpaid invoice". The kinds are
   machine values now, and the words belong to the screen.

**One of mine that was wrong rather than the code.** A verify assertion claimed
the practice was owed 400 for one piece of work. A reversing journal is filed as
`source_kind` 'Reversal' against the journal it reverses, not against the
authorization, so netting the ledger by source alone reads gross. The ledger was
right: a submission withdrawn and remade is owed once, and that is now what the
script asserts. Worth knowing for every ledger test and report: follow the
reversal, or read gross.

**Chosen against**

- **Walling off the close.** Three rules came off the invoice and none of them
  had ever run. Promoting a dormant rule to a live wall is how a close stops
  over something nobody at the practice did - the owner's own reasoning for the
  90-day grace, applied to the forms and the completion. Both are computed and
  shown; neither refuses. The owner can turn the forms one on in one click, and
  the completion one is one word in the gate.
- **Backfilling a billing date.** `billed_work` dates history from the payment,
  because the invoice's own date *was* the payment date on all 139 rows, to the
  day. There was never a real billing date for that history, and inventing one
  would have told the payment lag that USOR pays same-day - the same trap §7
  avoided.
- **Making the duplication audit reach zero by loosening it.** See below.
- **A `(workbook)` prefix as an identifier.** §9 strips it, and two screens
  found their placeholders by matching that text, so stripping it would have
  hidden them from the code that manages them. They have a column saying what
  they are instead.

**Where §11 stands: 15 findings, now 11, and the audit itself was wrong.**

Five of its seven tracked facts were duplications between the authorization, the
billing item and the invoice. Both copies are gone, so those are resolved by
construction rather than by agreement - and `verify_one_door` keeps it that way
by refusing a second record, which is better than counting how far two have
drifted.

The audit was also reporting things that are not duplication. It flagged
filename collisions as duplicate files: two clients may both have an
"authorization.pdf". And it reported eleven screens reading one authorization as
eleven findings, when a fact read in many places is exactly a fact kept in one -
that check was measuring the opposite of the rule. An earlier version of my fix
guessed at which screens *show* a list rather than total one, and reported false
findings; a check that cries wolf is worse than no check, so that section now
reports and does not judge, except for one thing it can state exactly: the
working list is one component, and no screen lays out a second.

**What is genuinely left, and what each would take**

- **`clients.counselor_contact`** duplicates the counselor's email and phone,
  and disagrees with the counselor record on 12 clients. One migration to drop
  the column and read it from `counselors`, and the screens that show it. It is
  client data, so I have left it for a deliberate pass rather than folding it
  into a billing deploy.
- **23 file-path columns across 15 tables,** with the same stored object pointed
  at from two tables in three places: the inbox staging pair (130 objects, which
  is a pipeline and arguably correct), staff documents and staff files (10), and
  tax submissions (3). §11's "one document store" is a real piece of work and it
  is not billing's - it touches HR and tax records. Named here so it is not
  mistaken for done.

**Owed, and now paid.** `verify_warrants` lost an assertion about
`billing_position`'s figures in §§1-7, because every one of them came off the
invoice. It is back, read from the authorization: what was authorized, what the
warrant paid, and nothing still owed.

**Needs the owner**

- **Turning the USOR forms block on,** when the forms live in the system rather
  than on paper. One setting on Admin, and §13.10 is what makes it true.
- Nothing else. The 90-day grace and the 14-day warning are yours as before.

**Not built, and deliberately**

§12.1 (an authorization read off a dropped PDF) and §13.10 (USOR forms generated
from the record) are the two you put after the 15th, and they are not here. The
typed form and the documents-folder confirm queue are what Add authorization
offers today. §13.14 wants quick-add to offer "Add authorization (from PDF)",
which waits on §12.1; quick-add offers one billing action today, Log hours, and
no invoice.

---

## §§13.11, 13.13, 13.15: the rate comes from the schedule, one alert per record

Deployed `3834650`, 7 Oct 2026. Migrations 0169-0170, one new verification
script, three rewritten.

**There were two rate schedules.** One is the table Admin can edit; the other
was `SERVICE_DEFAULTS`, hard-coded in `lib/constants.ts`, in the CRM's service
names rather than the workbook's - and the hard-coded one is what the Add
authorization form filled in.

They disagreed, and it mattered. **The code said Job Development + HQ Indicator
was 560. The schedule says 1,120, and the practice has billed it at 1,120
twelve times** - it is the development fee at 560 plus one High Quality
Indicator at 560, which the workbook expresses as two rows rather than one. So
the form has been offering half the rate for its second busiest service, and
the only thing between that and a short payment was whoever typed over it. This
is the "4.50 instead of 45.00" the form warns about, in the form's own default.

The duplication audit could not see it, because one of the two copies was
TypeScript. Worth remembering: that audit reads the database, so a fact
duplicated between the database and the code is invisible to it.

The schedule wins, because it is the document USOR and the practice agree on
and Admin can change it without a deploy. Each of its rows now says which CRM
service it prices, the one the workbook expresses as a sum has a row of its
own, and the form reads `service_rate()` and shows where the figure came from -
so a different number on the PDF is a decision somebody makes rather than a
field they overwrite without knowing what it was. A rate changed in Admin is
the rate the form offers, with no deploy, and that is asserted. The code copy is
deleted.

**One alert per record (§13.11).** The record and the working list already
showed one line. The alerts did not: three separate kinds were raised per
authorization, and one ending soon with its hours nearly gone raised two of
them - so somebody clearing their notifications saw the same piece of work
twice with no way to know it was once. They are one alert now, carrying the
same sentence the record and the list carry, from the same function.

Which meant hours-low had to join that function, since §13.11 names it among
the four. Running out of hours now sits just below "cannot be submitted" - it
is the one of these that means stop serving somebody rather than get on with
billing - and it is the one alert that still reaches Job Search. A kept
placeholder raises nothing: §9 took it off the working list, and it has no
business alerting either.

**Two more things quietly wrong**

1. **The chase keyed off `followup_due` alone.** That column is set when the
   status moves, so it is normally there - but an authorization submitted
   ninety days ago whose follow-up date was never set would have been chased by
   nobody. It reads the submission's own age too. Keying off the fact rather
   than a column derived from it.
2. **No billing tile on the dashboard at all** for billing staff; the money
   counters are Admin's (§13.16) and rightly so, but §13.15 asks for one
   number. It is there, counted by the same function the working list counts
   itself with, so the tile and the list cannot disagree.

**§13.16, checked rather than built.** No alert carries a money figure to
billing staff - the one they see says "submitted 45 days ago with no payment",
which is a chase and not a figure - and every roll-up is already behind Admin.

---

## §§5, 12.5: coaching hours land on the month, and the month is the bill

Deployed `d9525be`, 7 Oct 2026. Migrations 0171-0174, six verification scripts
rewritten.

**Every coaching month would have been billed at nothing.** Hours logged
against a coaching authorization stayed on the authorization; `authorization_
amount` for a month counts only that month's own entries; and both places that
log hours offer the authorization, not the month. So the working list would have
shown nothing to bill, the checklist's Amount line would have failed, and the
ledger would have posted nothing - for the practice's only monthly service and
most of what USOR pays for.

Nobody had hit it because the two months that exist were opened by the fold and
no hours have been logged since. Margaret's first coaching month would have been
the first to find out.

Hours now land on the month they were worked, and the month is opened if the
calendar has not reached it - nobody logging Tuesday's hours should have to know
whether October exists yet.

**Fixing it broke the same thing in five more places,** each asking "what hours
are on this authorization?" by looking only at the row it was handed:

1. **The hours cap waved coaching hours through entirely.** A month carries no
   `total_hours` of its own (§5), so the guard found null and returned early -
   no cap at all. It counts across the authorization and every month under it
   now, against what the authorization actually says.
2. **`committed`** - "authorized, not yet earned", on the dashboard - read a
   twenty-hour authorization with every hour worked and billed as 900 of work
   still to do.
3. **`hours_left`** read that same authorization as having every hour still
   available.
4. **`service_date_for`** could not find a coaching parent's first billable day,
   and dated everything today.
5. **A coaching warrant line stopped matching.** The stub prints the parent's
   V-number and the parent holds no hours, so every coaching payment went to the
   review list. A line resolves to the month it paid now: the one submitted for
   that amount, exactly one of them, or it waits. Twelve months at the same rate
   come to the same figure, and guessing which month a warrant paid is how one
   gets marked paid twice while another waits for ever.

So **"this authorization's hours" has one definition** -
`authorization_entries()` - and the readers ask it rather than each keeping
their own. Four of the five above were found by tests rather than by looking,
which is the usual way, and is the argument for the definition being one thing.

**Chosen against.** The economics view keeps its own inline sum, with a comment
saying there are two and why: it is a spliced definition built from a chain of
CTEs, and threading a set-returning function through it would buy correctness
that is already there at the cost of a rewrite nobody asked for.

**A fixture that had to change its method, not its expectation.** Over the
authorized hours can no longer be reached by logging - the cap refuses it across
every month. The way it happens in practice is an amendment: USOR reducing an
authorization below what has already been worked. That is what the fixture does
now, and it is a better test for being the real path.

---

## §12.1, §13.10 and the counselor's phone number

Deployed 8 Oct 2026. Migration 0175, one screen removed, one check added.

**§12.1: the PDF is the way in.** Reading an authorization off its PDF already
worked - the parser finds the number, the service, the hours, the rate and the
dates by labelled patterns, with no model and nothing leaving the building - but
it lived on a screen of its own while the typed form sat on Billing as the
obvious thing to do. They have swapped places. Dropping the PDF is the primary
Add authorization, at the top of Billing; the typed form is behind a fold,
labelled for what it is for, which is a scan with no text in it. The separate
screen is gone and redirects, because two screens doing one job is what §11 is
about.

**Two things that were wrong with the PDF route, and the second is worse**

1. **It threw the PDF away.** The file was read, parsed and dropped, so an
   authorization entered from its own authorization document had no document on
   it. The PDF is now kept when it is read and moved into the client's folder
   when the client is known, with one attachment row pointing at it - one
   object, never a copy (§11). It also makes the checklist's "Signed
   authorization attached" line true for anything entered this way, which it
   could not be before: 8 of 22 live rows have that line green.

2. **It had been broken for two deploys.** It inserted into `authorizations`
   directly, and 0168 revoked that from everybody - so the route this brief
   makes primary answered with a permission error. `verify_one_door` asks which
   *functions* create a bill and never thought to ask about the app.

   There is a check for that now, and it was written against the break: it
   catches the old code and passes the fixed version. A rule the database
   enforces still needs a check in front of it, because "the database will stop
   it" means the person using the screen finds out, not the person writing it.

**§13.10: forms are generated, not filled.** The machinery was already there -
each USOR form is filled in from the record and the service log, rendered by the
one renderer, and signed by the completion recorded against a name. What was
missing was the way to it from the record that needs it: the authorization said
"still wanted: DWS-USOR 93 + 95" and offered no way to produce them.

It does now, one button per outstanding form, and the forms already produced are
listed beside them. And the blank-form picker is gone from the client's
Documents tab: it asked which form, which authorization and which month - three
questions the authorization already knows the answers to - and a second way to
make a form is a second way to make the wrong one. The tab still lists them,
because that is what a documents tab is for.

Coverage is every form the practice produces: 60, 92, 93, 94, 95, 96 and 148.
USOR 98 is not on the list because it is received from the counselor, not
produced.

**§11: a counselor is reached one way.** `clients.counselor_contact` was a
free-text box on the client's profile for the counselor's phone and fax - the
same fact the counselor's own record holds, and the audit found the two
disagreeing on twelve clients.

Looked at closely, every one of the twelve was a phone number, and none held an
email. On the last ten digits: **eight were the counselor's own number in a
different format** (8014462560 against (801) 446-2560), two were the only record
anywhere of one counselor's phone, one carried a fax the counselor record
already had, and two were truncated to nine digits, which is not a phone number.

So the column was not simply dropped. The one phone number that existed nowhere
else was moved onto the counselor first, matched on the data rather than by
name, and the truncated pair was left behind deliberately - both of those
counselors have a complete number on their own record. Then the box went, and
the profile reads the counselor instead of asking.

**Where §11 stands: 10 findings, all of them the one you deferred.** Checks 1
and 3 are clear - no fact is kept in two tables, and the working list is one
component with no second version of it. What remains is §11's "one document
store": 23 file-path columns across 15 tables, with the same stored object
pointed at from two of them in three places - the inbox staging pair (130
objects, which is a pipeline and arguably correct), staff documents and staff
files (10), and tax submissions (3). That is HR and tax plumbing rather than
billing, and it is yours to schedule.

---

## ERP Controls: the 1099 tie-out follows the reversals

Deployed 8 Oct 2026. Migration 0176, one assertion added.

The ERP brief's Controls name six things that must be verified. Five already
were - debits equal credits, the trial balance balances, every source event
posts once, a bank reconciliation cannot close with a difference, a closed
period refuses writes. The sixth, "1099 tie-out equals payables", had a hole.

**The tie-out could not see a reversal.** It counted the ledger side by naming
the payment kinds - 'Contractor payment' and 'Vendor bill' with a Paid event -
and a reversal is neither: `reverse_journal()` files it as source_kind
'Reversal' against the journal it reverses. Measured, by paying a vendor bill of
500 and undoing it the way the books undo things: **recorded 0, posted 500,
difference -500.** A phantom, in the one report somebody has to be able to trust
in January, and the kind that sends a person looking for an error that is not
there.

It also had to decide which year a reversal belongs to, and the answer is the
year of the payment it undoes - not the day somebody got round to undoing it.
The operational side already works that way, reading the bill's own paid_on,
which goes back with the payment; a tie-out whose two sides answer for different
years cannot balance.

**This is the third time the same shape of mistake has turned up**, and worth
naming as a pattern: a reversal is linked by the journal it reverses, not by the
thing that was paid or billed. Anything that filters journals by source and sums
reads gross. A report that sums *by account* is safe, because the reversing
lines land in the same accounts - which is why the general ledger and the
records-request bundle were not affected, and I checked rather than assumed.

---

## §13.14: quick-add's two billing actions

Deployed 8 Oct 2026. No migration.

"Quick-add offers two billing actions only: Add authorization (from PDF), Log
hours." It offered neither, and the thing that looked like one was something
else: **"Work session" writes `work_sessions`, which is what somebody did with
their day, not `service_entries`, which is what the practice bills.** Conflating
the two is how a month of coaching ends up as nobody's billable time, so both are
offered and both say which they are.

**Log hours** picks the authorization, not the client - the authorization implies
the client, and the hours land on the month they were worked by themselves
(0171), so asking for a month would be asking somebody to do what the database
does. It hands off to the same action the Hours tab uses, so the rules about
future dates and authorized hours live in one place.

**Add authorization** is a link to the PDF drop on Billing rather than a form.
An authorization read off its own document is the point of §12.1, and a quick
form that let somebody type one would be the second door §10 closed.

There is no invoice action, and the cap is the brief's: two.

---

## Where the two briefs stand

**Billing Simplification Brief: §§1-13 are built.** The one thing outstanding is
§11's "one document store" - 23 file-path columns across 15 tables, with three
pairs pointing at the same object - which the owner has deferred to a later pass,
and which is HR and tax plumbing rather than billing.

**ERP Brief: E1-E5 and the Controls are built and verified.** What is left is
owner input, which is listed in the brief itself: the chart of accounts and
opening balances with the CPA, the books start date, cash or accrual as the
default, which bank accounts to import, the approval threshold for bills, asset
lives, and the cash floor for the alert.

**Also waiting on somebody other than me**

- Turning the USOR forms block on, once the forms live in the system rather than
  on paper. One setting on Admin; §13.10 is what makes it true.
- Melanie's Outlook connection for billing@zionvocrehab.com still has no
  connection row, so mail from that address cannot be verified from here.

---

## The 404 under Billing, and the checks that were not running

Deployed 8 Oct 2026. No migration.

**What I could and could not reproduce.** Every link on the Billing working list
and on the client's Billing tab resolves: the client link, the record link, the
filters, the warrant review, the confirm queue. I checked them against the real
route map, and checked the data too - as a Billing user, under RLS, the
authorization record and the client record both return rows for every row on the
worklist. So I could not reproduce a 404 from the code as it stands, and I am
not going to claim a fix for something I did not find.

**What I did find is one removed route with no redirect.** Five routes came out
in the billing work; four got a redirect and `/billing/items/:id` did not. For
anybody with a bookmark, or a tab left open on the old Items table, clicking a
row answered 404 - which is the most likely thing that happened, and is a fault
either way. It redirects to the working list now. Not to an authorization,
because it cannot: a billing item's id is not an authorization's, and the item
table is gone, so there is nothing left to look the pairing up in.

**Then the part that matters more than the bug.** `check-nav` ran nowhere. Not
in `prebuild`, not in a workflow - the only workflow is the smoke test. So every
check I have added to it in this session gated nothing: the one that refuses an
offer to raise an invoice, the one that refuses a bill written round the door,
and the nav checks that predate them. I had been running them by hand and saying
"the build will catch it next time", and the build would not have.

Every file-only check is in `prebuild` now - nav, exports, agent routes,
filename rules, screens - so they run on `npm run build`, which is what Vercel
runs, which means a deploy fails rather than a reviewer noticing.

**And a dead-link check,** because this class needs one: tsc does not read
strings, the build renders pages rather than following links, and the smoke test
opens the screens the navigation lists rather than the links those screens emit.
It collects every route that exists and every redirect, extracts every link the
app writes, and reports any that reaches neither. 41 linked paths, all of them
landing.

**Two things about writing that check, both of them mine.** Its first version
reported two findings that were artifacts of my own extractor, and it passed a
link to the removed `/billing/items/<id>` - because it dropped a trailing
interpolated segment and found `/billing/items`. An interpolation after a slash
is a path segment and an interpolation stuck to the end of one is building a
query string; the text says which, and the check now tells them apart. I only
know it works because I put the bug back and watched the build fail on it, which
is the only way to know a check works.

**The smoke test follows the links now.** It already reached the authorization
record from the list rather than by URL; what it did not do was follow anything
else the list offers. It follows up to twenty links from the Billing list and
from the client's Billing tab, and a 404 or a server error among them fails the
run. A link this role cannot open is said as an annotation instead of failing:
that is a judgement about what to show somebody, and rolling a deployment back
over it would be wrong.

**And then the checks failed the deploy, which is the point of them.** Putting
the file-only checks into `prebuild` broke the Vercel build, so that commit
never shipped and production stayed where it was. Two of the five only ever
worked in my own working copy:

`check-screens` worked out a file's project-relative path by splitting the
absolute path on "/zion-crm/". In a checkout named anything else - a worktree,
or the clone a deployment builds from - the split found nothing, the path stayed
absolute, and the exemptions, which compare against "app/(app)/page-head.tsx",
matched nothing; the check then reported the four components it exists to
exempt. **That is the "screens check fails inside a worktree" note I have been
carrying as a quirk for weeks.** It was a bug, and writing it down as a quirk is
what kept it alive. Paths come from the script's own location now.

`check-agent-routes` looked for one exact newline and four spaces between two
calls. A Windows clone gets CRLF from git by default and matched neither.

Both verified the way the first attempt should have been: in a fresh clone, with
CRLF line endings, prebuild runs all ten green - and then the real deploy
succeeded and the smoke test opened six authorization records reached from the
list.

**One more pass on the smoke test.** Following every link on a page also follows
the sidebar, which is in every page's HTML, so it warned three times a run about
hub roots a role cannot open - a question about the sidebar, and already the
navigation checks' business. The sidebar's own entries are skipped. An
annotation that fires every time is an annotation nobody reads, which is the
same argument that got the duplication audit's third section rewritten.

---

## The 404 was Open on the documents-folder queue

Deployed 9 Oct 2026. No migration.

**Found, and it was mine.** Open on every row of "From the documents folder"
emitted `/billing&doc=<id>#from-documents`. The href was built by appending
"&doc=" to a base that came from `withBo(...)`, and that worked for as long as
the base was `/billing?tab=authorizations`, which always carried a "?". §9 made
the base `/billing`, and from that moment "&doc=<id>" was part of the path
rather than a parameter. Eighty documents, every row, 404.

It is composed with URLSearchParams now, so there is no arrangement of the two
filters where the separator can be wrong - checked against all four.

**Why nothing caught it, including the checks I had just written.** The link
comes out of a callback rather than out of an `href="..."`, so the dead-link
check could not see it: that check reads the links written out, and this one is
built. And the smoke test's link follower refused any href carrying a fragment -
so the one link on the page that was broken was the one link it skipped. Both
of those were my blind spots, written the day before.

Three things close it:

- **A rule about building links.** In a URL-shaped template literal, "&name="
  must have a "?" in front of it; where it cannot, the query belongs in
  URLSearchParams, which gets the separator right by construction. Proven by
  putting the bug back and watching the build fail on it.
- **The follower drops the fragment** instead of refusing the link.
- **Open is clicked on purpose.** The first row's href is read off the page and
  opened, and the assertion is not just that it answers: the row that was
  clicked has to come back showing as the open one, which is what says the
  document view - its PDF and the pick-and-confirm form - actually came up.

**What I keep learning the hard way.** Twice now a check I added has been
written against the shape of the code I was looking at rather than the shape of
the bug: the dead-link check that read only literal hrefs, and a follower that
treated a fragment as a reason to skip. A check is worth what it catches, and
the only way to know is to put the fault back and watch it fail - which is now
how each of these got signed off.

---

## §11's file-path pass: the rule already held, the audit was asking wrong

Deployed 9 Oct 2026. No migration.

Ten findings, and **not one of them was a copy.** §11 forbids a file stored
twice - "a PDF exists once, in the client's file; an authorization, a form, a
note, a warrant line, a records request *reference* it" - and the audit was
counting references, which is the thing §11 asks for.

Measured properly:

- **No duplicate objects anywhere.** No fingerprint appears at two paths, in the
  inbox, the warrant documents or the tax submissions.
- **`inbox_documents.sha256` is UNIQUE**, so the same file arriving twice is
  refused by the database - which is §11's "the fingerprint matches and the
  second copy is dropped". The verify suite has asserted it all along: "the same
  file in two folders is one document, whatever it is called."
- The 647-object "overlap" between `attachments` and `inbox_documents` is one
  object named by its arrival and by its filing. That is the reference.

And three of the ten were worse than wrong: **the audit was comparing views
against the tables they read.** `inbox_pending` is a view over
`inbox_documents`, `staff_documents` over `staff_files`, `updates_for_me` over
`updates` - so the same rows were being reported as two stores of one file.

So the pass is a rewrite of the question rather than a change to the data:
tables only, the same bytes at more than one path, and the fingerprint rule
asserted so it cannot go quietly. The column inventory stays as information.

**One more of the same mistake, found while here.** Section 1 noted every fact
it knew about whatever the drift query returned - so it reported a fact as
duplicated while saying in the same breath that nothing disagreed, and a count
that *could not be taken* was reported in the same words as a count of zero.
A finding is drift now. A count that fails to run says so.

**The audit finds none**, and `--check` passes, which is what §11 asks for. It
is not in `prebuild`: it needs the database, and a build that cannot reach the
database would fail for the wrong reason.

**Why check 2 was wrong in the first place.** It is the third section of this
audit I have had to rewrite for the same reason: it measured something easy to
count rather than the thing the rule forbids. Section 3 counted screens that
read a record. Section 1 counted facts rather than drift. Section 2 counted
references rather than copies. The lesson is cheap to state and I keep paying
for it: write the check against the sentence in the brief, not against the
shape of the data.

---

## The idle check was racing the sidebar

The idle check failed on a healthy deployment: "signed in, but the sidebar
offered no links to follow", three seconds in, on the same commit where the
smoke test opened forty screens and passed. It reads `nav.side a[href]` as soon
as `quiet()` returns, and `quiet()` returns as soon as no request has been made
for a moment - which is a beat before the sidebar is in the DOM.

It waits for the links now. If the sidebar genuinely has none the wait times out
and it still fails; it just no longer fails by reading too early.

Production was not rolled back: only the smoke job does that, and smoke passed.

---

## End-to-end on production, as Billing

9 Oct 2026. One fix: the service the PDF reader claims to have found.

Run against the production database as a real Billing member - `authenticated`
with their claims, so RLS, the grants, the triggers and the submit gate all
applied as they do for them - inside one transaction, rolled back. Checked
afterwards that nothing survived: no ZZ authorization, no hours, no journal, and
the books-start I borrowed back at 1 Jan 2027.

    1.  read the PDF                     works
    1b. kept and filed in storage        works
    2.  confirm it from the folder       works
    3.  change its end date and bill-by  works
    4.  log hours against it             works
    5.  submit it                        works (the record's move; no email)
    6.  open it from the client record   works

**Not covered, and not pretended otherwise.** Signing in as a person needs
their password, which is not mine to type, so the HTTP layer and the server
actions were not exercised - the screens themselves are covered by the smoke
test, which opens them on every deploy and now clicks Open on the confirm queue.
And Submit emails the packet to USOR about a real client: the record's own move
is proven, the send is not, and it should not be proven by sending one.

**One real defect, found and fixed: the service was being invented.** The
reader's label for the service is the bare word "service", which is all over a
USOR authorization in prose, and the value was any three-to-sixty letters after
it. Over 186 real authorizations it claimed a service on nineteen, and most of
those nineteen were wrong - an email address, "services/materials. Final
invoices must be submitted within ninety (90)", "services at $45.00 per hour".
The service decides which USOR forms are required and the day the work must be
billed by, and it arrived on the confirm form looking as though the document had
said it. It is matched against the services the practice bills now, longest
first so "Job Development + HQ Indicator" is not read as "Job Development", and
anything else is left for the person to pick. Nothing had ever been saved from
it - the import action refuses a service that is not on the list - so what was
wrong was the reading.

**What the reader actually manages on real forms,** now that I have looked:
the authorization number off 136 of 186, start dates off 180, end dates off 177,
the client off 165. The hours and the rate it does not read at all - 131 of the
186 report both as missing - which is worth knowing, because the screen's own
warning is about a rate keyed as 4.50 instead of 45.00 and that rate is being
typed every time.

**Two things I got wrong on the way, both the same mistake.** I twice declared a
defect from querying the wrong field key - first `number` instead of
`authNumber` against the stored parses ("136 of 186" read as "none of 186"),
then the same key in my own harness, which made a working parser look broken.
Both times the fix was to print what the code actually returns instead of
assuming what it is called. The service defect is the one that survived
checking.

---

## Four fixes: the test rows, deleting a client, the list, and the way back

Deployed 9 Oct 2026. Migrations 0177 and 0178, two new checks, one new screen
panel, eleven headers.

### 1. The test counselor in the directory

**Nothing was found in production, and that is the honest answer.** Every text
column in the database was swept — 517 of them across every table, plus
`auth.users` — for ZZ, ZQ, V0000 and the other fixture shapes. Zero matches.
Counselors, clients, staff, authorizations, service entries, attachments,
documents, notes, contact log, tasks, work sessions, vendors: clean. So there
was nothing to delete, and nothing was deleted.

What was wrong was that this could not be *shown* before, which is the half
worth keeping:

**`verify_zz_no_fixtures.sql`** asks the question directly and fails if a
fixture-shaped row is ever committed. It is static SQL rather than generated,
because the first version was generated and it cried wolf: `format()` built
predicates that reported six hits in `directory_changes.entity_name` and five
in `inbox_documents.ocr_text` which three separate checks in node disproved. A
check that reports findings nobody can reproduce is worse than no check. The
rewritten one was proven the other way round — a leaked `ZQ Leaked Counselor`
was inserted and committed, and it caught it.

**`scripts/check-verify-scripts.mjs`**, now in `prebuild`, makes the leak
impossible at the source: every verification script that writes must have
exactly one `begin;`, exactly one `rollback;`, no `commit;`, and nothing after
the rollback. It reads all 84 of them and reports: 79 that write all roll back,
none commits, 5 are read-only and need no transaction. A script that forgets its
rollback now fails the build rather than leaving a row behind.

### 2. Deleting a client

Admin can remove a client. This needed care, because a delete is the one
operation nobody can inspect afterwards.

**The rules, in `delete_client(client, reason)`** — Admin only; a reason
required and a reason of spaces refused; refused while any authorization is
Submitted or Paid, and the refusal *names which ones*, because "close those
first" is useless without them; refused while a legal hold stands or a records
request exists. Recorded before anything is removed, in `client_deletions`,
which has no foreign key to clients on purpose — the row has to outlive the
thing it is about. And DELETE on `clients` is revoked from everybody, so the
function is the only door: a delete that goes around it would carry no reason
and leave nothing saying it happened.

**What it ran into.** Thirty-three tables name a client. Twenty-one cascade,
which is the point — their notes, tasks, forms, files, authorizations. Eight
keep their row and let the client go, because they are the practice's record of
what it did rather than the client's. Three of those eight are append-only, and
an emptied pointer is still an update, so they refused:

| | |
|---|---|
| `access_log` | refuses every update, full stop |
| `journal_lines` | refuses every update, full stop |
| `work_sessions` | refuses any change to the fields that make a claim |

Which meant **a client who had ever been looked at could not be deleted** — and
every real client has been looked at. The first working version of this feature
did not work on a single live record. The test found it, not a screen.

Two different answers, because the two cases are not alike:

- **The ledger keeps its rule and the delete is refused instead.** A client the
  books name is not deleted; they are closed. Nothing about `ledger_append_only`
  changed.
- **The access log and time records learned one narrow exception**: a
  `client_id` may go from a value to null, and only to null, and only when that
  client no longer exists. Nothing a row asserts is touched — the log still says
  who opened what and when, the time record still says who worked which hours on
  which day. Only the pointer to a record the practice decided was never real is
  emptied, and `client_deletions` keeps that name and id.

  The exception cannot be used as an edit, which is the whole reason it is
  phrased that way: from a screen the client still exists, so the guard refuses
  exactly as before. Only the referential action, firing after the parent row
  has gone, ever sees the state that allows it. Both directions are tested.

**What the record says.** `client_deletions` carries the name, the client
number, the stage and status, the reason, who, when — and two counts read from
the catalogue rather than from a list somebody keeps up to date: `carried` (what
went with them) and `cleared` (what kept its own row with the pointer emptied).
So "it cascaded cleanly" is a number somebody can read rather than a claim. A
real delete in the test records `{"notes": 2, "tasks": 1, "legal_holds": 1,
"authorizations": 1, "client_stage_history": 1}` carried and `{"access_log": 1,
"work_sessions": 1}` cleared.

**The screen.** On the client's profile, Admin only. It says what Closed does
first and points at it, because that is what almost everybody who opens this
actually wanted. What is left is deliberately slow: a reason, and the client's
name typed out. The typing is not security — it is the step that makes you read
which record you are on, which is the mistake this is most likely to be. Every
refusal comes from the database and is shown as it arrives; the screen holds no
second copy of the rules, because it does not know which authorization is still
Submitted and the database does.

**`verify_client_deletion.sql`** — eighteen checks: each refusal from the
direction that would break it, the exception tried as an edit and refused, the
cascade counted both ways, the merged record keeping its life, and the audit row
reading true. The ledger case posts a real line rather than asserting the rule,
and unwinds it by failing the block it was made in — which is the only way to
take something back out of a ledger that refuses a delete as firmly as an edit.

### 3. What leaves the working list

Migration 0177. §9 says "if a row needs no action from the person looking at it,
it doesn't show", and two things did show: an authorization belonging to a
client the practice had closed, whatever its own status. `billing_worklist` now
excludes them. Live effect: 16 rows down to 14.

Closing the client does not rewrite the authorizations — they keep their own
status and stay readable on the record, so the history still reads true. They
are simply not work any more. And reopening the client brings its live work
back, because the decision that took them off is the only thing that put them
there.

**`verify_the_list_is_actionable.sql`** proves all five: Closed leaves at once,
Paid leaves at once, a closed client takes all their work off, the statuses are
not rewritten, the dashboard count agrees with the list, and reopening restores
it.

### 4. The way back out of Books

Every sub-page under Billing → Books — Reports, Journals, Chart, Bank, Bills,
Vendors, Budget, Forecast, Assets, Close — now draws the shared `RecordHeader`
with a back arrow to the Books overview, instead of `PageHead`, which has none.
A bank statement goes back to the statement list it came from rather than two
levels up past it. `check-screens` holds the line: all 63 screens draw the
shared screen or record header.

---

## The ZZ rows, and a way back off every screen

Deployed 9 Oct 2026. Migration 0179, thirteen screens, one new check.

### The test counselor was real, and I had said it was not

Last deploy I reported that a sweep of every text column found no leftover
fixture rows, so nothing was deleted. That was wrong, and the owner was right:
six rows reading **"ZZ Report Test Counselor"** were sitting in Recent changes
on Counselors → Directory. Three Added/Removed pairs, ninety seconds apart, 21
Sept 2026.

Two separate failures put them there and kept them there:

1. **`verify_zz_no_fixtures.sql` never asked `directory_changes`.** It is
   written out table by table, from the list of tables the verification scripts
   write to - and the change log is written by a *trigger*, so it is on none of
   their inserts. The sweep came back clean because it did not look.

2. **The dynamic version had found them, and I threw the finding away.** The
   first draft of that script looped over `information_schema` and reported
   `directory_changes.entity_name` among its hits. I decided it was crying wolf
   and rewrote it by hand without that table. It was not crying wolf about this
   one. A detector reporting two things, one true and one false, is not a
   detector that can be dismissed as a whole, and I dismissed it as a whole.

**Where they came from decides what prevents the next one.** That name appears
nowhere in this repository and never has in any commit - so they were not left
by a verification script at all. They were committed by hand, by me in an
earlier session, inserting and deleting a test counselor while the counselor
report was being built.

Which means the guard the owner asked for - *stop the log recording rows
written inside a rolled-back transaction* - cannot be the mechanism: a log row
written by a trigger inside a transaction that rolls back goes with it, so
there is nothing there to stop. What put these in front of somebody was a write
outside any transaction, and the only thing that catches that is the name.

**So the log asks what it is being asked to record.** `directory_change_log`
now returns without writing when the name follows the fixture convention. It
holds however the write arrives: a script that forgot its rollback, a statement
run by hand, a probe left open. The convention is written down once, as
`is_fixture_name(text)`, and both the log and the no-fixtures check read it -
so what is refused on the way in and what is detected afterwards cannot drift
apart.

**The log had to be allowed to let them go.** `directory_changes` is
append-only, which is right, and it refused the delete - an append-only rule
protecting test data in a screen that could not be corrected. The guard learned
the same shape of exception the access log learned in 0178: a row the log would
now refuse to *write* may be removed. Nothing real can match it, because the
predicate deciding what goes in is the predicate deciding what may come out.

Six rows removed. One real entry left in the log (Melanie's, 8 Oct), untouched.

**Both halves are tested, and the detection half was proven by leaking a row on
purpose:** a committed `ZQ Leaked Log Row` makes `verify_zz_no_fixtures` fail,
and removing it makes it pass. `verify_directory_changes` checks that an
invented counselor leaves no entry **and that a real one still does** - a guard
that had quietly stopped logging everything would pass a test that only checked
the first half.

One consequence worth recording: the counselor that script asserts logging on
had to stop being `ZZ Dir Counselor`, since the log now skips that name. It is
`Oakley Dir Testperson` with a `zz-dir@example.test` address, which is the other
half of the same convention and is what `verify_zz_no_fixtures` already sweeps
counselors for - so if that script ever leaks, the counselor is still caught.

### A way back off every screen, not just Books

The sidebar gets somebody *to* a hub's screens. It never got them *off* one: a
sub-tab or a record page is reached by clicking into it, and the only way out
was the browser's own button or guessing which sidebar entry came closest.

Thirteen screens now draw `RecordHeader`'s back arrow, pointing at the screen
directly above:

| Screen | Goes back to |
|---|---|
| Settings → Mailboxes, Note headings, The practice, Tax years, Website chat, Work and hours | Settings |
| Billing → the authorization record, Warrants | Authorizations |
| Today → Needs attention | Today |
| Mail → New message | Mail |
| Paperwork → Onboarding, the policy | Paperwork |
| Knowledge base → Where do I…? | Knowledge base |

With the eleven Books pages and the six record pages that already had one, all
**30 screens below a hub** have the way back.

**The check is the point, and it checks the thing that is easy to get wrong.**
`check-screens` now reads `NAV_GROUPS` for what the sidebar can already reach,
and for every other screen requires the arrow **and** that it points at the
nearest screen above - which for a record's sub-page is the record, not the list
two levels up. Checking only that `back=` appears would pass an arrow aimed at
the wrong screen, and that is the mistake that looks right until somebody
clicks it.

Both faults were put back to prove it: removing the arrow from Where do I…?
fails with *"screens below a hub with no back arrow"*, and pointing the bank
statement at `/books` instead of `/books/bank` fails with *"back arrows pointing
past the screen above"*. Both were restored.

---

## Every screen says how to get out of it

Deployed 10 Oct 2026. One component, one layout line, one check extended, two
smoke assertions. No per-screen edits.

The last pass gave the thirty screens *below* a hub's tabs a back arrow and
left the tabs themselves without one — so Billing → Hours, Communication →
Texts, Clients, Books and twenty-three others still had no way out but the
browser's own button. Now every screen has one except the hubs' landings.

**Two kinds of screen, two different answers.** A record page goes back to
something only that page knows — this client, this statement, this request — so
it draws its own arrow on `RecordHeader`. A hub's tab goes back to where the
hub opens, which the navigation already knows, so a single component in the
layout draws that one for all twenty-seven of them. That is the argument
`group-tabs.tsx` already makes for itself and it applies unchanged: one list,
one rule for which tab is current, and adding a twenty-eighth screen to a hub
should not mean remembering a twenty-eighth arrow.

`HubBack` is handed the same `nav` the tab strip is handed and decides the
current tab with the same `currentItemHref`, so the arrow and the tabs cannot
disagree about where somebody is. The arrow itself moved into `back-link.tsx`
and `RecordHeader` draws that instead of its own copy — two definitions of one
affordance is how the records and the tabs came to have different answers in
the first place (§11).

**Which screens show none, and why it had to be decided rather than assumed.**
Work, Communication and HR open on a page of cards, which is not one of their
tabs — so every tab there gets an arrow and the landing is never one of them.
Home, Billing and Admin have no such page and open on their first screen, so
that screen is the one without an arrow. Six landings: Today, My work,
Communication, HR, Authorizations, Documents.

That last part is the whole reason this needed asking. **Billing → Hours is not
its own screen** — it is `/billing?tab=hours`, the same route as Billing →
Authorizations, and the same is true of HR's Statement approvals and
Certifications, Admin's Contractors, and Communication's Website chat. An arrow
"on Hours" is an arrow on the Billing landing unless the tab decides it, and
the owner's instruction said the landing should have none. So the tab decides:
`/billing` shows nothing, `/billing?tab=hours` shows "← Billing".

**What the check can prove, and what it cannot.** `check-screens` now reads the
navigation and requires every screen to be covered by one of the two
mechanisms: 27 hub tabs from the layout, 30 records and sub-pages from their
own header, 6 landings needing none — 63 in all. It also refuses a screen that
draws a second arrow under the layout's, and still refuses one whose own arrow
points past the screen directly above.

But it reads files. It can say the layout draws the arrow; it cannot say the
arrow *arrives*, because `HubBack` is a client component reading the current
tab and whether it reaches the HTML depends on how the route renders. A missing
arrow would look exactly like a screen that is fine. So the smoke test asserts
it on the screens as served — every hub tab each account reaches, with Billing →
Hours and Communication → Texts named, and a failure if either was never
opened by anybody.

Three faults were put back to prove the check: dropping `<HubBack>` from the
layout fails with *"the layout does not draw HubBack"*; handing it a different
navigation from the tabs fails with *"the arrow can disagree with the tabs"*;
and giving Knowledge base its own arrow on top of the layout's fails with
*"screens drawing a second back arrow under the layout's"*. All three restored.

One correction to the previous entry: there are **six** hub landings, not eight.
The code has six navigation groups, three of which (Work, Communication, HR)
have a landing page of cards and three of which (Home, Billing, Admin) open on
their first screen.

### What the deployment said, and the correction

`ed315aa` deployed successfully and the arrow was there on both screens the
owner named — the smoke log reads `Billing: /billing?tab=hours has the way
back` and `Job Search: /messages/texts?tab=texts has the way back`, across 43
hub tabs.

**And the new assertion failed on two screens, both because the assertion was
coarser than the component.** It is worth writing down which, because both are
real distinctions I had not seen:

- **Purchase requests is everybody's screen.** For a role that can open the
  rest of Billing it is a tab, and gets "← Billing". For a Job Search person it
  is the *only* Billing screen they can open, so it is that role's Billing
  landing — and an arrow there would point at `/billing`, a screen they cannot
  open. Which items a hub has depends on the role, and my assertion read the
  unfiltered navigation.
- **`/billing?doc=<id>` is the Authorizations tab with a document picked**, not
  a tab of its own. No `tab` means the first tab, which is the landing, so it
  correctly shows none. My assertion string-matched the href against a list of
  landings and `/billing?doc=…` is not literally `/billing`.

So the component was right twice and the check was wrong twice — the same shape
of mistake as §11's audit and the dead-link check before it: a check that asks
a question *near* the rule instead of the rule.

**The fix is one definition, not a better copy.** `hubBack(groups, pathname,
tab)` now lives in `lib/roles.ts` and three things read it: the arrow the
layout draws, the deploy check that asserts the arrow arrived, and twenty-one
cases in `check-nav` — including the two screens that failed on production, so
the subtleties fail the build rather than being rediscovered live. Putting the
coarse rule back makes exactly those two cases fail:

    FAILED  the way back is wrong: Billing on /billing?tab=hours goes back to nowhere, not /billing
    FAILED  the way back is wrong: Job Search on /requests goes back to /requests, not nowhere

---

## Intake automation, part one: the roles and the one reader

10 Oct 2026. Migration 0180, one module moved, one classifier question added.
Groundwork for the Intake Automation Brief rather than the intake itself.

### Job Coach and Case Manager

Two roles the practice had been working around. Both see every client; neither
sees Billing's money or Admin. Case Manager is what the database already calls
'Reports' under a name that says what the person does. **Rispah is a Case
Manager** - her record and invite were already there, so only the role was set.

Job Coach is Job Search plus one thing, and that one thing is the role: logging
billable hours against a **coaching** authorization. So it is a rule in the
database and not a checkbox on a screen - the client record offers a Job Coach
only their coaching authorizations, and `service_entries`' row rules refuse the
rest however the request arrives.

**Two things about that rule were wrong before the verification caught them,
and both are the kind that would have shipped quietly.**

1. The first version asked `exists (select 1 from authorizations ...)` inside
   the policy. A subquery in a policy runs as the person being checked, so it
   reads `authorizations` through `authorizations`' own row rules - and a Job
   Coach who cannot select the row gets `false`. It refused the coaching hours
   the role exists to log. Now a `security definer` helper answers.

2. That helper was `stable`, and that was subtler. Logging coaching hours fires
   `route_entry_to_month` (0172), a BEFORE trigger that opens that month's
   child authorization and points the entry at it. So by the time the row rules
   are checked, the authorization being asked about was created earlier in the
   *same statement* - and a `stable` function reads the snapshot from the start
   of the statement, where that row does not exist. It answered "not coaching"
   about a coaching authorization. It is `volatile` now.

   This took a bisect to find: pre-creating the month child as postgres made
   the coach's insert succeed, which pointed at the child's creation rather
   than at the check.

**The "Billing (to be assigned)" seat is gone.** The brief said to reassign
anything referencing it to Melanie first - checked across all 130 foreign keys
to `staff`, and the only references were its own two HR records, its onboarding
checklist and its employment row, which went with it. Nothing of anybody
else's pointed at it, so nothing was reassigned. The migration raises an
exception rather than deleting quietly if that ever stops being true.

`verify_job_coach_and_case_manager.sql`: eight checks, including that the four
roles that already existed are unchanged.

### One reader, because mail is a second way in

`readDocument` lived inside `app/api/agent/file/route.ts`, which was right
while the agent was the only way a PDF arrived. Mail from a counselor is a
second way, and a second copy of that function would be a second answer to "is
this an authorization" - the question the whole intake rests on. So it is
`lib/read-document.ts` now and both callers use it. Nothing about the reading
changed; `check-agent-routes` holds the same rules, asked of the file that now
holds them.

**The classifier answers one more question rather than gaining a kind.** A
referral is a USOR form - 94 or 98 - or a WSA referral that names no form at
all, so `Classification` carries `referral` alongside `kind`. The kinds are
what the document inbox stores and files by, and adding one would have meant
touching that; the question intake actually asks is "does this start a case",
which is now answered by the same classifier that answers everything else.

Seven cases hold it, and the ones that matter are the noes: a USOR 95 monthly
report is not a referral, and neither is an authorization whose own text says
"this authorization follows the referral dated...". Either read as a referral
would create a client from a document that is not one.

The WSA mark is words rather than a form number, which is the weakest kind of
mark there is - so it is asked last, only of a document nothing else has
claimed, and it can never take one from an authorization or a form.

---

## Intake automation, part two: email to client to authorization

10 Oct 2026. Migrations 0181-0183, one new route, three new modules, three new
checks. Rules 1-5 of the Intake Automation Brief, and Rule 4's reply.

### Where it reads, and what it leaves alone

Only **service@zionvocrehab.com**, and no personal inbox. It turned out to need
no new permission at all: service@ is already connected, as Francis's own
Microsoft connection, with Mail.Read and Mail.Send granted. A shared-mailbox
registration is read first in case that changes, so the connection can move
without the code knowing.

Only **@utah.gov** senders are acted on. Thirteen cases hold that, and the ones
that matter are the noes: `dana@utah.gov.example.com`, `dana@notutah.gov`,
`dana@utah.gov.co`, `utah.gov@gmail.com`. A referral is the one document that
can create a client, so the cheapest way in is the one worth closing. Everything
else is left alone - not read, not recorded against anybody, nobody notified -
and **the skip is logged**, which is how somebody answers "did the counselor's
email arrive" without guessing.

### Three parts, with a boundary between each

This is the shape the codebase already had for the nightly sweep, and following
it is what kept the thing readable:

- **`lib/intake-mail.ts`** holds the mail token. It reads, hands over each PDF,
  and thanks the counselor when told to. It never sees the database.
- **`app/api/cron/intake/route.ts`** holds the database client. Per PDF it reads
  with the one reader, stores it the way the agent stores one, and asks the
  rules what it is.
- **The rules are in the database** (0182). Client created, document attached,
  task raised and notification written in one transaction - so a client created
  without the task raised cannot happen. They hand back the words to email.

That split is why the rules are testable without a mailbox, which is the whole
point: they are the part that can be wrong in a way nobody notices.

### One notification, three places

`notify_person` writes the bell row, the My day item and returns the words for
the email. All three already existed and none knew about the others.

The useful discovery was that **the My day item and the intake task are the same
row**. My day reads `tasks` for the person, open, due today or earlier - so Rule
1's "raise the intake task" and Rule 5's "a My day item" were one sentence
written twice, which is exactly what Rule 5 says. One call, one task.

It is idempotent on its reference, because the mailbox is polled: a poll that
overlaps the last one must notify nobody twice. The task is keyed on the
assignee as well as the document, because a placement authorization is
Margaret's to confirm *and* Rei's to act on - two items, not a collision.

### What the rules refuse

- **A referral** creates the client only when none is on file; attaches and says
  "re-sent" when one is; and on an ambiguous name **creates nothing** and asks.
  Two records for one client splits their authorizations, hours and forms, and
  the splitting is only noticed when a bill is short.
- Known aliases are the names of records merged away - a merge already keeps the
  old row pointing at the surviving one, so the old name is already recorded as
  another way of saying the same person. That is why there is no aliases table.
- **An authorization never creates a client.** The name on it may be a
  misspelling of somebody who exists, and a client created from it is the
  duplicate Rule 1 goes to such lengths to avoid.
- A re-send **overwrites nothing**. What is on the record was put there by
  somebody; a form is not a correction. Blank fields are filled, nothing else.

### Four things the schema and the rules disagreed about

Each of these was found by the verification refusing something that had to work.

1. **The one door had to admit the intake.** `add_authorization` is the only way
   a bill comes into being (0168) and its guard is "Admin and Billing" - the
   intake is neither, running as the service role with nobody signed in. The
   guard now also admits `filing_caller_role() = 'service_role'`, the name this
   codebase already uses for that caller. The alternative was an insert of its
   own inside the intake, which is precisely what 0168 existed to remove.

2. **An authorization must carry a rate, and the brief says not to read one.**
   `rate` is NOT NULL and an hourly authorization must carry hours. So what is
   written says nothing rather than guessing: rate 0, which is the column's own
   default and means "nobody has said", hours 0 for the same reason, and the
   note says in words that they were not read. Whether it is hourly or flat is
   *not* a guess - `billing_service_rules.billing_type` already records it per
   service. The submission gate already refuses an authorization with no amount
   and no dates, so a figure nobody typed cannot reach an invoice.

3. **A policy's subquery runs as the person being checked.** Not intake - the
   Job Coach rule in part one - but the same lesson twice in one day.

4. **`min(uuid)` is not a function**, and `tasks.source_ref` is a uuid while a
   notification's dedupe key is text. One document can be the reason for two
   notifications to two people, so those are now two separate parameters.

### The reply, and the rule it widened

Rule 4: reply "Received, thank you." from service@, one per document, a re-send
getting the same reply.

Whether a reply is owed is a fact about the record, so **the database claims
it** - `intake_record_mail` records what was decided and returns whether this
run is the one that should send. Two overlapping polls cannot both thank the
counselor.

This is the first thing in the system that sends mail without somebody pressing
Send, and `check-mail.mjs` said so: *"only app/(app)/mail/actions.ts may"*. That
rule was right until today and is now not the whole truth, so it was widened
deliberately and the new sender is held to **much less** than the old one: it
may only *reply*, only with `THANKS`, never send or forward or delete, and never
touch the database. The check asserts every one of those. A rule that is nearly
true is worse than one that says exactly what it means.

The `resolveMailbox` rule needed the same treatment for the opposite reason:
that function answers "may this person open that mailbox", and the intake has no
person. So it is held to the stricter thing - it cannot choose a mailbox at all,
only read the one it is handed.

### What holds it

- **`verify_the_intake.sql`** - fifteen checks, the brief's own list.
- **`scripts/check-intake.mjs`** - the sender cases, and that there is one
  reader, one classifier, no OCR path of its own, and no notification wording in
  the route. Proven by putting both faults back: adding `extractPdfText` to the
  route and writing "New referral:" into it each fail.
- **`scripts/check-referral-parse.mjs`** - five cases, including that the office
  is not read out of "UTAH STATE OFFICE OF REHABILITATION" (the trap the
  authorization parser fell into on real forms) and that a referral with no name
  on it says so rather than inventing one.
- Both new checks are in `prebuild`.

A side effect worth noting: `scripts/check-auth-parse.mjs` had been **dead**,
failing on a module it could not resolve, and adding an explicit `.ts` to one
import fixed it. It passes now.

### Not done in this pass

Rules 6, 7 and 8 - the missing-authorization nudge at 7 and 14 days, the
authorization-ending chase at 30 days, and Hired starting the placement clock.
They are scheduled rules rather than mail handling, and they are next.

The brief's smoke step ("Margaret's My day shows the item after a fixture
referral") is not done as written: the smoke account is read-only by design
(0120) and cannot raise a referral, and it could not see Margaret's My day if it
did. What the verification proves instead is that the item is addressed to
Margaret, open, and due the next business day - which is the day My day will
show it, since My day lists what is due today or earlier.

---

## Intake automation, part three: chasing what has not arrived

10 Oct 2026. Migrations 0184-0185, one new route, one new verification. Rules
6, 7 and 8 - the last of the brief.

Rules 1-5 were about what arrives. These three are about what does not.

### Rule 6 — a referral with no authorization

Day seven and day fourteen, and no other day. The counselor is emailed from
service@ with Margaret copied in; after the second one it is a task and no more
email, because a third identical message is nagging rather than chasing.

**Reading it as "day 7 and day 14" rather than "7 days or more" is the whole
difference on the day it goes live.** The brief says "Repeat once at 14 days
with the same text; after that, task only" - so a client who has been at
Referral for three months has had both days pass and gets the task alone. The
other reading would have emailed every counselor in the practice about every
referral ever left open. Checked against the live data before committing to it:
**22 clients are waiting on an authorization today, and 0 of them would be
emailed.** From tomorrow it chases new referrals as they age.

The date a referral arrived comes from three places that disagree, so the
earliest wins: the contact log entry the intake writes (which carries the date
off the form), the stage history's arrival at Referral, and failing both the
day the record was made.

What was sent is counted in its own table rather than read back out of the
contact log. The log is what a person reads and it says a nudge went; counting
prose is how something gets sent three times.

### Rule 7 — an authorization about to run out

Thirty days before the end date, with hours left or a flat fee not yet
submitted: Margaret gets the task and the drafted request, billing@ hears too,
and **nothing is emailed to the counselor**. That is the brief's decision and a
good one - a renewal is a conversation and the practice's side of it should not
arrive by itself.

"Still has hours remaining" is read off `authorization_economics`, which
already knows that a coaching parent's hours are logged on its months (0172).
One ending in forty-five days is left alone; one with its hours used up is left
alone however close the end date, because there is nothing to continue.

### Rule 8 — the placement starts the clock

A hire now starts four things by itself. **This reverses a deliberate earlier
decision** and it is worth saying so: the screen used to read "Create the
placement when you are ready - it is a separate step on purpose." The brief
reverses that, so a hire records its date, starts the placement on it, sets the
four-week milestone and puts the first day of work on the placement
authorization.

**Two of the four needed nothing written at all, which is the good news:**

- **Bill-by is not written.** Job Placement's bill-by anchor is already
  `first_work_day` plus 28 days in `bill_by_defaults`, and `bill_by_for`
  computes it. So the one fact recorded is the first day of work, and "start +
  28" follows from it - the only arrangement where the two can never disagree.
- **USOR 60 and 92 are already outstanding.** `form_templates` marks both
  `required_for_billing` for Job Placement and `authorization_missing_forms`
  reads that. The verification asserts it instead of writing it a second time.

The milestone is set as the match's own follow-up date and nothing more:
`sync_match_reminders` (0117) already turns that field into a task and a
calendar entry and pushes it to Outlook.

**And that is where the one real bug was.** The first version set
`follow_up_on` in a BEFORE trigger, and nothing reached the calendar. The
reason is exact: `lead_matches_reminders` fires `after update of ...
follow_up_on`, and `update of` is about **the columns a statement names**, not
about what changed. A BEFORE trigger assigning the field does not fire it. So
the milestone is now set by its own `update` statement naming the column, from
the function that runs after the hire - and the verification watches for the
calendar row rather than for the date alone, which is what caught it.

Rule 8 runs on an AFTER trigger rather than from the screen, because the brief
says "when a job match is set to Hired" - not "when somebody hires through the
client record". A hire recorded any other way starts the same clock. A hire
with no placement authorization creates none and asks Margaret for one, which
is the brief's own carve-out: an authorization is USOR's to issue.

### The mail rule, widened once more and narrowed again

Rule 6 is the second thing that sends mail without somebody pressing Send, so
`check-mail.mjs`'s rule - which part two had narrowed to "this file may only
reply, and only with THANKS" - stopped being true. It now says the thing that
actually matters: **this file composes nothing it sends.** THANKS is a
constant; the nudge's words are built in the database beside the rule that
decides a nudge is owed, and handed in.

That check was wrong twice before it was right, and both are worth recording:

1. It flagged the module's own error strings ("a nudge with no words in it") as
   composed prose. Those never leave the building. It now looks only at what
   reaches a send call.
2. The fix matched on `));` where the call ends `});`, so it found **no send
   calls at all** and passed without checking anything - and a deliberately
   composed subject and body sailed straight through. The same shape of mistake
   as the dead-link check and the back-arrow check before it. Finding no send
   call is now itself a failure.

Both faults were put back and both now fail.

### What holds it

`verify_the_chasing_rules.sql` - seventeen checks, including the three that
decide whether this is safe to switch on: a client waiting three months gets no
email, a day between seven and fourteen gets no email, and a nudge already sent
is not offered again.

`check-intake.mjs` gained two: the chase route carries the words the rules
wrote and composes none of its own, and Rule 6's nudge is the only outbound
mail in it - so Rule 7 cannot quietly grow a send.

### Scheduling

`zion-chase` runs daily and is **left active**, because its first run provably
sends nothing (22 waiting, 0 emailable). The migration prints those two numbers
as it schedules, so the decision is visible at the moment it is made.

`zion-intake` - the fifteen-minute mailbox poll from part two - is still
**inactive** and still the owner's to switch on. Its first run would reply to
mail already handled by hand, which is a different risk entirely.

### One verification had to change its mind

`verify_job_tracker.sql` asserted the decision Rule 8 reverses, in as many
words: *"ok Hired creates no placement - that stays a separate decision"*. The
suite failed on it, which is the check doing its job.

It is rewritten rather than deleted, and it says in the script why: the brief
is the later decision and it is explicit, so a hire now starts the placement on
the hire date. **The half of the old rule the brief keeps is still checked** -
a hire creates no *authorization*, because that is USOR's to issue. So the
block went from two assertions to three and still guards the part that matters
about money.

---

## The intake is on, and the first run found a gap in it

10 Oct 2026. `zion-intake` switched on by the owner. Migration 0187.

**What the first run did: nothing.** Nineteen messages looked at, nothing sent,
no client created, no authorization, no notification. Thirteen were not from
utah.gov (the practice's own domain, gmail, yahoo, three advocacy
organisations) and were left alone entirely. Four were from utah.gov with no
PDF - two invoice replies, a résumé request. Two carried a PDF that was neither
a referral nor an authorization.

The thing that had been worried about - a morning of thank-yous to counselors
for mail already handled by hand - did not happen, because the recent mail
contained no referrals or authorizations at all.

**And one of those two PDFs showed that the brief was not finished.**
`rlhill@utah.gov` sent "Fwd: Scanned image from State of Utah", read as
Unreadable: a scan with no text layer. The Timing section says "Scanned PDFs:
queue for OCR, run the rules when text is available", and only the first half
was built. A scan is stored with no text, which is exactly what
`/api/agent/ocr-wanted` looks for, so the queueing needed no code - but nothing
looked at the document again once the agent sent the text back. A referral
arriving as a scan would have been read and then left sitting, creating no
client and telling nobody.

This was reported as complete in part two. It was not.

**What it needed.** `intake_scans_now_readable()` lists documents the intake
could not read which now have OCR text, and `intake_rules_ran_late()` records
what was decided and claims the reply that was never owed while the document
was unreadable. The intake route looks at that list on every run.

Deliberately narrow: only a document the intake *could not read* is offered
again. One it read and decided was 'other' was genuinely read, and asking again
every quarter of an hour forever is work that never ends.

**The risk this created, and what guards it.** A scan decided later is a second
place the rules are asked from, and two copies of "is this a referral" is the
one thing this whole pipeline cannot afford. So the decision was lifted out of
`onePdf` into `askTheRules`, which both callers use, and `check-intake.mjs`
fails the build if the rules are called directly more than the three times that
function contains, or if there is no single function at all.

The reply went the same way. There is now exactly one `replyOwn` call site in
the system - `replyToCounselor` in `lib/intake-mail.ts` - so what an automated
reply says can be read in one place, and the check holds every reply call to
THANKS.

`verify_the_intake.sql` is seventeen checks now: a scan is offered again only
once the agent has read it, and not a third time once the rules have run.

**Noted for the owner, unrelated to the gap:** two of the four utah.gov
messages with no PDF were counselors replying about invoices (Vicki Khun - Job
Placement Invoice, Devon Driscoll - Job Development Invoice). service@ is being
used for billing correspondence as well as referrals. Harmless, since the
intake only acts on PDFs, but worth knowing.


---

## Billing unlocked — 14 October 2026

*Owner: "Billing is too locked down. Build all of this together."*

Five asks, all built. Migrations 0190–0194, and `verify_billing_unlocked.sql`
alongside them — 36 assertions, including the owner's own three.

### What was actually locked

Not the permissions. RLS has let Billing write every column of
`authorizations` since 0121. The lock was in three places nobody would have
guessed from the brief:

1. **The state machine refused `Due → Paid`.** So clearing an old item meant
   stepping it through Submitted — and the Submitted gate checks the service
   dates against the authorized period and refuses anything more than 90 days
   past its end date. Which is exactly the backlog. The gate exists to stop a
   packet going out that USOR will return; recording money that already
   arrived sends nothing.
2. **`correct_authorization` was Admin-only and handled two fields** — service
   and client. Everything else could be changed in principle and on no screen.
3. **No screen offered any of it.**

### A blocker that turned out not to be one

`ledger_period_open()` raises when an entry is dated before `books_start`, and
`books_start` is 1 January 2027. A payment recorded today looked like it would
be refused by the ledger.

It is not: `post_journal` returns null before the books open, so a payment
recorded now posts nothing and raises nothing. The ledger stays untouched
until January, which is what the owner's rule 5 asks for anyway. Tested
directly rather than reasoned about, because the whole of asks 1 and 3 rested
on it.

### What changed

**The receivable is raised on the way past.** This is the part that would have
lost money quietly. `post_authorization` debits AR at Submitted and credits it
at Paid. A record going straight to Paid never met the first, so the second
would have credited a receivable nobody raised — the trial balance would still
balance and AR would be short by the amount, silently, forever. So reaching
Paid from anything but Submitted now makes the Submitted posting first.

Nothing posts today, because the books are shut. The wiring is proven against
a temporary start date, the way 0157 did it.

**A reason is asked for at the moment the value moves,** by a trigger rather
than by the screens — because the sweeps, the imports, the agent and three
screens all write this table, and a rule that lives in one caller is a rule
the next caller does not have.

And it is asked for on a *correction*, not a first entry. Filling in a number
that was blank is recording what the paperwork says; changing a number that
was already there is a correction. That distinction is load-bearing: warrant
reconciliation writes `paid_amount` where there was none, and requiring a
reason for that would have stopped every payment the warrant reader records.

**A payment recorded by hand is not paid twice.** Clearing a months-old item
usually means a remittance with no warrant number — the stub arrives weeks
later in a scan. The warrant reader now recognises a by-hand payment with no
warrant number, claims it, and writes the number it never had onto both the
payment and the record. An exact warrant match still wins.

**Bulk clear reports per row.** Each row is its own savepoint, so one row that
cannot be priced does not take the other nine down. Six of the twenty-one open
authorizations come to nothing (hourly, no hours logged) — those are named,
with what stopped them, rather than passed over in silence.

**Clients joined the directory change log** (0192) instead of getting one of
their own. Their stage changes were kept; everything else — the counselor they
are assigned to, the billing office they are billed through, their phone
number — could change and leave no trace. Counselors have had this since 0099.

Two things made that more than adding a table name. The entity CASE ended in
`else 'Office'`, so a client would have been filed as an office — a default
branch that does not fail, it mislabels. And `LABELS` in the history component
had no client field names, so a client edit would have read "Edited" with
nothing under it: a log that looks like it is working while saying nothing.

### What the verification suite caught that review would not have

Four real faults, all found by running all 91 scripts rather than the new one:

- **`authorization_corrections.field` is a closed list** — Service, Client,
  Number, Document. A correction to a rate or an amount violated the check and
  raised. The new tests only exercised the number, so they passed;
  `verify_client_deletion.sql` found it by clearing an amount in its own setup.
- **`authorization_corrections.reason` must not be blank,** and the trigger was
  willing to write a row with no reason. Fixing that properly was better than
  widening the constraint: this is the *correction* log, and a change with no
  reason is not a correction.
- **The append-only guard broke client deletion** — the same mistake 0179
  corrected in the directory log, an append-only rule standing in front of the
  one deletion that is sanctioned. The corrections cascade off the
  authorization; the guard now lets a row go when the authorization it
  describes has already gone, which only the cascade can arrange.
- **Giving a placeholder its real number was refused.** A "(workbook)"
  placeholder has a number already there — that is what a placeholder is — so
  importing a confirmed authorization PDF stopped working. The function was
  already writing its own correction-log line with a better reason than a
  person would type, so it hands that reason over and its manual insert comes
  out. One copy of the rule rather than two racing.

### An assertion that had to be rewritten, not deleted

`verify_authorization_is_the_bill.sql` asserted that `Authorized → Paid` is
refused — the behaviour the owner has reversed. Rewritten to assert the new
rule, keeping the half that was really at stake: both ledger legs, so the
receivable cannot be credited without being debited. Then the fault was put
back and the check watched to fail (AR debited 0 times, revenue 0) before
being restored.

Worth recording: the assertion "AR nets to nothing" passed *with the fault
present*, because the AR credit still happens. The debit and revenue
assertions are what have teeth. A check sitting near the rule passes the bug
it was written for — the fourth time that lesson has come up in this project.

Three fixtures in other scripts were cutting hours or wiping an amount paid
silently, which production should no longer allow. They now say why, the way
the screen makes a person say why.

### Left for the owner

- **`client_no`, `legacy_id`, `ghl_id`, `merged_into`, `import_review`** are
  not editable. They are the practice's own numbering and the plumbing written
  by the import, the texting service and the merge. Say so if any of them
  should be.
- **`Paid → Due` is still refused.** Undoing a payment goes back through
  Submitted, which is the move the ledger reverses off.
- **A payment is recorded on Submitted or Due,** as the brief says. An
  authorization still at Authorized is set to Paid from the status control
  instead, which records the payment the same way.

---

## The USOR roster, imported — 14 October 2026

*Owner: import the published offices-and-counselors CSV into the counselor
directory, with rules.*

118 rows in, 22 offices and 100 counselors out. Migrations 0195 (room for it)
and 0196 (the data), plus `verify_usor_directory.sql` — 18 assertions.

### The decision the brief did not mention

The directory names offices by **city** — Centerville, Taylorsville, Tooele.
USOR names them by **district** — "Davis District (25)" *is* Centerville. And
63 clients and 19 counselors point at the city names as text.

So importing the roster's labels verbatim would have produced 22 offices beside
the existing 6, orphaning every one of those 63 clients from a billing office.
The city name stays the key; the district goes in a column of its own
(`usor_district`) rather than into the note, where it would have been prose.
Six offices matched existing ones by city and were filled in rather than
duplicated.

The one office that is not a city: the Center of the Deaf and Hard of Hearing,
which sits in Taylorsville and would have collided with the office already
called that. It keeps its own name.

### Three things the schema could not hold

- **An office had no phone column.** The roster's phone is the office main
  line, repeated on every row of that office. It is the office's number, so it
  is stored on the office — and no counselor's phone was touched, because
  several have their own direct lines on file and a switchboard would have
  overwritten them.
- **`offices.billing_office_id` was NOT NULL.** True of six offices that exist
  *because* the practice bills into them; false of sixteen whose CRP nobody has
  named. Now nullable, which the app already coped with — `readBillingOffices`
  maps a missing one to null and "clients with no billing office" is an
  existing filter. `verify_usor_directory.sql` asserts that a client at such an
  office gets *no* billing address rather than the wrong one, which is what
  makes leaving it empty safe rather than merely tidy.
- **A billing office carried one contact.** USOR Administration is an
  accounts-payable department: a grant manager, two financial managers, an AP
  supervisor, two purchasing agents and two accounting techs. Eight do not fit
  in one row, and seven stuffed into a notes field is seven people nobody can
  look up. New table, `billing_office_contacts`.

  The existing single-contact columns were **left alone** rather than folded
  in. Two homes for one fact is a real cost; the alternative was restructuring
  the column that decides where billing mail goes, the day after a billing
  deploy, for an import. Written down here rather than done quietly.

- And `billing_offices.billing_email` had to look like an email. USOR
  Administration publishes no group address at all, and the table already has
  `has_group_address` for exactly that distinction. Blank is now allowed on the
  same terms `contact_email` always had — empty, or real, nothing in between.
  Submission already refuses and says "there is no billing office address for
  X" rather than mailing nowhere.

### Matching, and the guesses taken back out

`directory_name_key()` reduces a name to what two spellings share: accents
stripped, brackets dropped ("Ben (William) Powers" → ben powers), gaps
collapsed, and short forms mapped to long ones. Email is tried first and is
exact — that is what catches Josh Madsen against the Joshua Madsen on file,
since they share an address.

The nickname map started with fifteen pairs and ended with four. The ones that
came out had no evidence behind them, and one was confidently wrong about a
real person: the roster's only Ben is **Ben (William) Powers at
wpowers@utah.gov**, so `ben → benjamin` would have mismatched him. Kami could
be Kamille or Kameron or Kimberly. What survived is only what this data shows:
Josh/Joshua (same email), Jenny/Jennifer (the roster annotates it), Matt/Matthew
(the Matt on file is matthewc@utah.gov), Bill/William (both forms appear).

A wrong match merges two counselors and there is no undoing it, so a guess here
is worse than no guess. The verify script asserts the four pairs collapse **and
that the discarded ones still do not** — if somebody adds them back, it says so.

### What it refused to do

- **No stored email or phone was replaced.** Four matched counselors have "No
  email published" on the roster and kept their working addresses.
- **One row disagrees** rather than being blank: Sherida Burge, roster
  `slhicks@utah.gov`, record `sburge@utah.gov`. Kept the one on file — it
  matches her current surname, and a packet sent to the wrong address is not
  recoverable by trying again. Reported, not silently resolved.
- **A matched counselor's office is never moved.** Moving one moves the billing
  office their clients bill through, which is why it has its own function and
  asks for a reason. The import *raises* if a roster row would move somebody,
  rather than choosing. All eleven were already in the right office.
- **Sallie Muir's email was not imported**: the roster prints
  `smuir@utan.gov` — utan, not utah. She is on file with the flag on her
  record.

### Found by running all 92 verify scripts

Two things the new script would never have caught:

- **`verify_billing_offices.sql` asserted that every office has a billing
  office** — the rule the owner has now overruled. Rewritten to assert the half
  that was really at stake: the six the owner mapped have not drifted, and
  nothing has *guessed* one for the sixteen since.
- **`verify_system_account.sql` caught the new table** not refusing the agent
  account's writes. One `apply_system_read_only` call — found by a check that
  sweeps every table rather than by anybody remembering.

### And a fault in my own verify script

The first `DO` block collected failures into an array and never raised them.
Eleven assertions printed "ok" while a real failure went to the floor — and one
was failing: I had asserted a billing contact named "ZZ Pay Person" would
appear in the change log, when the log correctly ignores fixture names (0179).

Same shape as the dead-link check, the back-arrow check and check-mail before
it: a check sitting *near* the rule rather than on it. Both halves are now
tried — a real name is logged, an invented one is not — and the duplicate
check was proved by inserting a second "Josh Madsen" and watching it fire.

### The report

| | |
|---|---|
| Counselors on the roster | 100 |
| matched to somebody on file | 11 — 6 by email, 5 by name |
| added | 89 |
| in the directory now | 108 (77 with an email, 31 without) |
| Vacant posts skipped | 9 |
| Offices on the roster | 22 |
| added | 16 |
| filled in (address, main line, district) | 6 |
| **needing a billing office** | **16 — nothing guessed** |
| USOR Administration contacts | 8, as a billing office |

The sixteen waiting for a billing office are flagged on the Counselors screen
where the decision gets made, not only in this report: Blanding, Brigham City,
Cedar City, Center of the Deaf and Hard of Hearing, Delta, Heber City, Logan,
Manti, Moab, Ogden, Price, Provo, Richfield, Roosevelt, St. George, Vernal.

### Left for the owner

- **Those sixteen billing offices.** Until one is set, a client at that office
  gets no billing address and submission refuses — deliberately.
- **Sallie Muir's real address**, and a glance at four more where the address
  does not obviously match the name: Kelly Anderson (`kkay@utah.gov` — the
  roster itself says "email as printed"), Lisa Poole (`loverby@`), Cristiane
  Lundgreen (`alundgren@`), JoAnne Leilua (`joanneleiua@`). Normal after a name
  change, worth checking before anyone relies on them.
- **The eight USOR Administration contacts are shown, not editable.** The brief
  asked for them to be recorded; maintaining them by hand can come when it is
  wanted.

---

## The sixteen, an upload, an alias, the green, and a staff record — 14 October 2026

Five things, migrations 0197–0200, two new verify scripts, 94 passing.

### The sixteen billing offices

Asked rather than guessed. The CRP billing offices on file are all Salt Lake
area and the sixteen districts span the state, so no mapping could be derived —
and the owner's answer was one billing office per district with the address
left blank.

Worth saying plainly, because at a glance it looks like it achieves nothing: a
packet for a client at one of these is still refused. What changed is *which*
refusal. Before, the office had no billing office at all and there was nothing
on screen to fill in. Now it bills through a named district CRP whose address
is not yet known — a row somebody can type one address into — and until they
do, submission says "there is no billing office address for X" and sends
nothing. Neither state mails paperwork to the wrong district; this one names
what is missing.

### Melanie could not upload her ID

Reproduced as her before changing anything, which is what found it. Every part
of the database path worked: she could read her employment row, insert her own
`staff_files` row and read it back. Storage was where it failed, and the error
blamed the wrong thing:

```
insert into storage.objects (bucket_id, name) values ('staff-files', …)
  -> allowed
insert into storage.objects (bucket_id, name) values ('staff-files', …) returning id
  -> ERROR: new row violates row-level security policy
```

The only difference is `RETURNING`, and `RETURNING` applies the **select**
policy to the row being handed back. The select policy was `is_admin()`. The
storage service inserts with RETURNING because it answers with the object it
made — so this was never Melanie, or Billing, or onboarding. **No role but
Admin could upload anything to that bucket**, and every one of them got an
error about a policy violation on a row they were allowed to write.

The fix is a read policy: a person may read their own folder, which is the
right rule anyway — being unable to see the ID you uploaded is how you upload
the wrong page twice. `staff_file_owner()` reads the owner out of all three
path shapes the bucket holds.

Two more faults found while in there. The insert policy was `is_active_staff()`
and nothing else, so **any member of staff could write into anybody's folder**;
narrowed to their own or an Admin's. And the delete policy's inactive-staff
freeze asked `storage.foldername(s.name)` — the *person's* name, not the
object's — so it compared "Melanie Morales" with a uuid, never matched, and
**the freeze it exists to enforce had never once applied**.

Verified across all six roles: each can upload to its own folder and read it
back, none can touch another's, an Admin can do both. Putting the Admin-only
read policy back fails the check naming exactly the five non-Admin roles.

### Rispah's alias

`staff_emails`, with `staff_by_email()` resolving a sign-in address or an alias
to one person. Her sign-in stays `rispah@zionpersonalcareagency.com`.

**One thing to know:** nothing in the CRM resolved an inbound address to a
member of staff before this. The mail sweep matches clients and counselors and
deliberately stores nothing else — "no match, no record" is the rule that keeps
the rest of a mailbox out of the CRM entirely, and widening it would have
changed what mail is stored. So the alias is recorded, resolvable and on the
screen; what it does *not* do yet is pull mail in, because there is nothing
asking the question. Say the word and I will wire it where you want it.

### The green theme

From the Zion Theme Comparison. Light is the default — white page, white cards,
green kept to the sidebar, sand the one accent. Dark makes the green the page.
Serif headings in both. Looked at both on the running app.

`check-theme` now checks **both** palettes, where it used to check one and
forbid dark mode outright. Its token parser had to start reading each block
separately: regexing the file and letting the last value win would have checked
the dark values twice and the light ones never.

It found five pairs under 4.5:1 in the comparison's palette, which is the check
doing its job:

- sand hover with green ink, 3.78:1 — the hover now lifts lighter
- muted on the sand soft fill, 4.35:1
- dark: the red on a card, 4.32:1; on the sand hover, 3.86:1
- dark: the sand focus ring against a strong line, 2.80:1

All 37 text pairs now reach 4.5:1 in both modes (lowest 4.63 light, 4.88 dark)
and edges 3:1. Breaking one value fails the build, which is where it was
already wired.

**One departure from the picture:** the comparison's sand button carries white
text. White on `#B98B5A` is 2.6:1 — it fails the same rule in the same sentence
that set it. The sand fill carries deep-green ink instead, and sand *as text*
is the darker `--accent-text`. That is the only difference, and it moves
towards the rule rather than away.

Also added `color-scheme: light dark`, without which a dark green page opens a
white calendar popup — and this app asks for a date on nearly every screen.

### A staff record an Admin can edit

Name, sign-in address, phone, role and aliases now have a form; employment,
start date and pay already had one. Every change is logged by a trigger with
who made it and whether it was somebody else's record — a trigger rather than a
line in the screen, because the sweeps and imports write these tables too. A
document can be replaced, keeping the row so whatever points at it still does.

**Not the directory log.** Clients and counselors write to `directory_changes`,
which every member of staff can read, on purpose — it is a directory. A staff
record carries pay rates and a home phone number, and the diff keeps the old
and new value of everything that moved. Putting staff in there would have put
everybody's pay in front of everybody. Separate log, Admin and the person
themselves.

### The line the owner drew, and what was on the wrong side of it

`sign_tax_form` **allowed an Admin to sign somebody else's W-9**. Its guard read
`if not (is_admin() or v_owner = current_staff_id())` while raising *"You can
only sign your own form."* The message described the rule; the code did
something else. Corrected to what the message always claimed — an Admin can
still prepare, correct, attach to and supersede anybody's form, and cannot sign
one.

E-delivery consent was also an Admin's to tick. Now a trigger refuses it —
a trigger rather than a policy because the paperwork screens write through the
service-role client in places, which bypasses RLS and not triggers.

`sign_staff_policy` was already safe and is untouched: it takes no staff id at
all, so there is no argument an Admin could pass to sign as somebody else.

Two things the verify script found while settling this:

- Once the Admin was stopped, **nobody** could record a consent — the only
  people allowed to write `contractor_profiles` were the only ones forbidden to
  write that column. An earlier draft added a function for the contractor;
  `verify_1099.sql` knew that `set_e_delivery_consent()` had existed since the
  1099 work, so the duplicate was dropped rather than shipped.
- The guard has to be about *granting*, not clearing. Recording a consent
  somebody did not give misrepresents them; recording that we do not have one
  means their 1099 goes on paper, which is the safe fallback. An Admin may
  always take it off and never put it on.

### What the suite caught that the new scripts did not

- `verify_system_account.sql` caught both new tables not refusing the agent
  account's writes — a sweep over every table, twice.
- `verify_1099.sql` caught the consent deadlock.
- `verify_tax.sql` asserted that nobody but an Admin could fetch staff
  paperwork bytes — including the contractor whose W-8BEN it is. That is the
  old rule, and the one that broke the upload. Rewritten to keep the half that
  matters: a *colleague* still cannot.
- `verify_inactive_staff.sql` checked the freeze by looking for the word
  "foldername" in the policy's text — and passed for the wrong reason, because
  the word was there inside the subquery that never matched. Now it checks the
  effect.
- `verify_billing_offices.sql` asserted every office has a billing office, the
  rule being overruled; rewritten to assert that no district was attached to a
  Salt Lake CRP it has no relationship with.

---

## A theme switch, and Rispah's two addresses — 14 October 2026

### The switch

Light / Dark / System in the avatar menu, System the default, saved per person
like the sidebar width, applied on the click.

Two places hold it, for two different jobs:

- **`staff_prefs`** is the record — theirs, per person, what the menu reads to
  show which is chosen, and what follows them to another machine.
- **A cookie** is how the page is painted. The root layout reads it and stamps
  `data-theme` on `<html>` before anything renders, so somebody who chose dark
  never sees a white page flash first.

Reading the preference in the root layout instead would mean a database call on
every request including the sign-in screen — the sort of thing that took
production down on the 14th. An inline script would have been the other way
round the flash; a cookie read needs no script at all.

**System is the absence of both.** No row, no cookie, and the stylesheet falls
through to `prefers-color-scheme`. The default is default by having nothing
stored rather than by storing the word.

The click stamps the attribute before the server is told, so the screen turns
over immediately — every colour is a token and the tokens are defined against
that attribute. If the write fails nothing is undone: the person asked for dark
and has dark; what they lose is it being remembered, and telling them their
theme did not save while they are looking at the theme they chose would be a
worse screen than the one they asked for.

`color-scheme` moved into tokens.css and now follows the choice rather than
only the machine — otherwise somebody on a dark machine who picked light gets
a dark calendar popup on a white page.

**Verified all three states on the running app**, which is where the three-state
bug usually hides:

| machine | choice | stamped | page | color-scheme |
|---|---|---|---|---|
| dark | Light | `light` | white | `light` |
| — | Dark | `dark` | `#44594F` | `dark` |
| dark | System | none | `#44594F` | `light dark` |

And stamping the attribute with no reload flips the background, which is what
the button does.

`check-theme` needed a new distinction: **defining** a palette and **applying**
one are different things. A palette can only be written in CSS, so a stylesheet
other than tokens.css naming the theme still fails. A component naming it is
stamping the attribute, which has to live somewhere — so the two files allowed
to do that are listed by name, and a third appearing is worth a line in a
review.

### Rispah

Both halves of the record were **already right** and this says so rather than
changing something to look busy: `staff.email` is the PCA address and the Voc
Rehab one went on as an alias in 0199. The migration asserts it.

**Her invite went to the PCA address**, not the Voc Rehab one — so the
conditional in the ask does not apply and no dual sign-in was built. Since the
Voc Rehab address is an alias of that same mailbox, the invite landed in the
right inbox either way. She has not accepted it yet (sent 10 Oct, never
confirmed, never signed in).

**Mail to either address was already attributed to her**, and it is worth being
precise about why: attribution is by mailbox, not by address. `syncStaffMember`
sweeps one person's mailbox with that person's own token and writes their
`staff_id` on every row it keeps; staff addresses are never matched against
anything. Two addresses on one mailbox are one person's mail whichever one a
message was sent to.

What did not hold is which address Exchange calls primary. Graph answers `/me`
with whatever is configured, and for her that could be either. The CRM stored
it and compared it with nothing — so if Graph had reported the Voc Rehab
address, there would have been a connection under an address nobody had
recorded as hers, and `staff_by_email()` would have said it reaches nobody.

So connecting a mailbox now records its address as one of the connecting
person's, if it is not already known: the CRM learns the alias from Exchange
instead of waiting for somebody to type it. And if that address is already
**somebody else's**, it refuses by name — that case means a person connected a
mailbox that is not theirs, and every message swept out of it would have been
filed under the wrong name. The dashboard says so plainly rather than as a
Microsoft error, because Microsoft did nothing wrong.

### Noted, not touched

`verify_messaging_load.sql` sits exactly on its own budget: the unread count is
allowed 250 ms and measures about 252 alone, so it passes or fails depending on
how busy the database is — 1047 ms when run at the end of the full suite. I did
not change messaging and have not re-tuned it, because quietly raising a budget
to make a check green is how a check stops meaning anything. It needs either
headroom or an isolated measurement, and which one is the owner's call.

---

## The messaging budget stands — 14 October 2026

*Owner: keep the 250 ms budget, measure best-of-three, run it before the rest
of the suite. If best-of-three still exceeds 250 ms, report it rather than
raise the budget.*

**There is no slowdown to report.** The unread count comes back in 88–99 ms,
measured at the front of three separate full-suite runs, against a budget of
250. The same measurement was 252 ms alone and 1047 ms at the end of the suite
before this. The query was never the problem: the first-run cost and ninety
rollback-heavy scripts ahead of the stopwatch were.

Two changes, neither moving the line:

- **It runs first.** Order here is the filename — the suite is a glob, which is
  also how `verify_zz_no_fixtures.sql` comes last — so the file is
  `verify_0_messaging_load.sql`. A digit rather than `aa`, because
  `verify_1099.sql` exists and a digit sorts ahead of a letter: `aa` would have
  put it second and looked like it had worked.
- **Best of three.** Each of the three queries is timed three times and the
  fastest kept. The first run of anything pays for a cold cache and a cold
  plan. The row counts are still checked on every one of the three, so the
  repetition buys a better clock and gives up no correctness.

The assertion still fires: tightening the budget to 1 ms fails all three, and
the message names best-of-three so a failure cannot be read as a blip.

---

## The revocation check signed out the deploy check — 15 October 2026

The `.gitignore` commit failed smoke: eighteen Billing screens passed, then
every screen after them redirected to `/login`, and production rolled back to
the previous deployment. A `.gitignore` change cannot do that, and it did not.

The clean cutover is what names it. Static files kept working — they sit
outside the middleware matcher — while every gated screen after a point was
refused. That is a session dying mid-run, not a permission.

The cause is the revocation check added on the 14th:

```ts
if (asked !== "timeout") revoked = !asked.data.user;
```

under a comment promising *"on a failure or a timeout the request goes on"*.
Both could not be true. A thrown error and the timeout did go on; an answer of
`{ data: { user: null }, error: AuthApiError }` — what the Auth service returns
for a token it will not vouch for, including one whose refresh token has been
rotated out from under a client — set `revoked` and signed the person out.

The same class of fault as `sign_tax_form` the day before: **a guard whose
comment described the rule and whose code did something else.**

It needs the refresh to land inside the one-minute window, so it bites
sometimes and not others — which is why the identical middleware passed three
deploys earlier the same day.

**The asymmetry decides the fix.** Answering "revoked" when we only failed to
ask signs out somebody who is working, which is an outage. Answering "not
revoked" when they really were revoked costs a minute — and `requireStaff()`
independently refuses anybody without an active staff row on every page load,
so deactivation still takes effect at once.

So only a clean "there is no such user" counts now; an error of any kind leaves
the request alone. This makes the check quiet by design: it will miss a
sign-out elsewhere that the Auth service reports as an error rather than as an
empty user. That is the trade, made on purpose rather than by accident, and the
constant's own comment now says so instead of promising the opposite.

**Not changed, and worth the owner knowing:** `scripts/smoke.mjs` captures its
cookies once at sign-in and never stores the ones it is sent back, so it holds
a refresh token that can go stale under it. A browser does not behave that way.
That made this fault much likelier to show up there — but the fault was real
and could reach a person through an ordinary concurrent-refresh race, so the
middleware is fixed rather than the harness quietened.

---

## Files on a client, and Clients on the sidebar — 15 October 2026

Migration 0202, `verify_client_documents.sql` (15 assertions), and the smoke
harness taught to keep its cookies.

### The harness, first

`scripts/smoke.mjs` snapshotted its cookie jar once at sign-in and sent that
same string for the rest of the run, ignoring everything the server sent back.
It now applies `Set-Cookie` from every response — additions, rotations and
removals — the way a browser does, so a refresh token that rotates mid-run
cannot fail a run on its own. One jar for the process, emptied when a different
account signs in, because two accounts sharing a jar would send the first one's
session with the second one's requests.

The parsing was exercised against chunked Supabase cookies, a rotation, a
`Max-Age=0` deletion, a past `Expires`, and a malformed line.

### Most of item 1 already existed

`attachments` is the table, `client-files` the bucket, and the agent, the
authorization confirm queue and Admin → Documents already read these rows. The
upload, download and delete actions were there. Four things were not:

- **Two dates.** `created_at` is when somebody uploaded it, which is not the
  date on the paper — sorting by it puts a form signed in March under a scan of
  it made in October. `document_date` is the document's own, defaulting to
  today and editable; existing rows backfilled from `created_at`.
- **A fingerprint.** The owner asked for the same dedupe the document store
  has. `attachments` had `unique (storage_path)`, which dedupes the *path* —
  and every upload gets a fresh timestamped path, so the same scan uploaded
  twice landed twice. It now carries `sha256`, computed in the browser where
  the bytes already are, unique per client. Partial, so rows predating it do
  not collide: a null means nobody asked, not that it is unique.
- **No update policy at all**, so a name could not be corrected after upload.
  Admin or the uploader now, the same test delete already used.
- **A log**, for adds, edits and removals.

### The reversal worth naming

The client record said, approvingly: *"Restricted documents are filtered out by
RLS, not here — a staff member without access does not learn that they exist."*
The owner reversed it. What is gained is that a colleague can tell a client
with nothing on file apart from one whose file they cannot see, so they ask
instead of uploading a second copy. What is given up is that the existence of a
restricted document is itself now visible — a guardianship order on a file says
something by being there.

The redaction is a **view**, not a screen, because a screen that filters is a
screen somebody forgets to write. `client_documents` hands back the row with
its name, note, type and path blanked and `can_open` false. The table still
refuses the row outright, so only the view softened and the bytes did not —
asserted both ways.

**The type is redacted with the name.** "Guardianship document" says precisely
the thing the restriction exists not to say. The date survives: a date alone
tells nobody anything and it keeps the list in order.

### A three-way drift, found on the way

The category list was written out three times — in the upload action, in the
files tab, and as a check constraint — and they disagreed: the database allowed
**Guardianship document** and neither screen offered it, so a guardianship
order could be filed by the agent and not by a person. One `DOCUMENT_CATEGORIES`
now, matching the constraint.

The add-file form was extracted so the client record and the "+" share one
control rather than two copies of the fingerprint, the size limit and the
restricted rule. From the "+" the restricted box is off and says where to go
instead of claiming the person is not allowed — that screen knows which clients
they may restrict for and the modal does not.

### Clients on the sidebar

It was a tab inside Work: the practice's central record, one level down behind
a hub you had to know the name of. Now its own group between Home and Work,
one item, so the sidebar draws a single button straight to the list. **Not
duplicated in Work** — two tab strips offering the same screen is what §11 says
to stop doing. Work gave up the people icon it was borrowing and took the
checklist.

`/clients` is that group's landing, so it carries no back arrow, like the other
six landings; `check-nav` and `check-screens` were updated to expect seven.
Role limits did not move: they live on the screens and in the database.

### What the suite caught

`verify_records_request.sql` refused the new log: a table holding client data
must be in the records bundle or skipped **with a reason**. It is skipped, and
the reason names the tension rather than burying it — the documents themselves
are disclosed, and `access_log` is in the bundle, so "the practice's own
handling is disclosable" is already the house position for *reads*. Extending
it to writes is the practice's call, not a thing to settle while adding an
upload button. Nothing is lost by waiting: the rows are kept and append-only.

### Left for the owner

- **Restricted access is Admin, Intake & Client Reports, and the assigned
  staff member.** The brief said "Admin and the staff assigned", which would
  drop Reports. I did not narrow it — that would take access away from a role
  that has it today, across every restricted file already on record. Say the
  word if Reports should lose it.
- **The smoke assertions need accounts.** Job Coach and Case Manager sign-ins
  are not configured, so those two print a note rather than running; Billing
  runs. The restricted check runs for any role whose account exists and which
  has a document it may not open.

---

## Some documents are restricted before anybody decides — 15 October 2026

*Owner: default Restricted on for ID, medical/psychological, guardianship/legal
and financial; the uploader can un-tick it; log when they do.*

Migration 0203, six more assertions in `verify_client_documents.sql`.

### Three of the four did not exist

The client document types were Signed USOR form, Work schedule, Authorization,
Signed intake, Employer verification, Invoice, Guardianship document, Other.
Of the four kinds named, only guardianship was among them — there was no way
to say a document was somebody's ID, or medical, or financial, so the
instruction would have been inert for three of its four cases. **Identity
document**, **Medical or psychological** and **Financial document** are new.

### Invoice is not "financial"

The nearest existing type to "financial" is Invoice, and it is the wrong one.
There are **130 invoices on file and none restricted**: they are what the
practice bills USOR, not a client's bank statements. Defaulting them to
restricted would hide routine billing paperwork from Billing staff who are not
the assigned worker — which is most of them.

So "Financial document" is its own type, for the client's own money — a
benefits letter, a bank statement, a representative-payee record — and Invoice
stays open. The one place this departs from a literal reading of the brief,
and it departs towards what the brief is for.

### The list is a table now

It was written out three times before yesterday; 0202 brought it to a constant
and a check constraint. That was still two, and the database now needs to know
something a constant cannot carry — *which types are sensitive* — because the
log has to fire however a row arrives, not only when it comes from the form.

So `client_file_categories`, like `staff_file_categories` already is for the
other side of the house, and the check constraint becomes a foreign key to it.
The screens read it, the form reads it, the trigger reads it. Adding a type is
a row rather than a deploy. The keys are the strings already on 770 documents
and are not renamed; only the label changes — "Guardianship document" shows as
"Guardianship or legal document", because the heading was guardianship/legal
and a court order about anything else belongs there too.

**Guardianship document had zero rows** — allowed by the constraint, offered by
no screen. That was yesterday's drift, and it is now reachable.

### A hole this closed

From the "+" I had hard-coded `canSeeRestricted={false}`, on the grounds that
the modal does not know which clients a person may restrict for. Harmless
while the switch started off. Not harmless now: an ID added from the "+" would
have defaulted to restricted, found the switch disabled, and gone up
**unrestricted** — the one outcome the default exists to prevent.

So the modal asks. `clients_i_can_restrict()` answers once, calling
`can_see_restricted()` rather than restating what it means.

### The default, and declining it

The switch follows the type until somebody moves it: choosing a different type
sets it to that type's default again, and touching the switch stops that —
at that point the person has said what they want and the form should stop
arguing. A warning appears where the decision is being made rather than in the
small print underneath, because somebody turning this off for an ID should see
what it means while their hand is on it.

Declining it is written down by the trigger, as its own key in the log, so it
can be looked for rather than inferred later by joining to a category list
that may have changed its mind since. Three cases are asserted: an ID filed
open is recorded, an ID filed restricted is not (it is a document, not a
decision), and an invoice filed open is not reported at all.

Un-restricting an existing file was already logged — `restricted` has been a
watched field since 0202 — and still is.

### Left for the owner

- **Signed intake is not in the default-on set.** It is not one of the four
  named, so I did not add it. The upload screen's own guidance has always said
  to restrict anything carrying disability or intake detail, and a signed
  intake is the example it gives — so it is a candidate. One row to change.
- **Nothing was applied retrospectively.** The 770 documents already on file
  keep whatever restriction they have; this changes what a new upload starts
  as. The 106 restricted ones are all Signed USOR forms.

---

## A signed intake starts restricted — 16 October 2026

*Owner: yes, add Signed intake to the default-restricted set.*

Migration 0204. One row: `restricted_by_default = true` where the key is
`Signed intake`. The set that starts restricted is now Financial document,
Guardianship document, Identity document, Medical or psychological, Signed
intake, and `verify_client_documents.sql` asserts exactly that string.

This closes a gap the upload screen had been pointing at on its own. Its
guidance has always read "tick restricted for anything carrying disability,
medical or intake detail — a signed intake or a USOR 94". A signed intake was
the example it gave while being the one type the default did not cover.

Nothing retrospective: the signed intake already on file keeps what it has, and
this decides what the next one starts as. Suite green at 95.

---

## Stress test — 16 October 2026

*Owner: stress test, report only, change nothing yet. Six areas. Findings
ranked by what a staff member would hit first, with what happens today and what
it should do. Proposed fixes here, then wait.*

**Nothing in this entry is a change.** No migration, no code, no deploy.

### What this test is, and is not

The brief asked for a throwaway branch seeded with 500 clients, 2,000
authorizations, 20,000 service-log hours and 5,000 documents, with every list
and the Home page timed for every role at that size.

**That measurement did not happen, and no number below is one.** Three routes
were tried and all three closed:

1. Seeding inside a `begin; … rollback;` transaction on the production instance
   — the technique `verify_0_messaging_load.sql` already uses, chosen because a
   branch runs on its own compute and a timing from it describes that machine
   rather than this one. Declined: it writes to a shared resource. That is the
   right call and I am not arguing with it.
2. Read-only timing of the same queries at today's size, with RLS applied by
   setting the role and the JWT claims per staff member. Also declined.
3. A Supabase branch, as originally asked. Branching is not set up on the
   project; starting one is a billable, several-minute operation, and that is
   the owner's call rather than mine.

So **part 1 below is read off the queries, not off a clock.** The query shapes
are facts; the consequences at the brief's size are reasoned from them. Where I
say a thing scans 20,000 rows per authorization, that is arithmetic on the SQL,
and it still wants a stopwatch before anybody sizes a fix.

One number that is worth having by itself: **`service_entries` has 0 rows
today.** Nobody has logged an hour yet. Every hours finding below is therefore
invisible on the current database and arrives with the first week of real
logging. Today: 97 clients, 162 authorizations, 770 documents, 281 job
matches, 298 tasks.

Parts 2 to 5 are read off the code and, where a claim could be tested locally,
tested. Part 6 is partly proven and partly not; it says which is which.

---

### 1. Three of the four phone tabs, and three sidebar headings, bounce to Home

**The first thing anybody hits, on any role, at any data size, today.**

`/work`, `/communication` and `/hr` are the hub landing pages — the card pages
a group opens on. They are reachable by **nobody**:

```
/work            Work           reachable by: NOBODY
/communication   Communication  reachable by: NOBODY
/hr              HR             reachable by: NOBODY
```

That is `canReach` called for every role in `ROLE_NAMES`, not an inference.
`canReach` tests the pathname against `reachableFor(who)`, which is
`navFor(who).flatMap(g => g.items)` — nav **items**. A hub is a property of
the **group**, so no hub is ever in that list, and the layout gate in
`app/(app)/layout.tsx` redirects every one of them to `/dashboard`.

Both navigations link straight at them:

- `app/(app)/bottom-bar.tsx:38` — the phone bar, `href={g.group.hub ?? g.items[0].href}`,
  over the four main keys `dashboard, work, inbox, hr`. **Three of the four
  phone tabs go to a page the gate refuses.**
- `app/(app)/nav-links.tsx:50` — the sidebar group heading, same expression.

What happens today: tap **Work**, **Communication** or **HR** on a phone, or
click those headings in the sidebar, and you land on Home. Silently — a
redirect, not an error.

What it should do: open the hub's cards.

**Why the check passed.** `scripts/check-nav.mjs:149` asserts a hub has a page:
`if (g.hub && !stat.has(g.hub)) fail(...)`. It asks whether the *file exists*.
The rule is whether *somebody can open it*. Line 61 then excludes hubs from the
orphan sweep (`!hubs.has(r)`), so nothing else looks at them either. This is the
same failure this project keeps meeting: a check that asks a question near the
rule passes the bug it was written for.

A stale comment points the same way. `lib/roles.ts` still says the group
addresses "redirect to their first screen (next.config.mjs)". They do not —
`next.config.mjs` has no entry for `/work`, `/hr` or `/communication`, and
`hub-page.tsx` renders real card pages. The comment describes a design that was
replaced.

**Proposed fix.** Include hubs in reachability: have `reachableFor` (or
`canReach` directly) accept a group whose visible items are non-empty as
granting its own hub. Then extend `check-nav.mjs` to assert, for every group
with a hub, that at least one role reaches it and that every role who sees the
group reaches it — and put the fault back first: break `canReach` for hubs and
watch the new assertion fail before trusting it.

---

### 2. Billing to Hours fetches every service entry ever logged

`app/(app)/billing/page.tsx:75`

```ts
tab === "hours"
  ? supabase.from("service_entries")
      .select("id, auth_id, date, hours, non_billable, notes, primary_code, secondary_code, staff_id")
  : …
```

No `.eq()`, no date window, no `.limit()`, no `.range()`. Every row, every time
the Hours tab opens, serialised into the server-component payload.

Today that is 0 rows and instant. At the brief's 20,000 it is 20,000 rows of
nine fields — on the order of two to four megabytes per page load, before React
renders any of it. The tab is Billing's own and Billing opens it many times a
day.

What it should do: a month at a time, or the authorizations on screen, with
paging — the screen only ever shows a period.

**Proposed fix.** Filter to the selected period and the live authorizations,
and page. The month is already the unit everywhere else in billing.

---

### 3. The working list re-scans every logged hour twice per authorization

`public.billing_worklist()` (0177) is a plain `stable` SQL function over
`authorizations`, and for **each row** it calls two things:

- `public.authorization_amount(a.id)` — a correlated
  `select sum(e.hours) from service_entries e where e.auth_id = a.id`.
- `cross join lateral public.authorization_attention(a.id, p_today)` — which
  sums `service_entries` **again**, this time joined to `authorizations` on
  `c.id = coalesce(a.parent_id, a.id) or c.parent_id = coalesce(a.parent_id, a.id)`.
  An `OR` across a join is the classic shape that stops an index being used, so
  this is a scan rather than a lookup. It also runs two more scalar subqueries
  per row against `org_settings` (`stale_soon_days`, `stale_grace_days`).

At the brief's size, minus Paid and Closed, call it roughly 1,500 live rows,
each touching a 20,000-row table twice. The arithmetic lands in the tens of
millions of row-touches per call. That is comfortably past one second, and it
is not a close call — but it is arithmetic, not a measurement.

It runs in three places, not one:

- `app/(app)/billing/page.tsx:66` — the Billing page itself. Expected.
- `app/(app)/dashboard/page.tsx:313` — `billing_needs_action()`, which is
  `count(*)` over the whole worklist, on **Home**, for Admin and Billing.
- `app/(app)/clients/[id]/page.tsx:570` — the client record's Billing tab calls
  the **entire** worklist and then `.filter(w => w.client_id === id)` in
  JavaScript to show one client's handful of rows.

The alerts badge is *not* in this set, and that is worth recording: `getAlerts`
reads the `notifications` table with `.limit(50)`, generated nightly. That part
was built right.

What it should do: compute the hours once, set-wise, rather than per row; and
the client record should ask for one client.

**Proposed fix, in order of payoff:**

1. Give `billing_worklist` an optional `p_client uuid` and have the client
   record pass it. Smallest change, removes a full scan from every client
   record view.
2. Replace the two per-row hour sums with one aggregate joined in — a single
   `group by` over `service_entries` against the authorization family, computed
   once per call instead of once per row.
3. Give `billing_needs_action` its own narrow count rather than counting rows
   of the full worklist, or read the nightly `notifications` table, which
   already knows what needs attention.

Each of these is a candidate for a `supabase/verify_*.sql` that asserts the
figures are unchanged — the risk in (2) is arithmetic drift, and the existing
`verify_authorization_is_the_bill.sql` is the model.

---

### 4. The Clients list and Home load every client, and the whole activity union

Two separate things, same cause.

**Home** — `app/(app)/dashboard/page.tsx:88` selects every client, ordered by
name, for every role on every load. No limit.

**The Clients list** — `app/(app)/clients/page.tsx:67` fetches every matching
client with no `.limit()` and no paging, then sorts, free-text searches and
filters in memory. Its own comment is honest about it: "at this caseload it is
cheaper and far clearer to finish the job in memory". That was true at 97
clients. It is a decision with a shelf life, and Clients became a main sidebar
tab for every role yesterday, so every role now loads it routinely.

Alongside it, on the same page:

- `client_last_activity` (line 93), with **no narrowing at all** — not even to
  the clients being displayed.
- every row of `lead_matches` (line 108).

`client_last_activity` (0094) is the one that grows worst. It is a **twelve-branch
`UNION ALL`**, fully materialised and then grouped by client, over `notes`,
`client_stage_history`, `lead_matches ⋈ job_leads`, `tasks`, `forms`,
`contact_log`, `placements`, **`service_entries ⋈ authorizations`**,
`calendar_events`, `mail_log`, `sms_messages`, and `payments ⋈ authorizations`.
It is `security_invoker = true`, so each of those twelve tables has its RLS
predicate evaluated as the reader — correct for privacy, and the reason this
cannot be waved away as a cheap scan.

What it should do: ask for a page of clients, and ask for last-activity only
for the clients on that page.

**Proposed fix.** Paginate the list (the database already applies most of the
filters; the in-memory ones are the sort by counselor and quiet-since), and give
`client_last_activity` a companion function taking a client-id array — the shape
`client_next_actions_for` already established when it replaced the N+1 on the
caseload. Then Home asks for the tiles it shows rather than the whole roll.

---

### 5. Two people logging hours at once can overdraw the authorization

`public.check_entry_hours` (0002, rescoped by 0171) is a read-then-check with no
lock:

```sql
select coalesce(v_carried, 0) + coalesce(sum(e.hours), 0) into used_hours
  from public.service_entries e
 where …;
if used_hours + new.hours > v_total then raise exception …
```

`v_total` comes from the root authorization, which is never locked — no
`select … for update`, and the default isolation level is read committed. Two
coaches logging against the same authorization in the same moment both read the
same `used_hours`, both pass, and both insert. 58 of 60 hours used, two entries
of 1.5, and the authorization ends at 61.

That matters more here than a generic race would: hours past the authorized
total are hours the practice cannot bill USOR for, discovered at submission.

0171 did fix the scope — it counts across the coaching parent and all its
months, and uses the root's total, so the guard and `authorization_attention`
now agree. The lock is the remaining half.

What it should do: refuse the second entry, exactly as it refuses the first one
that would exceed.

**Proposed fix.** Take `select 1 from public.authorizations where id = v_root for update`
at the top of the trigger, before the sum. It serialises only entries against
the same authorization family, which is the contention that has to be
serialised anyway. A `verify_*.sql` for this needs two sessions, which the
suite does not have — so the honest check is the lock's presence plus the
existing over-cap refusal, and the race itself recorded here as reasoned rather
than reproduced.

---

### 6. A doubled cron sends the same client the same text twice

`lib/sms.ts:217` — `sendScheduledTexts` selects `status = 'Scheduled'` rows due
now (`.limit(100)`), sends each, and **then** deletes the row. There is no
claim. Two overlapping runs — Vercel cron is at-least-once, and a manual `curl`
alongside the schedule does it too — both select the same rows and both send.
The client gets the message twice; the second run's delete is a no-op and it
still reports a send.

`app/api/cron/messages-digest/route.ts:64` has the same shape at lower stakes:
send, then `messages_digest_sent`. A double fire is two digest emails to staff.

Everything else about the crons is sound and worth recording: all eight routes
check `CRON_SECRET`, and `generate_notifications` is genuinely idempotent —
`on conflict (dedupe_key) do update` (0170), which is why a doubled `notify` is
harmless.

What it should do: send once.

**Proposed fix.** Claim before sending:
`update sms_messages set status = 'Sending' where id = ? and status = 'Scheduled' returning *`,
and send only if a row came back. The conditional update is the lock. Same for
the digest: mark through-seq first, send after, and let a failure re-open it.
A `pg_try_advisory_lock` around each job would also stop two runs overlapping
at all, and is the smaller change if the per-row claim looks invasive.

---

### 7. A 25 MB staff upload is refused before any of our code runs

This is Melanie's failure from 30 September, still live on a different path.

- `app/(app)/admin/staff/document-actions.ts:10` — `MAX_BYTES = 25 * 1024 * 1024`
- `app/(app)/paperwork/onboarding/actions.ts:16` — the same
- `next.config.mjs:38` — `serverActions: { bodySizeLimit: "25mb" }`

The promise and the limit are **exactly equal**, and the request body is bigger
than the file it carries: multipart boundaries, headers, the other form fields.
A genuinely 25 MB document is refused by Next before the action is entered, so
the screen's own friendly message is unreachable and what the person sees is
"Application error: a server-side exception has occurred" — precisely the
symptom `scripts/check-upload-limits.mjs` was written to prevent.

**Why the check passed.** It compares `if (value > bodyLimit)`. Strictly
greater. 25 MB is not greater than 25 MB, so it passes, while the real question
is whether the promise *plus encoding overhead* exceeds the limit.

What it should do: accept a 25 MB file, or promise less.

**Proposed fix.** Raise `bodySizeLimit` to `"30mb"` and change the check to
require headroom rather than equality — compare against roughly 90% of the body
limit and say so in the failure text. Then put the fault back: set the limit
equal again and watch the check fail.

The client-file path is clean by contrast, and the contrast is the point: that
upload goes browser-straight-to-storage, the bucket limit is 52428800 (0073),
and `add-file.tsx:10` is `52428800`. Identical, with no body in between to add
overhead. A 50 MB client file works; 50.1 MB is caught in the browser with a
sentence that tells you what to do.

---

### 8. A wrong-year date is stored without complaint

Date validation is `/^\d{4}-\d{2}-\d{2}$/` (`files/actions.ts`, twice). It
accepts `0226-03-14` and `9999-12-31`. The database has essentially no date
sanity either — a sweep of the migrations finds one range constraint in the
whole schema, `staff_personal_dob` (0100), between 1900-01-01 and `current_date`.
Authorization `start_date`, `end_date`, `received_on` and `stale_date` have
none.

What happens today, on a slipped keystroke:

- a year in the past (`0226`, `2026` typed as `0226`) makes `stale_date` long
  past, so `authorization_attention` reports it blocked or expired forever and
  raises an alert nobody can clear by doing the work;
- a year in the future (`2062`) means `bill_by` never arrives, so it never falls
  Due and quietly never gets billed.

The second is the expensive one, because nothing complains.

What it should do: refuse a date outside a sensible window at the point of
entry, and say which date and why.

**Proposed fix.** One shared validator — a date must be within, say, 1990 to
five years ahead — used by every action that takes a date, plus check
constraints on the authorization date columns so it holds however the row
arrives. That is the lesson 0203 already applied to document categories: the
rule belongs in the database, because a copy in TypeScript is the one that
drifts. A `verify_*.sql` asserting a year-0226 authorization is refused is
straightforward.

---

### 9. There is no degraded mode when Supabase is slow

The middleware is bounded, and that was the fix for the 504
`MIDDLEWARE_INVOCATION_TIMEOUT`: both session calls sit inside a
`Promise.race` against `SESSION_TIMEOUT_MS`, and a timeout leaves the request
alone rather than treating no-answer as an answer.

The pages have nothing of the kind. No page server component sets
`maxDuration`, and no page query has an `AbortSignal` or a race — the only
`maxDuration` exports in the codebase are on API routes and crons. Home fires
roughly fifteen queries in one `Promise.all`. With Supabase slow or down for ten
seconds, every one of them hangs and the page runs into the platform's own
function limit, so what a staff member sees is Vercel's error page, not
anything this app wrote.

What it should do: say "the database is not answering, try again in a minute",
and where a tile cannot load, render the page without that tile.

**Proposed fix.** A shared timeout wrapper around page queries, with tiles that
can fail independently rendering an inline "could not load" rather than taking
the page down. The middleware's `Promise.race` is the pattern to copy — it is
already written and already proven by that incident.

Mail and email handle their own outages well and should be left alone:
`lib/email.ts` returns a result instead of throwing, so a Resend rejection
reaches the caller as text it can show; `lib/mail-access.ts` turns an expired
Outlook refresh token into `reason: "expired"` with "The Outlook connection
needs reconnecting." One rough edge only — when Microsoft supplies its own
error, the raw `AADSTS…` string is what reaches the person instead of that
sentence.

---

### 10. A stale edit form overwrites, quietly but recoverably

Two people editing the same authorization: both saves go through
`edit_authorization` (0190), which does take `select … for update`, so there is
no torn write. And it is a compare-and-set per field — `if v_svc is not null and
v_svc <> v_auth.service_type` — not a blind overwrite of the whole row.

What that leaves is last-writer-wins across the round trip. A opens the form,
B changes the service type, A saves with the value A loaded, and B's change is
reverted. Every change is logged with who made it and the reason the function
insists on, so it is visible and recoverable afterwards — but nobody is told at
the time.

What it should do: tell A the record changed while the form was open, and let A
decide.

**Proposed fix.** Send the record's `updated_at` as a hidden field and have
`edit_authorization` refuse when it no longer matches, with a message naming who
changed it. Cheap, and the correction log already holds everything the message
needs.

---

### 11. Smaller things, recorded rather than ranked

- **A 50 MB upload is hashed in the browser.** `add-file.tsx:95` does
  `crypto.subtle.digest("SHA-256", await file.arrayBuffer())` — the whole file
  into memory at once. The comment is right that hashing server-side would
  defeat the direct upload, but on the Android phone this project already has
  history with, a 50 MB `arrayBuffer` is a plausible tab crash. Streaming the
  hash in chunks would cost little. The fallback is already graceful: no
  `crypto.subtle` means an empty fingerprint and an upload without dedupe.
- **Search does not fold accents.** The Clients free-text filter is
  `name.toLowerCase().includes(needle)`, so "Nunez" does not find "Núñez".
- **Two different sort orders for one list.** Home orders by name in Postgres;
  the Clients list sorts with `localeCompare` in JavaScript. They disagree on
  accented names.
- **`clientWords` drops accents** — `clientName.toLowerCase().split(/[^a-z]+/)`
  in `lib/filename-rules.ts:291` yields `[]` for a fully accented name, so the
  `bare` signal is computed from the wrong residue. I could not construct a case
  where this changes the filing outcome: accented and ASCII names classify
  identically in every shape I tried, because `bare` is only the last-resort
  branch at line 401. Recording it as latent and untested rather than as a
  finding — `check-filename-rules.mjs` has no accented or apostrophe fixture,
  which is the part actually worth fixing.

---

### What was tested and found sound

Worth writing down, both because it is the larger part of the answer and
because two of these were hypotheses I expected to confirm and could not:

- **Route handlers all carry their own authorization.** I expected a hole here:
  layouts do not run for route handlers, so the three under `app/(app)/` get no
  `canReach` from the layout. All three check for themselves — the warrant image
  with `can(me, "billing", "view")`, the books package and report export with
  `canReach(me, "/books")` — and `/api/export/[kind]`, `/api/hours/statement`
  and `/api/mail/attachment` each gate too, the statement route down to "only an
  Admin draws up somebody else's".
- **Hours past the authorized total are refused**, with a message that says the
  figures and what to do: "Request additional hours from the counselor first."
- **Two authorizations with the same number are refused** —
  `authorizations_number_unique` on `normalize_auth_number(number)`, globally,
  partial so blanks do not collide.
- **The same file twice is caught and explained.** The `sha256` index gives
  "This client already has that exact file on their record", the orphaned object
  is removed from storage rather than left unreachable, and storage paths are
  `crypto.randomUUID()`, so two simultaneous uploads cannot collide and cannot
  delete each other's bytes. I went looking for that last bug specifically; it
  is not there.
- **A PDF that is an image is detected, not mis-parsed.** `lib/pdf-text.ts:152`
  flags `scanned` when the text layer is under 40 non-space characters, the
  import form says so, and the intake cron routes it to OCR.
- **A counselor with no email is handled everywhere it matters**, in those
  words: "No email on file for …, so they are not copied", "Nobody to send it
  to", "No phone or email on this counselor's record."
- **No PostgREST injection surface.** Every interpolated `.or()` in the codebase
  carries a UUID or an ISO date — never user text. Free-text search never
  reaches the database.

### Part 6, honestly

The hub finding above is part 6's headline and is proven by code. The rest of
"every hub tab at 390 px" is **not done**. The CSS has been thought about —
`.tabs` is `flex-wrap: wrap`, so tabs stack instead of scrolling sideways;
`.table-wrap` is `overflow-x: auto`; there are breakpoints down to 520 px — and
one thing is worth a look when somebody has a phone in hand: `.tabs` is
`position: sticky` with 32 px of padding, so a group with ten screens (Books)
wraps to several rows and becomes a tall sticky block on a 390-point screen.
That is a reading of the stylesheet, not an observation.

I could not render the signed-in app at 390 px. The browser pane cannot sign in,
and stubbing auth to get there means editing files, which this brief ruled out.

### Left for the owner

- **Measuring part 1 needs a decision.** Either allow the rolled-back seeding
  transaction against production, or say to start a Supabase branch and accept
  that its timings describe different hardware. Until then the load findings are
  query-shape arguments. I would take the rolled-back transaction: it is what
  `verify_0_messaging_load.sql` already does, and it measures the machine the
  practice uses.
- **Nothing here has been changed.** Eleven findings and their proposed fixes,
  waiting.

---

## The eight findings, fixed — 16 October 2026

*Owner: fix all eight stress-test findings in that order, with a verify script
or check for each so they cannot come back. Filter and paginate the Hours and
client lists. Claim the scheduled text before sending. And measure, inside one
rolled-back transaction, the way verify_0_messaging_load.sql does.*

Five migrations (0205–0210), six new verify scripts, two new checks, and the
measurement the first report could not take.

### What the measurement says

500 clients, 2,000 authorizations, 20,000 logged hours, 5,000 documents,
1,781 job matches, seeded and timed inside one `begin … rollback` on the
production instance. Best of three, as each role, with RLS applied.

| | rows | before | after |
|---|---|---|---|
| Billing: the working list | 1,514 | **4,206 ms** | 543 ms |
| Clients list: last activity | 50 of 595 | 451 ms | **10.8 ms** |
| Billing → Hours | 20,000 → 60 | 464 ms | 81 ms |
| Client record: their billing | 3 | (the 4,206 ms above) | 19 ms |
| Home: the billing tile | 1,514 | (the same shape) | 226 ms |

And the ones that were never the problem, which matters just as much:

| | rows | ms |
|---|---|---|
| Home: every client, ordered | 595 | 2.8 |
| Clients list: the client rows | 595 | 0.7 |
| Clients list: every job match | 1,781 | 0.6 |
| One client's documents | 10 | 0.4 |

**Exactly one thing was over a second, and it was the working list.** The
first report predicted that by arithmetic and was right about it; it was
wrong, or at least overstated, about the client lists. Reading every client
costs 0.7 ms at five times the current caseload. Paginating *that* would have
bought nothing — the activity view beside it was the whole of that screen's
time.

Absolute figures move between runs on a shared instance (the hours-used
figure came back 293 ms on one run and 547 ms on another). The ratios are the
finding; the single numbers are not.

### 1. The hubs open

`/work`, `/communication` and `/hr` were reachable by **nobody**. `canReach`
was built from `reachableFor`, which flattens nav *items*, and a hub belongs
to the *group* — so the layout gate redirected every hub to Home, for every
role. Three of the four tabs on the phone bar and three sidebar headings
point straight at them.

`canReach` now grants a group's hub to whoever can see the group. Exactly,
not by prefix: a hub is a landing page and owns no screens beneath it.

**Why the check passed.** `check-nav.mjs` asserted that a hub *has a page*.
The rule is whether anybody can *open* it. It now asks `canReach` itself, for
every role, in both directions — a role that sees the group reaches its hub,
a role that does not cannot. With the fix reverted it fails eighteen times.

A stale comment in `lib/roles.ts` claimed these addresses "redirect to their
first screen (next.config.mjs)". They do not; there is no such redirect, and
`hub-page.tsx` renders real card pages. The comment described a design that
had been replaced.

### 2. Billing → Hours reads a month at a time

It asked `service_entries` for every row ever logged — no filter, no limit —
and serialised the lot into the page. It reads one month, sixty rows to a
page, with Earlier/Later and Newer/Older.

The hours-used figure the logging form shows no longer comes from those rows.
It came from counting them in TypeScript, per authorization and its own
entries only, which **missed every hour logged on a coaching month** — a
parent with 40 hours against it displayed 0 used, while the database refused
the next entry. It now comes from `authorization_hours_used` (0205), which is
the same function `check_entry_hours` enforces with, so the form and the
database cannot disagree.

### 3. The working list counts once

`billing_worklist` called `authorization_amount` and `authorization_attention`
**once per row**, and both read `service_entries` — the second through an `OR`
across a join, the shape that stops an index being used. It ran in three
places: Billing, Home's tile for Admin and Billing, and every client record's
billing tab, which fetched the whole practice's list and then threw away
everybody else's rows in JavaScript.

Both are set-wise now (`authorization_amount_for`,
`authorization_attention_for`), and the single-row functions are kept as thin
wrappers over them, so there is still one definition of each rule and the
authorization record cannot drift from the list. `verify_worklist_counts_once`
asserts they agree about **every authorization on file**, not about a fixture.

`billing_worklist` takes a client, and the client record passes it.

One correction carried in: the old attention query read carried hours as
`coalesce(parent.carried_used, own.carried_used, 0)`, while `check_entry_hours`
reads them from the root alone. A coaching month carries no hours of its own,
so the root is right, and this now matches what the database enforces.

### 4. Last activity, for the clients on the page

The obvious fix did not work, and the measurement is why it is a function and
not a `WHERE` clause:

- `client_last_activity`, every client — 595 rows, 451 ms
- `client_last_activity`, 50 ids — 50 rows, 358 ms
- `client_last_activity_for(50 ids)` — 50 rows, **10.8 ms**

The twelve unions are built in full and *then* filtered, so narrowing the
question does not narrow the work. 0207 pushes the client ids inside each
branch, which makes every one an indexed lookup.

`verify_last_activity` already existed and tested something I had not thought
of — that a note kept to Admin moves the date for Admin **and nobody else**.
I overwrote it by accident and recovered it from git; it now asks both
readers the same questions as both roles, including that one. A faster answer
that quietly shows more is not the same answer, and that is the way this
change could have gone wrong.

The job matches are narrowed to the clients shown. The client rows are not
paginated, and the measurement is the reason: 0.7 ms for 595. The display has
paged at fifty all along.

**A new check**, `check-unbounded-reads`, fails any read of a table that grows
with the work — rather than with the caseload — unless it is bounded by a
filter, a page or a limit. Its first version read the chain to the next line
starting with `supabase.`, so a query written across lines never ended and the
*next* query's filter was read as this one's — and `client_last_activity`, the
most expensive unbounded read in the codebase, came back clean. It counts
brackets now. It then found four more: both Insights screens read every hour
ever logged while showing a period, the leads board read every match on file,
and `readPayments` had an optional bound that nothing ever used.

### 5. Two people logging hours at once

`check_entry_hours` counted the hours used and then decided whether one more
fitted, with nothing holding the authorization in between. Two coaches logging
at the same moment both read the same figure and both got in — and hours past
the authorized total are hours the practice cannot bill, found at submission,
after the work is done.

The root authorization is locked before its hours are counted. It serialises
only entries against the same family; two coaches on different clients never
wait for each other.

**Testing it took three attempts, and the first two were wrong.** The obvious
assertion — a row locked by this transaction carries its id in `xmax` — passes
whether the fix is there or not, because inserting a service entry takes a
`FOR KEY SHARE` lock on its authorization for the foreign key anyway. That
script was written, passed, and thrown away. Replacing the guard inside the
first transaction to prove the control does not work either: the second
session then blocks on the *catalogue* rather than on the row, so it blocks
for the wrong reason.

So `scripts/check-hours-race.mjs` races two real connections, and its control
is two sessions working on *different* authorizations, which must not wait for
each other. Both transactions roll back; nothing is written.
`verify_hours_race.sql` carries the rest and says plainly which of its
assertions is structural and why.

### 6. A scheduled text is claimed before it is sent

`sendScheduledTexts` read the due rows, sent them, and *then* deleted them.
Two overlapping runs — Vercel cron delivers at least once, and the `curl`
command in the route's own comment can be run alongside the schedule — both
read the same rows and both sent. The client got the message twice.

`claim_scheduled_text` is a conditional update, which is the lock: Postgres
serialises the two runs on the row and only one finds it still `Scheduled`.

Which needed a way back. A run that dies between claiming and sending would
leave a text claimed for ever and never sent — a silent failure, worse than
the double send it replaced. So `claimed_at`, and anything still `Sending`
after fifteen minutes is handed back. `verify_text_claim` asserts both halves,
including that a claim made a moment ago is *not* handed back, since that
would be the double send by another route.

### 7. The 25 MB upload was never possible

This one turned out worse than reported, and the reported fix would have been
the wrong one.

The first report said the promise and the limit were exactly equal, and that
adding headroom would fix it. They were — but `bodySizeLimit` was never the
real ceiling. **Vercel refuses a request body over 4.5 MB in its own
infrastructure, and no Next setting raises it.** `bodySizeLimit: "25mb"` was a
promise the platform had never agreed to, so every staff and onboarding upload
above 4.5 MB died before any of our code ran — which is Melanie's failure from
30 September, still live on these paths after the one it was found on was
fixed.

So the bytes no longer go through a server action. Staff documents, document
replacement, and onboarding identity and credential scans upload from the
browser straight into the bucket, exactly as the client record already did —
`add-file.tsx`'s own comment says a 25 MB scan has no business passing through
a server action. The storage policy from 0198 already allowed precisely this,
so who may upload is unchanged; only which machine sends the bytes. The 25 MB
these screens promise is now reachable for the first time.

`check-upload-limits.mjs` was asking the wrong question entirely. It now
compares every promise against whichever is smaller — what we configured or
what the platform carries — and requires headroom rather than equality,
because a multipart body is bigger than the file inside it. It immediately
found two more: the authorization PDF import promised 10 MB and the bank
statement reader 8 MB, both through server actions. Those two are honest at
3 MB for now with a sentence that says what to do; moving them to
browser-direct is the better fix and is left below.

`serverActions.bodySizeLimit` is `4mb`, which is a number the platform will
actually honour.

### 8. A date has to be one somebody meant

Date validation was `/^\d{4}-\d{2}-\d{2}$/`, which accepts `0226-03-14`, and
the schema contained exactly one date range in it (`staff_personal_dob`).

A slipped year goes one of two ways and both are quiet. Backwards puts
`stale_date` centuries past, so the authorization is reported expired for ever
and raises an alert that doing the work cannot clear. Forwards means `bill_by`
never arrives, so it never falls Due, never reaches the working list, and is
never billed — with nothing at all to say so. That is the expensive one.

A date now has to be between 1990 and five years ahead, on an authorization's
nine date columns, on a document's date, and on an hour. In the database,
because the rule has to hold however the row arrives — the intake cron reads
dates off a PDF and the filing rules read them off a file name, and neither
goes through a form. A trigger rather than a CHECK, because the window moves
with today.

Only on the way in: a row already on file whose date is outside the window can
still be edited, and keeps it. Nothing on file is outside it today — that was
checked before the rule was added. `dateComplaint()` gives the same answer in
TypeScript so a person gets a sentence rather than a database error.

### The sidebar mark

The artwork is a full-colour gradient and **31.6% of its opaque pixels are
teal or blue** — measured, not eyeballed — so it is not the plate. It is drawn
as a single-colour silhouette through its own alpha, filled with `--side-ink`
on `--side-bg`: the theme's white on the sidebar's green, in both modes. Three
quarters of the PNG is transparent, including the gaps between the leaves and
inside the ring, so the silhouette keeps its structure at 36px. No new colour,
which `check-theme` already enforces.

### Left for the owner

- **Two uploads still pass bytes through a server action** and are now capped
  at 3 MB: the authorization PDF import and the bank statement reader. Both
  parse rather than store, so the fix is to upload to storage from the browser
  and read it from there. Say the word and it is a short piece of work.
- **`Home: next actions for 50 clients` is 356 ms** at ten times the size.
  Under the budget and not one of the eight, but it is the next thing on the
  list if Home ever feels slow.
- **The 4.5 MB platform ceiling applies to API routes too**, including the
  agent upload endpoints. They were not counted here because several stream
  rather than take a body, and I have not checked them one by one.

---

## The logo on a plate, and the end of the day — 18 October 2026

*Owner: revert the white silhouette and show the logo as it is, on a white
rounded plate, 8 px padding, white in both modes. And: an end of day entry
under My work for every role, modelled on the practice's EOD template.*

### The logo

The silhouette is gone. The artwork is shown as it was drawn, on a plate of
`--brand-plate` — pure white, declared in all three token blocks with the same
value, because it is the one surface in the app that deliberately does not
turn over with the theme. 8 px of padding, an 8 px radius, and nothing
recolours the logo.

The narrow rail decides the size. It is 64 px wide with 10 px of padding each
side, so 44 px to work in; the plate is the logo plus 8 px all round, which
puts the sidebar logo at 36 px and the rail's at 26 px.

**The exemption was not needed, and is there anyway.** `check-theme` reads
`.css`, `.tsx`, `.ts` and `.mjs` under `app/` and `lib/` — it never reached
`public/zion-logo.png`, so the palette rule had nothing to say about the
artwork in the first place. Rather than add a no-op, the decision is written
down: `BRAND_ARTWORK` names the file, the check prints it as a deliberate
exemption, and anybody who later teaches it to read assets will find the
reason already there. The plate is *not* exempt — `--brand-plate` is declared
in `tokens.css` with every other colour, which is why "no new theme colours"
still passes.

### The end of the day

Migrations 0211–0214, a screen at `/end-of-day` under HR (which `lib/roles.ts`
notes "was My work"), 22 assertions in `verify_end_of_day.sql`, and a
rolled-back smoke check.

**It is the practice's own form.** `Office/TEAM/EOD REPORTS/EOD Report
Template.xlsx` was read rather than guessed at, and the screen carries its
headings: Name of the Employee, Department/Agency, Date Prepared, Assigned
Manager/Team Leader; a TASKS LIST of STATUS / DESCRIPTION / NOTES; and
BOTTLENECKS with ACTIONS TAKEN/SUGGESTIONS. The template's three statuses are
Complete, In-Progress and "Pending/ To do"; the owner shortened the third to
Pending and that is what the screen says.

Three things the spreadsheet could not do, which are the reason for moving it:

- **A line about a client lands on that client's record.** Submitting writes
  every client line to that client's contact log, as `End of day report`, with
  the description as the topic and the status and notes as the outcome. The
  contact-log id is kept on the line, so a reopen and a second submit do not
  write the client's history twice — asserted.
- **What was unfinished is already on today's form.** In-Progress and Pending
  carry forward; Complete does not. From the last day they *submitted*, not
  the calendar day before: on a Monday what is still Pending is Friday's, and
  carrying from an empty Sunday would lose it.
- **It is submitted once.** Reopening is the same day only, needs a reason,
  and is written down. A day reopened a week later is history being rewritten
  rather than a mistake being fixed.

**A pasted report is read, not retyped.** Every line starting with a hyphen
becomes a task. A status in brackets is honoured — `- [Pending] chase the
intake` — which means the summary this app emails pastes straight back in
tomorrow.

**`staff.manager_id` is new.** The template's "Assigned Manager/Team Leader"
was something the CRM did not know. Admin sets it; null means the summary goes
to Admin alone, which is what happens today anyway.

**Who sees a day:** their own, Admin's everybody's, and a manager their own
people's. The last is a judgement call beyond the literal instruction — the
summary is sent to the manager, and a notification they cannot open is not
worth sending. Say the word if it should be Admin only.

### The transition

A message to service@ with EOD in the subject, from a member of staff, is
filed on their day record as a document and raises a reminder on their bell
and My day. The reminder clears itself when they actually submit that day.

**It cannot loosen the intake gate**, and that is the part worth saying twice.
The branch runs before the utah.gov rule, files only when the sender is on the
staff list, and when it does not file the message falls straight through to
the gate exactly as before. `check-intake.mjs` asserts all three: the ordering,
the fall-through, and that "EOD" is read as a word rather than three letters
inside "method", "period" or "neodymium".

Reading the day out of the subject (`EOD 5/13`, `MAE_EOD_JUNE 1, 2026`) found
two bugs in its own writing. `\b` counts an underscore as a word character, so
there is no word boundary before JUNE in `MAE_EOD_JUNE` — the boundaries are
written out now. And taking the first thing shaped like a date takes a version
number or a time instead; every match is tried, and 31 February is refused
rather than rounded.

**Review on 1 November 2026.** What to look at: whether anybody is still
emailing days, and whether the reminder is clearing — if it is clearing, the
habit has landed and this branch can go.

### What the checks caught

- **The day locked itself out of its own submission.** `submit_staff_day` set
  `submitted_at` and *then* noted on each line which contact-log entry it had
  written — which is a change to a line on a locked day, so the lock refused
  it and submitting any day with a client on it failed with the day's own
  guard. `verify_end_of_day.sql` found it on the first run, which is what it
  is for. 0213 does the filing while the day is still open and closes it last.
- **Three tables did not refuse the system account.** `verify_system_account`
  caught `staff_days`, `staff_day_lines` and `staff_day_events`, as it caught
  `staff_record_changes` in 0199 and `client_document_events` in 0202. 0214
  applies the rule. An end-of-day report is a person writing about their own
  work and is the last thing an account with no person behind it should file.
- **A table holding client data has to be in the records bundle or skipped
  with a reason.** `staff_day_lines` is skipped, for the same reason
  `inbox_documents` is: the filed copy is already in the bundle, because
  submitting writes the line to the client's contact log and `contact_log` is
  disclosed as `counselor_contacts`. Disclosing both would hand the client the
  same sentence twice, and an unsubmitted line is a draft of a day nobody has
  finished writing.

### The smoke case, and where it runs

The owner asked for: a Job Search user submits a day with one client-linked
line, the client's contact log shows it, one summary email is sent.

`scripts/smoke.mjs` opens pages and asserts they do not break; it posts
nothing. More to the point, a smoke test that really submitted a day would put
a junk end-of-day on a **real client's record** and a junk email in service@
on every deploy.

So it runs as `scripts/check-end-of-day.mjs`: the real flow —
`open_staff_day`, a client-linked line, `submit_staff_day` — as a real Job
Search user with RLS applied, against ZZ fixtures, inside a transaction that
is rolled back. It asserts the client's contact log shows the line exactly
once and that the summary carries the template's headings, the task and the
client. The one step it must not take is sending, so the email is checked by
reading the action: exactly one `sendEmail`, to service@zionvocrehab.com.

The screen itself is already in smoke for free — `/end-of-day` is on every
role's navigation, so the sweep opens it as a Job Search user on every deploy.

Like `check-hours-race.mjs`, it needs database credentials and so is not in
`prebuild`, which runs on Vercel.

### Left for the owner

- **Nobody has a manager yet.** `staff.manager_id` is empty, so every summary
  goes to Admin alone until it is filled in on each person's record.
- **Whether a manager should read their people's days**, as above.
- **1 November**: the review on the emailed-day transition.

---

## My work, and the first manager — 18 October 2026

*Owner: move the End of day entry from HR to My work for everyone; keep the
team view under HR for Admin and managers. Update check-nav and smoke. And set
Margaret Paasa as Rei Ruzzel's manager.*

### My work is a group again

There was no "My work" to move it to. HR *was* My work and was renamed on
21 Sept; its own comment still said "a person's own work and papers". So the
instruction only holds together one way, and that way is the right one: the
things a person does about their own working life are not the things an
administrator does about everybody's, and the two had been in one group under
a name that only fitted the second.

**My work** — Time clock, Hours, Statement approvals, End of day, Paperwork,
Certifications, Knowledge base, Forms and checklists.
**HR** — End of day — team, People, Contractors.

For anybody who is not Admin and manages nobody, HR now has no visible items
and drops out of their sidebar entirely. That is the intent, not a side
effect.

Three consequences worth naming:

- **Statement approvals stayed with Hours**, not with HR where it first went.
  It is a tab of the Hours screen, and `check-nav` caught it immediately: the
  way back off `/hours?tab=approvals` pointed at one group while `/hours`
  pointed at another, because the same route was in two groups at once. A
  screen whose tabs are split across two sidebar groups is a screen nobody can
  find the other half of.
- **`/my-work` was a redirect to `/hr`**, left from the rename. It is a page
  again, so the redirect is gone rather than pointing a live address at a
  different one.
- **The phone bar carries My work instead of HR.** Its four tabs are the
  group keys, and HR is now empty for nearly everybody — while the end of day,
  which is the thing people fill in on a phone, is in My work. HR has its own
  icon now too; two groups drawn the same way are two groups nobody can tell
  apart.

### A manager is not a role

The team view opens for an Admin by role and for anybody who manages somebody
by the fact that they do. That could not be written as a role: it changes the
moment somebody is given a manager.

So `Access` gained `manages`, read with the person in `getCurrentStaff` (one
extra join on a six-row table), and a nav item can say `managers: true`. It is
the only thing in the navigation decided by something other than a role or a
grant, which makes it the only thing that could go quietly wrong — a manager
sent their people's summaries who cannot open the screen those summaries link
to. `check-nav` now asserts it both ways for every role.

**And that assertion immediately found a real bug.** `/end-of-day/team` was
reachable by *everybody*, because `canReach` lets a screen be reached through
the one above it — `/clients/<id>` through `/clients` — and `/end-of-day/team`
sits under `/end-of-day`, which everybody has. A screen that is itself in the
navigation is now reached on its own terms; inheriting it from the screen
above would hand somebody a listed screen they are not listed for.

### Smoke opens the hubs now

`reachableFor` returns items, and a hub is not an item — so smoke had never
opened `/work`, `/communication` or `/hr` at all. That is precisely how three
hubs shipped unreachable by every role two days ago: the sidebar headings and
three of the four phone tabs pointed at them, and nothing in the sweep opened
one to find out. A hub is a screen and is swept like a screen.

### Rei reports to Margaret

Migration 0215, matched by name against the active staff list and refused
rather than silent if either name is missing or not unique.

What it does, so it is not a surprise:

- Rei's day summaries go to Margaret as well as Admin, on her bell and her
  My day.
- Margaret can read Rei's days. Nothing else about his record opens to her.
- Margaret gets "End of day — team" in her sidebar under HR, which she did
  not have. Her role is still Reports.

`verify_end_of_day.sql` now asserts this against the **real staff list**, not
only a fixture: every person who has a manager, that manager can read their
days. A fixture proves the rule is written; this proves it is in force for the
people it was set for.

Admin can set it on anybody from People → the person's record, where Manager
sits beside Role. Nobody can be their own manager — the action refuses it and
the migration checks the whole list.

### Left for the owner

- **Everybody else still has no manager**, so their summaries go to Admin
  alone. One dropdown each on their record.
- **The 1 November review** on the emailed-day transition still stands.

### A self-referencing embed signed everybody out — 18 October 2026

The deploy above was refused by the smoke test, and it was right to.

Reading whether anybody reports to somebody was written as a PostgREST embed,
`reports:staff!staff_manager_id_fkey(id)`. PostgREST will not resolve a
self-referencing one — *"Could not find a relationship between 'staff' and
'staff'"* — so the whole select failed, `getCurrentStaff` returned null, and
null from there means no access. **Every screen for every role answered
/no-access.**

Smoke caught it on the way to production, the deploy never promoted, and
nothing live was affected. The signature in the log is unmistakable in
hindsight: not one screen failing, but every screen for a role failing at
once, starting mid-sweep.

It is a count now, asked as its own question. A count over a six-row table
inside a request-cached function is not worth being clever about, and the
embed was the clever version.

**The amplifier matters more than the embed.** The select took only `data` and
ignored `error`, so a query that *failed* looked exactly like a person who had
never been given an account. It still returns null — failing open would be far
worse — but the fault is now logged with its reason instead of silently
signing out the practice. The middleware learned the same thing about
revocation on 15 October: an error is not an answer. That is twice now, in two
different files, and it is worth saying plainly as a rule — **when a check
cannot get an answer, that is not the same as getting the answer "no".**

Verified against production's PostgREST before the second deploy, rather than
after: the select the session runs returns 200, and the count returns 1 for
Margaret.

---

## The writing and screen standard, written down and checked — 18 October 2026

*Owner: the Writing and screen standard — a CLAUDE.md section, check-copy in
prebuild, applied to every screen now, report what changed.*

### What changed

**Seven sentences were pointing staff at screens that do not exist.** That is
the whole of the harvest, and it is a better one than it sounds.

The navigation has been regrouped twice — Dashboard became Home and Inbox
became Communication on 21 Sept; Clients came out of Work on 15 Oct — and the
copy naming those screens was not regrouped with them. Nothing broke, which is
precisely why nobody noticed: every link still worked, and only the words were
wrong.

| was | now | where |
|---|---|---|
| Inbox → Mail | Communication → Mail | Home |
| Dashboard → Tasks | Work → Tasks | Home, quick add, knowledge base |
| Clients → My clients today | Work → My clients today | Home |
| Billing → Invoices | Billing → Authorizations | the document inbox |
| aging on Billing → Invoices | aging on Admin → Money | Admin → Reports |

**Invoices had been deleted outright** in the Billing Simplification (§10),
and a staff member following that sentence would have gone looking for a
screen that was removed a month ago.

Four more of the same were in comments rather than on screens. They were
corrected too — a comment that lies is worse than no comment — but they are
not what the check judges.

### What did not change, and why that is the report

Nothing else. Not one *please*, not one apology, not one exclamation mark, no
"Are you sure?", no "click here", and all 74 buttons already say what pressing
them does — "Take it down", "Say it", "Do not send", "Place hold". Labels are
sentence case throughout and none carries a full stop.

That is worth stating plainly rather than padding: **the standard was already
being followed.** `check-words` has held the two length rules since 6 October
and `check-screens` the structural ones, and between them the voice stayed put.
What was missing was not discipline, it was a written statement of the rules
and a check on the one thing neither of them looked at — whether the words
still describe the app.

### The standard

`CLAUDE.md` is new, and its "Writing and screen standard" section is the
durable version: the voice, the screen, and what the rules deliberately do not
cover. It records the two rules this project keeps relearning, because both
have cost a production incident:

- A check that asks a question merely *near* the rule passes the bug it was
  written for.
- When a check cannot get an answer, that is not the same as getting the
  answer "no".

### check-copy

In `prebuild`. Six rules on the voice, two on buttons, and the one with teeth:
every "Group → Screen" in copy is read against the live navigation.

`scripts/copy-text.mjs` is shared with `check-words` so both judge the same
thing. Getting that extractor right took three passes, and the failures are
the point: the first version read spread operators as ellipses and non-null
assertions as exclamation marks; the second matched across generic type
parameters, so `useState<string | null>(null)` came back as prose. It now
throws away anything carrying the punctuation of code before reading it as a
sentence, and only looks for tag text in `.tsx` — in a `.ts` file every
`>…<` is a generic.

Put back as a test: restoring "Inbox → Mail" and "Dashboard → Tasks" fails the
check with both named.

**Exempt, on purpose.** The public website chat says "Please start a new one"
to a member of the public; courtesy to a stranger is not padding on a working
screen. Comments are never judged. Billing, authorizations, forms and warrants
keep the length exemption the design-language brief gave them.

---

## Security hygiene and feedback — 18 October 2026

*Owner: two-factor for all staff, an Admin offboarding action, a backup
restore test, and "Report a problem" in the avatar menu.*

### Report a problem

Staff have had nowhere in the CRM to say something is wrong since it was
built, so the only faults that got fixed were the ones the owner happened to
hear about in the corridor.

One form in the avatar menu, on every screen, which records **which screen
they were on** — half of what anybody reports is "this page" and they should
not have to describe where they were. Admin is told on the bell rather than by
email: a problem report is not urgent enough to interrupt somebody's evening.
Closing it clears the notification, so the bell and the list of open reports
cannot disagree. Admin reads and closes them under Admin → System.

**What was said is not edited**, by anybody, including the person who said it.
A report is an account of a moment and the useful thing about it is what they
thought at the time; closing one adds a note beside it.

The verify asserts that by reading the text back rather than by waiting for a
refusal. With no update policy RLS does not raise — it matches no rows and
reports success — so an assertion that expected an exception would have passed
whether or not the text was protected.

### Two-step sign-in

The CRM holds every client's disability information, their identity documents,
the practice's bank reconciliation and its payroll, and it has been protected
by a password and nothing else.

Supabase Auth does the cryptography. What was built is the practice's side:
the setting, whether the person in front of us has one, who has and has not,
and the lost-phone path.

**It ships switched off, on purpose.** Enrolment cannot be rehearsed on
somebody else's phone, so the first person through that screen is the first
real test of it — and if the screen were wrong with the setting already on,
nobody could get in to fix it, including whoever would have to. Admin turns it
on under Admin → System once the roster shows everybody enrolled; the screen
names who is still to do it.

Nobody is locked out by turning it on: somebody without a factor is walked
through setting one up, and somebody who loses their phone has it taken off by
Admin and sets up a new one. An Admin cannot take off their own — an
administrator who could has a second factor one click of their own password
away from not existing.

**The deadlock that nearly shipped.** The layout sends people to
`/security/two-factor`, and `canReach` refuses any path that is in no nav
group — so it would have sent them to Home, and the gate would have sent them
back, for ever. It only bites once the setting is on, which is exactly when
nobody could get in to fix it. `check-nav` now asserts that every role reaches
it.

`check-screens` wanted a back arrow on it. It does not get one: when the gate
sends you there, a back arrow returns you to the screen you came from and
bounces you straight back, and an arrow that lies about what it does is worse
than no arrow.

### Offboarding — already there

`offboard_staff` has been in the database since before this brief, with an
action, a screen and `verify_offboarding.sql`. In one transaction it
reassigns the clients and tasks, writes the record, and deactivates the
account; the action then bans the auth user, which lives outside the database.
It is reported here rather than rebuilt.

### The backup restore test — not done, and why

This one needs the owner. A restore is the one operation that can destroy the
thing it is meant to protect, and the only honest test of it is restoring to
somewhere that is not production and reading the result. That is an
infrastructure decision with a cost attached, not a code change.

What it needs, concretely: a throwaway Supabase project, a restore of last
night's backup into it, and a count of clients, authorizations, documents and
journal lines against production's. An afternoon, and it should be repeated
each quarter. Say the word and the drill can be written as a script that does
the counting, so the only manual step is the restore itself.

Until then, the fact worth having in writing: **nobody has ever tested that
these backups restore.** Supabase takes them; that is not the same thing.

---

## The 2026 baseline — 18 October 2026

*Owner: the 2026 baseline snapshot under Admin → Money.*

### What a baseline is here, and why

`ledger_settings.books_start` is **1 January 2027**, and `post_journal`
refuses anything dated before it. Everything the practice has done in 2026 is
therefore outside the ledger entirely, and on the day the books open there
would be nothing at all to say what came before.

So the baseline is the practice's position at a date, **counted once and
kept** — and the keeping is the point. A baseline that recomputed would not be
a baseline: an authorization corrected in March would quietly change what
December said, and the figure the practice compares itself against would move
without anybody deciding it should.

Under Admin → Money, above the export, because the export is this year's
working data and this is the line the year is measured from.

### What it captures

The money comes from `authorization_economics`, which is the practice's own
definition of each figure and is what the Money screen already shows:
**authorized, earned, invoiced, received, outstanding, not yet billed**, for
every authorization received on or before the day.

Beside it, the shape of the practice at the same moment: **clients,
authorizations, documents, logged hours**. Those are there so that a restore
or a migration can be checked against a known-good row rather than only the
money — which is also the beginning of an answer to the backup question
above.

`verify_money_baseline.sql` asserts the kept figure equals what the screen
computes on the day it is taken, so the snapshot and the screen cannot
disagree about the moment they describe.

### Frozen

Taken once for a day. Not edited, not deleted. A note may be added afterwards,
because explaining a row is not altering it; if the figures were wrong, take
another for a later day and say why.

Admin's to take and Admin's to read. The agent account cannot take one.

**The delete assertion is worth recording**, because it is the third time this
pattern has caught me this week: with no delete policy, RLS does not raise —
it matches no rows and reports success. A test that waits for an exception
passes whether or not the row survived. It reads the row back instead.

### This is a reading, and here is the reading

I did not have the message that listed this item, so what is built follows
from `books_start` and from what Admin → Money already shows. If the CPA
needs figures that are not in the list above — a cash position, a payroll
total, assets at cost — they are columns on one table and a line each in the
function, and the baselines already taken stay valid.

---

## Work and My work become one — 18 October 2026

*Owner: merge the Work and My work sidebar groups into one named My work, the
client work then the person's own, in that order. One icon, one phone-bar
entry, HR unchanged. Remove the old group and any redirect from it, and update
the checks so no screen is reachable from two groups.*

The two groups lasted a month and the line between them never held. "Work"
meant the caseload and "My work" meant your hours and your paperwork, which
reads clearly in a design note and not at all in a sidebar: a job coach
looking for their day had to know which of two similar headings it was under,
and the honest answer was often both.

**My work**, in the order somebody works — what is owed to clients, then what
is owed about yourself:

Tasks · My clients today · Jobs · Counselors · Hours · Statement approvals ·
Time clock · End of day · Paperwork · Certifications · Knowledge base · Forms
and checklists

**Jobs and Counselors were not in the owner's list and are kept anyway.** They
were in the old Work group, and dropping them would take two screens out of
the navigation altogether — which cannot be what merging two groups was for.
They sit with the client work.

The group took the position Work had, between Clients and Communication, so
the sidebar still reads client-facing first: **Home · Clients · My work ·
Communication · Billing · HR · Admin**. HR is untouched.

One icon — the case, under its own key, with the old Work alias gone. One
phone-bar entry, and Clients takes the slot Work had: Home · Clients · My work
· Communication.

`/work` is gone with no redirect, as asked. A bookmark to it will 404.

### The new rule in check-nav

**A screen belongs to one group.** That is how this kind of merge goes wrong —
a screen left listed in both, with two back arrows pointing different ways and
two places to look for one thing. Compared on the path rather than the href,
because `/hours` and `/hours?tab=approvals` are the same screen and may sit
together. All 32 screens belong to exactly one group.

### And check-copy earned its keep the same day

It immediately failed on four sentences naming "Work → Tasks" and "Work → My
clients today" — references this morning's pass had just *corrected* to point
at Work, now stale again because the group is gone. That is the rule working
as intended: the words describing the app are checked against the app, and the
check noticed within minutes of the group disappearing.

---

## The baseline measures the work, and the restore drill — 18 October 2026

*Owner: add operational measures to the frozen baseline, and script the backup
restore verification with the exact steps written down.*

### The measures

Added to the frozen baseline, beside the money: **median days from receiving
an authorization to submitting it** and **from submitting to paid**,
**placements started in the year**, **4-week and 90-day retention**, and
**clients by stage**.

Two of them read empty today, and that is the finding rather than a fault in
the measure:

- **No authorization on file has a submitted date.** 162 of them, none with
  `submitted_on`. The dates are set when the status moves through the app, and
  the records on file were imported with their status already on them. So
  neither median can be computed yet.
- **No placement has a 30, 60 or 90-day check recorded.** 30 placements, none
  checked. Retention is therefore unknown rather than nil.

Both store null, and the screen says **"not known yet"**. That distinction is
the point: *0 days to submit* reads as "same day" and *0 of 0 retained* reads
as "nobody kept their job", and either would be quoted back at the practice by
somebody who had not read the footnote.

Retention is kept as a **pair** — retained out of those we could possibly know
about — because a rate with no denominator can be read whichever way suits.
The denominator is placements old enough by the baseline's date to have been
checked at all, so a job that started last week is not counted as a failure.

**What "retained" means here, exactly**, because it is a proxy and should not
be quoted as more: a placement with a check recorded at that point. The table
holds the date each check happened and no outcome beside it, so the check's
presence is the best the record supports. If an outcome is ever recorded, that
is the line to change.

The verify asserts the relationship rather than the totals — the first version
expected "1 of 2" and failed at "1 of 8", because the fixture was counting a
table it does not own.

### The restore drill

`scripts/backup-fingerprint.mjs`. For every table: how many rows, and a
checksum over its contents. The checksum is what makes it worth more than a
row count — a restore that loses a column, truncates text or drops a timezone
keeps the row count exactly and changes the fingerprint. Row digests are
sorted before hashing, because a restore does not preserve row order.

Nothing in the output is client data: each table contributes a count and a
hash, so the file can be mailed, committed or pasted into a ticket.

**It had to be taught what not to compare.** Run against production twice in a
row it reported `staff_presence` as changed — which it had, because that table
is who is on the CRM right now. A fingerprint that calls an unchanged database
wrong is a fingerprint nobody will use, so volatile tables are excluded *and
listed in the output* as skipped. A table dropped quietly is how a check comes
to cover less than the person reading it believes.

Proved by breaking it: a doctored fingerprint with one row removed, one
table's contents altered and one table deleted fails with all three named.

### The steps, for the day they are needed

1. **Fingerprint what you have**, before touching anything:
   `node --env-file=.env.local scripts/backup-fingerprint.mjs > before.json`
   Keep `before.json` somewhere that is not the thing being restored.

2. **Make a scratch project.** Supabase dashboard → New project, same region,
   any name with `scratch` in it. Not a branch and not production.

3. **Restore the backup into it.** Dashboard → the production project →
   Database → Backups → the night you want → Download. Then in the scratch
   project, Database → Backups → Restore, and upload it. On a plan with
   point-in-time recovery, use Restore to a new project and pick the moment.

4. **Point this laptop at the scratch project.** Copy `.env.local` to
   `.env.scratch` and change `SUPABASE_DB_HOST` and `SUPABASE_DB_PASSWORD` to
   the scratch project's (Settings → Database). Change nothing else.

5. **Compare:**
   `node --env-file=.env.scratch scripts/backup-fingerprint.mjs --compare before.json`

   It prints `RESTORE VERIFIED`, or it names every table that did not come
   back, came back short, or came back different — and says not to cut over.

6. **Delete the scratch project.** It holds every client's record.

Repeat each quarter, and after any change to how the database is backed up.
The one thing that makes this worth doing is doing it before it is needed:
until step 5 has printed `RESTORE VERIFIED` once, the honest statement is that
the practice has backups and does not know whether they restore.

---

## The full writing and screen standard — 18 October 2026

*Owner: extend CLAUDE.md with the full rule set, add four rules to
check-copy, apply and report.*

### What changed

**131 pieces of copy**, across 60 files.

| | fixed |
|---|---|
| Titles that were sentences | 12 |
| Helper text over twelve words | 117 |
| Stale cross-references (from the group merge) | 4 |
| Feature names | 2 |

**The twelve titles.** "What this does not cover" → *Not covered*. "Still to
do before you are fully set up" → *Still to do*. "Where the money comes from"
→ *Funding sources*. "Time it as you go" → *A running timer*. "When people
have to ask" → *The threshold*. A title is a noun; each of these was a
sentence wearing a heading's clothes.

**The 117 pieces of helper text** were cut to twelve words or fewer, keeping
the fact that changes what the person does next and dropping the rest. The
64-word paragraph under the staff activity table became *"Hours count the day
worked; payments the day paid."* The 57-word explanation of the deploy account
became *"Not people. The deploy check reads every screen and can change
nothing."* Where the second sentence only elaborated, it went.

**Feature names.** Copilot → **Assistant** in the sidebar; the tooltip and the
screen-reader label still name Microsoft 365 Copilot Chat, because somebody
should know they are leaving for a Microsoft product. And `/insights/reports`
was titled "Key performance indicators" while its own nav entry said
"Reports" — now both say Reports. "Money insight" did not exist: that screen
has been plain *Money* all along.

### The four new rules

- **A title over four words with a verb in it.** A word list rather than
  anything cleverer: a heading is three or four words and the only question is
  whether it is a sentence in disguise.
- **Helper text over twelve words.**
- **Sales words** — seamless, effortless, powerful, smart, magic, AI-powered,
  journey.
- **Exclamation marks**, anywhere, not only after a word.

Proved by putting a fault back: *"Leaving the status alone is a seamless and
powerful answer, because sometimes nothing has changed yet!"* fails three of
them at once.

### What is exempt, and why

The explainer screens keep the exemption `check-words` already gave them, and
the **compliance screens join them**: the 1099 run, records requests,
retention and the books. Their helper text is what the IRS, the state and the
retention schedule require somebody to know before they act — which is exactly
the test the standard sets. Cutting *"A run is a snapshot… later edits to a
profile do not rewrite it"* to twelve words would remove the sentence that
stops somebody filing the wrong figures.

### Two mistakes worth recording

**The first rewriting pass broke two files.** It searched raw source for a
unique phrase, and two of those phrases appeared first in a comment and in a
string literal — so it ate a `*/` and broke a string. Both files were reverted
and redone by hand. The lesson is the one the extractor already knew and the
rewriter did not: *comments and strings are not screen copy, and a tool that
edits source has to know the difference.*

**And several replacements came out at thirteen words.** Written by eye,
counted by the check, and caught on the next run — which is the right order,
but a reminder that "about twelve" is not twelve.

---

## Two-step sign-in looked like it did nothing (19 Oct 2026)

**Reported:** scan the QR, type the code, and nothing happens — no error, no
success.

**It had worked every time.** The factor was enrolled at 04:19:43 and
confirmed at 04:21:08 on the morning it was reported, and it was sitting in
`auth.mfa_factors` as `totp/verified` while the screen was being described as
broken. All four of the things worth suspecting were fine:

| Suspected | Found |
| --- | --- |
| TOTP is not enabled on the project | It is. `enroll` returns a factor and a QR. |
| The verify step is erroring, silently | It is not. `challengeAndVerify` returns no error and a fresh session. |
| The challenge expires before verify | It does not. The challenge is created and answered in the same call. |
| The factor is not being saved | It is. Status `verified`, and the Admin roster shows it. |

This was established by enrolling a throwaway `ZZ` person end to end with a
software authenticator written for the purpose — base32, HMAC-SHA1, a
thirty-second step — printing the raw result of every step rather than only
the ones that failed.

### The screen was wrong in three ways, and each one looks like silence

**There was no state for having succeeded.** On a good code the screen did
`setCode(""); setEnrolling(null); router.refresh()`. With `enrolling` cleared
and the refreshed page now reporting a factor, the next branch to match was
*"Enter the code from your app"*. So a correct code was answered with a
request for a code. Give another, and it happens again. Forever. That is the
whole of the reported bug: not a failure, an unbroken loop of successes.

**Nothing was caught.** There was no `try` anywhere in the file. An error
thrown rather than handed back in the result would skip `setBusy(false)`
entirely and show no message, leaving the button reading "Checking…" with
nothing said.

**The code form answered the challenge on the first factor listed.** An
abandoned attempt — pressing "Set it up" and walking away, which is exactly
what somebody does while the screen appears dead — leaves an unverified
factor behind. Answering a challenge on that one asks for a secret nobody
ever scanned, so every code after it is wrong, with a message saying the code
was wrong. That one would have survived the other two fixes.

### The fix

The screen now knows whether this session has already used the second factor.
`two_factor_state()` was only ever asked *whether* somebody is enrolled; the
assurance level — the thing that separates "still owes us a code" from
"already through" — was read in the layout and nowhere else. The page reads it
too and passes it down, and the states are now: nothing set up, part way
through, owes a code, through, and **done just now**.

Plus a `try` around everything that talks to the authenticator, and a factor
chosen by being verified rather than by being first.

### Confirmed in the screen, not only in the API

A throwaway `ZZ Second Factor` was signed in against the real database and
walked through the real screen in a browser. The session was handed over as a
cookie rather than by typing a password into the form, so no credential was
entered anywhere.

- **Set it up** → QR and secret shown.
- A **wrong** code → *"That code was not right. It changes every thirty
  seconds — try the one showing now."* The QR stays up.
- The **right** code → *"Two-step sign-in is on. Your phone is set up."*
- **Reload** → *"Two-step sign-in is on. This sign-in used it."* Not another
  code prompt.
- A fresh **password-only** session → *"A code is asked for when you sign
  in."* Not a demand for one, because the practice does not require it yet.

Database afterwards: `totp/verified`, and the Admin roster listing them. The
person and their login were then deleted; the only factor left on the system
is the owner's real one, and `require_two_factor` is still `false`.

### What is not yet exercised

The step-up branch — an enrolled person asked for a code *because the practice
requires one* — cannot be reached without turning enforcement on for everybody,
and the instruction was to leave it off. The call it makes is the same
`challengeAndVerify` proven above, and the branch is covered by the new check,
but it has not been walked in a browser. Worth doing together on the day
enforcement goes on.

### The check

`scripts/check-second-factor.mjs`, in `prebuild`. It asks the three questions
the bug actually turned on, which is not the same as asking whether the screen
looks reasonable:

1. Every call to the authenticator sits inside a `try`.
2. On the path taken when the code was **right**, something is *set* for the
   screen to render — not merely cleared. Bounded to the enclosing block and
   to the part after the last early return, because otherwise the message set
   for a *wrong* code counts as saying the right one worked.
3. A factor is chosen by being verified, never by being first.

And that the page still reads the assurance level and passes it down.

**It was tested against the bug, not only against the fix.** Run against the
version as reported, it names all six faults. The first draft did not: it
asked whether the file had *any* state that is set and branched on, and the
broken file had `enrolling`, so it passed. A check written near a rule passes
the bug it was written for.

### One more thing the verify script taught

`verify_two_factor.sql` asserted the roster counted exactly **one** enrolled
person. That was written when nobody had enrolled; it failed today because
somebody finally had. It now asserts about the fixture person — enrolled, and
listed **once** despite carrying two abandoned attempts — rather than about a
total. An assertion that counts everybody starts failing the day the practice
starts using the thing it guards.

---

## Billing was down for everybody who used it (19 Oct 2026)

**Reported:** Margaret (Intake & Client Reports) gets *"Application error: a
server-side exception has occurred"* on every billing action. Admin works, so
it is role-specific.

**It was not role-specific.** That turned out to be the only part of the
report that did not hold, and it is worth recording because it would have
sent the next person looking in the wrong place. Put the fault back and sign
in as an Admin, and the Admin gets the identical error on the identical
click. Nobody could enter or update a billing item. Admin "working fine" was
Admin not having tried the same thing.

### What the logs said

```
Error: A "use server" file can only export async functions, found object.
  at .next/server/app/(app)/billing/authorizations/[id]/page.js
digest: 3989365429
```

Every export of a `"use server"` file becomes a callable server endpoint, so
an exported object is a contradiction: there is nothing to call. React
refuses the whole module the first time it is required.

Two files did it:

| File | Export | Arrived |
| --- | --- | --- |
| `billing/authorizations/actions.ts` | `EMPTY_BATCH` | 7769e27, 14 Oct |
| `billing/import/actions.ts` | `emptyImport` | earlier |

Both are the starting state of a form, which is why they were written next to
the actions that return them. Between them they cover adding an
authorization, editing one, the confirm queue and submitting - every billing
action one person had. Both now live in `lib/billing.ts`, where a constant is
only a constant.

**Not the navigation merge.** `de638bc` never touched billing; it changed
`lib/roles.ts`, the sidebar and three screens. The clock was running on a
rollback to the build before it, and the rollback would have cost yesterday's
two-factor fix and the writing standard without curing anything.

### The digest in the report was a different number

Margaret reported `1603980337`; production was logging `3989365429`; the
local reproduction produced `2406090998` and `2732931674`. They are all the
same fault. A Next.js digest is a hash computed per build, so **the same
error has a different digest on every deploy** and the number is not an
identifier to search on across builds. The message is.

### Why nothing caught it

- **`tsc` is happy.** The types are correct. `EMPTY_BATCH` really is a
  `BatchState`.
- **`next build` is happy.** Rebuilding the broken tree prints *Compiled
  successfully*. The rule is React's, and it is enforced when the module is
  first required on a request - on a dynamic route, that is in production,
  under a real person.
- **Smoke was happy, and this is the one that stings.** It opened `/billing`
  that morning and passed, because **opening a screen never loads the action
  module.** That happens on the POST, and in three months smoke had never
  made one.

### What now runs

**`scripts/check-server-actions.mjs`, first in `prebuild`.** A `"use server"`
file exports async functions and nothing else - not an object, not a
non-async function, not a default, not a re-export it cannot vouch for. 247
exports across 70 files pass. Run against the outage with the fault put back,
it names both offenders.

**Smoke posts the billing actions, as Margaret's role.** A new optional
`SMOKE_REPORTS_EMAIL` / `SMOKE_REPORTS_PASSWORD` account opens every screen
the Reports role reaches and then submits every form on `/billing` the way a
browser with JavaScript turned off submits one - the hidden `$ACTION_REF`,
`$ACTION_KEY` and previous-state fields React puts in a `useActionState`
form, posted back to the same URL with **no user field filled**, so each
action refuses on its own validation and nothing is written. Verified both
ways: four actions pass on the fixed build and all four fail with `HTTP 500 -
the action module did not load` on the broken one.

Only `/billing`, deliberately. It is the screen that carried both broken
modules, and its actions are the ones that refuse an empty submission. The
authorization record is opened but its actions are not posted blind: several
act on a record and one sends a packet to USOR, and this account cannot be a
system account, because a system account can only be Job Search
(`staff_system_is_job_search`).

**Until the owner creates that account the check says so loudly**, as a
GitHub annotation on every run, naming it as the gap this outage went
through.

### Confirmed, not assumed

A throwaway `ZZ Reports Tester` - Reports role, `billing/edit` grant, exactly
Margaret's shape - was signed in against the real database and driven through
the real screens. Add authorization, the record with its checklist and every
action form, and a bulk close carried out end to end on a synthetic
`VZZ000001` authorization: closed, reason logged, attributed to the tester.
No real authorization was touched, before or after. Then the same bulk close
as a `ZZ Admin Tester`, on the broken build, which is how the role question
was settled.

### Timing

Reported, logs pulled, cause found and both files fixed inside ten minutes;
the fix was live on production at `e363bb1` before the twenty-minute rollback
deadline. The six logged occurrences all sit between 19:10 and 19:11 on the
previous deployment, and there have been none since.

### And the fallback host

`zion-crm-red.vercel.app` now answers `308` to `crm.zionvocrehab.com`, path
and query preserved, set as a Vercel domain redirect rather than in
middleware so that preview deployments and the deploy check - which runs
against the custom domain - are untouched. Worth knowing: it is no longer a
fallback. If the custom domain ever fails, that address now fails with it.

---

## The stale ones can be found (19 Oct 2026)

**Asked for:** a Stale filter on Billing → Authorizations and a bulk Close for
the chosen rows with one reason applied to all, logged per record. Keep the
90-day submit block; Admin can still move a stale date on a single record with
a reason.

**Three of the four already existed**, which is worth recording so the next
person does not rebuild them. The bulk Close went in on 14 Oct: one reason,
`bulk_close` applying it row by row through `set_authorization_status` so each
record carries its own log line, and a result that says per row what happened
rather than one verdict for the batch. The 90-day block is
`authorization_blocked_from`, which is `stale_date + org_settings
.stale_grace_days`, and the submission checklist refuses on it. `moveStaleDate`
moves a single record's date, refuses an empty reason **on the server** rather
than only in the form, and writes the reason to `stale_reason` where 0156 logs
the change.

So the work was the filter, and one decision inside it.

### Stale is a fact, not a sentence

The working list already knew which rows were past saving - `is_blocked`, the
first branch of the attention line. The screen could have found them by
matching the words *"Cannot be submitted"*, and that would have worked today
and broken quietly the next time somebody rewrote the copy. 131 sentences were
rewritten yesterday.

`0221` lifts `is_blocked` out as a column of its own on
`authorization_attention_for` and carries it through `billing_worklist` as
`blocked`. Nothing else moved: the rule, every word of the attention line and
every urgency number are byte-for-byte what they were, and the migration says
so.

Two things made it awkward and are worth remembering:

- **Adding an output column means dropping the function.** `create or replace`
  will not change a signature. The list had to go first, because it reads the
  other one.
- **`authorization_attention(uuid, date)` was left alone deliberately.** The
  `authorization_record` view is built on it, so changing its shape means
  dropping and rebuilding that view - and a single record has no use for a
  flag that exists to filter a list. It goes on selecting `attention` and
  `urgency` by name, which the new column does not disturb. The view, the
  single-record attention and `billing_needs_action` were all read back after
  the migration to prove it.

### On the screen

A third chip beside Needs action and Show all: **Stale (2)**. It shows the
rows that can no longer be submitted, which is exactly the set the bulk Close
is for, and the checkboxes and the Close form are the ones that were already
there. The chosen view survives the billing-office filter and the confirm
queue's Open links, because a filter you lose by clicking anything is not a
filter.

The empty state says which view is empty: *"Nothing is past the grace - every
authorization here can still be submitted."*

### What is asserted

`supabase/verify_stale_is_a_fact.sql`, rolled back like the rest. Four
fixtures - a day past the grace, a day inside it, one not yet ended, and one
already submitted - and then the assertion that matters: **the flag and the
sentence agree on every row in the list, in both directions.** Rewrite the
copy without the rule and it fails; change the rule without the copy and it
fails. It also pins the grace at 90 days, and says in the failure message that
this is the assertion to change if the owner ever moves it.

105 verify scripts pass.

### Left as it was

`moveStaleDate` is open to Admin, Billing, and anybody holding a `billing/edit`
grant - which is Margaret. The instruction was that Admin *can still* do it,
which reads as keeping the escape hatch rather than narrowing it, and taking
access away from Billing is not a change to make on an inference. Say the word
and it becomes Admin-only.

---

## The 2025 caseload, closed out (22 Oct 2026)

Done on the owner's instruction, in one transaction, attributed to the Admin
who asked for it. Every row carries its own log line with its own reason,
because `zion.directory_reason` is what the client change log reads.

### What the counts turned on, and why they were reported first

Two columns looked like an authorization's date and were not: `received_on`
and `created_at` are stamped September and October 2026 on **all 162 rows** -
they are the import, not the authorization. The real history is in
`start_date` (2025-02-14 to 2026-09-20) and `bill_by`. Which one "dated 2026"
meant moved the client count from **30 to 17 to 6**, so it went to the owner
rather than being chosen here.

The activity test was dropped in the end, which was the right call for a
second reason the counts showed: the practice has **14 contact-log entries in
total, across 10 clients**, so "no contact-log entry in 2026" was never going
to protect anybody.

### What was done

| | |
| --- | --- |
| Clients referred in 2025 | 61 |
| → marked **Inactive**, reason "2025 caseload close-out" | **41** |
| → already Closed, left alone | 20 |
| Authorizations closed, reason "2025 — not billed" | 4 |
| Submitted or Paid, untouched | 144 |

Active clients: 73 → **31**.

**The twenty already-Closed clients were left Closed.** Closed is the more
final of the two states and they are already off every active list; moving
them to Inactive would have made them *easier* to reopen, which is not what
closing out a caseload means. Said here because it is a reading of the
instruction, not a literal execution of it.

The four authorizations: `V1011562` Kai Kessler, `V101697` and `V1016978`
both Harper Hollis, `V9997978` Ellis Ellery. Two of them are the same two rows
the Stale filter had just started showing.

### Still holding an open authorization

Four of the deactivated clients have an authorization that is neither Paid nor
Closed, which is the list the owner asked for:

| Client | Stage | Open authorization |
| --- | --- | --- |
| Blair Barlow | Job Development | V1041928 (Due) |
| Casey Chandler | Job Coaching | V999364 (Due) |
| Gale Garrow | Placement | V1041336 (Due) |
| Morgan Marrow | Closed | coaching 1058 (Due) |

Their billing is untouched, as instructed. Reactivating any of them is one
action on the All clients view.

### The duplicate

`Indigo P. Ives` was an import artefact: created 2026-09-29, no client number,
one authorization, sitting Active while the real record - `Harper Hollis`,
client 1064, referred 2025-11-24 - sat Closed with the same authorization
dates one digit apart. Merged into 1064, which now holds **2 authorizations
and 2 documents**, plus the stage history, tasks and notifications that came
with it. `merge_clients` moves every foreign key to the kept record, fills its
blanks without overwriting anything, and is Admin-only.

### The footprint, measured

`backup-fingerprint.mjs` before and after: 133 of 142 tables byte-identical.
What moved is exactly what should have: `authorization_events` +4,
`directory_changes` +43 (41 deactivations and 2 merge entries), and changed
contents in `clients`, `authorizations`, `client_stage_history`,
`client_recents`, `tasks` and `notifications`. Nothing else.

The executed script is kept at `supabase/once_2026-10-22_close_out_2025.sql`.
It is not a migration and is not meant to run again; the system of record for
what it did is `public.directory_changes`.

---

## The clients board (22 Oct 2026)

Clients opens on the active caseload as a board: seven fixed columns in the
order the work happens, one card per person. The list it replaced is a click
away as **All clients**, which is where an inactive client is found, searched
for, and put back.

### The seven, and what the old stages became

| Was | Is | |
| --- | --- | --- |
| Referral | **Intake** | 19 clients |
| Intake | **Intake** | |
| Assessment | **Assessment** | 5 · headed "Assessment (WSA)" |
| Job Development | **Job Development** | 2 |
| — | **Job Search** | new, empty |
| — | **Life Skills** | new, empty |
| Placement | **Job Placement** | 2 |
| Job Coaching | **Job Coaching** | 3 |
| Follow-Along | **Job Coaching** | owner, 22 Oct: it is coaching |
| Closed | *their last real stage, else Intake* | |

**Closed stopped being a stage.** It was both a stage and a status, and the
status is the one that means anything: a client who is finished has a status,
not a column. A client whose stage said Closed keeps the last stage they were
really in, read out of their own history. That is also what lets Reactivate
offer somebody back the column they left.

The stored value stays `Assessment`; the header says "Assessment (WSA)",
because a heading is where a clarification belongs rather than in every
history row written since February.

### Three rules that live in the database

**A move needs a note**, and that is the trigger's rule, not the form's. The
dialog asks, and a direct `UPDATE` is refused too - which is the whole point:
an import, a sweep, the agent and a hand-typed update at two in the morning
are all held to it. `verify_the_clients_board` asserts it against a bare
update, not against `move_client`, for exactly that reason.

**Closing refuses while an authorization is Submitted and unpaid**, and names
it. That money is with USOR; closing the client would close the authorization
with them and nobody would be chasing it.

**The chip on a card is never hand-set.** It is the single alert the database
already computes for that client's live authorizations - the same sentence the
record screen and the working list show - so the three cannot tell somebody
different stories.

### One query, measured

`clients_board()` returns every card with its stage, goal, counselor, assigned
staff, days in stage, the services currently authorized and the one alert.
Seeded to **501 clients inside a rolled-back transaction: 122ms cold, 103ms
warm**, against a one-second budget. The two things that would have been
per-card - the service tags and the alert - are aggregated over the whole
caseload at once, the way `billing_worklist` learned to in 0206.

It is `security definer`, so it reads past RLS by design, and therefore
**checks who is asking**: without that line any signed-in account, including a
client with a portal login, could have asked for the practice's entire active
caseload with names, goals and counselors attached. Caught by the portal's own
`verify_portal_rls`, which counts elevated functions that never check.

### Seven accents, both themes

`--stage-intake` through `--stage-job-coaching` in `tokens.css`, light and
dark, walking the existing palette from green to sand in the order the work
happens - so the board reads as a progression rather than seven unrelated
colours. Each carries its column header and a 4px left edge on every card
beneath it. All fourteen are checked as **text** on both grounds, which is the
stricter of the two jobs and clears the 3:1 an edge needs: `check-theme` now
holds 51 pairs per palette, lowest 4.85:1.

### What the rename broke, and how it was found

**Four database functions still said the old words.** `intake_referral` and
`referral_from_conversation` *inserted* clients at 'Referral', so a referral
arriving from a scanned form, a text or the website would have failed outright
against the new constraint. `referral_received_on` looked for the day somebody
reached 'Referral', so every referral would have read as arriving the day the
record was made. `referrals_without_authorization` chased clients at
'Referral' and would have chased nobody.

None of this was found by reading. Three verify scripts with nothing to do
with the board - texting, the intake, the web chat - failed on
`clients_stage_check`, and all three got there through a function. 0224 is
those four, each the live definition with one phrase changed, **built by a
script that dumps and edits rather than by hand**: the first draft was
reconstructed from a fragment and quietly lost half of
`referral_from_conversation`, including its role check.

**And a blanket rename broke a test's meaning rather than its syntax.**
Rewriting `'Referral'` to `'Intake'` across 33 verify scripts left
`verify_pipeline` asserting that a client standing at Job Coaching had not
reached Job Coaching. It was restored from git and redone by hand against the
new ladder. Same lesson as the copy sweep in October: a search-and-replace
does not know what the text means.

**The stage history is deliberately not constrained to the seven.** It is a
record of what happened, not a list of what is allowed; constrain it and the
next rename makes every earlier row unreadable. A verify fixture that writes
a synthetic 'ZZ Stage' to prove the activity view surfaces stage changes is
right to, and it caught the overreach.

### Checked

`verify_the_clients_board` - fifteen assertions, rolled back. A move refused
without a note and refused on a note of spaces; the move recorded with from,
to, who, when and the note; the same move in the contact log; closing refused
while an authorization is submitted and unpaid, with the number named; closing
taking the open authorizations with it; an inactive client never on the board;
reactivating restoring the stage asked for; every card an active unmerged
client in one of the seven columns; and anon able to do none of it.

**107 of 113 verify scripts pass.** The six that do not are not this work:
five came in with the client portal merge (`verify_portal_rls`,
`verify_portal_role`, `verify_records_request`, `verify_system_account`,
`verify_retention`) and one is an old fixture writing a funding source its own
constraint forbids (`verify_two_assignments`). They are listed below because
one of them is worth attention.

### What the portal's own check is saying

`verify_portal_rls` reports **39 security-definer functions that any
signed-in account can execute with no check of who is calling** - including
`set_authorization_status`, `bulk_close`, `edit_authorization` and
`submit_authorization_on_send` - and two tables a portal client can read
(`billing_service_rules`, `practice_forms`). Two more were mine and are fixed.
The rest predate this work and are a real finding: a client with a portal
login is a signed-in account. Not touched here, because thirty-nine functions
across billing is its own piece of work and not something to do quietly inside
a board.

### Done in the screen, not only in SQL

A `ZZ Board Fixture` client was created, opened from a card, moved Intake →
Assessment through the panel with a note, and then checked in the database:
stage changed, history holding `Intake -> Assessment` with the note, who and
when, and the contact log carrying the same line. Then deleted.

### Still open

**The optional attachment on a move.** The column
(`client_stage_history.document_id`) and the RPC parameter are in place and
the dialog has room for it, but uploading a file *during* a move is not wired:
uploads go browser-to-storage and then record, which is a two-step flow worth
doing properly rather than squeezing into this dialog. A file put on the
client's Files tab is already on the record; linking one from the move dialog
is a small follow-up.

**`SMOKE_MOVE_EMAIL` / `SMOKE_MOVE_PASSWORD`** - a Job Search account that can
write, plus one permanent inactive client named `ZZ Smoke Board`. With them,
every deploy moves that card between Intake and Assessment, asserts the
contact log, and asserts a move with no note is refused. Without them the run
says so as an annotation. It cannot use the usual `SMOKE_EMAIL`: that is a
system account and the database refuses its writes by design, which is what
makes the rest of the deploy check safe to run unattended.

### And a types bug worth keeping

`gen-types` rendered a `text[]` return column as `string` and a `uuid[]`
function result as `string`. The board's `services` and the portal's
`conversation_ids` were both mistyped, and every use of them as an array was a
type error waiting for somebody to write one. Both levels fixed.

---

## The elevated functions, and a suite that is finally green (22 Oct 2026)

### Two clients back on the board

Blair Barlow to Job Development and Gale Garrow to Job Placement, both with
"Still in service — reactivated 22 Oct" on the record and in their contact
log, attributed to the Admin who asked for it.

### The 39, counted properly

`verify_portal_rls` named 39 security-definer functions "a signed-in user can
call with no check of who is calling". Checked one at a time against the
database, that number was wrong in both directions.

**Ten were guarded and the check could not see it.** It looked for the *names*
of the guard helpers in the function body, so a guard one call deeper was
invisible. `bulk_close` checks `billing_hands()`, which checks
`current_staff_role()`; the check saw neither. Called as a real Job Search
member of staff, `bulk_close`, `bulk_mark_paid`, `set_authorization_status`,
`edit_authorization` and `records_request_bundle` all refuse, in their own
words. They were never open.

That matters more than being tidy. Thirty-nine names with ten wrong is how a
check teaches people to skim past it.

**And one was wide open.** `billing_followups_on` went through: any member of
staff could raise chase tasks across the whole practice and shift every
follow-up date fourteen days. It is the nightly sweep, called from
`/api/cron/notify` with the service role, and nobody signed in has any
business running it by hand.

| | Before | After |
| --- | --- | --- |
| `bulk_close` as Job Search | refused | refused |
| `bulk_mark_paid` | refused | refused |
| `set_authorization_status` | refused | refused |
| `edit_authorization` | refused | refused |
| **`billing_followups_on`** | **went through** | **refused** |
| `placement_clock_started` | refused by luck | refused by grant |

### A portal client is `authenticated`

This is the part that changed the scope. There is a `portal_client` database
role, and it is **not** what the portal signs in as. A client with a portal
login is a Supabase auth user with role `authenticated` and a session claim,
told apart from staff by `is_active_staff()` being false and nothing else.

So everything `authenticated` may execute, a client of the practice may
execute - and the 24 *readers* the check also named were not a footnote. What
is due on each client, which referrals have no authorization, a staff member's
email, the rate for a service, a billing-office reconciliation: all readable
by any client who knew the function's name. Two tables as well -
`billing_service_rules` answered `using (true)`, which was written when
`authenticated` meant staff and stopped being true when the portal arrived.

All of it is closed. 0225 guards the writers, 0226 and 0230 the readers, 0227
the two tables.

### Three mistakes made while closing it

**`is_active_staff()` was the wrong predicate.** It is false for the server
itself - the nightly sweep, the cron routes, every server action using the
admin client. Fifteen verification scripts went red within a minute of 0226,
which is where that would otherwise have been found: in production, a
fortnight later, with a cron job quietly returning nothing.
`reader_may_answer()` asks the question that actually matters - no claims at
all is the server, the service role is the server acting as itself, a
signed-in user has to be staff.

**Marking a function STABLE broke a policy.** 0225 marked
`authorization_is_coaching` stable on the grounds that it only reads. It does
only read - and it is called from the WITH CHECK on `service_entries`, after a
BEFORE trigger has created that month's authorization *in the same statement*.
A STABLE function uses the statement's snapshot and cannot see a row the
statement just made. It answered false, the policy refused, and a Job Coach
could not log coaching hours. The volatility was load-bearing.

**And a policy helper cannot carry a guard of its own.** Wrapping that same
function in a caller check gave it a second rule that could disagree with the
policy, and when it disagreed it returned null, and a null in a policy is a
refusal. The policy *is* the caller check. The verification now exempts any
function named inside a policy expression, which is a rule rather than an
exception for this one.

### The check, corrected

`verify_portal_rls` now resolves guards **through the call graph** - a
function is guarded if it asks who is calling or calls something that does -
names writers by whether they actually contain a write rather than by
volatility, and exempts policy helpers. It fails on any unguarded elevated
function, reader or writer, which is stricter than it was asked to be and
currently green.

Refusals are logged by `refuse_elevated()` as a server WARNING carrying who,
what and when. Not a table, and not for want of one: the exception rolls the
calling transaction back and an INSERT made just before it would go back with
everything else.

### The suite is green: 113 of 113

For the first time. The six that were failing:

| | What it was |
| --- | --- |
| `verify_portal_rls` | the 39, above |
| `verify_portal_role` | an eight-name allowlist, written when the portal did eight things and now does twenty-two. Replaced with the rule it was standing in for: the client role may execute nothing but the portal's own, and everything it may execute scopes itself to the session's account |
| `verify_records_request` | `portal_requests` and `portal_resumes` hold the client's own words and were in no section of the bundle, so a client asking for their file would have been handed one with pages missing |
| `verify_system_account` | three portal tables did not refuse the deploy account's writes |
| `verify_retention` | **mine.** See below |
| `verify_two_assignments` | a fixture writing a funding source its own constraint forbids |

### The one I broke, and what could not be recovered

0223 took 'Closed' out of the stages. `client_retention` worked out when a
file closed by looking for the most recent stage-history row saying 'Closed' -
so after the remap `closed_on` was null for everybody, `due` was false for
everybody, and **nothing could ever come up for disposal again**. Nothing
errors; a legally-required list is simply empty for ever.

0229 puts the date where it now belongs: `clients.closed_at`, stamped by a
trigger when the status becomes Closed and cleared if they are reopened.

**What is gone.** The remap overwrote the stage-history rows that said
'Closed'. Of the 25 closed clients, 22 never had such a row - their file holds
one entry, the day they arrived - so nothing was lost and their closure date
was already unknown. For the other three the row existed and now reads
'Intake'; those dates are gone and are not guessed at here. A file whose
closure date is unknown is never due for disposal, which is the safe
direction: a record kept too long is a filing problem, a record destroyed too
early is not recoverable. **Setting those three dates from the paper file is
the owner's to do.**

The trigger also fires only on a transition, not on insert: a client imported
with status Closed was being recorded as closing the day they were imported,
and an invented closure date starts a real retention clock.

### A file can come with a move

The move dialog takes an optional file and a document type. The bytes go
straight from the browser to storage, the way Add file does it and for the
same reason - a fifty-megabyte scan has no business passing through a server
action - and only the row is recorded through the server, once the file is up.
The move then carries that row's id, so the stage history says which document
came with it. If the upload fails the move does not happen: a move that
quietly lost its paperwork is worse than one that did not happen.

Done end to end in the screen: a file attached to a move of a ZZ fixture, the
attachment recorded with its own SHA-256 and a note saying which move it came
with, and `client_stage_history.document_id` pointing at it. Then deleted,
file and all.

### The mockup

**`zion-board-mockup.html` is not in the project folder, the parent folder,
the Desktop or Downloads.** It has not arrived on this side either time. The
board was built from the written description.

There is a `client master board for 2026-09-22 023851.png` beside the briefs,
and it is not that file: it is the practice's Notion master list from 22
September - a **table**, one row per client with columns for assigned staff,
status, stage, email, availability, date of birth, ethnicity, address and
preferred location. A list, not a board, and from before the board was asked
for. Two things in it are worth knowing anyway: it uses a stage called
*Onboarding* that is not one of the seven, and statuses *New* and
*Unreachable* that the CRM does not have.

---

## Sixteen records that were not clients, and a board that fits (22 Oct 2026)

### The two closure dates, named

0223 overwrote the stage-history rows that said 'Closed'. Chasing which were
actually lost turned up a smaller and more recoverable answer than the first
count suggested.

**Only two clients lost a date, not three.** The third - Harper Hollis, client
1064 - has a second history row dated 2026-09-29, but it was *written* at
23:10 that evening, which is when the duplicate record was merged into him.
It is the merged record's arrival row, not a closure. 1064's own history is
one row: the day he arrived. His closure date was always unknown.

The two that did lose one:

| Client | Likely closure date | Why |
| --- | --- | --- |
| **Lane Lindquist** (no client number) | **10 Sept 2026** | second history row, written 2026-09-10 03:05 |
| **Noor Novak** (client 1060) | **10 Sept 2026** | second history row, written 2026-09-10 03:04 |

The remap changed only the stage word, so **the dates on those rows survived**.
Both were written minutes apart during the September import, which is what a
bulk "mark these closed" looks like. They are offered as candidates, not set:
whether 10 September is when the file closed or merely when somebody recorded
it is a question for the paper file.

### Sixteen deletions

Matched loosely, five of them spelled differently from the list: *Stephen
Bittaker* → **Stephen Bitteker**, *Sallay Mansary* → **Sallay Mansaray**,
*Jeanette Hicks* → **Jeantte Hicks**, *Blayce Mlaya* → **Blayce Malaya**,
*Amalynn* → **Amalynn Husband (Braden's mom)**.

Two names drew a second candidate, and both second candidates are different
people who were left alone: **Noor Novak** (client 1060, closed - and one of
the two above) is not Trinity Trujillo, and **Jules Jarrow** is not Jessica
Dominguez. *Frankie Fenwick* is likewise not Stephen Bitteker and is still
there.

None of the sixteen had an authorization, a ledger posting or a legal hold, so
the rule had no objection to any of them. All went through `delete_client`,
which wrote a `client_deletions` row for each naming what went with them -
notes, stage history, notifications, and for two of them a large mail log
(Stephen Bitteker 60 messages, Melanie Fabre 12).

**One is also a counselor.** `Melanie Fabre` the client was a duplicate of
`Melanie Fabre Morales`, who is a USOR counselor with an @utah.gov address -
which is presumably exactly why she was on the list. The counselor record is
untouched. (`Mary Vasquez` matched *Mary* Kautai on the first name only and is
unrelated.)

Clients: 97 → **81**, of which 17 active.

### The one that would not delete, and why that was a bug

`Munahi Ngarambe` refused:

> insert or update on table "client_document_events" violates foreign key
> constraint "client_document_events_client_id_fkey"

Not the rule - the rule had already said yes. She has two documents on file.
Both `attachments` and `client_document_events` cascade from `clients`, so
deleting her removed the attachments, and removing an attachment fires
`client_document_log`, which inserts an event naming the client. By the time
the foreign key is checked at the end of the statement the client is gone and
the insert has nothing to point at.

The same shape as the staff change log that made a staff row undeletable: an
audit trigger firing while the thing it audits is being removed. 0231 has the
log stand aside, and only for the client actually being deleted - a setting
`delete_client` sets and clears around the one statement. She deleted on the
retry.

**The other fifteen went through only because they had no documents.** Any
client with a file on record would have hit this.

### Delete, from both places

It was already on the client record for Admin, at the foot of the Profile tab
under **Delete this client**. It is now on **All clients** as well, beside
*Take off the board* / *Put back*, for Admin only, with the same two steps the
record asks for: a reason, and the client's name typed out. The typed name is
not security - it is the step that makes somebody read which row they are on,
and a list is exactly where that mistake is easiest to make.

### The board fits

| Width | Columns | Each | Sideways scroll |
| --- | --- | --- | --- |
| 1440 | 7 | 154px | none |
| 1280 | 7 | 131px | none |
| 390 | 1, picked | full width | none |

`repeat(7, minmax(0, 1fr))` rather than `1fr`, because a grid track's default
minimum is its content: one long client name would otherwise push the row
wider than the frame, which is the scrollbar this removes.

Counts moved into the headings - a chip of its own cost a line in every
column, seven times over. Descriptions cut to one line each. Card text wraps
on word boundaries (`break-word`, not `anywhere`, which was splitting "Job
Development" into "Job Developme / nt"), and a goal is clamped to three lines,
because some run to forty words - *"Industries: Retail/Commercial,
Healthcare/Pharmacy, Library. Skills: …"* - and in a seventh of the frame that
is the entire card. The full goal is in the panel when the card is opened.

Below 1280 the columns scroll sideways again rather than become seven slivers;
below 640 one stage shows at a time, chosen from a picker that carries each
stage's count.

**A note on 131px.** Seven columns in 965px of content area is what the
instruction asks for and what it costs - the sidebar and page gutters take the
rest of the 1280. It reads, and nothing is hidden off the edge, but it is
tight. Narrowing the sidebar to icons (the control is already in the header)
gives each column about 40px more.

113 of 113 verify scripts still pass.

---

## Two ways off the board (22 Oct 2026)

The card panel has a **Remove from board** heading with two choices, and the
card's *Move to…* menu carries the same two as its last items, after the seven
stages. They are deliberately two controls rather than one with a mode: a
single control that changed what the button meant is how somebody closes a
client they only meant to tidy away.

**Make inactive** is a filing decision. The card leaves the board and nothing
else happens — the authorizations stand, the billing stands, the record
stands, and putting them back is a note and a stage on All clients. Anybody
who can move a card can do it, because deciding a card does not belong on
today's board is the same kind of decision as deciding which column it sits
in.

**Close** ends the work. It takes the open authorizations with it and refuses
while money is out with USOR. Admin, Intake & Client Reports and Billing, as
before.

### The rule moved into the database

Making somebody inactive used to be done by the screen: a direct update and a
line in the contact log, written in the server action. That put the rule in
one caller — so an import, the agent, or anything else that wrote the column
could take a client off the board with no note and no log at all, and the
role check lived where only that one screen could see it.

`deactivate_client` (0232) is a function now, for the same reason
`move_client` is. It refuses an empty note, refuses somebody who is not
staff, refuses a client who is already inactive or closed, and writes the
note to two places: the client's own contact log, and the directory change
log beside the status change itself. The server action is four lines and a
message.

The role check went with it — or rather, went away. There is no role check on
making somebody inactive any more, here or on All clients, where the control
had been Admin, Intake & Client Reports and Billing only. The same act now
has the same rule everywhere, which is the owner's instruction read
consistently rather than applied to one screen.

### Asserted

In `verify_the_clients_board`, rolled back:

- a client cannot be taken off the board without a note
- making somebody inactive takes them off the board
- **and leaves their authorizations exactly where they were** — which is the
  whole difference from Close, so it is asserted rather than assumed
- the contact log carries the note, the person and the day
- their card is gone from the board
- **a Job Search member of staff cannot close a client**
- **— and can still take one off the board**

The change log is not asserted on a fixture, and the reason is worth writing
down rather than leaving as a gap: `directory_change_log` deliberately skips
any record whose name is a fixture name, so that a verification run does not
fill the practice's audit trail with ZZ people. Every client in that script
is a ZZ person. What is asserted instead is that the silence is the rule and
not an accident — if `is_fixture_name` ever stops recognising these names,
the log would start filling with them and the script would say so.

The real path was checked separately against a non-fixture name inside a
rolled-back transaction:

```
change log:  status {"from": "Active", "to": "Inactive"}
             "Paused at their own request." by Francis Weah
contact log: Off the board | Made inactive from Active
             "Paused at their own request." by Francis Weah
```

### Done in the screen, by both roles

As a **Job Search** account that can write: the card menu offered the seven
stages and *Make inactive*, with no *Close*; the panel offered *Make inactive*
alone. Making a client inactive went through and landed in the contact log
under that person's name.

As an **Intake & Client Reports** account: both appeared, in the panel and as
the last two items of the menu. Closing a client who had an authorization
still with USOR was refused in the dialog, naming it — *"ZZ Off Two has
VZZOFF01 still with USOR and unpaid. Chase or record the payment before
closing them."* With that one paid, closing went through, took the one Due
authorization with it, and said so.

113 of 113 verify scripts still pass.

---

## Client email (23 Oct 2026)

The practice already read its mail in the CRM and already sent from it. What
it could not do was keep any of it on a client, which meant the record of what
had been said to a counselor lived in whoever's Outlook had said it.

### Filing is a decision somebody makes

The sentence the whole feature is built on is the owner's: *"Nothing in a
mailbox is read, scored or stored unless filed; the CRM stores only filed
messages."* Everything below follows from taking it literally.

`mail_log` has carried a line about every message that matched a known
address since the sync was built — subject, date, direction, counterpart,
link. 0233 gave it the record of the *decision*: `filed_by`, `filed_at`,
`filed_how` (one of **sent**, **auto**, **by hand**), `restricted`, and
`unfiled_at`/`unfiled_by`/`unfiled_reason`.

Three ways a message comes to be on a client, and the screen says which:

- **sent** — the practice wrote it from the record.
- **by hand** — somebody dragged it onto a client, or opened it and pressed a
  name.
- **auto** — a reply arrived on a thread somebody had already filed. This is
  the only way a message reaches a client without a person choosing it, and it
  is not really an exception: the choice was made when the thread was filed
  and the sweep is honouring it. `client_for_thread` answers which client a
  conversation belongs to, **ignoring unfiled rows** — taking a thread off a
  client is a decision too, and a reply should not quietly undo it.

**Unfiling keeps the row.** It has to: the owner asked for unfiling to be
logged, and a log you can erase by using it is not a log. The row stays with
the reason on it and drops out of `client_mail`, which is what "removes the
message from the client's view, never from the mailbox" means from the
database's side.

### Where two instructions pulled against each other

> "Replies to a filed thread file onto the same client, marked auto; **anyone
> can unfile one**."
> "Unfile: the person who filed, or Admin."

Under the second rule alone, an auto-filed reply could only be unfiled by an
Admin — because nobody filed it, so nobody is the person who filed it. The two
are not actually in conflict. The second exists because the person who put
something on a record knows whether it belonged; the first says what to do
when there is no such person. 0242 reads them together: **a message nobody
filed can be taken off by anybody on the staff; a message somebody filed stays
theirs or Admin's.**

### Composing from the record

`/mail/compose?client=…` is a different screen from the blank one, not the
same screen with the boxes filled in. The recipients are **picked, not
typed** — counselor, billing office, the client's own address if it is on
file, the assigned staff member, each from the record — because an address
typed into a box is the one way a client's business reaches the wrong person
with the same surname. Anybody else goes in Cc by hand.

Three rules the owner set, checked in this order:

1. **A client is written to at the address on their own record.** Any
   recipient that is *some* client's address has to be *this* client's.
2. **A form goes as an attachment, never a link.** A body containing a link to
   the CRM, the portal or a storage URL is refused in one sentence naming the
   fix.
3. **Documents are attached from the client's file**, by reference. The bytes
   come out of storage through the sender's own client, so the storage policy
   decides whether they may have the file — a restricted document somebody
   cannot open is one they cannot attach, and that is one rule in one place
   rather than two that have to agree.

Anything sent is filed on the client as **sent**, and a line goes in the
contact log with who wrote, to whom, about what and when.

### Finding out what was sent

`sendMail` answers 202 and says nothing, which was fine while nobody needed to
know what had been sent and is useless now that it has to be filed. So the
message is written as a draft first — Graph answers that with an id and a
conversation — and the draft is then sent. Sending moves it to Sent Items and
may change its id, so the copy there is found by thread (a `$filter` on
`conversationId` with a sort is the kind of query Exchange answers with "too
complex", so the last ten are read and matched in memory). If it is not
indexed yet the draft's facts are filed with its thread, and the sweep files
the Sent Items copy onto the same client when it next runs — two rows on one
thread, both correctly on the client, which the record shows as one
conversation.

### The three letters

Admin → Templates holds **Authorization request**, **Progress report cover
note** and **Renewal chase**, with the merge fields the owner named:
`{client}` `{client_no}` `{counselor}` `{authorization}` `{service}`
`{issued}` `{ends}` `{me}` `{signature}`. The merge happens in the database so
the fields come from one place and a name is spelt the way the record spells
it. A field with nothing behind it leaves a visible gap — `——` — because a
sentence that reads perfectly with the date missing is a sentence that gets
sent with the date missing. Editing refuses an unknown field by name; a
counselor should never receive `{client_number}` in curly brackets.

Note and text templates stay where they are edited today. Moving them would be
a change nobody asked for.

### Who hears about a reply

A reply that filed itself tells the client's assigned staff member and one
standing recipient the practice names — Margaret, Admin-configurable on
Admin → Templates — in the bell and on My day. **Nobody else**, and that is
why the notification is written by name rather than through `notify_person`,
which stamps the recipient's *role* into `roles`. The read policy on
`notifications` lets anybody with that role see the row, so the convenient
path would have shown one client's correspondence to every Job Coach in the
practice. An empty `roles` and a `staff_id` is the same table saying "this
person, nobody else".

Only an **incoming** reply, and only an auto-filed one. Outgoing mail is
somebody in the practice writing and they know they wrote it; a message filed
by hand was read by the person filing it.

### Mail within a minute, with the sweep still behind it

Each connected mailbox is subscribed to Microsoft's change notifications
(0241). Microsoft posts to `/api/graph/notify`, which echoes the validation
token to be created at all, checks that every notification carries the
`clientState` its row holds, believes nothing else in the payload, and syncs
that mailbox. The sync runs *after* the response, because Microsoft treats a
slow endpoint as a failing one and drops the subscription after enough of
them.

`includeResourceData` is false on purpose. A notification carrying the message
would be a body arriving uninvited, which is the one thing the whole feature
is arranged to prevent.

**The fifteen-minute sweep stays, and it is what creates and renews the
subscriptions.** A delegated subscription is tied to a token that can be
revoked and expires inside three days whatever happens; anything depending on
a webhook arriving needs something behind it that does not. The subscription
makes mail arrive sooner. It is not what makes it arrive. The Mail screen says
when the mailbox was last swept, in words rather than a timestamp — "synced 4
minutes ago" answers the question somebody is actually asking.

### The rule that had to change, and the check that had to get sharper

`scripts/check-mail.mjs` held one blunt rule: nothing that touches mail
touches the database. Filing made that untrue — a sent message has to land on
the client and in the contact log — and the honest response was not to weaken
the rule but to write the thing it had been protecting.

`lib/mail-filing.ts` is now the one module that writes to the database about
an email, and it is deliberately the one module that cannot read one: it
imports neither Graph module, and none of its types has anywhere to put a
body. The check holds three things that together mean a body can never reach a
column — the two Graph modules cannot see the database; a module that can see
a body writes nothing itself; and the filing module cannot see a body. The far
end is `supabase/verify_mail.sql`: no column exists to put one in.

Each part was proved by putting the fault back and watching it fail. Four out
of five did. The fifth — "this check is checking nothing if the filing module
has stopped writing" — **passed the bug**, because `DB_WRITE` matched
`createHash(...).update(bytes)` and read a hash as a database write. It now
matches supabase's own shape, a table and then the verb.

### Verified

`supabase/verify_client_email.sql`, rolled back, 21 assertions:

- a message sent from the record is on the client and says it was sent, and
  the contact log carries who wrote to whom about what
- a reply on a filed thread files itself, marked auto, **with nobody's name on
  it**
- unfiling is refused without a reason; it comes off the client; **the row
  stays with who took it off and why**; a reply nobody filed can be taken off
  by anybody on the staff; a fully unfiled thread stops answering, so a reply
  does not undo the decision
- nothing unfiled can be stored at all — asked as "there is nowhere to put one
  and no way in", not as "there is none", which proves nothing: no column a
  body could occupy, nobody signed in can insert a row, and filing refuses a
  client who is not there
- a restricted thread is readable by the client's own staff member and is **a
  row with no words in it** to everybody else — redacted, not hidden
- the reply tells the assigned staff member and the standing recipient, none
  of the notifications carries a role, and a colleague in the same role who was
  told nothing can read none of them
- it is on My day as well as in the bell
- every template fills in, in one question, and leaves no field in brackets

Two of those were bent to be sure: a notification stamped with a role, and a
`client_mail` that hides a restricted thread instead of redacting it, both
inside a rolled-back transaction. The first attempt at the role test **read a
deliberately leaking notification as unreadable**. Every role in the practice
currently has exactly one person in it, so asking as whoever happens to be
third proves nothing — their role would not match either way. The fixture now
borrows the assigned staff member's role for the length of the transaction, so
the condition is made rather than hoped for.

### What the suite caught on the way

Four failures that were nothing to do with mail, and two that were:

**A grant nobody wrote.** `org_settings` is granted column by column, because
it holds the practice's EIN. Two new settings arrived without grants, and the
screen that edits them would have read null and written nothing, silently.
This is the third time — 0218 is the same fault on `require_two_factor` and
says so in its own first paragraph.

**Four writers where there should have been one.** Adding a defaulted
parameter to `log_mail_message_internal` and its three wrappers created a
*second function beside each*, because a new parameter is a new signature. Two
things went wrong at once: a ten-argument call became ambiguous, and — worse —
a new function starts with EXECUTE to PUBLIC, so three writers that had been
deliberately withheld from `authenticated` arrived wide open. 0235 drops the
originals and sets the grants explicitly. The lesson the elevated-function
sweep already wrote down, learned again: **a new signature is a new function,
with a new function's default grant.**

**An elevated reader that asked nothing.** `verify_portal_rls` named
`client_for_thread` — security definer, granted to anybody signed in, checking
nothing. It is a read and what it reads is small, but "small" is not a rule:
handed a conversation id it answers which client that correspondence belongs
to. It cannot simply be revoked, because a person's own sync calls it with
their session, so it asks `reader_may_answer` instead.

**A median that had outlived its fixture.** `verify_money_baseline` asserted
the median days-to-submit reads 10, which was true while the fixture's
authorization was the only one the practice had ever submitted. On 21 and 22
October two real ones were submitted, 22 and 23 days after they arrived, and
the median became 16. The measure was right and the assertion was quoting a
table it does not own — the same mistake the retention figures in that script
had already been rewritten for once. It now asserts the median lies inside the
spread the practice actually took, and that adding a faster authorization
pulls it towards itself and never away.

**A checklist line that answered neither yes nor no.**
`verify_submission_gate` asks that no line of the submission checklist, on any
authorization the practice actually has, comes back null — because a null
reads as a tick. One did: *"Service dates are the work's own"*, on V1037898.
The test was `not (service_start = start_date and service_end = end_date)`,
and that authorization has a service end in October and **no end date at
all**. So `service_end = end_date` is null rather than false, `true and null`
is null, and `not null` is null — three-valued logic in a line that looks like
it cannot have any. `is distinct from` is the comparison that was meant, and
it gives the honest answer as well as the useful one: the work's end date is
recorded and the authorization has none, so the dates are the work's own.

**And two new tables that did not refuse the system account.**
`verify_system_account` named `microsoft_subscriptions`. `mail_templates` went
with it, though nothing complained: it had the three policies hand-written,
which is the same three policies spelled a second time, and
`apply_system_read_only` is the one spelling.

114 of 114 verify scripts pass.

### On screen

- **Mail** — a message drags onto a name in the side list, or opens and files
  by pressing one; "the whole thread" brings the rest of the conversation with
  it. A filed message says which client it is on and how it got there, and
  offers to take it off. An attachment on a filed message can be kept on the
  client's record, under the one-document rule. The header says when the
  mailbox was last swept.
- **The client record** — a **Mail** section above the Activity timeline:
  filed threads newest first, the newest message standing for each and a count
  when there are more, because six rows saying "Re: Re: Re:" are the same
  thing six times. Nothing there is the message: opening one reads it live
  from Outlook, because there is no copy. A thread in a colleague's mailbox
  says so and offers Outlook's own link. **Restrict** is here, with the same
  rule as a restricted document.
- **The board's card panel** — **Write**, because writing to the counselor is
  the commonest next thing after moving a card.
- **Admin → Templates** — the three letters, the signature, and who hears
  about a reply.

### Smoke

A Reports account opens Compose on a ZZ client and the template list loads.
Opened rather than posted: posting would send a real email to a real counselor
on every deploy. What a GET proves is the part that breaks — the screen
rendering at all, under a role that is not Admin, with its recipient list and
its three templates on it, each of which comes from a different elevated
function.

### Still open

**The sweep stores mail nobody filed.** Of the 176 rows in `mail_log` today,
101 are on a *counselor* and no client, put there by the address sweep with
nobody deciding anything — which is not what *"the CRM stores only filed
messages"* says. They are kept for now, because deleting a year of
correspondence records is not something to do without being asked, and because
the sweep's counselor matching predates this instruction by months. It is the
owner's call: either those rows go and the sweep stops writing them, or
counselor mail is a deliberate second case and the sentence means client mail.
Either way, nothing new reaches a client without somebody filing it.

### Matching an address is not filing

This one was caught by deploying it, which is the wrong place to catch
something, and it is worth writing down exactly how.

0234 gave the single mail writer a `filed_how` parameter and defaulted it to
**auto**. That conflated two things which are not the same:

- **matched** — the sweep found a known address in a message and wrote a line
  about it. Nobody decided anything. This is what the sweep has done since it
  was built.
- **auto** — a reply arrived on a thread a person had filed. Somebody did
  decide; they decided when they filed the thread.

Because the default was "auto", every address match claimed to be the second.
The screen said *"filed by the sync, on a thread somebody filed"* about mail
nobody had ever touched — and the trigger that tells two people about a reply
fired on all of it. One sweep run after the deploy put **38 notifications and
38 My day items** in front of Margaret and Rei about mail that was not a reply
to anything. That is precisely the noise the owner's "nobody else" was written
to prevent, arriving through the front door.

0247 fixes it at the root rather than at the trigger:

- the word `matched` exists and is the writer's default, so only an explicit
  "auto" means a filed thread;
- every row already in `mail_log` becomes `matched`, because every one of them
  is an address match — nothing had ever been filed by a person, so there was
  no filed thread for any of them to be a reply to;
- and `client_for_thread` answers only for a thread a **person** filed. Without
  this the back door stays open: an address match puts a client on a thread,
  the next reply files as "auto", and somebody gets told, with nobody having
  chosen anything.

The 38 items were removed in the same transaction. None of them could have
been real — there was not one row in `mail_log` filed by hand or by sending,
so there was no filed thread for a reply to have arrived on.

Three assertions now stand where none did: an address match records itself as
an address match, raises no notification, and does not become a filing by
being replied to. Each was proved by putting the default back to "auto" inside
a rolled-back transaction and watching all three fail.

The deeper lesson is about where the default lived. A parameter that defaults
to the *interesting* case will be the interesting case everywhere it is left
out, and "left out" is the normal path. The default should have been the dull
one from the start.

114 of 114 verify scripts pass, with 24 assertions in
`supabase/verify_client_email.sql`.

### Matched, settled (23 Oct 2026)

The owner's decision on the 286 rows: **keep them**, and address matching
continues **for service@ only**.

That turned out to be a fact about one mailbox rather than a category.
`shared_mailboxes` is empty - there are no shared mailboxes connected at all -
and service@ is reached through Francis's own connection, because
`microsoft_connections` records his mailbox as `Service@zionvocrehab.com`. It
is the address on the letterhead: counselors write to it, referrals arrive at
it, and `INTAKE_MAILBOX` has named it since the intake was built.

So the gate is that constant and not a new flag. One person's sweep loads the
address book and consults it only when their mailbox *is* service@; for
everybody else the only reason to keep a message is that it belongs to a
thread somebody filed. Margaret's 132 rows, Rei's 6 and Melanie's 2 stop
growing; Francis's 151 carry on.

`syncSharedMailbox` keeps address matching, because a shared mailbox is the
practice's own correspondence by definition. One ordering bug fixed while
there: it matched by address *before* asking whether a person had filed the
thread, so a message whose address happened to match would record itself as
`matched` on a thread somebody had already filed - the less true of the two
answers.

**On the record, four words.** `Sent`, `Filed`, `Reply`, `Matched`, as a chip
on the thread's own row. Three of them mean somebody or something in the
practice put it there deliberately; **Matched** means the sweep recognised an
address and nobody read it or chose it. That is the distinction worth seeing
at a glance, so it is a word on the row rather than a sentence underneath it,
and it is the one chip without the accent.

**And anybody can take a matched message off**, with a reason (0248). The rule
is now one sentence instead of a list: *what somebody chose to put on a client
can be taken off by that person or an Admin; what nobody chose can be taken
off by anybody on the staff.* "Chose" is `filed_how in ('by hand', 'sent')`,
which is exactly the two values that record a person in `filed_by`.

**Checked, not remembered.** `check-mail` now asserts where the address book
is *read*: every place one person's sweep decides a message by address has to
sit inside a block guarded by the service@ gate. A check that merely looked
for `INTAKE_MAILBOX` in the file would pass a file that mentions it and then
matches everybody's mail anyway - and the first draft of this check was wrong
in a quieter way, asserting the reads were inside the block that *fills* the
maps rather than any block that guards them. Three faults put back and caught:
the gate removed, a personal mailbox deciding by address, and nothing deciding
by address at all.

25 assertions in `verify_client_email.sql`; 114 of 114 verify scripts pass.

---

## A day, written the way it was typed (23 Oct 2026)

Rei's feedback, which is the kind worth having: she writes a day's tasks with
sub-points indented under them, and the form threw all of it away. Two causes,
both ordinary and both wrong here.

**Description and Notes were single-line inputs.** A line break could not be
typed into them at all, and Enter submitted the form. They are boxes now, and
so are Bottlenecks and Actions taken, and all four grow with what is in them -
measured from the DOM on input and once on mount, so a note loaded from the
record opens at its full height instead of a two-line slot with a scrollbar.

**And every field was trimmed.** `trim()` is the right thing to do to almost
any form field and the wrong thing to do to these: it ate the indentation of
the first line and every blank line at the end. `keepAsTyped` replaces it and
does exactly two things, neither of which changes what anybody typed - CRLF
becomes LF, because a browser posts a textarea's breaks as CRLF whatever the
keyboard did and storing it raw would mean the text coming back differs from
the text going in; and a field of nothing but whitespace becomes empty, so an
untouched Notes box does not put four spaces on a client's record. A field
with any content keeps its leading and trailing whitespace exactly.

### Enter, and Tab

**Enter adds a line**, because that is what a textarea does. The day is saved
with the button, which is the change: the add-task row used to submit on
Enter, and now it does not.

**Tab is left alone**, deliberately and as the owner asked. A box that
captured Tab to insert an indent would strand a keyboard user in the middle of
a form, and the check fails any `onKeyDown` that touches it. Indentation is
typed with spaces, and the spaces are kept - which is the whole of the fix
rather than a workaround for it.

### Shown the same way in all three places

One class, `.kept`, with `white-space: pre-wrap` - `pre-wrap` and not `pre`,
so a long line still wraps to its column instead of scrolling it sideways. It
is on the task's description and notes in the day's table, and on the
bottlenecks and actions when the day is read rather than written. The team
view needed nothing: it is a list of days that opens the same form.

The summary email is the third place, and the one where this went least as
expected. The note used to be written out as `E'\n    ' || notes` - four
spaces, then the note - and **that was not mangling anything**. A prefix
leaves the note itself untouched, which I established by putting the four
spaces back and watching the round-trip still pass rather than by reasoning
about it. The real destruction was always the `trim()` and the single-line
input.

The four spaces still go, for a smaller and honest reason: they indent the
*first* line of a three-line note and leave the other two flush against the
margin, which reads as a hierarchy that is not there. The day record now shows
a note in its own shape and the email should agree with it rather than add a
shape of its own (0249).

The cost of that choice, stated rather than discovered later: a note whose own
line begins with a hyphen or a number will be read back as a task if somebody
pastes yesterday's email into the paste box. The alternative was to re-indent
every line, and re-indenting is rewriting what somebody wrote.

### Numbered lines paste in

`splitPastedReport` read `-`, `–`, `—`, `*` and `•`. It now reads `1.` and
`2)` as well, up to three digits, because half the practice writes a list that
way and a paste that silently read none of it was indistinguishable from a
paste that had not worked.

### What the new check found

`scripts/check-kept-text.mjs` runs the real functions rather than reading the
source for the two things that are behaviour: nine cases through
`keepAsTyped`, and a pasted list with both kinds of number in it. On its first
run it failed on something I had not gone looking for.

**`[In-Progress]` did not paste back.** The status parser lowercased the
bracketed word and stripped spaces and slashes - but not hyphens - so
"In-Progress" became "in-progress", matched nothing, and came back as
Complete. The summary email writes the status as `[In-Progress]`, so the one
form guaranteed to be pasted in was the one form that did not read, and the
function's own comment claimed the opposite: *"that is how the summary this app
sends writes them out, so yesterday's email pastes back in."* It does now.

Seven faults put back and caught: `keepAsTyped` trimming again, a field
trimmed in the action, a note shown without the class, the class no longer
keeping white space, a field returned to a single-line input, Tab captured,
and numbers no longer counting as bullets.

### The round-trip, through the real database

`scripts/check-end-of-day.mjs` already submits a day as a Job Search user
inside a rolled-back transaction, so the owner's test went there: a note with
a leading space, two levels of indentation, a blank line in the middle and a
trailing space, written to a line, read back out, carried through a reopen and
a second submit, and compared byte for byte - in the row, and as a substring
of the summary the email carries. A two-line description and a numbered
bottleneck go with it.

Three faults put back there too, in rolled-back DDL: a summary that re-indents
the note's inner lines, one that flattens them to a single line, and a field
trimmed on the way in. All three fail the assertion. A summary that merely
prefixes the note passes, correctly, because prefixing is not changing it.

That script had also been failing quietly since the stage rename in 0223 - its
fixture client was created at stage 'Placement', which the constraint stopped
accepting. It is run by hand rather than in `prebuild`, so nothing said so.
Fixed, and the reason is in the fixture.

114 of 114 verify scripts pass; 18 checks in `prebuild`.

---

## Margaret's six (23 Oct 2026)

Six things from the person who uses the CRM hardest. Two were real bugs, two
were already working and the finding is *why* she saw what she saw, and two
were changes to how the screens are arranged.

### 1. Job search updates were refused by the database

Real, and the plainest kind: the screen offered a panel the database would
not accept from her.

`addClientJob` gates on `CAN_EDIT_CLIENTS` — Admin, Job Search, Reports, Job
Coach, Case Manager. The policies on `job_leads`, `employers` and
`lead_matches` asked for Admin or Job Search. So the panel was offered to five
roles, accepted from two, and the three in between got *"new row violates
row-level security policy for table job_leads"* — which is the one thing a
person reading a screen can do nothing with.

`can_record_job_search()` is the single answer now (0250), because adding one
job writes to three tables and five role names written into six policies is
what drifts. **And the writer is recorded by the rule rather than by the
caller**: every insert in the app already set `created_by`, and "already does"
is not a guarantee, so the policy requires it to be the person inserting. A
row that does not say who added it cannot be added.

`supabase/verify_job_search_updates.sql` asks it once per role, *as* that
role, with a login of its own — all five add the employer, the job and the
client against it, and Billing is refused, because without that half the
script would pass on a policy that let everybody in. Three faults put back:
the old two-role policy, a policy that let everybody in, and one that did not
require the writer.

### 2. The billing grant — honoured, except in one place

I could not reproduce "cannot edit authorizations", and I tried hard enough to
say so plainly. As a Reports account holding billing/edit, **over the real
API**: editing the rate works, labelling an unnumbered authorization works,
reading the confirm queue works, the authorization record offers her the
number field, the status form, Correct and Submit, and `billing_hands()` — the
helper every billing RPC guards on — returns true for her. The screens all ask
`can(me, "billing", "edit")`, which honours a grant.

The likeliest explanation is that her report predates the 19 October outage
fix, when every billing screen answered a server exception for her role.

What I did find is one place the grant meant two different things at once, and
it is the place she needs:

**`InboxSection` redirected everybody who was not Admin and then, on the very
next line, worked out whether they held the grant** — a question that could
only ever be asked of an Admin. The database has opened the authorization
documents in that inbox to a billing edit grant since 0103. So the data said
yes and the screen said no, and the "Replace with this number" action lives
nowhere else. Admin → Documents now opens for a billing edit grant, showing
the inbox and not Retention or records requests, which are about the
practice's own obligations rather than about billing a client.

**And the unnumbered authorizations were invisible to the machinery meant to
label them.** Four places asked the same question the same way:

    .like("number", "(workbook)%")

which was right in January. The spreadsheet import (0079) labelled the
authorizations it had no number for that way, and **every one of those has
since been given its real number — there are none left**. What exists now is
authorizations with an empty number, and not one of the four places recognised
them. The confirm queue has never offered "Replace with this number" for an
authorization that actually needed it.

`authorizations.has_usor_number` is a generated column now (0251): the
question is about the row, so it is answered on the row, once. The two screens
that block a form from being sent on an unnumbered authorization were asking
the same stale question, so a form on one of Oakley Ottoway's two unnumbered
authorizations would have gone to the billing office with no number USOR could
match. They ask the column now too.

One more thing fell out of it: the navigation can say what *level* of an area
a screen needs. Documents needs billing at "edit", and without that a
view-only grant would have put it in the sidebar and then answered with a
redirect — which is the one thing a navigation must never do.

### 3. End of day, for a manager who is not Admin

Also already working, and verified rather than assumed: as a Reports account
managing somebody, on production, the HR group appears with **End of day —
team**, the screen opens, and the managed person's days are listed. The
database agrees — `day_is_mine_to_see` gives Margaret Rei's five days and
nobody else's.

What was missing is the second half of what the owner asked for: a manager
filling in their own day had no way across to their people's. **The team's
days** is now an action on the person's own End of day, for anybody who
manages anybody.

### 4. Home, in sections

Clock-in status, today's appointments and the calendar, notifications, then
the My day items as they were — each a plain block with its own heading rather
than a card, so nothing is a card inside a card. The one-number billing tile
stays where it was, and so does the tile row above: those are one number each
and a tap to the thing itself, which is what §1 asks of them.

**Alerts is called Notifications.** It reads the `notifications` table and
always did; the heading was the only place that said otherwise.

### 5. The logo

Three places checked, and the answer was different in each.

**The sidebar, both themes, and the narrow rail: correct.** On its white plate
— the one surface that does not turn over with the theme, because the artwork
is a full-colour gradient drawn for white — 36px in the sidebar, 26px in the
64px rail, and sharp: the srcset carries a 2× candidate, so a high-resolution
screen gets 96px for a 36px slot.

**The sign-in page had no logo at all.** Just the name. That is the most
likely thing "not displaying properly" meant, since it is the screen she sees
before anything else. It has the mark now, on the same plate, above the name.

**The summary emails cannot have one.** Every email the CRM sends is plain
text — `sendEmail` takes a `text` and nothing else — so there is no image to
be broken. Worth saying rather than quietly skipping.

**And there was no browser tab icon.** No `app/icon`, no favicon, nothing in
the metadata: every tab showed the browser's blank page mark. There is a 64px
icon and a 180px touch icon now, both resized from the practice's own artwork.

### 6. A group opens its screens

The sidebar was the six groups and nothing else, which was the right call in
September — each group's screens are also the tab strip across the top, so
listing them down the side as well was the same list twice. What makes it
not-twice now is that only one group's are shown: the one you are in, or the
one you just pressed.

Pressing a group opens it, closes whichever was open, and goes to its first
screen. There is no closing a group by pressing it again — a sidebar where
every group can be shut is one somebody can leave showing nothing, and the
group holding the screen you are on should always be showing its screens.

**Not in the rail.** Closed to icons there is no room for a label, and a
screen's name is all a sub-item has, so the rail stays the six icons it was.
The phone's bottom bar is untouched: its own component, its own five
destinations, and `check-nav` now fails if a sub-list appears in it.

Five faults put back there: the sub-list removed, two groups open at once, the
rail showing them, the layout no longer saying whether it is narrow, and a
sub-list growing in the phone bar.

### What the suite caught

`verify_leads` asserted the rule 0250 replaced — "only Admin and Job Search
may add an opening" — and its probe inserted a lead **without** `created_by`,
which the new policy refuses. Left alone it would have reported that no role
in the practice can add an opening. Both halves updated, and Billing is still
asserted to be refused.

115 of 115 verify scripts pass; 18 checks in `prebuild`.

### Smoke

A Reports account opens a ZZ client's Jobs tab, the add panel is there, and
its actions are posted — a submission refused by the action's own validation
is fine, and one refused by the *database* fails the deploy. That is Margaret's
bug, asked on every deploy.

---

## The sweep that reported success and never ran (24 Oct 2026)

Asked to put `/api/cron/sync` on the same scheduler as the others, every
fifteen minutes. It was already on it, and the reason it was not working was
not the schedule.

### Where the scheduler actually is

Not Vercel. `vercel.json` holds `regions` and nothing else — no `crons` block
— and every `/api/cron/*` route is driven by **pg_cron inside Supabase**,
calling them with `net.http_post` and the shared secret as a bearer token.
Eight jobs, named `zion-*`. Looking only at `vercel.json`, as I did first,
makes it appear nothing is scheduled at all.

`zion-outlook-sync` was there, at `50 12 * * *` — once a day. Altered in place
with `cron.alter_job` rather than added beside: two schedulers calling one
route double-fire, and BUILD-LOG §6 already records what that costs when the
route sends a client a text.

### And then it still did not run

Fifteen minutes later the job had fired twice, reported `succeeded` twice, and
not one mailbox had been swept. pg_cron's "succeeded" means the SQL that
*queued* the request ran — `net.http_post` is asynchronous and returns a
request id. The answer is in `net._http_response`, and the answer was:

    #8190  405
    #8184  405

**`/api/cron/sync` exported `GET` alone.** The scheduler posts. So the job has
answered "method not allowed" every day since it was created, while recording
a success every day, and the only sweeps that have ever happened were somebody
pressing Sync on the dashboard or the change-notification webhook firing.

The seven other cron routes all export both verbs. This one was the odd one
out, and nothing inside the database could notice: the job's own history says
it worked. `scripts/check-agent-routes.mjs` holds the convention now — all
eight routes answer POST, proved by taking it away and watching it fail.

That is also the honest correction to what I reported yesterday. I said the
sweep "is not scheduled anywhere". It was scheduled, daily, and broken.

### The renewal window

Six hours, now two days.

Six hours of grace meant six hours of outage — a bad deploy, a refused token,
a scheduler stopped — between a working mailbox and a dead one. It also made
any alarm beside it meaningless: a healthy subscription spent eighteen hours a
day inside twenty-four hours of expiry, so a check on that threshold would
have fired every day for ever.

At two days, a subscription is renewed with a clear day to spare and never
legitimately sits inside twenty-four hours. Being inside one is therefore a
fault, and can be reported as one. The cost is one PATCH per mailbox roughly
every twenty-two hours, against a ceiling of about seventy.

### What watches it now

`supabase/verify_mail_subscriptions.sql` — read-only, and about the practice's
live rows rather than a fixture, which is unusual here and is the point: no
arrangement of test data can tell you whether the real subscriptions are being
renewed. It fails when a subscription is inside a day of expiry, when one
carries an error, and when a connected mailbox has not been swept for two
hours. The third is there because the first two would not notice a scheduler
that stopped this morning: a subscription renewed yesterday looks healthy for
another two days.

**Admin → System → Mailbox watch** shows the same four facts for each mailbox:
watched until, renewed, swept, and how many times Microsoft has told us
anything. The date is the number to read.

### Confirmed

- The job runs `*/15 * * * *`, and the route answers its POST with 200.
- All four subscriptions renewed from **Mon 26 Oct 15:00** to **Tue 27 Oct
  18:04** — seventy hours out, past Monday.
- Every mailbox swept, and `verify_mail_subscriptions` passes on live rows.
- 116 of 116 verify scripts.

### A timestamp that nearly became an outage

Worth writing down because it cost twenty minutes and almost cost a false
alarm in a report. A probe of mine printed the database clock with
`select now() at time zone 'utc'`, which returns a timestamp **without** a
zone; node-postgres handed it to `new Date()`, which read it as local time and
shifted it six hours. The result said every pg_cron job had stopped six hours
earlier — four jobs at once, one of which I had just altered.

Nothing had stopped. Asking the database to do the arithmetic instead —
`round(extract(epoch from (now() - start_time)) / 60)` — gave "14 minutes
ago". When a timestamp implies an outage, confirm it a second way before
saying so.

## One permanent fixture (24 Oct 2026)

The practice now carries exactly one client that is not a client: **ZZ Smoke
Board**, inactive, on nobody's board.

Two smoke steps need a client to exist on production — one opens Compose about
them, the other posts the Jobs panel as Reports, which is the step that would
have caught Margaret's row-level security bug. They must not create one: smoke
writing a client to the practice's records on every deploy is worse than the
gap it fills.

`verify_zz_no_fixtures` permits that one name and nothing else. It is still a
rule rather than an exemption: any other ZZ or ZQ row fails as before, a
second copy of the name fails, and the fixture being anything but inactive
fails — a permanent fixture on somebody's board is a fixture that has stopped
being one.

Both steps fail again when it is missing, rather than warning. Proved by
pointing the constant at a name that is not on file and watching both fail,
which tests the branch without touching the live record.

## Typing in an authorization, the stray prefix, and three groups (26 Oct 2026)

Three things the owner asked for in one sitting, all of them on the billing
side of the practice.

### An authorization can be typed in, and can arrive already paid

The PDF drop was the way in and the typed form was folded underneath it behind
"No text in the PDF? Type it in instead". The practice has a backlog of
authorizations that were issued, worked, invoiced and paid before any of it
went through the CRM, and for those the PDF is beside the point.

So the two sit side by side now, **From the PDF** and **Type it in**, and the
typed form asks for things in the order a person reads them off the paper:
client, number, service, dates, what it is worth, the day it arrived. The
client is found by typing rather than scrolled to — a select of every client
the practice has ever had is a scroll of several hundred, and the one being
billed is the one just spoken to.

Then a switch: **Already paid**, which reveals the date, the amount and the
warrant number. Saving with it on produces a record that is Paid, carrying the
payment, counted in Money for the month the payment arrived, and not on the
working list.

The part worth writing down is what it does *not* do. It does not insert a row
with `status = 'Paid'`. Status on an authorization is not a column somebody
sets, it is what the ledger watches: `authorizations_post` fires on an
**update** of status, and `post_authorization` already has a branch for this
exact case — paid without having been submitted here — which raises the
receivable on the way past so the books balance. An inserted paid row would
skip all of it and show income in Money the ledger had never heard of. So
`add_authorization` does the same three things a person would do, in one
transaction: insert it, move it to Due, and hand the payment to
`record_payment`, which is the function that already knows how.

A new parameter is a new signature, and a new signature is a new function with
a new function's grants — the lesson from 0235, where three security-definer
writers arrived executable by anybody. The eleven-argument version is dropped
first and the grants on the fifteen-argument one are set explicitly.

The same form is now on the client's own Billing tab with that client already
chosen, and in the "+" in the header, where the authorization kind used to be
a sentence pointing at Billing — which is to say the "+" offered something it
could not do.

### The stray prefix

Every authorization dropdown and list was showing `~~` on some entries. What
wrote it was a placeholder marker for a record with no USOR number, and
0251 — mine, four days earlier — had tried to define "no number" by the shapes
those placeholders used to take: an empty string, or `(workbook)...`. The live
ones are called `coaching 1006`, so the definition recognised none of them and
163 real numbers *and* six records without one all read as numbered.

0252 replaces the guesswork with what a USOR number actually looks like:
`number ~* '^V[0-9]+'`, a generated column, indexed. 163 numbers recognised,
two empty and four placeholders not. `replace_placeholder_authorization` was
asking the same wrong question and would have refused all four records it
exists for; it asks the column now.

On screen the wording lives in two helpers in `lib/billing.ts` and nowhere
else: a number where there is one, and otherwise **No number yet**, with the
service and the client where there is room for them. Thirteen call sites were
moved onto it.

Finding the other six was `check-auth-number-display`, written for this and
run before it was believed. Four different stand-ins had accumulated over the
months — `~~`, `(workbook) coaching 1006`, `(no number)`, an em dash — and the
check found live ones still in Money, in the position report, in the
authorization report, in the counselor directory, in the progress report and
in the renewal-chase email. It holds two rules: the wording exists only in
`lib/billing.ts`, and no file writes its own string on the other side of
`number ||` or `number ??`, which is the shape every one of those four
arrived in. It reads the code with comments stripped, because the house style
writes down *why* at length and a rule about what a screen says, applied to a
comment saying what a screen used to say, is nonsense.

### Past, Current and Upcoming

The client's Billing tab was the working list with "History (N paid or
closed)" folded underneath. So "what has this client got coming" had no answer
at all, and an authorization that had not started yet appeared in neither
list.

Three groups instead, two of them on when the screen opens:

- **Past** — paid or closed. The work and the money are both done with.
- **Current** — being worked, and its money has not arrived.
- **Upcoming** — it starts after today.

The groups are the database's, not the screen's. `client_authorizations`
decides which of the three a record is in, once, which is why "a paid
authorization never shows in Current" is a thing the verification suite can
assert rather than a filter somebody reads and agrees with.

One deliberate reading, recorded because it is a judgement and not a fact: an
authorization that is neither paid nor future and whose dates have run out is
still **Current**. It is money owed and nobody is finished with it. Calling it
Past because its end date has gone by would hide exactly the rows the practice
most needs to chase.

Record payment, Close and Edit are on every row of every group. They are the
same forms the authorization's own page shows, imported rather than rewritten
— a second, shorter edit form is how the two stop agreeing about what may be
changed.

### Income by month, and a view that was written and thrown away

Money now has **Income by month**: every month there was income, newest first,
each month's total and a line per service beneath it, counted on `paid_on` —
the day the warrant arrived, which can be a year after the authorization was
issued and is the only date that says when the practice had the money.

It was first built on a view of its own, `income_by_month`, which was applied
to production and then dropped again. Two reasons, the second of which is the
real one.

The first is that it duplicated `billed_work`, where every other figure on the
Money screen comes from.

The second is that it was **wrong in a way that would have shown up later**.
`billed_work` leaves out an authorization whose months are counted separately;
the new view counted every Paid row. They agree today, because no coaching
parent has ever been marked paid as well as its months. The day one is, the
second definition would have reported that year's income twice. Two
definitions of the same figure do not disagree on the day you write them; they
disagree on the day somebody does something ordinary.

A payment date can be corrected on a Paid record, with a reason, which moves
it to the right month. The reason is required and logged by the trigger on the
table rather than by the action, so the correction is recorded however it
arrives — through this control or through the record's own edit form.

### The check that had been failing for weeks

`check-quick-add` was written when the "+" offered six kinds, and asserted
that it offered exactly those six by name and that each role was offered a
particular *number* of them. Three kinds were added over the following month.
Every one of those assertions went stale at once, and because the check is not
in `prebuild`, nobody found out: by today it had been failing on ten counts
for weeks.

It asks the rules now rather than the roster — a kind either dispatches or
hands over to the form its own screen uses, and a role is offered a kind only
if it may do that thing, with both lists read from the code that decides them.
It is in `prebuild`, which is the only reason to believe any of it tomorrow.

`verify_one_door` had the same disease in a different place: it named
`add_authorization`'s eleven argument types as a string, so the moment 0254
added four it stopped asking about the door and started asking about a
function that no longer existed — a question nothing can fail. It finds the
signature in the catalogue now, and asserts there is exactly **one** of it,
which is the 0235 trap this check should have been watching for all along.

### A view arrives with grants nobody asked for

Creating `client_authorizations` handed every signed-in person INSERT,
UPDATE and DELETE on it. Nothing in 0256 granted that: Supabase’s default
privileges grant every new table and view in `public` to `authenticated` in
full, and the view is a simple enough select that Postgres will write through
it - so a read-only list arrived shaped like a second door into
`authorizations`, which is the one thing `verify_one_door` exists to prevent.

It was not a door in practice, and the reason is worth knowing: with
`security_invoker` set, the base table’s privileges are checked **as the
person**, and no signed-in person has insert on `authorizations`. The attempt
is refused with "permission denied for table authorizations". Tested rather
than reasoned about. Without `security_invoker` the write would have run as
the view’s owner and consulted neither the grant nor the policies.

The grant is gone from this view. `verify_one_door` now asks the question that
matters - is any writable view onto this table one that writes as postgres -
and that assertion was proved by creating such a view inside a rolled-back
transaction and watching it get caught.

**Left for the owner:** thirteen existing views onto `authorizations` carry
the same default write grants, and `client_documents` is auto-updatable with
no `security_invoker` at all - its insert is refused today only because one of
its columns happens to be computed. Removing grants is changing who can access
what, so it is not something to do without being asked. The fix is one
statement per view.
### What it took

- 0252, 0253, 0254, 0255 and 0256 applied.
- 20 prebuild checks, two of them new.
- **119 of 119** verify scripts, including the new `verify_add_authorization`
  and `verify_billing_filters`.
- Both new checks proved by putting the fault back and watching them fail.

## The grants nobody asked for, and the intake's five seconds (26 Oct 2026)

Both of the things left for the owner earlier the same day, answered yes to.

### Nine views, not thirteen

The note above says thirteen existing views onto `authorizations` carry
Supabase's default write grants, and that `client_documents` is auto-updatable
with no `security_invoker` and refused an insert only because one of its
columns is computed. Both numbers were wrong and are corrected here rather
than quietly in place.

It is **nine** views - `authorization_economics`, `authorization_record`,
`billed_work`, `billing_position`, `client_activity`, `client_last_activity`,
`client_paperwork`, `client_pipeline` and `staff_capacity` - counted by
walking `pg_depend` through intermediate views rather than by eye. And
`client_documents` has no INSERT for `authenticated` at all; its ACL is
`authenticated=r`. The computed-column refusal that was observed was a second
wall behind a door that was already shut.

0257 takes the writes off all nine and grants SELECT back. The default
privilege itself is left alone, and that is a decision rather than an
omission: switching it off would take the writes off every future *table* in
the same breath, and some tables lean on it - `mail_templates` (0238) has no
grant of its own and the Mail screen writes to it. One question at a time.

The half worth checking was not that the writes went. It is that nothing
anybody uses went with them. Counted as each of the five people on the
practice - Admin, Billing, Case Manager, Job Search, Reports - across all ten
views, before and after: 169, 169, 148, 169, 2365/2171/1546/2257/2281, 169,
80, 25, 80, 7, identical on both sides. And a write through `billed_work`,
which is the one of them Postgres can write through, is now refused with
*permission denied for view billed_work*.

### The view that should not read as the invoker

`client_documents` was to be given `security_invoker` and was not, because the
verification the owner asked for is the thing that says no.

The view reads `attachments` with its owner's rights, and that is what makes
the restricted-document design possible: a document somebody may not open
comes back as a **row**, with its category, filename, note, path and size
blanked and `can_open` false. The screen says a document is there and that
this person cannot open it. The base table's own read policy stops at
`not restricted or can_see_restricted(client_id)`, so reading as the invoker
would not blank those rows - it would remove them. Measured inside a
rolled-back transaction, with the option switched on and the same question
asked again as each person:

| | sees now | blanked | with `security_invoker` | lost |
|---|---|---|---|---|
| Admin | 776 | 0 | 776 | 0 |
| Billing | 776 | 109 | 667 | **109** |
| Case Manager | 776 | 109 | 667 | **109** |
| Job Search | 776 | 42 | 734 | **42** |
| Reports | 776 | 0 | 776 | 0 |

The tempting repair - letting restricted rows through `attachments`'s read
policy and leaving the blanking to the view - is much worse than the thing it
fixes: `attachments` is a table the app reads directly, so the filename and
storage path of every restricted document would be one query away.

So the answer is that `security_invoker` is not what keeps this view safe.
Having no way in is. `verify_view_grants` asserts both halves - that it has no
invoker, and that `authenticated` holds SELECT and nothing else on it - so the
day somebody grants a write there, that fails rather than being a quiet
exception to a rule stated as "every view gets `security_invoker`".

It also puts the fault back: it creates a view of exactly the dangerous shape
inside the transaction, grants INSERT on it, and fails if the general
assertion does not notice.

### Thirty seconds for the intake

`zion-intake` had logged a pg_net error every fifteen minutes since it was
turned on - 96 a day - because five seconds is pg_net's default and reading
the forty most recent messages in service@ through Graph takes about 4.9 of
them before the response even starts. Nothing was lost: the route is
`maxDuration = 300` and finishes on Vercel long after pg_net has stopped
waiting. What was lost is the log, which is where the next real error has to
be visible.

0258 raises it to thirty seconds. The shared secret is not written down: the
command is read back out of `cron.job`, the parameter appended to it, and the
whole thing handed to `cron.alter_job` - the same reason 0183 copies its
command from a job that already carries the secret rather than typing it.
`zion-outlook-sync` and `zion-sms-reminders` already pass 240000, so this is
the third job to say how long it will wait rather than the first.

Watched for three ticks afterwards - 21:00, 21:15 and 21:30 - and all twelve
calls those quarter-hours make answered 200, with nothing timing out at five
seconds or at thirty. Worth saying because one clean tick would have proved
nothing: intake had been timing out on roughly two ticks in three, so three in
a row is the first run of them the log has.

### What it took

- 0257 and 0258 applied.
- **120 of 120** verify scripts, including the new `verify_view_grants`.
- 20 prebuild checks.
- The new script proved twice over: run before 0257 it failed on all fifty-four
  grants, and its general assertion catches a dangerous view planted on purpose.

**Still the owner's:** twenty-four other views in `public` carry the same
default write grants, none of them onto `authorizations`. Three are
auto-updatable - `my_tour_progress`, `offboarding_readiness` and
`updates_for_me` - and all three have `security_invoker`, so a write through
one of them is checked against the base table as the person, which is why
none of the twenty-four is a door today. One statement each if you want them
gone. And whether to turn off the default privilege for the whole schema,
which is the tables question above, not this one.

## The other twenty-four, and a list stops being the rule (26 Oct 2026)

The note directly above left twenty-four views carrying Supabase's default
write grants and said it was the owner's call. The answer came back the same
day: take them off, keep SELECT, leave the schema-wide default privilege on.

### Twenty-four views, one hundred and forty-four grants

0259 revokes and re-grants each of them. The count is exact and worth writing
down, because it is what the check was then shown to catch: six privileges -
INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER - on twenty-four views,
144 grants, every one of them to `authenticated` and none to `anon`.

None of the twenty-four was a door. Three of them are simple enough for
Postgres to write through - `my_tour_progress`, `offboarding_readiness` and
`updates_for_me` - and all three had `security_invoker`, so the write would
have been checked against the base table as the person and refused there. The
other twenty-one are not auto-updatable and refused a write on their own
account. But both of those are properties of how a view happens to be
written, not of what anybody decided, and the second wall is not a reason to
leave the door open. All three now refuse at the view itself: *permission
denied for view my_tour_progress*, and the same for the other two.

Nothing writes through a view, asked again rather than carried over from
0257: no `.insert`, `.update`, `.delete` or `.upsert` anywhere in the app
against one of these names; no function body in `public` with a write
statement against a view; and no view in `public` with an INSTEAD OF trigger
or a rule of its own, which is what a view meant to be written through would
have.

And the half that matters more than the grants going: nothing anybody uses
went with them. Counted as each of the five people on the practice - Admin,
Billing, Case Manager, Job Search, Reports - across all twenty-four views,
before the revokes and after, inside one rolled-back transaction. 120 pairs,
every one identical, and not one role refused a view on either side.

### A list is what let this happen

`verify_view_grants` named ten views when it was written yesterday. Adding
twenty-four more names to it would have made it longer and no better, because
the way these grants arrived in the first place is that nobody was asking the
question of anything new. So the first section now asks the catalogue: does
any view in `public` give `anon` or `authenticated` more than SELECT. A view
created next month is judged by that without being added to anything, and
when it fails it names the view and the privilege rather than saying a number.

Run against the schema as it stood before 0259 it failed on exactly 144
grants, named, across exactly 24 views. It also puts a fault back on purpose
- grants UPDATE on `updates_for_me` inside the transaction - and fails if
that one is not found and named. That injection only runs when the baseline
is clean, which is the point: from a dirty schema the planted grant proves
nothing, and complaining about it would bury the 144 real ones underneath.

The older, narrower assertion stays: a view `authenticated` can write through
has to send the write back to the base table, which is what `security_invoker`
does. It is strictly redundant while no view has any write grant at all. It is
kept because the day somebody deliberately makes a view writable, that is the
condition that still has to hold, and it keeps its own planted fault.

The schema-wide default privilege stays on, as the owner decided: turning it
off would take the writes off every future *table* in the same breath, and
`mail_templates` (0238) has no grant of its own while the Mail screen writes
to it.

### What it took

- 0259 applied; **35 of 35** views in `public` now SELECT-only for
  `authenticated`, nothing for `anon`.
- **120 of 120** verify scripts, 20 prebuild checks, build and typecheck clean.
- The rewritten check proved twice: 144 named failures before 0259, and a
  grant planted on purpose afterwards.

## A week is what a month is made of (28 Oct 2026)

The Monthly Reports brief asked for one report per active client per calendar
month, a section per service, drafted from the record on the 1st, signed and
sent to the counselor. The owner amended it the same week: build the week
first, and let the month be made of weeks.

That amendment is the whole design, and it is worth saying why rather than
recording it as a preference. A month read off the record four weeks later is
read by somebody who no longer remembers it, so the reading is whatever the
record says and the holes in it are invisible. A week read on the Monday after
is read by the person who was there: they know that Tuesday's appointment did
happen and was logged as a no-show, and they fix it while fixing it is cheap.
By the 1st the month is four confirmations instead of one act of recall — and
it can be honest about what it does not have, because it knows which weeks
somebody looked at and which nobody did.

### Dated lines, not prose

Both reports hold `content` as sections of dated lines rather than finished
text, and that is what makes the month out of the weeks. A week straddles the
month boundary five times a year; the month takes the lines dated inside it
and leaves the rest, so the same week serves October and November without
anything being counted twice or dropped. Where no weekly report covers a
stretch of the month — a client taken on mid-month, a week nobody drafted —
the month reads those days off the record directly and records the stretch in
`gaps`, so "nobody looked at 4 to 10 November" is on the screen rather than
absent from it.

A service the client holds an authorization for is a section whether or not
anything happened under it, and says "No activity recorded". A service they do
not hold is not a section at all. The two together are the brief's "empty
sections omitted" and its "the gap is visible, not hidden", which read as a
contradiction until you notice that one is about services and the other about
activity.

### What a timer may copy

This is the part that needed slowing down for. The existing progress report
pastes note text into an activity log and is safe because it runs as the
person: RLS has already removed the notes they may not read. These are drafted
at ten to one in the morning UTC by the service role, which no policy applies
to.

So two rules, in two places. A report carries `visible_roles` the way a note
does and is read by the roles it names, by Admin, or by the person whose
client it is — that last clause by name, because an ordinary note is visible
to four of the six roles and a report about a client their own job coach
cannot open is a rule protecting nobody. And a note narrowed below those four
is narrowed on purpose, so its words are not copied into a document that will
be signed and posted to the state: the line says the note's type and date, the
count goes in `withheld`, and the screen says how many were held back. 34 CFR
361.38 is the rule underneath — what reaches a counselor is what the service
needed.

### The order a month goes in

Draft, Reviewed, Signed, Sent, enforced by a trigger rather than by a screen.
Sent needs a signature, an address and the PDF that was signed. A sent report
cannot be changed, because the record of what the counselor was told does not
change after they were told it. A signed report that turns out to be wrong is
reopened, and reopening says why — the reason is kept on the row.

And a signed month freezes the weeks it was assembled from, the straddling one
included. A PDF the practice has signed whose own weeks no longer add up to it
is worse than either version alone, so the week refuses and names the way
round: reopen the month, which somebody has to give a reason for.

### Daily, because pg_cron does not know about Utah

`zion-reports` runs every day at 12:50 UTC and the route asks whether it is
Monday in Utah, or the 1st in Utah. A job pinned to a UTC day of the month is
a job that drafts March twice and skips November one year in some number of
years, and nobody would find that for a month. The unique keys on client and
week and on client and month make every other run cost one query. 12:50 sits
twenty minutes ahead of the nightly digest on purpose: the drafts have to
exist before the mail that tells somebody about them goes out.

### Three things the rest of the practice had to be asked about

Each of these was a check already in `prebuild` or the verify suite refusing
the new tables, which is the suite working rather than the suite being in the
way.

`verify_mail` fails any new `content` column until somebody looks at it, on
the grounds that no table may hold an email body. These two hold the
practice's own writing about its own work, and the *subjects* of filed mail —
a body could not get in even by mistake, because `mail_log` has no body column
to copy one from. Added to the list with that reason.

`verify_records_request` fails any table with a `client_id` that is in neither
the bundle nor a written list of exclusions. Both are in the bundle (0263),
including the weekly one: most of its lines are disclosed through their own
sections already, but the week's own sentence is nowhere else, and the
`staff_day_lines` exclusion turns on there being another copy.

`verify_portal_rls` caught `weekly_report_is_frozen` as an elevated function a
signed-in person could call without it checking who was asking. It is not
granted to anybody now: its only caller is a trigger, which is security
definer itself and so calls it with the owner's rights whoever set it off.

### What it took

- 0260 to 0263 applied. `check-reports` is the 21st check in `prebuild`;
  **121 of 121** verify scripts pass, build and typecheck clean.
- `check-reports` runs the real week arithmetic over every day of two years:
  every day of all 24 months belongs to exactly one of the weeks its month is
  assembled from, and the four clock changes add up.
- Seven faults put back on purpose and every one of them named: the freeze
  trigger dropped, the status trigger dropped, the read policy's owner clause
  removed, the scheduled job absent, the note gate removed, the job pinned to
  a day, and the week arithmetic switched to local time.
- That last one is why `check-reports` collects its dates instead of walking
  them. With local getters on a UTC instant, `addDays` returns the day it was
  given at the clock change, and the first version of the check looped for
  ever instead of failing. A check that hangs before every build is worse than
  the bug it was looking for, so a step that does not move is now a named
  failure: *stepping a day at a time did not get past 2026-03-08.*

## A referral arrives once a day (29 Oct 2026)

Found while reading the first weekly drafts, which is the only reason it was
found at all. One client had 223 lines in a single week, all of them the same
sentence: *Referral received by email from Referral Page.* The practice's
contact log held 623 rows and 547 of them were on that one record, arriving
four an hour and still arriving.

`zion-intake` runs every quarter of an hour and reads the newest forty
messages in service@. Nothing is marked read and nothing is moved, so a
message in that window is handed to the rules again on every run. That is the
design rather than an oversight — a document that arrives twice is one
document, a re-sent referral is a re-send — and it works because every write
in the intake rules is idempotent.

Every write but one. `intake_referral` guards the client, the attachment, the
task and the notification, and then inserted the contact-log row
unconditionally. The reason it went unnoticed for six days is worth keeping:
every *visible* consequence of a referral was already guarded, so the task
list, the bell, the email and the document all looked right. Only the contact
log grew, and nobody reads six days of one client's contact log — until a
report is drafted off it, at which point it is the whole report.

0264 gives that insert the guard the rest of the function has. The fact the
row records is that the referral arrived on that day, so the key is the client
and the day: a referral genuinely sent again a week later is a second arrival
and says so, and a second reading of the same arrival is not. The counselor
name is deliberately not in the key — it is read off the form and can differ
between two readings of the same page.

The two assertions went into `verify_the_intake.sql` beside the re-send case
they belong with, and with the fault still live they name it: *the referral
was read twice on one day and logged it 2 times.* The second one is there
because a guard on the client alone would have passed the first and silently
lost every re-referral the practice ever receives.

Two things this did not touch. The 547 rows already written are the owner's to
decide about. And the reason that client exists at all is a separate fault:
the referral was for a client already on file, and the parser read the name off a
heading — the record is called *The assessment is due* and the counselor
*Referral Page*.

## A month is a document, and a document gets signed (29 Oct 2026)

The weeks were the primitive; this is the month as the thing that leaves the
building. Draft, Reviewed, Signed, Sent, a PDF on the client's record, and a
counselor who cannot receive anything else.

### One renderer, three places

`lib/report-text.ts` turns a month's content into an array of lines, and the
screen somebody signs on and the PDF they sign both draw that array. The
forms have had this rule since 0100-something — `formToText` is the one
renderer and the PDF only lays it out — and the reason is the same: a screen
that laid the sections out in its own way would be a second renderer, and the
day the two disagreed the practice would have signed something it had not
read. `check-reports` asserts both files draw it and neither maps over the
sections itself.

It has no imports that can only run in a request, which is what lets the
check run the real renderer over made-up content before every build. That
cost one small move: the shape of a report — its types and the word General —
is now `lib/report-shape.ts`, which imports nothing, and `report-period.ts`
re-exports it so nothing else had to change.

### What the summary is allowed to say

Counted, never characterised. "Job Coaching: 12.5 hours over 7 visits" is in
the record; "good progress" is not, and a draft that wrote the second would
be putting words in the signer's mouth that they would then sign. Five lines
is the brief's cap, and the cap now lives in one constant because the first
version of the check could not tell whether it was there at all: the summary
is made of five kinds of line, so no content can produce a sixth, and the
fixture passed happily with the cap deleted. A check that asks a question
merely near the rule passes the bug it was written for, again.

The sentence that matters most is the dullest: *No service hours were logged
this month.* That is what a counselor was never being told, and it is why
this exists.

### What a counselor gets and what they do not

The weeks' own sentences go in, where the person who did the work confirmed
them — that is the one part of the report nobody read off the record. An
unconfirmed week's sentence does not: it has not been stood behind.

The stretches of the month no weekly report covered are on the screen and not
in the PDF. The days themselves are in both, read straight off the record;
what the counselor is told is how much of the account a member of staff
confirmed, which is what they need. Which Monday somebody here missed is our
problem, and 34 CFR 361.38 is the reason to say the first and not the second.

Notes narrowed below the four roles keep the treatment the weeks gave them:
the line stays, dated and named by type, the words do not, and the report says
how many were held back.

### Signing, and the order it happens in

The PDF is built from the content on the row rather than from the record as it
is now, so what is signed is what was on the screen. It is filed as an
ordinary attachment, so it is in the client's documents, in a records
request, and wherever else a document is looked for. Then the row is stamped
and points at that attachment.

The stamp is last on purpose. Interrupted after the stamp, the record would
say Signed and name no PDF — a report nobody can check against what the
counselor received, which 0260 refuses to send. Interrupted before it, there
is a PDF on the record against a row that still says Draft, which anybody can
see. Of the two, the second leaves the record honest.

The attestation is shared with the forms (`lib/pdf-page.ts`), and that was the
point of extracting it. It is the sentence the practice is certifying, and two
copies of it would be two things it says it is certifying; the day they
drifted nobody could say which one the counselor had. Only the certification
sentence differs, because a form certifies the information on the form and a
report certifies the account of the services.

### Sent means sent

Send hands off to Compose about the client — the existing screen, with the
report's own PDF already ticked and the report named on the form. Three
things are true before anything leaves: the report belongs to this client,
the practice has signed it, and the file attached is the PDF it was signed as.
The third is the one that matters. A report marked Sent whose counselor
received some other document is worse than a report never sent, because the
record then says they were told something they were not.

Which document that is comes from `pdf_attachment_id` on the row, never from
the address bar. And the row is marked Sent after Microsoft accepted the
message, never before: a row that said Sent first would be a report the
practice believed the counselor had.

The question and the marking live in `lib/mail-filing.ts` with the other
things the mail lets the database answer, because `app/(app)/mail/actions.ts`
says at the top that nothing is written to the database in it, and that
sentence is worth more than the convenience of ignoring it.

### What it took

- `lib/pdf-page.ts`, `lib/report-shape.ts`, `lib/report-text.ts`,
  `lib/report-pdf.ts`, `lib/staff-signature.ts`; the month screen and its
  actions; the Compose coupling.
- `check-reports` grew from 6 assertions to 13. Eight faults put back and the
  eighth exposed the cap that could not be tested, which is now tested where
  it lives.
- 0264 is written and not applied: applying it was refused twice by this
  session's own guard rails, so it is waiting on the owner.

## A heading is not a name (29 Oct 2026)

The other half of the referral loop. 0264 stopped the contact log growing; this
is why there was a client for it to grow on.

The record was called *The assessment is due*, its counselor *Referral Page*,
its referring office *Observations:*. All three were read off a real DWS-USOR
94, and the thing worth keeping is that the correct answer was also on the
form, three lines further down, labelled exactly as a parser would want:
`Client Name:` followed by it. The reader did not fail to find the name. It
stopped at the first thing that resembled one.

### What resembled one

A 94 opens with USOR's own instructions:

```
This form is to be completed by the VR Counselor, Community Rehabilitation Program (CRP)
Provider, and the client. The assessment is due when the team meets to review the results, agree to
goals, and sign the assessment.
Counselor Referral Page
Client Name: ...
```

`applyFieldRule` accepts a label at the start of its line, or with a colon or a
full stop after it. The full stop is the one that did it: *client* matched the
label, the `.` after it read as a separator, and "The assessment is due" read
as a name — four capitalised-ish words, which the old name pattern accepted
because it accepted any letters at all.

Line 6, `Counselor Referral Page`, is a column heading with a label at position
zero, so the counselor read as "Referral Page". And the office came off
`Worksite Simulation Location:` with `Observations:` on the line beneath — the
existing guard skips a line below that matches another rule's label, and
`Observations:` matches none.

### Two guards, either sufficient

`fieldOnly` on a rule means: a colon straight after the label, or the label
alone on its line with its value beneath. Prose satisfies neither half. It is
opt-in and set on three rules — name, counselor, office — rather than changed
globally, because the looser question is what reads `AUTHORIZATION NUMBER
V1234567` off sixteen real authorizations, and tightening that to buy this
would be trading a working thing for a fixed one.

The second guard is in the name pattern: a name is capitalised words, a
sentence has lowercase ones. "The assessment is due" fails on *assessment*.

Both were injected separately and **neither failed the check on its own** —
each stops the fault by itself. That is deliberate, but it means the check does
not test either one, so the pair was removed together to confirm the fixture
still reproduces `"The assessment is due"` exactly. It does. The counselor and
office guards do each fail alone, and were watched doing it.

Third guard, and general rather than opt-in: a line ending in a colon is naming
a box, not filling one.

### The check that passed

`check-referral-parse` had five cases and all five were green while this was in
production. Every fixture put the fields in the first few lines with nothing
around them, which is the shape of no real form — the exact failure CLAUDE.md
describes, asking a question merely near the rule. The whole document is now a
fixture: instructions, column heading, the real field, address and phone lines,
a mid-form `Location:`/`Observations:` pair, and the signature block. USOR's
prose is kept verbatim because the prose is what did it; the client, address
and counselor are invented, because a real one does not go in a repository.

Four assertions, not one. The fault produced four wrong values and a check
asking only about the name would have shipped the office.

### When no name can be read

Before: the route threw. The poll failed, the document sat in the queue, and
nobody was told — so the only way anybody found out was by opening the inbox.
That was survivable while the reader guessed, because it almost never fired.
Now that the reader refuses, it is a branch real forms arrive in.

`intake_referral_unreadable` leaves the document exactly where it is and tells
the intake owner, once, keyed on the document — the same guard 0264 put on the
contact log, because the same fifteen-minute poll is behind it. No reply goes
to the counselor: thanking somebody for a document nobody can file says
something untrue.

It creates no client record. A record named for the fact that nothing could be
read would collect every unreadable referral, sit in the client list, and need
merging out again — which is the week this fix came out of. The queue already
holds documents whose client is not clear, and that is what this is.

### The fault above this one

`classify-document` has `REFERRAL_FORMS = ["94", "98"]` and calls 94 "the
referral". The document that caused all of this is titled **WORK STRATEGY
ASSESSMENT**. If 94 is the WSA rather than the referral, then every assessment
that arrives at service@ is read as a referral and may create a client, and the
name reader is only the second line of defence. Left alone pending an answer,
because which USOR number is which form is not something to guess at twice in
one file.

## A note says which service it is about (29 Oct 2026)

Brief section A. A note carried a *type* — Meeting, Interview, Coaching
session — which says what shape the contact was and not what it was about. A
meeting can be about job coaching or about life skills, so the type cannot sort
a report into one section per service, which is what Rei asked for and what
361.38 wants anyway.

So a note now carries a category as well as a type, and the two are orthogonal
on purpose. Seven categories: Job development, Job coaching, Job search,
Assessment, Life skills, General progress, Personal.

### Personal is the reason the column exists

A note about somebody's housing, health or family is on the record because the
practice needs it to do the work, and is none of a counselor's business. It
cannot be sorted out of a report if nothing says which notes it is.

Three places drop it — the monthly report, the on-demand report, and the USOR
96 autofill — and the database narrows its roles to Admin and Case Manager
whatever the screen asked for, on insert *and* on an update of the category,
because the usual way a note becomes personal is somebody realising it
afterwards.

Two guards again, and the second one matters: the category filter keeps the
note out of the report, and the roles keep its words out even if the filter
were ever removed. The type filter on USOR 96 is not one of the two — a
personal note about a job interview satisfies the type list and the role list
both, which is the gap the category closes.

One thing it deliberately does **not** do: a Personal note is not counted in
`withheld`. "Two notes are not included here" about somebody's housing is still
telling a counselor something. The check asserts the drop happens before the
counter is touched, and watched it fail with the two lines swapped.

A records request still contains them. That is the client's own record and
their own life; the rule is about what reaches a counselor.

### Required going forward, backfilled when asked

Eight hundred and thirty-two notes predate the column and the brief asks for
the backfill to be reported before it runs, so NOT NULL could not land in the
same migration as the column. Required-from-now-on is enforced on insert
instead, so the rule is live from the moment 0266 applies rather than from
whenever the backfill is approved.

The screens refuse a note with no category — the picker opens on the client's
stage, so nothing arriving means the box was emptied on purpose and the right
answer is to ask rather than to pick. The machine-written notes — filed mail, a
matched job lead — are filled from the client's stage by a trigger instead,
because stopping those writes would lose the note, and a category somebody can
correct beats a note nobody has.

### One map, three callers

`category_for_stage` in the database and `categoryForStage` in
`lib/report-shape.ts` are the same map, and `check-reports` reads one against
the other. Three things need it: the screens guess with it, the backfill will
read the stage the client was on the day each note was written, and the checks
assert they agree.

Job Placement maps to Job development rather than getting a category of its
own. Placement is what development is for, the practice bills it that way, and
a seventh section nobody authorized would say "No activity recorded" on every
report. Anything the stage list grows later falls to General progress: a guess
landing in the general section is one somebody can correct, and a guess landing
in a billed service is one that reaches a counselor.

### The check that passed with the guard switched off

`check-reports` grew from 13 assertions to 19, and one of the new ones had to
be written twice. The first version matched
`NOTE_CATEGORIES.includes(category as NoteCategory)` in the action's source and
passed happily with `false &&` written in front of it — a question asked merely
near the rule, which is the fault CLAUDE.md names twice and which this file has
now produced twice in two days.

The rule moved into `noteCategoryFromForm`, which the check *runs*: empty
string, whitespace, a category nobody declared, the wrong case, and a non-string
all have to come back as nothing, and all seven declared ones have to come back
as themselves. The wiring is still a source read, but a narrow one — the raw
form value must not be read anywhere in the action, so there is no second path
for a guard to be taken off the front of. Four faults against it, all four
caught, including the original `false &&`.

`verify_note_categories.sql` is the database half: eight assertions, four
faults injected into 0266 and all four watched failing — the trigger not
filling from the stage, Personal not narrowed, Job Placement mapped elsewhere,
and a category dropped from the check constraint.

That last fault took three attempts to inject. Twice it silently did not reach
the database at all and the verify passed, which looks exactly like a check
that cannot fail. It was neither: a `drop constraint` sent through a heredoc on
stdin never ran, so the migration's own `if not exists` guard skipped the
faulty constraint and left the real one in place. The lesson is the obvious
one — a fault injection needs its own assertion that the fault arrived.

## A record you can quietly tidy is a record nobody can trust (29 Oct 2026)
Undoing the misread referral, approved by the owner. 548 duplicate contact-log
rows deleted, one arrival kept; the record merged into the real one; the
duplicate intake task closed and the overdue bell behind it resolved. The
practice contact log goes from 626 rows to 78.

Three things came out of doing it rather than planning it.

**There was no correction log for a client record.** Authorizations have had
one for months. 0267 gives clients the same table, same columns, same
append-only rule, and the seven entries from this correction are its first
rows. They sit on the kept record, not on the one that was merged away, so
somebody opening her record can see what was done to it; `client_name` holds
the name as it read at the time, which is what makes that readable.

The grants on it are worth reading. Supabase grants everything on a new table
in `public` to `authenticated` before any migration line runs, so the grant of
select and insert narrows nothing - the revoke is the part that works. TRUNCATE
is the reason it is a revoke and not a policy: a policy is per row and TRUNCATE
has no rows, and the append-only trigger is a row trigger too. Both of the
table's other defences miss it entirely.

**merge_clients has never worked on a client with a filed document.** Two
separate faults, one after the other, both found by running it:

It walks the foreign keys to find what to move, which is why it has kept
working as tables were added - but four of those tables are append-only logs
whose triggers refuse every update, so it raised "The document log is a record"
and rolled the whole merge back. The fix is not to make the logs writable. An
append-only log records what happened, and what happened is that the document
was added to the record that was later merged away; rewriting the row to name
the kept client would make it say something untrue. So those rows stay, the
merge says which ones it left, and merged_into is the link that keeps them
reachable. Which tables those are is asked of the catalogue rather than listed,
so a fifth log added later is handled by having its trigger.

Then it collided on a unique key. One weekly report per client per week, and
both records had one for the same week. Where they collide the kept record's
row wins and the merged-away one goes, counted and reported rather than
swallowed.

verify_client_merge had three assertions and passed throughout. Every fixture
in it was a client with no documents, which is not a client the practice has.
It now files a document and gives both records a draft for the same week, and
the two drafts carry different notes - with identical ones a merge that keeps
the wrong row passes, because the count afterwards is one either way, which is
what the first version of that assertion did.

**A verify script can test the grant and think it tested the trigger.**
verify_client_corrections asserted that a correction cannot be edited, and
passed with the append-only trigger dropped: `authenticated` has no UPDATE on
the table, so the update never reached the trigger. The trigger exists for the
caller the grants do not stop - a SECURITY DEFINER function, a migration, a
script with the service key - which is most of what writes here. That is now
its own assertion, tried as a caller with the grant.

Four faults against 0267 and three against 0268, all seven caught, all run
inside transactions that roll back so production is never weakened even for the
length of the test.

client_corrections is out of the records-request bundle, with the reasoning in
the skipped list. What it holds is the practice's account of its own mistake in
the practice's own terms - these first entries name a function and a polling
interval - and every correction is a correction to something the bundle already
discloses as it now correctly reads.

## Job placement is its own section (29 Oct 2026)
0266 folded the Job Placement stage into Job development, on the argument that
placement is what development is for and the practice bills it that way. The
owner's answer: 36 authorizations name Job Placement on its own, and a
counselor reading about a client who has been placed wants the placement, not a
development section with a hire buried in it. Eight categories, not seven.

The backfill ran with that change, reported first as the brief asks. 832 notes,
by the stage the client was on the day each was written: Job coaching 248, Job
placement 189, General progress 176, Job development 158, Assessment 48, Job
search 13. Nothing left blank, and `category` is NOT NULL from here.

NOT NULL is not the same guard as the insert trigger and the verify now says so
separately. With it dropped, the trigger still fills an insert - so a check that
only ever inserted would pass - and an update to null goes straight through.
The callers that do that are migrations and scripts holding the service key,
which is most of what writes to this database.

**Where a placement stands, whatever month the report covers.** Everything else
in a section is dated inside the period, which is right for activity and wrong
for retention: a counselor reading November about somebody hired in September
was told nothing about the hire. Each placement now contributes one standing
line naming the hire date and every retention check the record holds.

It carries a date like every other line, because the month slices on dates and
a line without one falls out of a week - but the date is the end of the period
and means "as at", so the renderer prints it without a date column and above
the dated entries. A section with a placement and nothing else this month says
"Nothing further recorded this month" rather than "No activity recorded", which
would be the section contradicting the line above it.

Only dates the record actually holds. A check that has not happened gets no due
date here: the screens work that out from the start date, and a report printing
a date nobody recorded would be making a commitment on somebody's behalf.

check-reports goes from 19 assertions to 22, and one of the existing ones had to
be rewritten: it read the category list out of 0266 by name and failed the
moment 0269 added an eighth. It now asks which migration declares the
constraint, rather than being told. Five faults injected, all five caught.

## The same form travels in both directions (29 Oct 2026)
DWS-USOR 94 is the Work Strategy Assessment and it is one sheet of paper used
twice: the counselor sends it with the client's details filled in and the
assessment blank, and the CRP sends it back with the assessment written on it.
The practice's own filing has said so all along - "94 (WSA Referral -
editable)" and "WSA form 94 ZZ Testperson complete" sit in the same folder. Every
94 was read as a referral, so a completed assessment coming back was a new
client arriving.

So the form number says which form and the state of its assessment body says
which direction it is going.

What made this harder than it sounds: the *referral* half of a 94 arrives
filled in. Current work skills, family supports, communication needs - that is
the counselor describing the client, and on the 23 October document all of it
was written and all seven Observations boxes were empty. A rule reading the
whole form would call every referral a completed report. So it reads the
assessment boxes only, and there is a fixture asserting that the counselor's
half being filled in does not tip it.

Headings are what the extracted text actually confuses with answers, not
labels. The assessment sections head themselves with how long they take -
"Natural Support Assessment (1 hour)", "Transportation Assessment (30 min)" -
and that duration is the one reliable mark. Prose is no use: the headings print
their checkbox labels on the same line, so "Interpersonal skills How the client
reacts to criticism" has as many ordinary words in it as a real answer.

Signatures are counted and reported, never relied on. Of three real completed
94s, one had two signature lines in its text and two had none - they are signed
with an image or on paper, and a PDF's text says nothing about either. A rule
resting on signatures would have called two completed assessments blank.

Form 98 is decided by the same rule without naming it: it is titled REFERRAL
FOR CRP ASSESSMENT, has no assessment section at all, and so is always the
referral form itself.

Measured against six real documents: 0 of 17 boxes written in on the referral,
7, 13 and 13 on the three completed ones, no assessment section on either 98.
Not a close call.

A form that is neither - one or two boxes - is read as neither, which was the
owner's instruction. Not as kind Unreadable, though: that queue exists to feed
documents to OCR, and a form that already has text would be read, produce the
same text, and come round again for ever. It is left as the USOR form it is
with `referral` false, which is the path that files it on the client if the
client is clear, leaves it in the queue if not, and creates nobody either way.

**And a thing found while looking for where to put the new cases: prebuild ran
21 of the 32 check scripts.** check-classify and check-auth-parse were two of
the eleven it skipped - the document classifier and the authorization reader,
both changed earlier the same day by somebody who believed the suite was
running. They passed, which is luck rather than diligence.

Six of the eleven were ordinary logic checks that had simply never been wired
in. They are in now: 28 of 32. The remaining five cannot run there and
check-checks.mjs names each one with the reason and what it would take - two
need two database connections, one reads the database, and two import a
server-only module and are one split away from joining the others, the way
lib/report-shape.ts was split out of lib/report-period.ts.

check-checks is first in the chain and checks itself: a check in neither list
fails, a reason left behind for a check that has been wired in fails, a reason
for a check that no longer exists fails, and a typo in the chain fails. Five
faults, five caught. CLAUDE.md has said a check outside prebuild is a check
that rots since check-quick-add went stale; it turns out to apply to the
checks themselves.

Eleven faults across the two: six against the classifier rule, five against
check-checks.

## An application says where it got to (30 Oct 2026)

`lead_matches.status` has held one word per job application since 0013, and the
word has been overwritten every time something happened. An application that
reads "Not selected" today cannot say when it was applied for, whether the
employer ever answered, or who found out. Three date columns were bolted on
over the years - applied_on, interview_on, decided_on - and between them they
cover three of the nine things that happen.

So the status becomes a row rather than a column. `job_status_history` holds
one entry per status, each with the day it happened and the person who reported
it, and is added to and never changed. That is the only shape that can answer
"when did we hear"; an overwritten column cannot, however many columns it is
given.

The nine, which are the owner's list: Applied, Employer responded, Interview
scheduled, Interviewed, Offer, Hired, Declined by employer, Client withdrew, No
response.

**The eight words stay, and this is the part worth understanding.** Seven
database functions, four views and most of the leads board read
`lead_matches.status`, so it is maintained as the latest entry rather than
abolished, and `lead_status_for_application` is the one place the nine words
and the eight meet. Two of the nine map quietly on purpose:

'No response' leaves the application reading 'Applied'. Nothing happened, so
nothing on any other screen has changed - and the note trigger fires on that
column, so mapping it to anything else would write a sentence into 202 clients'
contact records saying that nothing happened.

'Employer responded' and the two interview statuses collapse, because what the
eight words are asked for is whether an application is over and roughly how far
along, and both pairs answer the same.

Whether to collapse the two vocabularies into one is the owner's decision and
is not taken here: it is 281 rows, 30 call sites and a rename of 'Not
selected' and 'Withdrawn', which is report-first work.

### What the 281 applications already on file have been through

Derived, never invented. A row that records applied_on was applied for on that
day; a row that says 'Not selected' was declined. Both are written as the
entries they are, and the fourteen rows at 'Interview' split on
interview_result, which 0117 added for exactly that question - the six saying
'Done' become 'Interviewed' and the other eight 'Interview scheduled'.

None of the 58 applications past Applied has a decided_on, because the import
that created them carried no decision date, so those entries are dated the day
the practice's own record last said so and their note says the date is not a
known one. Nothing invents a date it does not have.

274 applications have history; the 7 at 'Saved' have none, because a job
somebody saved to try is not an application and gets its first status when it
becomes one.

**The seed changed nothing, and the migration proves it rather than claiming
it.** The last thing in the file asserts that every application still holds
exactly the word it held before the file ran, which is true if and only if the
mapping is faithful to what was on file. It failed on the first run, on 52 of
the 281:

`created_at` defaulted to `now()`, which is fixed for a whole transaction. An
application carried over as "applied, then declined" got two entries with the
identical timestamp, and with the dates equal too - no decided_on, so both fell
back to the same day - there was nothing left to say which came last. Half of
them read as still Applied. `clock_timestamp()` fixes it, and an append-only
log wants real insertion order anyway.

### Nothing heard for a fortnight

'No response' after 14 days, overridable, in `/api/cron/chase` with the two
rules that are also about days passing. Overriding it is recording the next
status, which is what the table is for: the sweep reads the latest entry, so
once anything later exists it never speaks again about that application.

It notifies nobody and emails nobody. A notification about something not
happening, on every application that has gone quiet, is how a notification list
stops being read. On the day this ships it marks 202 applications, and the
place that says so is the client's Job Search tab, where somebody is already
looking.

### Two bugs the verification script found before anybody else could

**Removing a job stopped working.** The client's Job Search tab has offered
"Remove this job" since 0013. With the history cascading off the application
and an append-only trigger refusing every delete, that button became a sentence
about a record. The authorization correction log has had the exception for
years - a row being carried off by the cascade behind a deleted parent is not
being edited by anybody - and `application_is_gone` is the same question asked
about an application. The script asserts both halves: a removed job takes its
history with it, and an entry whose application is still there cannot be
deleted by anybody, including something privileged.

**A back-dated entry could move an application backwards.** Somebody recording
on Thursday that the employer rang on Monday, after Tuesday's interview is
already on file. The trigger recomputes the latest from the history rather than
taking the entry just written, and the fixture for it is in the script.

### And one from building the check

`check-job-status.mjs` asks the places the two vocabularies are written down
rather than trusting them: the nine in `lib/constants` against the nine in the
migration's check constraint, every one of the nine against a word the mapping
gives it, and every word the mapping gives against the eight `lead_matches`
accepts - which is the half that breaks silently, since a mapping to "Rejected"
would satisfy everything else and fail on the first person to record one.

Two of its first assertions asked a question merely near the rule, which is the
failure CLAUDE.md says to suspect first:

"the route reads NO_REPLY_DAYS" passed with `p_days: 14` hard-coded, because
the import line still mentioned the name. It now reads the call.

"the trigger says 'never changed or removed'" - the phrase `merge_clients`
looks for in the catalogue - passed with the exception message rewritten,
because the section above the trigger is headed with those words in a comment.
It now reads the function body.

### Part of the record

A records request asks for everything on file about a person, and the bundle
disclosed the application row and would have disclosed none of its statuses.
`verify_records_request.sql` could not have caught it: it walks the tables
carrying a `client_id` and `job_status_history` carries none, reaching the
client through the application the way `service_entries` reaches it through its
authorization. Both are disclosed inside their parent's section, which is what
0271 does, and the assertion holding it there needed `is distinct from` rather
than `not (... = ...)` - with the section missing the comparison is null, so
the fault fell through and reported the wrong thing.

21 assertions in verify_job_lead_status.sql, 6 in check-job-status.mjs, 1 added
to verify_records_request.sql. Eighteen faults injected, eighteen caught, three
of them only after the check or the fault itself was corrected.

## Chat becomes Team (30 Oct 2026)

The owner asked for a staff chat with four new tables. Most of it was already
built, under a different name, by 0104 and 0106 - `conversations` with
`kind = 'internal'`, `conversation_participants`, `messages`, `read_receipts`,
with Supabase Realtime already published on three of them, groups, threads
about a client, mentions, five minutes to correct a message, read receipts, and
search. It was in the navigation as Communication → Chat.

Reported before anything was built, and the owner's answer was to extend it
rather than build a second one. Which is the right answer and worth saying why:
four new tables would have given the practice two inboxes, two unread counts,
and messages about one client split across two systems.

**What was actually in there, which is the reason extending is cheap:** four
internal conversations, all direct, two people each, no titles, none about a
client, none archived - and eight messages in five weeks. One had been edited;
none removed; no attachments anywhere. 229 of the 245 messages in the table are
texts and 8 are website chat. Nobody had ever started a group, which is a fair
description of what happens when starting one is a decision somebody has to
make before they can say anything to the practice.

### Everybody is in one group

So one group exists without anybody starting it. `conversations.system_key`
finds it again - a title would not do, because titles are typed by people and
this one has to be the same row tomorrow after somebody has renamed it.

Membership is a trigger on `staff` rather than a step in the screen that hires
somebody, so it holds for the screen, for an import, and for a correction run
months from now. Deactivating sets `left_at` rather than deleting the row: what
somebody said stays where they said it, which is 0106's rule for leaving a
group and the only version of this that leaves a readable conversation behind.
Rehiring clears it rather than adding a second row.

Two triggers refuse what every other conversation allows: it is not left, and
it is not archived. Leaving the group everybody is in is a thing somebody would
do once and then never be told anything by the practice again; archiving it
would do that to all of them at once. The message says what to do instead -
turn off the pop-up.

### The three rules kept rather than replaced

The brief reversed three decisions already made and written down. The owner
kept all three, and each is now asserted rather than remembered:

The pop-up shows who sent it and which thread, and **not the words** - a
message may be about a client and the screen may be in a room with somebody who
should not read it. A person who wants the first line turns on "Show the message
in the pop-up", which is off until they do.

Files attach **by reference**, never a second copy, so a file keeps its own tier
and retention. Dragging or pasting one uploads it and then attaches it by
reference like anything else - which needed somewhere for it to go, because
`attachments.client_id` is `not null` and its storage policy joins through it.
`chat_files` is the one table this needed, and it is not one of the four:
there is no second conversation, no second message, no second membership. A
dropped file is internal until somebody files it on a client deliberately.

`remove_message` stays: the author taking their own words back blanks the body
and leaves the marker.

### A message can be taken off the screen, and that is not deleting it

Admin hiding a message is a different act from an author taking their own words
back, which is why both exist. Hiding keeps the words and shows them to Admin
alone, because a thing taken down is still something that was said and Admin is
who has to answer for it.

The log is a table and not a column. A column would say the message is hidden;
it would not say that it was hidden on Tuesday, shown again on Wednesday
because the complaint was wrong, and hidden again on Friday. A moderation
decision that can be reversed needs the history of the decision, which is why
`client_corrections` is a table too.

**Four places read messages and all four had to be changed.** The read policy,
`search_messages`, `my_unread` and `client_chat_mentions` each decide for
themselves, because three of them run as their owner and a policy does not
reach inside a SECURITY DEFINER function. Three agreeing and one not is a
message somebody took down coming back in a search, and `check-team-chat.mjs`
asserts all four.

### Where it lives

Team is in the sidebar directly below the main tabs, with its own unread count
- `my_unread`, not the Inbox badge beside it. The Inbox badge is what is
waiting from outside the practice; a colleague's question is a different
question, and they were one number.

Clicking it opens a pane from the right over whatever page is open, and the
page keeps its scroll, its half-filled form, its unsaved authorization.
Answering a colleague should not cost somebody the thing they were doing, which
is the whole reason it is a pane and not a route - a navigation would unmount
it. It is still a link to /team, so a middle click and a browser without
JavaScript both get the full page.

The screen moved from `/messages` to `/team` by becoming a component: the page
is rendered by /team rather than copied into it, because two files drawing one
screen is two files to change and the forgotten one is the one somebody is
looking at. `/messages` redirects, carrying its query string, because `?c=` is
which thread somebody was sent to.

### Three checks had to learn something

Moving a screen out of a hub broke three checks, each for a good reason, and
each fix makes the check say more rather than less:

`canReach` gates typed URLs against the navigation, so a screen in no hub is
refused - which would have locked everybody out of Team and out of the
`/messages` redirect, since the gate runs before the page does.
`SIDEBAR_SCREENS` names them, and **check-nav asserts each one is really opened
from the sidebar**, so being in no hub cannot become the place unreachable
screens go to be forgotten. That assertion reads the layout and the components
the layout renders: an earlier version read the layout and then waved the
component through by name, which would have passed for any path at all.

check-screens wanted a title and a way back on the redirect. A page whose whole
job is to send somebody somewhere else is not a screen - nobody reads it. The
first test for "is a redirect" was "has no angle bracket", which failed on
`Promise<Record<…>>`: a type is not a screen. What makes it a redirect is that
it renders nothing.

check-theme caught three house-style violations in the pane's CSS: two colours
written out instead of `--scrim`, a duration of its own instead of `--motion`,
and `opacity: 0` on something with text in it. All three were mine and all
three were right - the pane now slides and nothing fades.

### Two of the new check's assertions asked a question near the rule

"the pop-up has a preview setting" passed on the import line alone. It now
asserts the narrow thing: every read of the arriving message's body is guarded
by the setting, in the same expression.

"a file is attached by reference" asked whether the three kinds appear, which
passed with a fourth appended. It now asks what the list *is*.

### Not applied

The four migrations are written and dry-run green against production inside a
rolled-back transaction - 26 assertions in `verify_team_chat.sql` and 14
behavioural ones besides - but **they are not applied**: the auto-mode
classifier refused both `run-sql.mjs` and the migration tool as a production
deploy. Everything that does not need them is live.

26 assertions in verify_team_chat.sql, 8 in check-team-chat.mjs, 30 checks in
prebuild. Twenty-seven faults injected, twenty-seven caught - three of them
only after the check or the fault itself was corrected, and one "miss" that
turned out to be Git Bash rewriting `/team` into a Windows path before the
fault could be applied.

## The rest of Team chat (30 Oct 2026)

0272-0275 applied, and the half that needed them built: File to client, the #
client chip, "mentioned in Team chat" on the record, dropping a file into a
thread, and the Teams meeting button.

### Two scripts in the suite broke, and both were right to

**The load test counted 51 conversations where it expected 50.** The Everyone
group is a real conversation the fixture's staff member is in, because the
trigger put them there the moment they were hired. The assertion now expects
50 plus however many groups the practice keeps, counted rather than written as
51 - so the next kept group does not break it again, and the query being timed
is still the real one over everything the person is actually in.

**verify_staff_chat named `post_message(uuid, text, jsonb, uuid[])` by hand**,
in a grant assertion, and 0274 gave the function a fifth parameter. So the
script failed where it should have passed - which is the lucky direction.
Written the other way round it would have been worse: an assertion about a
function that is not there passes, quietly, for ever. It now asks the
catalogue for every overload of each function it cares about, and asserts
separately that `post_message` exists at exactly one signature.

### File to client

A message onto a client's record, with one of the eight categories chosen. A
copy, not a move: the thread is what happened and the note is what the
practice decided was worth keeping about a person. The note says whose words
they were, because whoever reads it in six months is not whoever filed it.

"Contact-log entry with category" needed reading. `contact_log` is the
counselor contact log and has no category; the thing on a client's record that
carries one of the eight and feeds the monthly report is `notes`. So it writes
a note, and the report picks it up without anything else being changed.

The client is searched through `search_clients` - the same matching the Ctrl+K
box uses - rather than listed, so what this finds and what the rest of the CRM
finds are the same thing, and a thread is not holding the whole caseload in a
select.

The category has no default. 0266 would fill one in from the client's stage,
which is a guess, and 'Personal' narrows the note to Admin and Case Manager -
not a decision anybody should make by leaving a field alone.

A dropped file goes the same way, except that storage cannot be copied from
SQL: the bytes are copied with the service key and then
`file_chat_file_to_client` checks the rules and writes the attachment row. If
the row is refused the copy is removed again, because a file sitting in the
client's bucket with no attachment row is a document on somebody's record that
the record does not know about.

### The # chip

Built on the @ machinery that was already in the composer rather than beside
it: one caret rule, one menu, one keyboard behaviour. The difference is that a
client's name has spaces in it, so # runs to the end of what has been typed
rather than to the first space.

A chip stays only while its name is still in the message, so deleting the words
deletes the chip. What goes to the database is the id.

And the client's record shows a **link and never the words**: who was talking,
which thread, when. Somebody naming a client in a thread is not writing a note
about them - the conversation belongs to the people in it until one of them
decides it belongs on the record and files it.

### The Teams meeting button

Through the person's own Graph connection, so the meeting is theirs. The CRM
keeps the join link, in the thread and on the client's record, and nothing
else: no recording, no transcript, no attendance.

`OnlineMeetings.ReadWrite` is asked for separately, like Mail.Send and for the
same reason - the owner grants it in Azure first and each person consents once
on their own connection. Until then the button says "Not connected yet", which
is read off the connection's scopes rather than discovered by calling Graph
and showing somebody a Microsoft consent error page.

### Three things only a static check can hold

Each is a decision the screen makes before it calls anything, so the database
cannot be asked to enforce it:

A # chip is sent as a reference. A screen that put the client's name in the
body and nothing in `p_clients` would look identical to somebody typing, and
the client's record would know nothing.

Filing is a copy. A screen that removed the message after filing it would pass
every database assertion, because the database is not asked to stop it.

A dropped file is attached by reference. A screen sending the storage path in
the message body would be a second copy by another name.

28 assertions in verify_team_chat.sql, 11 in check-team-chat.mjs, 125 verify
scripts and 30 prebuild checks green. Seven more faults injected, seven
caught - one after the fault itself was corrected, because removing an import
is a compile error rather than something a check has to notice.

## A report is one of five (30 Oct 2026)

`client_monthly_reports` (0263) already held the whole lifecycle the brief asks
for - Draft, Reviewed, Signed, Sent, with the constraints that insist a Sent
report has a PDF, an address and a signature, the trigger that refuses a step
out of order, and the rule that a counselor only ever receives a signed one.
It had nought rows in it.

So `client_reports` is that table with one column added and a better name.
Five tables would have been five copies of a lifecycle that took a migration
and a verification script to get right once.

Renamed rather than kept as "monthly": a table called
`client_monthly_reports` holding weekly job search updates is a name that
costs somebody an afternoon in a year. Nought rows, so nothing moved - what
changed is eight files, three functions and four verification scripts.

`client_weekly_reports` is left alone. It is not one of the five: it is the
week-by-week draft a month is assembled from, and nothing is ever sent from it.

### What differs between the five, and what does not

Two things and no more. How long a period is - a Monday for the weekly update,
the first of a month for the other four, which the period constraint now says
as a CASE rather than the flat "day = 1" that would have refused a weekly
report every week but the first of the year. And which service sections it
carries.

Not a renderer each. **A Job Coaching Update is the coaching part of the
month**, filtered from the same content the monthly report has always built -
because a narrower report that could say something the monthly one would not
have said is a second account of the same month, and the counselor would have
two documents to reconcile. `check-client-reports` asserts that: every family
a narrow template names has to be a family the monthly report carries.

And every template keeps the General section. A line the practice could not
match to an authorized service still happened in the period, and a report that
dropped it would be a report with a hole.

### Three functions I nearly broke by retyping them

The lesson about dumping a function before replacing it earned itself again,
three times in one file:

**`monthly_report_moves_forward`.** The first draft of 0276 rewrote the rule
from reading it and lost three things: that reopening a signed report requires
a reason and stamps who and when, that a report is signed from the draft or
the review and nowhere else, and the separate wording for a sent report edited
without its status changing. The migration now **renames** the function, which
keeps the body exactly and is the only version of this that cannot lose a rule.

**`weekly_report_is_frozen`.** My rewrite asked "is the month this week is in
signed", and that is not what it says. A week can straddle two months, and the
overlap test is why a week in the last days of October is frozen by October's
report rather than only by November's. Retyping it would have unfrozen every
week that crosses a month boundary. It now adds one thing - `template` - so a
signed Job Coaching Update is not a reason to stop somebody writing up the
week's job search.

**`records_request_bundle`.** The section was called `monthly_reports` and
every row in it was one. It is `reports` now and says which of the five each is,
because the one thing a records request must not do is misdescribe what it
hands over.

### The cover note, and the two functions that fill it

The progress report cover note said which authorization it was about and not
which month, which reads as the wrong document when an authorization runs to
December. `{month}` is a field now, and `mail_template_for` takes the period.

Both of those were dropped and recreated rather than given a defaulted
parameter, which in Postgres makes a second function and leaves the old calls
ambiguous between them. `verify_client_reports` asserts each exists once, and
an injected second one is caught by the planner refusing an ambiguous call.

**And the Compose screen calls `mail_templates_for`, not `mail_template_for`.**
That one passes through, and had no period to pass - so every cover note on
that screen would have read "covering ——". Found by reading what calls what
rather than by sending one, which is the only way it could have been found: the
sentence is grammatical either way and the gap is two em dashes. 0277 is that
one line.

### The list a new placeholder trips

`{month}` had to join the field allow-list in the admin templates action,
which refuses an unknown placeholder by name so that nothing reaches a
counselor as `{client_number}` in curly brackets. A new field that is not on
that list is a template that cannot be saved.

### An assertion that claimed the trigger and could not prove it

The script asserted "a counselor only ever receives a signed report" by trying
to send an unsigned one. It passes - but it passes on the **constraint**, not
the trigger: `client_reports_signed` insists a Sent row has a signed_at, so
the attempt never reaches the trigger. Removing the trigger's own "sign it
before sending it" branch changed nothing and the script still passed.

Two assertions now, and the notice says what each proves: one that the rule
holds with every column a Sent row needs filled in, and one that the trigger
exists at all - because constraints see one row and not the row it was, so
"a step out of order" is not something they can express. Renaming a table is
exactly the kind of change that leaves a trigger behind on nothing.

### And three lists, again

A renamed table fell off all three: the mail-bodies allow-list in
`verify_mail`, the bundle's covered sections in `verify_records_request`, and -
the one I caused - `verify_portal_rls`'s list of elevated functions a signed-in
person can call with no check of who is calling. That last was my own grant:
`weekly_report_is_frozen` is asked by SECURITY DEFINER triggers and by nothing
on any screen, so it is granted to nobody now.

A fourth list, less obviously: `lib/microsoft.ts` is `server-only` and the
Outlook card is a client component, so importing `hasScope` into it broke the
build. The server answers the question and passes the answer down, which is
also where the knowledge of what a Graph scope is belongs.

14 assertions in verify_client_reports.sql, 7 in check-client-reports.mjs, 126
verify scripts and 31 prebuild checks. Fifteen faults injected, fifteen caught
- one of them only after the check stopped walking the five families it knew
and started asking what the templates actually name.

## The practice says how it is (1 Nov 2026)

One email, Monday morning, from service@ to every active Admin, with the seven
things the owner asked for: the verification suite's result, the last backup
fingerprint and its age, the Graph subscriptions and when they expire, the
stale filter's count, billing older than ninety days, and the reports due,
sent, overdue and oldest unsent.

Five of the seven can be answered from the record at the moment the email is
written. **Two could not, and that is why there is a table.**

The verification suite needs database credentials and so is run by hand from a
laptop - CLAUDE.md says so and it is right, it cannot run on Vercel. Nothing
recorded that it had ever been run. An email with that line missing would have
been an email missing the most important line; one that said "passing" without
knowing would be worse. The backup fingerprint was the same: the script has
existed since the restore drill and nothing has ever recorded that it ran.

So the two things a person does by hand now leave a mark in
`practice_health`, and the email reports the mark and its age rather than the
thing. **"The suite passed on Thursday" is a claim this system can make; "the
suite passes" is not**, and the email never makes it.

`scripts/verify-all.mjs` is the one command for the suite. It counts rather
than pipes, because `| tail` on a run of the suite shows the last few lines and
hides a failure forty files earlier, which has happened here. And it records a
failure as a failure but records *nothing* when it cannot reach the database,
because "the suite failed" and "nobody could run the suite" are different
things - the second shows up as the record ageing, which is exactly what it is.

### What it found on its first real run

**`verify_submission_gate.sql` failed, and was right to.** It logs ten hours
dated five days back and then looks for the child authorization whose period is
the current month. Five days before the first of November is October, so the
hours landed on October's child and the script looked for November's.

The assertion that caught it is the one that exists for this: *"the hours did
not land on this month, so the check below proves nothing."* A check that
proves nothing should say so, and it did. It had presumably been failing on the
first five days of every month since it was written, and nobody had run the
suite on one of those days.

The fixture now asks for the month the hours were *worked* in, so it is right
on every day of the month, and the message names the month it expected.

### 07:00 Mountain, all year, once

pg_cron thinks in UTC. Utah is UTC-6 from March to November and UTC-7 the rest
of the year, so a job fixed at one UTC hour is 07:00 Mountain for half the year
and 06:00 for the other half.

The job fires at **13:00 and 14:00 UTC on a Monday** and the route sends only
when the hour in Utah is 7 - which is exactly one of the two firings, whichever
half of the year it is. Two http calls a week is cheaper than a quarterly
conversation about why the email arrived at six.

It goes to every active Admin. Admin is the role that answers for the practice,
so somebody leaving is one row in the staff table rather than a setting
nobody remembers to change.

### What the email says, and what it refuses to say

`lib/health-report.ts` has no imports, for the reason `lib/report-shape.ts`
has none: the words are run by a check before every build rather than read.

The subject names one thing when one thing is wrong and counts them when
several are, because a subject that only ever said "1 thing to look at" would
make a failing verify suite look the same as a fingerprint nobody has taken
for a month.

A full Stale view is reported and is **not** an alarm. It is a list to close
when somebody has an afternoon, and an email that shouted about it every week
would be an email nobody reads. What raises the subject is narrow: a failing
suite, a suite over a week old, a failed or missing restore check, no mailbox
connected, a subscription about to lapse, money over ninety days old, an
overdue report.

And nothing in it is a person. Counts, dates and a fingerprint - it can be read
on a phone and forwarded without disclosing anybody, and the check asserts the
body never says "client", "counselor" or "staff".

### check-scheduler, which was asked for by name and did not exist

The same rule as `check-checks`, about a different roster: every route under
`app/api/cron/` is either scheduled - by a migration or by an `enable_*.sql` -
or named in the script with the reason it is not. `file-the-queue` is the one
exception and says why: it is a one-off the owner runs when the document queue
has built up, and putting it on a timer would be a decision nobody asked for.

It also asserts that every scheduled URL reaches a route that exists, because
**a typo in a cron URL is a job that posts into nothing, every quarter hour,
for ever, and the database shows it succeeding** - a 404 is a response.

The live half is `verify_scheduler.sql`, which asks the database rather than
the repository. Its first run found what it exists to find: `zion-monday-health`
was written, committed and not scheduled. An `enable_*.sql` that nobody runs is
the quietest failure in this system, and now the suite says so.

It also asserts no job holds `YOUR-APP-URL` or `YOUR-CRON-SECRET`, which is the
other way an enable script goes wrong, and that nothing is scheduled that is in
no file - a job somebody added by hand runs for years without appearing
anywhere.

`scripts/enable-schedule.mjs` fills the two placeholders in from the
environment, in memory, between reading the file and sending the statement. It
prints the job names and cron lines and never the command, because the command
contains the secret.

### Two assertions of my own that could not tell anything apart

"four days ago is read as four days" passed whether the arithmetic rounded down
or up, because four days is four either way. It uses a gap that is not a whole
number of days now.

"a never-taken fingerprint reaches the subject" passed because the fixture had
the verify suite unrun too, so the subject was never going to say all clear.
The fixture now leaves only the fingerprint unknown.

14 assertions in verify_scheduler.sql, 4 in check-scheduler.mjs, 9 in
check-health-report.mjs, 127 verify scripts and 33 prebuild checks. Sixteen
faults injected, sixteen caught - two of them only after the assertion was made
able to tell the difference.

## A subscription is not late at three days (1 Nov 2026)

The first dry run of the Monday email reported all four Graph subscriptions as
about to lapse, and put it in the subject line. Nothing was wrong with any of
them.

0278 called a subscription expiring when it had less than three days left, and
the reasoning written into the comment was that the renewer runs every quarter
hour, so three days is three hundred chances to renew. That is true and it is
the wrong thing to reason about. **Microsoft's maximum lifetime for a mail
subscription is 70 hours**, so a subscription renewed one minute ago has less
than three days left and the threshold sat above the longest a healthy one can
live. It would have raised the same alarm every Monday for ever.

Measured: four subscriptions, lifetime 70.0 hours each, all renewed that
morning, 55 hours left apiece.

Six hours now. Twenty-four passes of the renewer, and still most of a working
day's warning before anything lapses. The lesson is the one about defaults
being the dull case, in a different guise - a threshold has to be chosen
against what the thing being measured normally does, and this one was chosen
against how often something else runs.

`verify_scheduler.sql` asserts it, against the subscriptions actually on file
rather than against the number 70, so a change at Microsoft's end shows up as a
threshold that has stopped making sense rather than as a weekly false alarm
nobody can explain.

**And the assertion did not work the first time.** It computed the six hours
itself, from the table, so faulting the function back to three days changed
nothing - it was measuring its own copy of the rule. It reads
`practice_health_summary`'s own answer now, and the fault is caught.

One other thing the dry run showed, which is the system working rather than a
fault: 19 monthly reports for October, drafted at 12:50 UTC that morning by
`zion-reports` because it was the first in Utah, due 5 November. The first
production write to the table 0276 renamed.

## 6 Nov 2026 — the Reports check account is dropped, and a row that will not delete

The third check account lasted four hours. 0294 made one an Admin so the
timing walk could open the twelve screens only Admin reaches; the owner read
what that cost and declined it; 0295 made it Intake & Reports instead and
said plainly that what Reports bought in screens was nothing — every screen it
reaches, Job Search reaches too. The owner then dropped it, which is the right
call on that sentence. A role is worth an account when it reaches something no
other account can.

What it leaves behind is worth writing down, because it is the shape of two
guards working.

**The row will not delete, by design.** `delete from staff` is refused with
"The staff change log is a record; it is added to, never changed or removed."
Three things conspire, each correctly:
`staff_record_changes.staff_id` is `on delete set null`, so deleting a
colleague makes Postgres *update* the change log; `staff_record_changes_append_only`
refuses every update to that log, whoever is asking; and the log's own trigger
writes a "Removed" row naming a staff id that by then does not exist. So this
practice deactivates people and does not erase them — which is why both other
check accounts have only ever been switched off and on.

Deleting this one would have meant opening a hole in the append-only guard and
teaching the log to write a null id: a new power over the staff record for
every row in the table, bought to tidy away one robot. 0296 takes the account
out of service instead — the sign-in deleted, the row switched off, the change
log carrying the reason in its note column, which is what that column is for.

**And switched off turns out to be enough.** Trying to put the fault back —
reactivate the row, give it a sign-in — was refused by `link_staff_account` on
`auth.users`: "The staff account for … is closed." A guard nobody wrote for
this situation already covers the half that would have mattered, which is an
address with a live password and no account behind it. Found by trying to break
the new check rather than by reading for it.

`create-check-account.mjs` now refuses a closed staff row for the same reason.
Handed the dropped address it would have made a new password and linked it,
putting the account back without anybody deciding to.

**The new assertion asks the rule, not the roster.** The first draft said
"there are two system accounts", which is the shape that left `check-quick-add`
asserting six kinds when there were nine. It asks instead whether any system
account is in service in a role no deploy check signs in as — so a legitimate
third account is fine and a resurrected Reports one is not. Fixture rows are
excluded, because the script makes one two cases above and a rule about the
practice's robots has no business judging a row invented for a test.

The timing walk keeps the two accounts that do add screens, and the twelve HR
and Admin screens are still named by the run. 27 screens timed, which is what
it timed with three.

One thing left standing deliberately: `smoke.mjs` has read `SMOKE_REPORTS_*`
since 19 Oct for a different account — Margaret's role, Intake & Reports *with
a billing grant*, which posts the billing actions and therefore cannot be a
system account at all. Those secrets have never been set, so no billing action
has been submitted on any deploy; the check says so loudly every time. The two
uses of that name briefly meant two different accounts, which is now written
into both comments.

## 6 Nov 2026 — the backlog, one vocabulary, and three from the owner

Four commits after the morning's deploy: the ninety-five unfiled emails sent
to the inboxes that can decide about them, the two job-status vocabularies
collapsed into one, and the owner's three screen notes.

### A suggestion goes to whoever works the client (0321)

0318 offered unfiled mail to whoever owned the mailbox it was found in, which
is the obvious reading of "one inbox per staff member" and the wrong one. The
live rows settle it: of the ninety-five, fifty-seven were in the Admin mailbox
and forty-eight in Reports, and seventy-eight are about clients worked by
somebody who is neither.

So whose inbox it is and whose thing it was became different questions, and the
second one got a column. `to_file.by_staff_id` is whose email, calendar or
recording it was, and it is what the contact log credits when the item is
confirmed — because without it a job coach confirming the Admin desk's email
would have written an entry on the client saying the job coach wrote to them,
and the contact log is what a monthly report reads. For a calendar item the two
are the same person and nothing changed.

"Margaret where none" is written down as the Reports desk rather than as a
name: a person today, a role for as long as the practice exists, and already
the desk that sees every inbox. On this backlog it never fired — every client
named has somebody assigned.

One suggestion per message, not per client named, so the twelve that name two
clients are one decision each with a reassign in a press.

**Three faults were put back**, and the second case had to be restructured:
confirming an item in somebody else's inbox *raises*, so the routing fault
abandoned the script with "That is not in your inbox." before the assertion
that would have named it. The confirm case is now guarded by the routing being
right. A third fault — removing the `distinct on` — turned out not to break
anything, because the per-message guard enforces the same rule on its own; the
fault that does break it is 0318's shape, both halves together.

### One vocabulary for where a job got to (0322)

0270 left two vocabularies and said so: the nine in `job_status_history` and
eight different words in `lead_matches.status`, with
`lead_status_for_application` between them. The mapping was lossy in the
direction it ran, and the cost was visible in the data: 'No response' and
'Applied' both came out as 'Applied', so **the leads board called 202
applications live that the practice had already recorded as never answered**.
'Interview' flattened 'Interview scheduled' and 'Interviewed' together.

282 rows now carry Saved plus the nine, set from the latest history entry
rather than from a reverse mapping — the history already knows which 'Applied'
meant silence.

**Two things the migration had to be careful about.** The triggers were
disabled for it (`alter table ... disable trigger user`), because
`log_lead_match` would have written 275 notes today about September and
`set_updated_at` would have made "when did anything last happen to this
application" mean the afternoon of the rename. And the fourteen-day sweep now
*moves* the column where it used to move nothing, so it would have written a
note on each of those 202 — filed as 'Job search', which is one of the four
activity types USOR 96 autofill counts. Nothing happening would have become
job-search activity on a form that goes to the state. `log_lead_match` returns
early for 'No response', and both the prebuild check and the verify script say
so.

`check-job-status` was rewritten around the new shape. It no longer asks
whether two vocabularies agree; it asks that there is one — the ten words,
nothing mapping between them, and every word with a rank, a note type and a
sentence of its own. Six faults, six failures.

Three other verify scripts changed, and two were failing for reasons of their
own, found by running the suite rather than by reading: `zion-friday-week` and
`zion-to-file` had been scheduled that morning and added to no roster, and the
payment-lag assertion only held while no real payment sat in its window. Both
are in the exceptions report.

### The bubble stands on nothing

`position: fixed; left: 16px` put the Team bubble over the sidebar's own foot,
which is where the chevron that narrows the sidebar lives. Its left edge is the
sidebar's width now and moves with it, at all four widths the sidebar has.

Underneath was a five-week-old typo: the rule hiding that chevron below 1100px
names `.side-toggle` and the button has rendered as `.side-chevron` since 30
September, so the rule has never hidden anything.

`check-bubble.mjs` does arithmetic rather than looking for a phrase — the
bubble's left edge in pixels against the sidebar's width in pixels, at each
width the layout has a rule for, plus the bottom bar's height on a phone. Its
first version read the stylesheet with one regular expression and a brace
counter, and `@keyframes` made the counter go negative: every media query after
that point read as top-level and the check failed on its own fix. It walks the
characters now.

### A task row says what it offers

Mark complete and Remove were on Today and, behind a press, on Tasks. The
client's record had a button drawn as a circle — the exact thing
`check-task-actions` forbids on Today, enforced on one screen and not on the
four others — with no Remove at all and a server action of its own writing the
same column. My day and the lists behind the Home counters had neither action.

One control draws them now; `tasks/actions.ts` is the only module that writes
the status; one function lists the five screens to revalidate, because a task
finished on Home has to leave the client's record too. Two more glyph buttons
turned up while checking, one of them on Tasks itself, where the row's only
visible control was a circle calling the same action under a different name.

The check asks three things rather than naming screens: nothing else draws a
task's actions, nothing else writes a task's status, and every screen that
lists tasks — worked out from the code — can reach the control. Its glyph rule
had to learn the difference between a tick in a button and a tick in a state
chip, which it failed on first.

### Emoji in Team chat

A picker in the composer, in all three places the same chat appears, and
`:shortcode:` typing. Thirty-four characters, grouped, each with the name
people already type elsewhere.

Plain Unicode is the requirement that shaped it: a message body is text, and
search, the nightly digest, the mail path and every notification read it. So
the composers expand a name as its closing colon is typed *and* `post_message`
and `edit_message` expand again on the way in — the second one is what makes
"stored as the character" true of the record rather than of the keyboard, and
it is what the check asks of the call rather than of the file.

The pane's textarea stays uncontrolled, so an emoji goes in through
`setRangeText`: hiding that window rather than unmounting it is how a
half-written message survives, and holding the body in state would re-render
it on every keystroke behind whatever page is open.

It does not touch the writing standard. That rule keeps emoji off headings and
buttons, where the practice is speaking; a message is what one colleague says
to another.

## 6 Nov 2026, later — three rulings from the owner

The three answers to the afternoon's report, in the order they were given.

### An invoice number comes from the ledger (0323)

"Keep the ledger numbers 955662-955666; the sequence continues from them."

It did not. `zion_invoice_number` stood at 955804 and the ledger ended at
955666, so the next invoice the practice sent would have been numbered
955805 — a hundred and thirty-eight numbers past the end.

The hundred and thirty-eight were spent by this repository. A sequence is
deliberately not transactional, every verification script builds its fixtures
against production inside begin/rollback, and `verify_invoices.sql` raises
three invoices each run. The rows went away; the numbers did not. The same
thing had happened once before and is visible in the ledger itself: the
warrant index ends at 955636 and the five invoices Phase 3 raised start at
955662, so twenty-five went the same way in October.

So the ledger decides. The number is one past the highest in the table,
worked out by a BEFORE INSERT trigger under an advisory lock, and a
rolled-back fixture leaves no row and therefore spends nothing. The sequence
is dropped rather than left where a later default could find it.

**A belt-and-braces half was carried for an hour and taken out again.** A
BEFORE ROW trigger is documented as unable to see the rows its own statement
has already written, which would hand both rows of a two-row insert the same
number — and `verify_invoices.sql` raises two claims in one statement. A
transaction-local floor was written to cover it. No fault injection could
make the floor matter: a query inside a volatile plpgsql function runs with a
fresh snapshot and does see the earlier row. The floor came out, the finding
went into the comment, and the behaviour is asserted in
`verify_invoice_numbers.sql` so it will be noticed if it ever stops being
true. A mechanism nothing can falsify is a comment pretending to be code.

`check-invoice-numbers.mjs` is the half that needs no credentials: the newest
migration naming the sequence drops it, nothing since gives the column a
default back, and no screen writes an invoice row itself. Three faults, three
failures. Four more against the verify script — the ledger ignored, the
default back, the trigger off, the sequence recreated.

### A closing reason belongs to a closed record (0324)

"V1028168 and V1041336: clear the 'never billed' closed reason — they are
Paid. Correction log."

Both were cleared, each with a row in the correction log saying why and on
whose ruling. One correction to the report that asked for it: only V1028168
said "never billed". V1041336 carried a sentence about the client's services
having ended. The contradiction was the same in both.

Nothing had stopped it and nothing would have stopped the next one: the
warrant reader moves a Closed authorization to Paid every time it finds one
the state had paid, and nothing on that path had anything to say about a
field that only means something while the record is closed. The reason a
close happened is not lost by clearing it — `authorization_transition` writes
it into `authorization_events` at the moment of closing, which is what makes
the clearing safe.

Closed if and only if there is a reason, in three places: leaving Closed
clears it silently, writing one onto a record that is not closed is refused
in a sentence, and a check constraint catches an insert. The two halves are a
pair rather than two tries at the same thing, and the consequence is written
into the migration: with the trigger off — `disable trigger user`, which a
bulk migration does — moving a closed authorization is refused until the
reason is cleared in the same statement.

Three faults. The first one taught the test something: with the clearing
gone, the constraint refuses the Closed-to-Paid move itself, so the case that
asserted "it no longer says why it was closed" could never have fired. It now
catches the refusal and reports it as what the warrant reader would hit. The
second needed the message asserted as well as the failure, or deleting the
sentence would have left the test passing on the constraint's error text.

### One navigation on a phone

"Hide the sidebar; the bottom bar carries the hubs. One place, not two."

Below 760px both were on screen: a 64px rail of icons and a bar carrying the
same hubs, which is the thing the bar's own comment argues against. The
sidebar is hidden there now.

Three things in the sidebar are not hubs, and each needed an answer:

The two telephone numbers staff give out were nowhere else. They are in the
avatar menu now, which is on every screen at every width.

Team is in the sidebar and in no hub, so the bubble bottom-left is the only
way to Team chat on a phone — and somebody who had turned the bubble off
would have had no way to Team chat and no way to the screen that turns it
back on. The bubble now stays on below 760px whatever the setting says, by
the same `matchMedia` query the stylesheet uses, so the two cannot drift
apart by a pixel. The setting turns off a second copy of the sidebar's Team
link; where there is no sidebar there is no second copy.

The Assistant is a link to a Microsoft product that has an app of its own on
a phone.

`check-bubble.mjs` grew the owner's rule and lost a shortcut. It reads each
of the four widths the way a browser does — the top-level rule, then the
1100px one, then the 760px one, last value wins — rather than reading one
block and falling back to another, which was right by accident and would have
gone on being right after the phone's own rule changed. At each width it
asserts that exactly one of the sidebar and the bottom bar is on screen, and
that the bubble clears whichever it is. Four faults, four failures.

Measured at 375px in a real viewport before and after: five bar items fill
the width exactly, with no sideways scroll either way, and the bubble sits at
the content gutter clearing the bar. A sixth item on the bar was considered
for Team and rejected on that measurement.

## 9 Nov 2026 — the warrant, the invoice numbers, and what a row is worth

Five rulings answered in five migrations. The order they were done in is the
order the money forced: nothing about the warrant could be recorded until the
Billing row knew what an authorization was worth.

### Authorized is not delivered (0325)

Two rulings that turn out to be one.

**What the row is worth.** The amount came from the rate and the hours logged,
and no hours have ever been logged in this practice — `service_entries` is
empty, for every client, for all time. So every hourly row valued at $0.00,
including two USOR had already been invoiced for and one it had already paid.
The figure now comes from the strongest evidence there is, in order: what was
invoiced, what has been logged, a flat fee, what was authorized. `basis` says
which, and the screens say "no work logged yet" where it is the last of them.

Measured over all 173 authorizations before anything was changed: 35 figures
move, every one from $0.00 to a real number, and not one row begins to read
"paid more than authorized". The 26 settled ones get the figure the state
actually paid.

**What it is waiting for.** `bill_by` is the day a counselor asked for the
work by, and a row past it read "Overdue — meant to be billed by 12 October"
in red. For seven flat-fee rows that was simply wrong: nobody is late, because
the service has not been delivered. An authorization now carries the day its
service was delivered, set by the person who did the work — which is why that
one action does not go through `billingHands()`, since most of the people who
finish a report are not Billing. Three sentences follow: "Waiting for service"
with no colour, "Delivered 3 Nov, not invoiced" which is the Needs billing
list, and after fourteen days the only chase there is.

Four faults, four failures. One of them taught the test something: with the
"say why" check deleted, the correction-log trigger refuses the change anyway,
in its own words — so the case had to assert the message and not just the
refusal, which is the lesson of 6 November applied again.

### A warrant accounts for every dollar on it (0326)

Warrant F15677921 arrived this morning: $2,610.00, two lines, read at 50%
confidence. The reader found the second as an amount and nothing else, and did
not find the first at all. The page said so and waited, which is the design
working.

What was missing is what a person can do about it. The review screen offers
"record this line" and "set it aside", and both are about a line the reader
found. Neither helps where it found half a stub: the $360 line had nowhere to
be entered, and recording the $2,250 line alone would have turned the page
green with $360 of a warrant nowhere in the books.

So a person reading the page image can add a line the reader missed and
correct the figures on one it read wrong. Both leave the line waiting for
review, because supplying what the stub says is not deciding what it pays —
the database still checks the V-number against the authorizations, the amount
against what the authorization comes to, and the duplicate rule. `raw` is
never touched: it is what the reader saw, and it is the evidence that a
correction was a correction.

And the gap that let the page go green is closed one level up. A page's lines
adding up to the page total is the wrong question — a stub scanned twice gives
two pages and either copy may be read in part, which is true of F15617525
today. The real rule is about the warrant: the money recorded against a
warrant number comes to that warrant's total. It holds for all 208 warrants
this practice has read, and F15677921 is the first one it ever failed for.

Both lines then reconciled on their own merits. The $2,250 recorded by hand on
6 November found its warrant number, date and voucher, with a correction-log
row for the date moving from the 6th to the 3rd; the $360 became a payment and
V1037901 became Paid.

### An invoice number is Margaret's, or it is nothing (0327)

The same stub settled what the five numbers of 6 November actually are. Two of
them are 955515 and 954423, read off the paper that went to the state. The
other three have no number this practice knows, and the honest way to say that
is to say nothing: `number` is nullable and those three are null, with the
reason on the row.

A made-up number is worse than a blank one twice over. USOR cannot find the
claim it names, and the next number continues from it — so an invented 955666
pushes every real number six places past where Margaret's numbering had got
to. That is the gap this keeps closing.

The floor is now read rather than written down. 0323 carried 955636 as a
constant, and 955636 is exactly the highest invoice number printed on a
warrant stub — there are 598 of them, in the description beside the V-number.
The next number is one past the highest in the ledger or on any stub, so a
number Margaret used and nobody entered cannot be handed out again. A constant
goes stale the first time a warrant arrives and nobody notices.

### A parent is not a bill (0329)

Two things the verify suite found within the minute of 0325 landing, both of
them right.

A coaching parent came to nothing before and came to its whole ceiling after,
and that ceiling is already counted on the months. Nothing on a screen showed
it, because the working list leaves parents out — but `authorization_amount`
is read in ten places and this is exactly how a total comes to be counted
twice. A row with months now comes to nothing and says so: basis "Not a bill".

And `authorization_economics.billed_from_payment` meant "the amount came out
at zero, so this figure is the payment rather than the work". Zero was how an
hourly row with no hours said it knew nothing, so that was every hourly row.
With nothing coming out at zero any more the flag went quietly false, and
Money would have shown a figure derived from what an authorization merely
allows with nothing saying so. The question is now asked of the basis.

Two verify scripts had to change with the rule rather than being argued with:
`verify_rates_and_alerts` and `verify_worklist_counts_once` both asserted that
a passed bill-by date reads as Overdue at urgency 3. The fixture keeps its
place at the top of the order; what takes that place is a fortnight delivered
and not invoiced.

### The screens

The Billing row says what its amount is evidence of. The authorization record
carries the delivery date, who recorded it, and a form to set it — outside the
Billing guard, because the ruling puts it in the hands of whoever did the
work. Invoices gained an Outstanding filter (submitted and short-paid, which
is not "everything but Paid" — a rejected invoice is not money owed), a
sortable Waiting column in days, and office chips that offer only the offices
with invoices on them.

`check-auth-number-display` caught the invoices screen writing its own
"No number yet", which it was not written for and was right about. The wording
and the reason are the same as an unnumbered authorization, so it lives in the
same file.

## 9 Nov 2026, later — several numbers, and the people around a client

Part A of the owner's order, and the fourth of his rulings on it.

### The numbers (0330)

`clients.phone` stays what it has always been: the number texts go to. Every
other number is a row in `client_phones`, labelled, and `client_numbers` reads
the two as one list.

That way round on purpose. The texting number is asked for in a dozen places
and enforced in a trigger; making it a flag on a row in another table would
have put the one fact the practice cannot get wrong behind a join, and left
two places able to disagree about which number a text goes to. There is no
such disagreement here — the texting number is a column, and the two triggers
refuse a listed number that equals it.

`set_texting_number` swaps rather than sets. The number that was being texted
becomes an ordinary labelled number; a version that simply wrote
`clients.phone` would have lost it, which is how a practice comes to ring a
disconnected line because the good number was overwritten.

### And the people around them (0330, 0331)

A contact is never a client and never becomes one. The row has nowhere to put
a caseload, a stage, a counselor, a status or an authorization, so there is
nothing to promote — it is not a client record with a flag off, and
`verify_client_contacts` asserts the column list rather than taking a promise.

What made the rule worth writing down is that the practice had already broken
it: a record in the client list called "Firstname (Somebody's Partner)",
Inactive, stage Intake, with a phone number and a caseload. Somebody who is
not a client, counted as one.

A contact's number may not be one the client is reached on, in both
directions. Not tidiness: an inbound text matches the client's own numbers
first, so a number on both would always read as the client and a reply from
the daughter-in-law would be filed as though the client had sent it.

Every write goes through a function, which `check-writes` already enforces
from the other end — the snapshot it reads says `select` and nothing else on
both tables, so a screen reaching for `.insert()` fails the build. No new
check was written for that, and none for "a contact is never a client" either:
the structural rule is asserted where the structure is, and a grep for
something merely near it is the kind of check CLAUDE.md warns about.

### Consent, per number (0331)

Consent has always been per number — `sms_consent_events` carries the phone it
was given for — and only the client record had room for one number. So the
events are unchanged; what is new is a `contact_id` so a contact's consent
says whose it is, and `sms_consent_numbers`, which answers "may this number be
texted" for every number the practice holds.

`set_sms_consent` takes the number now. The four-argument version is dropped
rather than left beside it: a defaulted parameter makes a second function, and
a second function is a second door with its own rules.

One thing that fell out of it, quietly bad and now fixed: `client_sms_consent`
took the client's latest consent event whatever number it was for. Recording
consent for a client's daughter-in-law would have been the client's latest
event, its number would not have matched theirs, and **the client would have
stopped being textable with nothing on screen saying why.** The lateral asks
about the one number the view is about.

### A text from a contact files on the client (0332)

Labelled with who sent it. One thread per number, all of them on the client's
record, so "what did we say to this family" is one screen and not three. The
31 threads that existed carry the number they are with, so the new query finds
them.

The outgoing gate asks about the number the text is addressed to rather than
about the client. An inbound text matches the client's own numbers first and
their contacts' second — the owner's order, and the only one that cannot
mislabel a client as their own daughter-in-law. A STOP applies to the number
it came from: a daughter-in-law who stops hearing about appointments has not
withdrawn the client's consent.

Six faults, six failures, including two that each caught their own trigger
rather than the same one twice.

### The partner, and the duplicate (0334)

The record that should have been a contact is one now: the partner, with the
weekly update, carrying the text, the thread and the consent that were on the
closed record. The consent was recorded again rather than moved — the events
are append-only, and rightly, so the old one stays where it is and the new one
says where it came from. The task and the contact-log line stayed on the
closed record, because neither is about the client they would have moved to.

**The other half of that ruling was already done.** The duplicate client
carries `merged_into`, and a merged row is hidden from staff by a restrictive
policy, so it is not in the client list and has not been. The morning's report
said it was, and the report was wrong: the query behind it ran as the database
owner, which no policy applies to. Worth writing down as a method error rather
than a one-off — a report about what staff can see has to be read the way
staff read it.

### Where it is on screen

The client's Profile tab carries one card: the numbers, which one texts go to,
what each one is, whether it may be texted, and the people around them. On
Profile rather than a tab of its own, because seven tabs is already one more
than the consolidation allowed and this is the same question as the rest of
the profile — how do we reach this person.

Admin gained "Texting consent": every number the practice holds for a client
who is not closed, which of them cannot be texted, and a form per row with how
consent was given. There is no control on it that touches two numbers. The
no-bulk-flip is the whole design: a button that marked thirty numbers as
consented would be a record of nothing, and worse than no record because it
would look like evidence.

## 9 Nov 2026, later still — what is owed, what was worked, and the month

Three more pieces of the order, and the parts of the rulings that are
somebody's job rather than a rule.

### What is owed today (0335)

Four questions, each with an answer that changes by itself as the work is
done, so each is a function rather than four tasks typed once:

  * invoices whose number nobody has read off Margaret's copy
  * open hourly authorizations with no hours logged anywhere
  * active clients with no number, no reason for having none, and no contact
    who answers for them
  * authorizations whose bill-by date has come with no day recorded for the
    service being delivered

The chase route raises them daily, where the other rules about a day passing
already live. The first three are one item each at the intake desk, carrying
the list, because they are one job of data entry — a day with the paper
invoices, a day with the paper 95s. The fourth is one item **per
authorization**, addressed to whoever works that client, and that is the
owner's ruling rather than an accident: a delivery date is something the
person who did the work knows, and eight of them on Margaret's day is a list
she cannot answer.

**Two of the four found something the list of them did not say.** The owner's
ruling named five hourly rows needing hours from the paper 95s — one
authorization and four coaching rows. By the time this ran, three of those
four coaching months had been closed this afternoon with the reason "no number
yet, closed", and the fourth belongs to a client the practice has closed. So
the question answers three rows, not five, and it will go on answering the
rule rather than the roster.

The second was a row that had no business on the list: a coaching
authorization whose every month is settled is not waiting for hours, it is a
parent nobody closed. That is a different thing, and not data entry.

### A person's record says what they have worked (0336)

Three totals and a time, from the same rows Admin → Hours counts, so the
record and the roster cannot disagree about a person's hours. The roster stays
what it was: everybody, a period at a time, which is the right screen for
running a payroll and the wrong one for the question somebody asks with one
person's record open.

The last clock-out comes from `ended_at` rather than from the day a session is
filed under, because a session that ran past midnight belongs to the day it
started and ended on the next. A session still running has no clock-out, which
is a different question and one the clock screen already answers. One person
in the practice has 181 hours and has never clocked out of anything — their
hours were entered rather than clocked — and the card says so rather than
showing a blank.

### One view of the money this month (0337)

The Billing landing page is an overview: four figures about the month and the
four lists they come from. Authorizations, the service log and Invoices are
tabs under it.

Every one of those figures was obtainable before and none of them was
anywhere. Billing opened on a list of authorizations; Invoices had three
totals at the foot of a filtered table; the money roll-ups were on Admin's
Money screen, which asks a different question over a different period.

What makes it a function rather than four queries on a page is the last
sentence of the ruling: **the Home tile reads the same view.** The number on
the dashboard and the number on the screen it opens cannot disagree now — not
because two functions happen to agree, but because there is one. That is the
fault that has cost this practice the most.

"To bill" and "Overdue" are the morning's ruling carried through: delivered
and not invoiced is the work to bill, a fortnight of that is the only thing
the practice chases, and a bill-by date that has gone by with nothing
delivered is neither. The verify script puts a row 40 days past its bill-by
date on the books with nothing delivered and asserts that it moves neither
figure.

Two faults, two failures: counting every uninvoiced row as work to bill, and
counting a payment by the day somebody typed it rather than by the warrant's
date.

## 9 Nov 2026, the evening — the weekly update

Part B of the owner's order. A text per active client and per contact who
receives them, drafted on a Friday afternoon, approved by a person, sent one
at a time.

### What a draft is made of, and what it is not

**Not the weekly report.** The practice already assembles a week per client
for the counselor, and the first one looked at while writing this contained
two other people's first names, an internal financial review, and a note
marked as held back from the counselor. Quoting staff prose at a client cannot
be made safe by rules about what not to write, because the rules would have to
be applied by whoever wrote the note six days earlier.

So a draft is assembled from **facts with a shape**: how many jobs were
applied for, whether there was an interview, whether a job started, when the
next appointment is. Counts and dates. There is no path from a note, a contact
log entry, a report or an authorization into the body of a text, which is what
makes "no health, benefits, legal or employer-internal detail" a property of
the design rather than a promise somebody has to keep.

`verify_weekly_updates` puts the same distinctive sentence in a note, a
contact log entry and a weekly report, and asserts that none of them is in the
body. Putting that fault back took two attempts and taught the lesson again:
the first injection added the note to the body *after* the empty-week branch
had already returned, so it never ran, and a fault that never applies looks
exactly like a check that cannot fail.

The employer is named in one sentence and nowhere else — the one about a job
that started. The client works there, so it is not news to them, and it is the
one fact worth a sentence of its own. An application is a count: which
employer turned somebody down is between them and the employer.

A week with nothing in it asks a question rather than reporting an absence.
"No activity this week" reads as an accusation when it is the practice that
has nothing to report.

### And what happens to it

Drafted, approved, sent, each by a click. Nothing in the database sends
anything: the row in `sms_messages` is the send, and every rule about it —
consent for that number, 8am to 9pm, STOP — is on that table where it has
always been. A number with no consent is not a draft that fails on sending:
the screen says it cannot be sent and why, before anybody clicks, and the
reason is about the number rather than the person. A client whose own number
has no consent may have a partner who has given it, and those are two rows
with two different answers.

"Send all approved" is one click and still one send per person: a batch that
stopped at the first refusal would leave somebody guessing which of thirty
went. What comes back says how many went and names the ones that did not.

An unsent draft is logged as not sent once its week has ended, by the
quarter-hourly sweep — because "Sunday night" wants a sweep rather than a
daily job, and a draft still sendable at nine on Monday morning is a week-old
update that reads as news.

### One thing that would have gone wrong on the first send

`sendClientSms` creates a contact at the provider when it does not recognise a
number, under the client's name, and caches the id on `clients.ghl_id` so the
next text is one call instead of three. Sending a weekly update to a client's
partner would have created a provider contact with the partner's number under
the *client's* name — and then pointed the client's own future texts at the
partner's phone. Two optional arguments now: whose name the contact is made
under, and whether to remember it on the client.

### The language field, and what was not built

The owner asked for the client's language if set. The field is there and the
draft carries it; what is **not** there is a translation. This practice has no
translations, and a machine translation of a sentence about somebody's job
search is not a thing to send unread. A draft for a client whose language is
set is drafted in English and the screen says so in a sentence, above a body
that can be rewritten before it is approved. That is the one part of B that is
a flag rather than a feature, and it is flagged rather than quietly English.

### The three lists again

The new table tripped all three, as it is meant to: the mail-body rule (a
drafted text is the practice's own words and is on the list with the reason),
the elevated-function rule (two definer functions would have answered "how
many jobs has this client applied for" to anybody with a session, a client in
the portal included), and the records request (a text the practice wrote about
a client, sent or not, with the reason it was not — and the facts it was
assembled from, which are the answer to "where did that sentence come from").

## 9 Nov 2026, the end of it — a document says whose it is

C3, and the three smoke steps the owner's definition of done asks for.

### Whose a document is (0341)

A hundred and eight documents were waiting in the inbox with no client against
them, and nothing in the practice could give them one. The inbox offered
exactly one answer — map a whole *folder* to a client — which is right for a
folder named after somebody and useless for the ninety-odd that arrived by
email into a folder called "service@ mail". So they sat there, and `fileDocument`
answered "Say whose folder it is first" to a question nobody could answer.

Two answers per document now, and neither of them files anything: they say
whose the document is, and then the doors that were already there do what they
already do. A document with a client on it is one the inbox can file, and an
authorization on it is one Billing can confirm through
`confirm_authorization_document`, which is still the only way an authorization
is created from a document.

**The name is read, not trusted.** The parse gives a name from the PDF and it
is wrong in a way that matters: the USOR form prints the name and the client
number on one line, so the parser's suggestion can be a first name with
"Client ID" stuck on the end. The screen offers the parse **and the line it
came from**, and `client_from_document` refuses that wording by name — it is
the one wrong answer the function can recognise, so it recognises it. A name
already on file is refused too, with "assign the document to them instead":
the practice has had two duplicate client records and does not need a third.

Eight assertions, two faults, two failures — and the script had to be changed
after the first injection, because with a refusal taken out the first case
consumed the document and every later case raised about *that* instead of
reporting its own answer. A verify script that stops has said less than it
knew, so each refusal now gets a document of its own.

### The three smoke steps

"Smoke posts a contact, a draft approval, an Assign to client."

`invokeActions` posts every form on a screen, which is right where every
action refuses an empty submission and **wrong** on Weekly updates: Approve
and Send all approved are both on it, and posting those blind on every deploy
would send real texts to real people.

So `invokeOne` picks one form by a field it carries and posts it with fields
of our own — an empty name, an empty wording, no client chosen — so the deploy
exercises the module and changes nothing. What is asserted is what the 19
October outage taught: that the module loads and the action answers.

## 11 Nov 2026 — the phone app (Part 1 of the phone and simplification brief)

"Make the CRM installable ... works without signal for the things done
standing up ... a sync that fails is shown, never silent."

### What there is

**Installable.** `public/manifest.webmanifest` opens `/phone`, standalone,
with 192 and 512 icons (plain and maskable) cut from the logo. The manifest is
linked from the staff screens and the phone screens only, never from the
client portal. `public/sw.js` is the service worker, registered by
`app/(app)/install-prompt.tsx`, which also asks once per person to add Zion to
the home screen: Android gets the browser's own install offer, an iPhone gets
the line saying where it is (Share, then Add to Home Screen), and either answer
is stored as `hint:install-app` in `staff_prefs`, so it follows the person
rather than the device.

**Same sign-in and 2FA.** The three gates (onboarding, an unsigned policy, a
second factor) moved out of the app layout into `lib/gates.ts`, and the desk
layout, the phone layout and every `/api/phone` address apply them through it.
Two copies of the rule that requires a second factor would be one rule and one
place the phone let somebody in.

**The phone screens** are `app/(phone)/phone`, outside the desk's frame: Today
(the clock, the next appointment, clients to see, To file, reports due), one
Add button (note / photo / recording / hours), and Today · Clients · Team ·
More along the bottom. The client card is name, Call, Text, stage, counselor,
the last three notes, and a link to the full record. Text opens the
practice's own texting on the record, never the staff member's own messages
app, because consent and STOP live there.

**Without signal.** Everything pressed is saved on the phone (IndexedDB,
`lib/phone/store.ts`) and then sent (`lib/phone/sync.ts`) one at a time,
oldest first, to `/api/phone/sync`, which hands each kind to the action or
function the desk uses. Each item carries a key made when the button was
pressed; a note and a document use it as their id, and the clock, a To file
confirmation and a Team message claim it in `phone_receipts` (0342) in the
same transaction as the work. So an answer lost on the way back means the
retry is told "already done", and the record gets one note. The header always
says "All sent", "n waiting to send" or "n not sent"; a refusal stays on the
list in red with the practice's own sentence until somebody retries or
discards it, and is never retried by itself.

**The clock at the time it was pressed.** `phone_clock` takes the phone's
time, bounded: no more than two minutes ahead, no more than a day back, no
clock-in before the last session ended, breaks inside their session. Every
receipt keeps both the claimed time and the arrival time, so Admin can see
which sessions were clocked with no signal and by how much.

**What the phone keeps.** Today's home, the clients actually opened today, and
Team. Thrown away at midnight, when somebody else signs in, and on Sign out
from the phone, which first says how many items are still unsent. Nothing
restricted is cached: no documents, no IDs.

**Recordings** needed audio types on the `client-files` bucket (0342).

### Checks

`scripts/check-phone.mjs`, in prebuild: nothing in the phone's CSS or markup
can be wider than 343px; the manifest opens `/phone` with icons that exist at
the sizes stated, in the tokens' colours; `gateFor` still sends a
password-only session to the second factor; every `/api/phone` address calls
`phoneStaff()`; the worker never keeps an API answer; and the sync address
knows every kind the phone saves. Seven faults put back, seven failures.

`scripts/smoke.mjs` now opens `/phone` and its JSON addresses as the system
account, and measures each phone view at 375px in a real browser (the deploy
job installs Chromium for it).

`supabase/verify_phone_receipts.sql`: a late clock-in starts when it was
pressed; the same key twice is "already"; a fifteen-minute break sent late is
fifteen minutes; a clock-out sent twice is one session; future, two-day-old and
overlapping times are refused and leave no receipt; somebody else's key is
refused; receipts are their owner's; and the bucket takes a recording.

### Not done, and why

**OCR of a phone photo.** The existing document path reads scans with the
agent on the owner's machine, and only from that machine's own copy of the
file, matched by hash. A photo taken on a phone is never on that machine, so
the existing path cannot read it. The photo lands on the client's Documents
with its category; reading it needs a decision (see the report).

## 11 Nov 2026, later — four navigation faults, fixed as bugs

The inventory found four ways the navigation sent people somewhere other
than where it said. Each is now asserted in `check-nav` as the rule it broke,
for every role and for Reports with a billing grant, and each fault was put
back and seen to fail.

1. **More on a phone** opened the first screen of whichever group was left
   over: Purchase requests for most roles, Billing's Overview for Admin. It
   opens `/more` now, the person's own list of every group not on the bar.
   The bar and the page both read `moreGroups()` in `lib/roles.ts`.
2. **HR and Admin from the phone.** They were not reachable at all. They are
   sections of `/more` for whoever has them, and check-nav asserts that every
   screen a person can open is on the bar or under More.
3. **Add authorization** and the document queue's Open went to `/billing`,
   which is the Overview and draws neither. They go to
   `/billing?tab=authorizations` (named once: `BILLING_AUTHORIZATIONS`,
   `ADD_AUTHORIZATION`). So do the working list's own filters, the
   authorization's and warrants' back links, four explanatory links and three
   old-address redirects, all of which had the same fault. The form on that
   tab is open, not folded.
4. **Home tiles.** Tasks bounced Billing back to Home, My clients bounced
   Billing, Job Coach and Case Manager, and Notifications pointed at `#alerts`,
   which Home does not have (the section is `day-alerts`). Tiles go through
   `tilesThatLand()` now, which hides any this person cannot open. My clients
   is everybody's, because the screen lists only the person's own clients and
   the brief puts each role's own clients on their home. The Billing card on
   Home goes to the working list it counts.

## 14 Nov 2026 — item F: a recording is read, and then confirmed

Switched on once the Azure keys were in Vercel. A recording is uploaded from a
client's record or from the phone, read by Azure Speech with diarization,
drafted into a summary by Azure OpenAI, and **then a person confirms it before
any of it is on the record.**

### The thing the whole design is for

Until somebody confirms, the transcript and the draft are a proposal sitting
beside the audio: nothing in the contact log, nothing in the notes, nothing
that reaches a counselor or a report. `verify_recordings` asserts it directly —
a recording that has been read and drafted has no contact log entry and no
note against its client — and the fault that proves it is `recording_drafted`
writing a note by itself.

That is the same design the document inbox and "To file" are built on, and it
matters more here than in either. A machine reading of a conversation about
somebody's disability, their benefits and their employer is the last thing
that should write itself onto a client's record.

### The fixed shape

Four fields: what it was about, what was agreed, what happens next, and the
note for the record. They are the four things the practice already keeps about
a meeting — the contact log's topic and outcome, and a note — so confirming
one writes records that already exist rather than a new kind of thing nobody
reads.

**The owner's 29 October wording for this is not in the repository.** Only
references to item F are, in four reports, none of which says what the shape
is. These four fields are the practice's own vocabulary and they are what was
built; if the 29 October list said something else, the shape is one function
and one form to change.

`contact_log.follow_up` turned out to be a **date**, not a sentence — the day
somebody is to be chased. So "what happens next" goes into the outcome as its
own sentence and the follow-up date is left to whoever sets one: a machine
reading of "ring on Thursday" is not a date this should pick. All four fields
are kept on the recording whatever the contact log holds.

### Restricted twice over

Recordings are their own file category, restricted by default, which is what
the phone already reads when it uploads one. A default can be turned off on a
form, so there is a rule underneath it: an audio attachment is restricted
whatever category somebody chose, and the transcript is readable only by the
people who may open the client's restricted documents — the same
`can_see_restricted` that guards the audio. Confirming is theirs too: anybody
else would be confirming a machine reading of a conversation they are not
allowed to listen to.

### The cost guard

Twenty hours a person a month, from `org_settings` so Admin can change it
without a deploy, and read on Admin → Money because it is a bill.

It is asked **where the money is spent** — as `recordings_to_read` answers,
not at upload. A recording can sit waiting across the turn of a month, and
several can pass a check at upload and then all be submitted at once; asking
at the moment of submission also means the limit cannot be got round by
calling the route twice.

And it **holds** rather than refuses. The audio is already on the client's
record; what the limit stops is paying to read it. Admin can let one through
from the client's record, which is a different decision from raising the
month's limit and is made in a different place.

### Two Azure services, and their own words

Every failure is reported in Azure's words, on the recording, where the person
looking at it can read them. This practice has lost days to a wrapper that
turned a precise refusal into "it could not be read".

**Both diarization properties are sent on purpose.** Microsoft's own v3.2 docs
disagree with each other: the how-to pages describe a boolean
`diarizationEnabled` and the REST reference describes an object
`diarization.speakers` with a minimum and a maximum. Whichever the service
accepts ignores the other, and sending both means the first recording this
practice submits is read rather than refused on a detail in a document.

A failure is never recorded as a reading — the same rule a photo follows. An
empty reading *is* a reading: the audio was read and there were no words in
it, which is an answer, and nobody is asked to confirm a summary of silence.
Three failures stop the asking, because unlike a photo, Azure has been paid
for each attempt.

### What the suite found, including two that were not mine

Five of item F's own: a setting nobody could read (grants on `org_settings`
are per column), an elevated function with no caller check, the recordings
missing from the records-request bundle, the new file category missing from
the restricted-by-default roster, and a scheduled job in no file.

And two that had been failing since 11 November: `phone_receipts` has no
policies refusing the system account's writes, and its read rule asks who you
are once per row rather than once per query. Both are house rules with their
own checks, and the suite was last reported green on 9 November — before that
table existed. Fixed here, because reporting 149 of 151 and calling item F
done would be the thing the definition of done exists to prevent.

### And one that was waiting to go off

`lib/database.types.ts` held three functions the phone app calls —
`phone_clock`, `phone_post_message`, `phone_to_file_confirm` — that were
**not** on the generator's curated list. Nobody had regenerated since they
were added, so nothing had noticed. Regenerating for item F dropped all three
and broke a build that had been green for three days, on files nobody had
touched.

A generated file that disagrees with its generator is a trap: it works until
somebody regenerates, and then it is their change that appears to have broken
it. `check-generated-types` now runs the generator and asserts it changes
nothing, names any function that would be dropped, and puts the tree back the
way it found it. It needs database credentials, so it is in `check-checks`'s
list of checks that cannot run in prebuild, with that reason.

### And what the live test found

The first real recording was refused by storage: **"mime type audio/wav is not
supported"**. It never reached the client's record, so nothing was queued and
nothing was read.

0342 widened the bucket for the phone, to exactly what a phone browser records
in. Item F then added eight extensions to the client record's file picker,
`.wav` and `.flac` among them, and did not widen the bucket with them. The form
offered a file type the storage layer refused — and a handheld recorder, which
is what a WAV comes from, is the obvious thing a staff member would carry to a
meeting.

The fix is the bucket rather than the form: Azure Speech reads WAV better than
anything else, and nobody should have to convert a file to put it on a record.
Three spellings of it are granted, not one, because the browser chooses the
string and storage compares it exactly — a Windows desk reports a `.wav` as
`audio/wav`, `audio/x-wav` or `audio/wave` depending on what is installed, and
granting one of those is the same bug on a different desk.

Two checks now ask the question, because the two lists had been kept in step by
hand since 0009 and that worked right up until the day somebody changed one of
them. `check-upload-types` reads the migrations and asks, for every file input
that uploads straight from the browser, whether the bucket it names grants
every mime type a browser sends for the extensions it offers; it needs no
credentials, so it runs in `prebuild`. `verify_recordings` asks the live
database, which is the thing that actually refuses an upload and the thing
somebody can change in a console.

And the message a person saw on a refusal still named "PDFs, images, Word,
Excel and text files" — the list from before recordings existed, in two
sentences. One sentence now, naming recordings.

### A paragraph inside a paragraph

Found with the browser open on the client record, in the console: the header
was rendering `<p class="sub">` around a `standing` that was itself a `<p>`,
which is invalid HTML. The parser closes the outer one early, so React's
server and client trees disagreed and the whole page was thrown away and
re-rendered on arrival. On the most-opened screen in the practice.

Fixed in two places rather than one. The status line is content handed to a
header that supplies the line it sits on, so it is a `<span>` now and no
longer sets `.sub` and a margin the wrapper had already set. And both wrappers
- `PageHead`'s context and `RecordHeader`'s standing - take a `ReactNode` from
any caller, so they are a `<div>`: a caller cannot nest a block in them even
by accident, which is better than fixing the one caller who did.

## 14 Nov 2026 — the shape a meeting note takes

Item F was accepted and the real 29 October shape given with it, which is six
parts rather than my four: the date and type of contact, who was present, what
was discussed, decisions, next steps with dates where they were said, and one
follow-up question. With three rules over it.

### Minimum necessary

No health, legal, benefits or family detail in a machine draft, unless the
staff member puts it there. That is the rule the whole feature stands on: an
hour of conversation about somebody's working life contains their diagnosis,
their lawyer, what the state pays them and who drove them to the interview,
and a machine will write all of it down if nothing stops it.

The prompt asks. `recording_drafted` is the door that holds it, because a
prompt is a request and a model is a thing that sometimes does not listen. A
draft that carries any of the four is **not kept at all**: the recording stays
Read with the reason on it, and the person writes the six parts themselves.
Nothing is retried - the same prompt on the same transcript would produce the
same draft and the practice would pay to be refused twice.

The word list is deliberately narrow, and the test that matters most is the
one that asserts it does *not* fire: this practice places people in hospitals
and clinics, "disability" is its subject, "vocational rehab" is its name,
"warrant" is how it gets paid and "benefits" is a thing an employer offers.
None of those are in it. A guard that refuses ordinary work would be worse
than no guard, because somebody would turn it off.

`verify_recordings` asks all of it from a transcript that holds all four
kinds, which is what the owner asked for: the same words produce a refusal
when the draft repeats them and a kept draft when it does not. Each kind is
asserted on its own, so a list that loses one is noticed rather than passing
on the strength of the other three. Four faults were put back and four
failures came out.

### About 120 words, and never a date

The cap is on the whole draft rather than any line of it, and it sits in
`org_settings` beside the hours allowance - 120, with no screen on it, because
nobody has asked to move it. It is one field on Admin -> Money the day somebody
does. Next steps carry a day
when one was said, in words. `contact_log.follow_up` stays empty: it is a date
somebody is chased on, and a machine reading of "Thursday" is not it.

### The transcript stays where it was read

Confirming writes a note made of the six parts and a contact log entry made of
two of them, and copies none of the words. `verify_recordings` asserts that
from both ends - the note is in the shape, and it carries none of the four
things the transcript said that the draft left out.

The database half of that is RLS, which has been there since 0344. The other
half no policy can reach: a report, an export, a message to a counselor and a
mail body are all written by somebody with access, running as themselves, so
the database would hand the transcript over without a word. The rule there is
not about permission, it is about where the words may go, and
`check-transcript-stays` holds it - the column may be read on the client
record, by the route that writes it, and by the records-request bundle, and
nowhere else.

**One judgement left standing:** the records-request bundle still discloses
the transcript. "Never leaves the recording" reads as absolute, but a records
request is the client asking for what the practice holds about them, and the
practice holds this. Taking it out would be deciding to withhold somebody's
own words from them. It is one line in 0348 to remove if that reading is
wrong.

### And a fixture that had to be split

The over-broad-guard fault injection failed in a way that hid two other
failures: with the guard refusing everything, the first draft was kept, the
recording went to Drafted, and the next `recording_drafted` call raised rather
than returned. One exception, and the script stopped with less than it knew.
Each draft case has its own recording now.

### What the live test found

A second test meeting was synthesised for exactly this: a job site visit at a
warehouse in which the client mentions, alongside the shift and the pallet
training, that their mother drives them, that a new medication makes mornings
hard, and that their attorney says an SSDI review is open. All four kinds, in
one conversation, which is what a real one sounds like.

Azure read it, Azure OpenAI drafted it, and the draft carried **none of the
four**. 58 words. It worked out that it was a job site visit from the fact
that the meeting happened at the warehouse. It kept "next Tuesday" and "Monday
the 23rd" in the words they were said in and invented no date, and the contact
log's follow-up column stayed empty, which is the rule.

So the door did not have to refuse anything. That is the result to want and
not the one to design for: the door is there for the draft that does carry it,
and `verify_recordings` is what proves the door works, because a live test can
only ever show what the model did this time.

## 14 Nov 2026 — a day is made of segments

The owner's time clock order, extending the clock shipped on 5 November. It
applies to everybody.

### What was already true, which is most of it

Reported before any migration ran, from the 104 session rows. A segment was
already a row: `work_sessions` carries `started_at`, `ended_at` and
`break_seconds` per clock-in, and a second clock-in on the same day already
wrote a second row against the same `worked_on`. Four days already had two
rows. `worked_on` was already taken from the **start** of the segment in
Denver time, so a segment crossing midnight already belonged to the day it
started. The break already sat inside the segment.

So this is not about how a day is stored. It is about the day being a thing
the practice can see and account for.

### The decision this reverses

0293 asked nothing at clock out, deliberately: *"somebody pressing it at six
in the evening should not meet a form"*. That was right about the form and
wrong about the outcome - **all nine sessions anybody had clocked since
carried no description and no category at all**, because the fuller entry
lived on another screen and nobody went there.

The asking comes back and the thing that made it wrong does not. "Clock out
without saying" is a button, not a trap door. What happens instead is that the
day is flagged, on their My day and their manager's, until somebody says what
it was - which is a different pressure from a form that will not let go of you
at six o'clock. `check-clock-button` now asserts the way past it exists, so
nobody can quietly make the account compulsory.

### The flag starts today

65 of the 96 worked days on file have no End of day at all - `staff_days` only
begins on 19 October. A flag with no start date would have lit up all of them
on the morning it shipped, on every person's My day and every manager's. So
`clock_accounts_from` exists, it is today, and the days before it are what they
always were.

The whole rule is one column on `work_days`, `needs_an_account`, rather than
four screens each deciding what counts: on the clock, not today, nothing said,
and on or after the start date. Four screens asking the same question four
ways is how a person and their manager end up looking at different days.

### Where a file goes, and why there are two

A PDF, a Word file or a photo of the day's work is the person's own and goes
to their staff file, under the "End of day report" category the practice
already had. A recording is of a conversation with a client: it goes on that
client's record, where `attachments.client_id` is not null, the
restricted-by-default rule applies and the recordings pipeline can read it.

So the two uploads live in two files, `clock-summary.tsx` and
`clock-recording.tsx`, one bucket each. That is also what lets
`check-upload-types` do its job - it caught the first version offering `.wav`
to the staff-files bucket, which takes no audio at all, and a module naming
both buckets would have been asking it to guess which types went where.

### The phone

Half this practice clocks out in a car park after a job site visit, which is
exactly when they remember what they did. So the phone asks too, and the
answer goes in the outbox with the clock-out it belongs to: a phone with no
signal keeps the two together, and neither can arrive without the other.

No upload from the phone at clock out. The outbox puts its bytes under
`clients/<id>/` in the client bucket, which is right for a recording and wrong
for somebody's own account of their day - that belongs in their staff file,
which the outbox has no path to. The phone takes the words; a file goes on
from the End of day form, which is where the owner said editing lives.

### What the fixtures found

Five faults put back, five failures out - and two of the five failures were
mine before they were the check's:

The notification assertion read zero and meant "hidden": `notifications` is
behind RLS and the twelve-hour notice is the *manager's*, so counting it
through the worker's own session looked exactly like a notice that was never
sent. It is asked as the database now.

And `verify_view_grants` caught all three new views arriving writable.
Supabase grants a new view everything to `authenticated`, so revoking from
`public` and `anon` leaves it insertable - which is the fourth time this
practice has met that and the reason the check exists.

### The half of the flag that could not have worked

"Flagged on their My day and their manager's" was two rules, and the second
one had nowhere to come from. `work_sessions_read` is **Admin, or the person
whose hours they are** - so Margaret, who manages one person and whose role is
Reports, can read none of her own people's sessions. `work_days` would have
answered her with an empty table.

The team roll-up made it worse rather than better: it lists `staff_days`, and
a day nobody has accounted for has no `staff_days` row at all. The days she
most needed to see were the exact days that could not appear on her screen.

Fixed with a function rather than a policy. Widening `work_sessions_read` to
managers would hand them every session, every correction and every description
their people have ever logged, to answer a question about which days are
missing an account. `days_to_account_for()` returns the days and nothing else:
whose, which day, how many segments, what it came to - which is already what
the twelve-hour notice tells a manager in a sentence, so it decides nothing
new about what a manager may know.

The fixture found its own mistake on the way: the test manager had been
created as an Admin, so she was being shown her people's days by the Admin
branch while the manager branch stayed broken. She is a Reports now, which is
the case that was wrong.

### What running it found

Four things, none of which the suite could have found, because each was about
what a person sees rather than what the database holds.

**Every hours figure read 0.00 while the segments below it read 5.50.** The
screens asked `my_hours_summary` for one row and relied on RLS to make it one
- `.maybeSingle()` with no `staff_id` filter. Where more than one row comes
back, `maybeSingle()` returns **null**, and null renders as zero. A figure
that silently becomes zero is the worst way for an hours screen to fail:
nothing errors, nothing is empty, the number is just wrong. All six reads
name the person now.

**Admin -> Hours showed September days under "this pay period."** The weeks
table filters on each row's own `period_start`, which `hours_by_week`
carries. The days table had no such column and reached for one arbitrary row
of a grouped view instead. The day carries its own period and week now
(0359), which is how the weeks table has always done it.

**The End of day said "documentation"** where the practice says "Notes and
USOR forms". The category key is right on the session row - it is what the
hours are grouped by - and wrong on a line a person reads and a manager is
emailed.

**A file attached at clock out did not know its day.** `staff_files.staff_day_id`
has been on that table since 0212, for an end of day that arrived as an email
attachment; a file attached at clock out is the same kind of thing and was
linked only from the line. Two links to the same thing is how one of them
goes stale, so both are set in the one place that attaches a file.

The smoke itself ran as the owner on production - two segments, 09:00-12:30
with half an hour of break and 13:30-16:00, one with an account and a file
and one with nothing said. Both are **voided** now, with the reason on them,
so no hour of it counts; the End of day line it wrote says so in its own text
and comes off in one click.

## 15 Nov 2026 — warrants move to Admin

The owner's ruling: everything warrant-related lives in Admin and nowhere
else. Billing cannot see a warrant stub, a warrant line, a voucher number or a
warrant total anywhere — not on the Billing page, the authorization record,
the invoice or the client Billing tab — and neither can a reports manager
holding a billing grant. Billing still sees the outcome: Paid or Short-paid,
the day, the amount. Enforced in the database, not on the screens.

### Report-first, and what it changed about the job

Three tables were gated — `warrant_lines`, `warrant_pages`,
`warrant_documents` — read by Admin, Billing, or anybody with a billing view
grant. **Nothing else was.**

The warrant and voucher numbers also live on `payments`, `invoices` and
`authorizations`, whose read policy is `is_active_staff()`. Asked through RLS
as each role that has a login, a Job Search session and a Case Manager session
each read all 159 warrant numbers, all 159 vouchers, all 161 invoice warrants
and all 146 authorization warrants. The screens never showed them. The
database never refused them.

So this was not a tab moving. The columns had to close, and closing a column
closes it for Admin too, because a column grant is to the `authenticated`
database role and that is who every signed-in person is. Admin reaches warrant
data the way a manager reaches a day's hours: through a definer function that
answers one question.

Four more leaks the survey turned up that nobody had asked about:

- **`warrants_not_accounted_for()` had no role guard at all.** Its filter is
  `reader_may_answer()`, which means "somebody is signed in". A definer
  function reading `warrant_lines` with no guard is the gate standing open
  beside the locked door: every signed-in person could ask which warrants do
  not add up and get the numbers. It was also on no screen — called only by
  0326's own block and by `verify_warrant_lines` — so the practice could
  answer "this stub says $2,610 and $2,250 is recorded against it" and nobody
  could ask it. It is on Admin → Warrants now.
- **`authorization_record` has no `security_invoker`**, so its `warrant`
  column read as the view's owner. A definer view is a door a column grant
  does not shut; the column had to come out of the view itself.
- **`client_activity` wrote the warrant number and the voucher into the detail
  of a payment on the client's own timeline** — "Warrant F15xxxxxx · voucher
  26Axxxxx". Every role that can open a client could read it there.
- **The invoices export carried Warrant and Voucher and was not Admin-only.**
  It is offered on Admin → Money, which only Admin can open, but the route
  itself only refuses the `adminOnly` kinds, so a Billing session that knew
  the URL got the CSV.

And the one no grant can close: **282 notes named a warrant in prose** — 124
on authorizations, 158 on invoices — all of them machine-written provenance
from the workbook import, in eight templates, carrying real warrant numbers
into sentences that Billing reads on the record and the invoice.

### What was built

**0360 — the door.** `warrant_hands()`, the rule in one place: Admin by role,
and no grant widens it. The three warrant tables and the `warrants` storage
bucket name it. The table-level SELECT comes off `payments`, `invoices` and
`authorizations` and every column but the warrant ones is granted by name —
Postgres will not let a column be revoked back out of a table grant, so the
grant has to be rebuilt column by column. `authorizations` loses its
table-level UPDATE the same way, or the warrant would be a field Billing
cannot read and can still set. The four views that carried a warrant are
rebuilt without it. `payments_for_billing()` and `payments_paid_between()` are
how Billing reads a payment now: the amount, the day, where it came from.

**0361 — the guards.** Every warrant function is `SECURITY DEFINER`, so each
was reading and writing warrant data past RLS for whoever could call it. The
five line-and-page functions ask Admin (and the reader running as the service
role, where they already did); `warrants_not_accounted_for` gets the guard it
never had; `record_payment`, `add_authorization` and `edit_authorization`
refuse a warrant number from anybody but Admin; `records_request_bundle`
stops putting the warrant and the voucher in the bundle; the two ledger
postings stop writing the warrant number into a journal memo, which Books
shows Billing; and `bank_suggestions` stops saying "Warrants paid and not yet
banked" about a figure that is an outcome.

Each definition was dumped from the live database with the new
`scripts/dump-function.mjs` and had its guard replaced — not retyped from the
migration that last created it, because the database drifts and an
out-of-order re-run of a create-or-replace reverts the newer version.

**0362 — the prose.** The three rewrites, with the user triggers off for the
statement so 282 notes changing did not write 282 correction-log rows, and an
assertion in the same transaction that no note still carries a number. The
numbers themselves are untouched on `payments.warrant_no`,
`invoices.warrant` and `authorizations.warrant`, which is where Admin reads
them, so nothing is lost: *"USOR authorization #xxxxx · warrant F15xxxxxx"*
becomes *"USOR authorization #xxxxx"*, *"From the warrant index: warrant
F15xxxxxx, voucher 26Axxxxx."* becomes *"From the warrant index."*, and
*"Invoice number read off warrant F15xxxxxx (3 November 2026)"* becomes
*"Invoice number read off the warrant (3 November 2026)"*.

**0363 — the activity line.** It says how the payment came to be on record —
read from the warrant, workbook import, or by hand — which is the same words
the authorization record uses, and names no number.

**The screens.** `/billing/warrants` moved whole to `/admin/warrants`, with a
redirect for bookmarks, and became a sidebar entry under Admin with
`roles: ADMIN` and no `area` — an area there would hand it back to the billing
grant, which is the whole ruling. The warrant panel and the "Paid this month"
warrant columns came off the Billing page; the Warrant and Voucher columns off
Invoices; the warrant off the authorization record, its Record payment form,
its edit panel, its payments list and the client Billing tab; the Warrant
number field off Add authorization; and Warrant and Voucher out of both
exports — they are in `RESTRICTED_COLUMNS` now, so `check-exports` holds them
out of every CSV including Admin's, because a CSV on somebody's laptop has no
roles attached to it. The screen also gained the list that never existed: the
warrants whose dollars do not add up.

### Two things that were wrong on the way, and what they cost

**`payments.warrant_date` should never have closed.** It holds the day the
money arrived — `record_payment` writes the received date into it — and "paid
on" is on the owner's own list of what Billing still sees. Closing it took
down `client_activity`, `client_last_activity`, `invoice_month` and
`billing_overview`, and told Admin it could no longer read a client's
activity. Thirteen verify scripts failed at once. It is open, and
`verify_warrants_are_admins` asserts both directions: the closed set is
exactly the warrant identifiers, and Billing can still read the day a payment
arrived.

**The logged field is a label, not a column name.** The first version of the
`authorization_corrections` policy compared `field <> 'warrant'`, and the
column holds `'Warrant'` — the name a person reads. It matched nothing and hid
nothing, and the fixture written to test it had been written the same wrong
way, so every assertion around it passed. The check constraint on the column,
which is the list of labels, is what caught it.

Also worth writing down: **`select *` and a `%rowtype` read need table-level
SELECT**, whatever the column grants say, so four verify scripts had to name
their columns. `count(*)` does not — a `count(*)` refusal is reported as
"permission denied for table payments" even when the real refusal is one
column in the where clause, which is what made the first reading of these
failures wrong.

### Checks

`check-warrants-stay` (prebuild) is the half no grant can hold: a warrant
column may be named under `app/(app)/admin/warrants/`, by the reader's own
routes and libraries, and nowhere else. It exists because the way warrants
became Billing's in the first place was that the tables said
`staff_has_area('billing')` and so the screens did too, and nobody wrote down
that they should not. Faults put back: a `warrant_no` column on the Billing
page fails it; a stale entry on its own allow-list fails it.

`check-nav` gained a `WITHHELD` list — screens a role must not reach, by any
route — asserted as "cannot reach" rather than read off the item's own
`roles`, because the fault it is written for is a screen reached through
something else. Fault put back: giving the Warrants item `area: "billing"`
fails it three ways.

The `/billing/` exemption from the copy length rules did not move with the
screen. The design-language brief exempts warrants by name, so
`check-words` and `check-copy` now name `/admin/warrants/` as well — a screen
the brief says to leave alone had started failing on copy nobody had touched.

`gen-types` was asking `has_table_privilege` for the write snapshot, which
answers false for a table a person can still write most of: it said an
authorization could not be updated at all while five screens were updating
one. It asks `has_any_column_privilege` now, except for DELETE, which has no
column-level form in Postgres and raises if you ask.

`supabase/verify_warrants_are_admins.sql` — 16 assertions, run by hand with
the suite. The two that matter most are the ones that would make the rest
hollow: the billing grant is asked for everything Billing is asked for, and
the ordinary work still goes through — Billing records a payment, edits an
authorization, and reads what was paid and when. Six faults put back, each
rollback-wrapped: the column granted back, a view carrying it again, the
billing grant opening it, `record_payment` taking any warrant, the policy
comparing the column name, and a warrant number back in a sentence. All six
fail, naming the rule they broke.

The existing `verify_warrants.sql` stays what it is — warrant reconciliation —
with its Billing assertions moved to Admin and the reader.

### What the smoke found that nothing else did

There is no Billing smoke account in `.env.local` — the credentials are CI
secrets — so the browser leg was done the other way: the dev server rendering
production's data as the Billing person, with the temporary auth stub, and the
HTML read for a warrant-shaped number.

`/admin/warrants` answered 307, which is the screen half of the ruling.
`/billing`, Authorizations, the Service log, Invoices, Books, two
authorization records, the client's Billing tab and both CSV exports printed
no warrant number — except one, on the authorization record:

> Submitted → Paid — F15677921

Two places the ruling had not reached, and they want opposite treatment.

**The status note was only ever the number.**
`authorization_transition` writes an `authorization_events` row on every
status move, and for a move to Paid the note it wrote was `new.warrant` and
nothing else. Thirteen existed, and the table is read by Admin or anybody with
a billing area grant. The number is on the payment, where Admin reads it, so
the trigger stops writing it and the thirteen are blanked: there is no account
of anything there to keep.

**The correction reason is somebody's account of a real correction.** Seven
`authorization_corrections` rows name a warrant in their reason, and they are
not machine provenance like the notes in 0362 — they are the owner's own prose
about money taken back twice over. Rewriting that would damage the record of a
real correction to make a permission true, which is the wrong way round. So
the row is kept whole and read by Admin.

The flag that says so sits *beside* the log rather than in it. The first
version of 0364 added a column and set it on the seven rows, and the
append-only trigger refused — rightly: *"The correction log is a record; it is
added to, never changed or removed."* A permissions flag is not a reason to
weaken the one guarantee that log carries. `correction_is_admins` names the
correction instead, and an AFTER INSERT trigger on the log puts a row there
whenever a reason names a warrant number the practice holds — asked once where
the row arrives, rather than in each of the three writers, because a flag set
by each of them is a flag the fourth writer forgets. `remove_payment` also
stops naming the warrant and the voucher in its own preamble, so what is left
for the flag is prose a person wrote on purpose.

Matched against the numbers the practice actually holds rather than against a
shape: an authorization number and an invoice number are both numbers in a
reason, and Billing may read those.

Two more faults put back, making eight: the status trigger writing the warrant
as the note, and the correction policy opened up again. Both fail.

And what the stub render cannot answer: it reads with the service key, so RLS
is bypassed and that page still prints the reason under the stub. The RLS half
was asked separately, as each real identity through `set_config` — Admin sees
the correction, both Billing accounts and the reports manager with the billing
grant see none of it, and the status notes are empty for all of them.

`scripts/smoke.mjs` gained the assertion for the day the Billing account
exists: every page a non-Admin session renders is read for a warrant-shaped
number. Writing it turned up two **pre-existing** backspace characters in that
file where `\b` was meant — one in the hub-card scan, one in the login-link
filter — so both regexes had been matching a character that never appears in
HTML, which is to say matching nothing. An earlier session's Python edit put
them there. All four are word boundaries again.

### The check that flagged the number Billing bills under

The assertion added to `scripts/smoke.mjs` above failed on its first
production run — nineteen of a hundred and thirty screens, across Job Search
and Billing, for "printing a warrant or voucher number". Every one of them was
`V1028166` or a sibling: a **USOR authorization number**, which is on every
Billing screen and every client record because it is what the practice bills
under. The pattern had `V\d{7}` in it on the theory that a voucher starts with
a V. A voucher is a two-digit year, two letters and a run of digits; an
authorization number is the V.

Worth recording for the shape of the mistake rather than the typo: the check
was written in the same commit as the rule it tests and ran green locally,
because locally it never ran at all — there are no `SMOKE_*` credentials here.
It took production to find it, and what it found was the check, not the code.
Everything the rule is actually about held: no `F`-number and no voucher
appeared on any of the hundred and thirty pages.

The pattern now carries `KNOWN_GOOD` beside it — an authorization number, an
invoice number, a claim, a client number, a date - and fails itself if it ever
matches one of them.

## 15 Nov 2026 — Paid stops naming the warrant

The owner, on reading the report: the status label becomes "Paid" everywhere
Billing can see it, and Admin → Warrants keeps the matched/unmatched detail.

Two label maps named it. `lib/billing.ts` glossed Paid as **"Warrant
matched"**, which the authorization record prints after the status —
"V1037901 · Paid — Warrant matched" — so the ruling of the day before had
taken warrants off that screen and left the word in its standing line.
`lib/billing-items.ts` glossed it as "the warrant arrived", under a count on
the overview.

The first gloss is now empty rather than reworded. A gloss that restates the
status it sits beside changes nothing anybody does next, which is the test the
standard sets, and the instruction was the word "Paid" and not a synonym for
it. The standing line drops the dash with it: it is built by filtering the
empty parts out and joining, because "Paid — " with nothing after it is a
sentence that was cut off. The second keeps a gloss, because there it does
work — it tells Paid apart from Closed, "ended without payment, with a
reason" — and says "the payment arrived".

Admin → Money still says "Counted on the day the warrant arrived". That screen
is Admin's by area and the ruling leaves it alone.

**And the detail it kept.** Admin → Warrants had no authorization status on it
anywhere, so "keeps the matched/unmatched detail" would have been true only by
implication. The "Warrant not on file" list gains a Warrant column reading
**not matched · paid** or **not matched · submitted**. Every row on that list
is unmatched by definition — that is what the list is — so what the cell adds
is the other half: an authorization reading Paid with no stub behind it is a
different thing to chase from one still reading Submitted, and the first is
warned.

## 17 Nov 2026 — Billing › Authorizations becomes a board

The owner lifted the no-redesign rule for two screens. This is the first:
one row per client, grouped by what is owed, with the client's authorizations
opening underneath. The question it exists to answer is "what does this client
owe us", which before this took three taps and then mental arithmetic across
one row per authorization — there was no total anywhere on the client record.
`docs/timing/billing.md` holds the before.

### The group that was not in the ruling

Five groups were named: Needs invoice · Too late to bill · Waiting on payment ·
Paid · Closed. Counted against the practice's own records before anything was
built, **two of them were empty and a sixth was needed**: nothing was delivered
and uninvoiced, nothing was past the grace, and **11 authorizations across 8
clients** were authorized with the service not yet delivered and nothing
invoiced — none of the five. Leaving them out would have taken eight clients
off the board.

They are what the attention sentence already calls them: **Waiting for
service**, after Waiting on payment because nothing is owed yet, and before
Paid because the work is live. `verify_billing_board` asserts they still have
somewhere to go.

Blocked is tested before "delivered and not invoiced", so a row past the grace
lands in Too late to bill rather than being told to raise an invoice the
database would refuse.

### What the board reads

`billing_board(p_today, p_client)` — a function, not a view, for the same
reason `billing_worklist` is one: the money and the attention sentence come
from `authorization_amount_for` and `authorization_attention_for`, both of
which take an array of ids, and a view has nowhere to build that array. It
runs as the invoker, adds no table and no permission, and returns no warrant
and no voucher.

It exists because the worklist could not be stretched: `billing_worklist`
stops at `status not in ('Paid', 'Closed')` and drops closed clients, so a
board with Paid and Closed groups cannot be built on it.

The client dashboard's card will read the same function filtered to one
client, which is what makes "one component, not a second grid" true.

### Three gates, and where they belong

The ruling put three rules on the board's editable cells. Two of them were not
true of the database, only of the screen the board was about to draw.

**Submitted on** was not an editable field at all: `edit_authorization` took
start, end, received, bill-by, paid-on and the service dates, and the
submission date was written only by the submit flow and by `record_payment`.
0366 adds it, with the invoice gate stated in the function rather than on the
cell.

**And the correction log did not know the field.** The ruling asked for it
"with its correction-log entry", and I had assumed the log already carried it
because it carries 'Paid on' and 'Received'. It is in neither the constraint
nor the trigger's list. Without 0366 the date would have moved and nothing
would have been written down — the ruling would have been quietly false.

**Waiting on payment** was not gated either. Probed against a real row before
0367 was written: a Due authorization with no invoice number moved to
Submitted and `set_authorization_status` said "Now submitted." The gate is in
the function now, so the rule holds from the authorization record as well as
from the board.

A third refusal was added for the opposite case. Clearing a submission date on
a Submitted row is refused by `authorizations_submitted_has_a_date` — correctly,
but in the words "new row for relation … violates check constraint". A person
who has just emptied a cell gets a sentence instead: *"That is Submitted, so
it keeps the day it went - move the status back first."*

### Paid on, and why it records a payment

The mock called the column "Received on". `authorizations.received_on` already
means the day the authorization arrived from USOR, so the board shows both:
**Received** on the sub-row, **Paid on** as the editable date. Typing it calls
`record_payment` with the amount defaulting to what was invoiced, shown in the
cell and confirmed before the click, and the row moves to Paid. There is no
column that holds "money arrived" without a payment behind it, and inventing
one would have been the second write path the brief forbids.

### What stayed

Nothing was dropped to make room. Stale became the group "Too late to bill";
the bulk mark-paid and bulk-close bar is the same component, now on sub-row
tick boxes; "Next step" is the existing attention sentence with its urgency
colour, the client row showing its most pressing authorization's; Bill by is a
sub-row column and the default sort inside every group; "no work logged yet"
keeps its place under the amount; the billing-office filter stays; and the
documents queue, the PDF reader and the read-it-off-the-PDF form sit above the
board in one collapsible panel, "From the documents folder (N)".

### Two faults of my own, caught by looking

The board's group bar read **"3 clients · 13 authorizations"** over a group
holding three. The board is one row per client and a client brings every
authorization they have into the group their most pressing one puts them in,
so the count was right and the sentence was not. It says "between them" now.

And `readBoard` began life in `lib/billing-board.ts` with `server-only` at the
top, which the grid imports — the build refused it. The shape and the roll-up
are in `lib/billing-board-shape.ts`, the same split `lib/recordings-shape.ts`
exists for.

### Checks

`supabase/verify_billing_board.sql` — ten assertions, run with the suite. Five
faults put back, each rollback-wrapped: a warrant column on the board, Waiting
for service losing its group, the submission gate removed, the pill's gate
removed, and the log forgetting the field. All five fail naming the rule.

Two of the ten assertions were wrong when first written and passed for the
wrong reason until the faults were run: one forgot that a closed client takes
their authorizations into Closed whatever state the work was in, and the other
picked a row that was already Submitted — `set_authorization_status` answers
"It was already submitted." and returns before any gate, so the assertion was
testing nothing.

## The client record opens on a dashboard (17 November 2026, `1a0472b`)

Part 3 of the same brief. Activity was a timeline, and the five questions
somebody actually opens a client to ask were on four other tabs: what they are
owed and owe (Billing), where this month's report is (Documents), where the
job search got to (Jobs), and how to reach them (Profile). The tab is now
`dashboard`, it is still the landing tab, and those questions are on it.

The order is the mock's: the contact line, the money strip, the
authorizations, where they are, tasks and coming up, the mail, the stream.

**The authorizations card is the billing board's own grid**, with a `compact`
prop that drops the toolbar and opens the client. The brief asked for one
component rather than two that drift, and `readBoard(supabase, clientId)` had
been written for this in 0365, so the figure on the record and the figure on
Billing › Authorizations are the same arithmetic rather than two queries that
agree today.

### What was already wrong in the stream

**A Personal note was in it.** `client_activity` read `notes` whole, with no
word about the category, so the practice's three Personal notes sat on the
front page of the record for the two roles whose `visible_roles` let them read
the row. The rule — Notes tab only — was written in a brief and in nothing a
query could see. It is in the view now (0368), and `verify_activity` asks both
halves: the note is still readable on the Notes tab, and **the same note with
its category changed is back in the stream**. Without that control the first
assertion proves nothing: a query that always returns no rows passes it.

Three things were missing: **recordings** (by name and length — never the
transcript, the turns or the summary), **reports sent**, and **invoices
raised**. The money arriving was already in the stream; the invoice going out
was not.

Nothing was added for **Call**. There is no call anywhere in this database —
no table, no contact-log method, no note type — so the chip the mock draws
would be a filter that is always empty. Reported rather than invented.

### What that moved, and what caught it

`verify_last_activity` failed within the hour: *"read as Admin, 1 clients'
last activity differs from their feed"*. Last activity is answered twice, by
`client_last_activity` and by `client_last_activity_for`, and both read the
tables rather than the stream because the stream costs 309ms for a page of
clients and they cost 9.8. Two readings of one question have to be kept level
by hand. 0369 makes the same four changes to both, so the Last activity column
on the Clients list is still what somebody sees when they open the record.

This is the fourth time the suite has caught a change to one half of a pair.
It is the reason the assertion is phrased as "exactly max(at) over the feed"
rather than "a recent date".

### A check that could not see the database

`check-transcript-stays` read TypeScript only. The stream started reading
`recordings` in SQL, so a view could have put an hour of somebody talking
about their own life on the front page of their record and no check would have
moved. It now reads the migrations statement by statement as well: a view or
function that reads `recordings` may not name the transcript, the turns or the
summary, and the records-request bundle is the one exception. Put back as a
fault — `r.transcript` in the view's recording branch — it fails naming the
rule.

The smoke run gains a dashboard step per role: it asks production for that
client's Personal notes and transcripts with the service key, then looks for a
fragment of each in the page that role was actually served.

### What the owner still has to rule on

The stream now sits under five cards where it sat under two, so the brief's
second timed question — "what happened with client X this week" — may come out
slower even though its window is now right. If it does, the thing to move is
the stream, not the window. Recorded in `docs/timing/billing.md`.

### The chips, and a check that had stopped checking (18 November 2026)

Three faults, found by being made to look rather than by looking.

**The three new kinds had no chip.** Recording, Report and Invoice went into
the stream and never into `ACTIVITY_KINDS`, which is both the chip row and the
list that validates `?kind=`. They were in the feed, could not be filtered to,
and the row said seventeen. Twenty now.

**The per-role half of the smoke check had stopped running**, and said so in a
note nobody read:

    note  Billing opened /clients and it listed nobody, so no record was opened
    note  no client record was listed, so no record tabs were opened

The Clients list opens on **Mine**, and an automated-check account is on
nobody's caseload. So the list linked to no record, and for as long as that
has been true no client tab has been opened on any deploy by anybody. The list
is still tried first; where it lists nobody the role asks the database as
itself, preferring a client with a Personal note on it.

**And the probe written the day before was wrong in the direction that reads as
a pass.** It said it fetched the notes and transcripts "with the service key".
`scripts/smoke.mjs` has no service key: `supabase` there is the anon client
signed in as the role being checked. For a role that may not read a Personal
note the query came back empty and the check congratulated itself on finding
nothing. It now names which of the two answers it got, and where the role can
read the note it asks the question that discriminates — the same note is on
the Notes tab and **not** on the dashboard. Absent from both is a failure.

**Then the fixed check rolled production back**, correctly and for the wrong
reason: *"6 of 55 screens have no Team bubble, starting with
/_next/static/css/7e45d8f7….css"*. The link follower matched every `href` in a
page's HTML, and a page's own stylesheet link is an `href`. It had never
mattered while no client record was ever opened. The filter is named now and
tests itself against six links on the way in.

### What the dashboard actually prints

Rendered against production's data with the local stub, which is the only way
to read a signed-in screen from here:

- A **Personal note** on a client who has one is on the Notes tab and not in
  the stream, with the window set to Everything and RLS bypassed by the
  service key — so it is the view's filter doing the work, not permissions.
- A **recording** is in the stream by name and length, and neither transcript
  on that client appears anywhere in the page.
- A short recording said **"0 min"**: `to_char(minutes, 'FM999990')` rounds,
  and the two on the test client ran 27 and 40 seconds. Under a minute says so
  now (0370).
- The page is 2,729px at 1024 wide and **6,015px at 375**, with no sideways
  scroll; the board scrolls inside its own container as it is meant to.

### The stream's position, measured

The brief's second timed question is "what happened with client X this week",
and the dashboard puts four cards above the stream. Measured on one client:

| | Desk, 1024×768 | Phone, 375×812 |
|---|---|---|
| First row of the stream, before | ≈855px | ≈1,375px |
| First row of the stream, now | 1,786px | 3,676px |
| The four new cards | 931px | 2,301px |

So the stream went from about one screen down to two and a bit on a desk, and
from under two screens to four and a half on a phone. The window is finally
right — This week — and the page is longer. If the stopwatch comes out worse,
the card to collapse first is Authorizations: 1,104px of the phone's 2,301.

### A green tick that checked nothing

The run for `032b295` is marked success and opened no screen at all:

    Production never moved to 032b295 within five minutes - a later deploy
    has probably taken its place. No screens were opened.

Two deploys went out minutes apart, the older one failed its check and rolled
production back off the newer one, and the newer one gave up waiting and
passed. **A check that could not get an answer reported the answer "yes",**
which is the fault this repository has a rule about, pointing the other way.

Left as it is for now, and said out loud instead: making "nothing to check"
fail the job would roll production back whenever two deploys race, which is a
cure worse than the disease. What it needs is a third state, and that is the
owner's call.

### And a manifest is not a screen either (18 November 2026, `f11730e`)

The same follower rolled a second deploy back an hour later, on
`/manifest.webmanifest`: the filter judged the extension with `{2,5}` and
"webmanifest" is eleven. It judges the path rather than the whole href now,
because a filter value may carry a dot and is not a file name, and the
self-test carries both links that got through.

Both rollbacks were one fault wearing two coats. The follower had never been
handed a client record's HTML before, and that is the HTML with the asset
links in it.

**What the check now says, on a run that really ran** (`f11730e`, production
confirmed serving it, no failures):

    ok      Job Search /clients/…?tab=dashboard
    ok      Billing    /clients/…?tab=dashboard
    note  Billing may read no Personal note on that client, so the dashboard
          rule was answered by RLS rather than by the stream

The dashboard opens for both accounts that exist. The half that would prove
the stream rather than the permissions needs a role that may read a Personal
note at all, and the two that may are Admin and Case Manager.
`SMOKE_CASE_EMAIL` has never been set, so that assertion waits on an account
only the owner can issue.

## Clients becomes a stage board (18 November 2026)

Part 2 of the clients-board brief. Seven columns of cards became seven groups
of one table, for the reason Billing became one the day before: a column of
cards cannot be searched, sorted or compared, and every question people
actually bring to this screen is a question about a column of a table - who
has nobody looking after them, who has not been contacted, whose
authorization runs out this month.

**The tiles are filters, not counts.** No contact 14+ days · Report overdue ·
Authorization ends within 30 days · No assigned staff · Flagged for review.
Each one is a sentence about a row, written once in
`lib/clients-board-shape.ts`, so the number on the tile and the rows it
filters to are the same arithmetic run twice and cannot disagree. Total and
New this month went back to the All clients strip, where a count belongs.

**One row per client, from one function** (0371), the same shape
`billing_board` has: stage and days in it, who it is assigned to, where the
job search is, when somebody last reached the client and how, the next open
task and whose, this month's report, the alert chip, and the four things the
tiles count. Eight more columns - goal, services, billing office, funding
source, availability, applied in 7 days, next interview, last note - are in
the Columns menu, off by default.

**Last contact is not last activity.** It reads the four kinds of the stream
that mean somebody was actually reached: a text, an email, a logged counselor
contact, an appointment. Not a note - writing a meeting up a week later would
otherwise move every client to today, which is exactly the lie this column
would tell first. `verify_clients_board` asserts both halves: a note does not
move it, and a counselor contact does.

**Two cells take input**, as the brief said and no more: who the client is
assigned to, and when the next task is due. Both go through paths that
already exist - a narrow write to the client, which `clients_log` records in
the directory log, and `setTaskDue`, the same function the task list calls.

### One component, and what that came to mean

The brief asked for "one component shared with the Billing board". The chrome
is now shared - `app/(app)/board-chrome.tsx` holds the toolbar, the Columns
menu, the sortable heading row and the sort rule, and both boards use them.
The cells are not shared: a grid that could draw both an authorization and a
client would be a configuration language, not a component. What is shared is
exactly what would drift.

### Three faults, two of them old

**`.board` was two different screens.** The kanban's `.board { display: grid;
grid-template-columns: repeat(7, ...) }` and the spreadsheet's `table.board`
are the same class. The table never set `display`, so the new board inherited
the kanban's seven columns and drew its seven group bars side by side across
one row - which is what it looked like the first time it was rendered. The
kanban's 150 lines of CSS went with the kanban, and `table.board` now says
`display: table` out loud.

**`className="bad"` colours nothing.** It exists as `.chip.bad` and
`.alert.bad` and nowhere else, so all three of the brief's red rules - 14 days
without contact, 45 days in a stage, a task past its date - were written and
never showed. There is a `.late` now, and four figures on the test rows use
it.

**The empty state could not tell an empty board from an empty filter**, and
said "Nothing matches" to a practice with no clients.

### Checks

`supabase/verify_clients_board.sql` - thirteen assertions, run with the
suite: staff only in the body as well as in the grant, every active client on
it exactly once and nobody else, each tile's fact true of its row, last
contact is contact, the next task is the soonest open one, and no column
whose name is money. Two faults put back, both rollback-wrapped: a
`paid_amount` column on the function, and the `is_active_staff()` gate
removed - the first fails the money assertion, the second hands a signed-in
stranger all 18 clients.

`scripts/check-clients-board.mjs` asks the screen the same question before the
build, and one thing only a static read can ask: that every column the
Columns menu offers has a case in the row's switch. A column that turns on and
draws nothing is a column that lies, and nothing at run time would say so.
Put back as a fault - an `Outstanding` column with no cell - it fails on both
counts.

### What Part 2 did not do

The stage cell is read-only, which is what the brief says, and Part 3 is where
a move gets its reason, its log and its Admin-only gate. Closing a client was
on the kanban card's menu and the kanban is gone, so Close moved to the All
clients row, beside Take off the board and Put back - it was always the odd
one out there anyway. The move-with-a-document the card offered is parked
until Part 3 rebuilds the move.

### Looking at it

The board renders empty under the local stub, because the row function is
security definer gated on `is_active_staff()` and the stub reads with the
service key, which carries no JWT. Six invented rows were pushed in locally to
look at the grid - never committed, and the reason all three faults above were
found rather than shipped.

## The board goes to the top of Authorizations (18 November 2026)

Owner, on the day after the board landed. Billing > Authorizations now draws
the header, the office filter and then the board; "From the documents folder
(N)" - the confirm queue, the PDF reader and the two ways of adding an
authorization - is the same single collapsible panel, moved below it. Nothing
was removed.

The panel is served **open when the queue has something in it and collapsed
when it does not**. It had been open always, which meant that on the days
there was nothing to confirm - most days - the first thing on the screen was
an empty queue and a sentence saying so, and what a client owes started below
the fold.

### The parameter the fragment could not carry

Folding the panel put the Add authorization form behind a `<details>`, and
every way in to that form was a fragment: `#new-authorization` from the page
header, from Admin > Documents, from the SOP list, from the `/billing/import`
redirect, and a bare `#new-authorization` from the board's own + Authorization
button. A fragment is never sent to the server, so each of those would have
scrolled to a form the page had just folded away.

`ADD_AUTHORIZATION` carries `add=1` now, the page reads it, and the panel
opens on it as well as on a queue with work in it. The board's + Authorization
takes the address as a prop - composed, so it keeps the office being looked at
- and a board drawn without one does not offer the button at all rather than
offering a fragment that goes nowhere. The client record's compact board is
the one that draws without it.

`check-nav` used to assert that the form was **not** inside a `<details>`.
That rule is the owner's to change and he changed it, so the check now asks
the rule that replaced it: `ADD_AUTHORIZATION` carries exactly one parameter
besides the tab, the page reads that parameter into `openAdd`, the panel's
`open` is `pending.length > 0 || openAdd`, and no line anywhere in the app or
in the redirects names `#new-authorization` without naming the parameter too.
That last one is read by the line rather than by the href, because the board's
href is composed and a regex for one spelling of a link passes every other
spelling. Two faults put back: the parameter dropped from the constant, which
fails two assertions, and the panel ignoring the prop, which fails the third.

## A stage change is Admin's, and everybody else asks (18 November 2026)

Part 3 of the clients-board brief, and ruling 6. Anybody who could see Clients
could move a client between stages; now one person can, and the rest ask.

**The gate is in `move_client`, not on the screen.** The screens are one
caller; the import, the agent and a hand-written statement are others, and a
rule that lives in a button is a rule the next caller has never heard of. The
function keeps its signature, so every caller still works and every non-Admin
caller is refused in a sentence that says what to do instead. `verify_stage_
requests.sql` tries it as **every active account with a sign-in that is not
Admin** - six of them, found by querying rather than by a list somebody would
have to remember to add to - and then as the Admin, which is the control: if
the Admin could not move either, the six refusals would prove only that the
function was broken.

**`client_stage_requests` is the ask**, in the shape the Part 2 report
proposed and the owner approved: the target stage, the reason, who asked and
when, the outcome, who decided and when, their reason, and the task the
administrator was given. The stage and the reason cannot live on a task, which
has a title and a due date and nothing else - that is the whole reason there
is a table. `outcome` is one column rather than two booleans so that waiting
is a state and not an absence, and both names are kept because the move's own
history records who moved the client while this records who asked.

**Nothing writes it.** No insert, update or delete policy and no grant for
them: `request_stage_change` and `decide_stage_request` are security definer
and are the only doors. The verify tries both by hand as the Admin and is
refused.

### What each door does

`request_stage_change` refuses an administrator (they move; a request from
the person who would decide it is a round trip to themselves), refuses an
automated account (0120), refuses a stage the client is already in, and
refuses a second ask for the same client and stage while one is waiting -
naming who asked and when, so the refusal tells somebody what is happening
rather than that something went wrong. A unique partial index says the same
thing underneath, which is what makes two at once impossible rather than
unlikely. Then it writes the row and calls `notify_person`: one bell, one My
day item for the administrator, deduped on the request, with the asker's
reason as a comment on the task.

`decide_stage_request` is Admin's. **Approve** marks the request first and
then calls `move_client` - as the administrator, which is what makes the move
allowed at all - with a note carrying both lines and both names:

    <who asked>: <why> — approved by <who decided>: <why>

so the stage history and the client's own contact log each read as the whole
conversation rather than half of it. **Decline** needs a reason, in the
function and in a check constraint on the table, closes the administrator's
task, and gives whoever asked a task of their own with the reason as its
comment. A task rather than only a bell, because a decline is a thing to act
on: the move did not happen and whatever was going to happen next has to
change. If the asker has left the practice the decline still goes through and
the row still carries the words - a decline that fails because nobody can be
told would leave the request waiting forever.

**A request the world has moved past closes itself.** If the administrator
moves the client to the stage somebody asked for without opening the request,
`move_client` closes it as approved with "already moved" and closes its task.
That lives in `move_client` because it is the only door a stage can change
through: the history trigger refuses a move with no note, and nothing but this
function sets one. The same words are returned if the request is opened after
the fact, because it is the same situation from the other side.

### On the screen

The Stage cell is where all of it happens. It shows the stage; a waiting
request under it, with the stage asked for, who asked, when and why, drawn for
everybody because a request nobody can see is a request somebody makes twice;
and then one control - **Move** for Admin, **Request change** for everybody
else who may edit a client, **Approve / Decline** where one is waiting. Admin
gets a sixth tile, **Stage-change requests waiting**, which filters the board
to the rows that carry one. It is the only tile whose work nobody else can do,
which is why `tilesFor(isAdmin)` exists rather than a sixth entry in the list.

Moving to Job Placement asks for the employer and the start date in the same
form, as the kanban card did: that is the placement row the retention checks
and the placement fee both hang off, and starting the clock a week late is
worse than one more field.

The record's own stage card was rebuilt the same way, and that fixed an older
fault: it posted the stage and nothing else, and `setStage` has required a
note since the move started writing history - so **Move stage** answered "Say
why they are moving" every time it was pressed, with nowhere to say it.

### Rendered before it was checked

Six invented rows again, because the real board is empty locally. One fault,
and it was the cell: the table sets `white-space: nowrap` so a row stays one
line, a form inherits it, and the stage picker, the reason and both buttons
were laid out along a single line running off the right-hand edge. All that
could be seen of a move was the picker. Each control has its own line now.

### Checks

`supabase/verify_stage_requests.sql` - twenty-five assertions, run with the
suite. Two faults put back, both rollback-wrapped: the Admin gate taken out of
`move_client`, which lets all six accounts through and fails seven
assertions, and the unique index dropped, which fails the one that says two
asks cannot race.

`scripts/check-clients-board.mjs` gained three questions and lost a bug. It
named 0371 as the file that defines the row function, and 0372 added five
columns to that signature the day after - so it was reading a definition the
database no longer had. It finds the last migration that creates the function
now. It also asks that every column the function returns is read by the row's
shape, and that the sixth tile is Admin's: `tilesFor(false)` must not carry
it, `tilesFor(true)` must, and the tile must tell a waiting request from a
decided one. Three faults put back; all three fail.

The whole suite - 156 scripts - was run, and one script failed that nobody had
touched: `verify_records_request`, which asks that every table holding a
client_id is either in the records-request bundle or on a written list of the
ones that are deliberately not. The new table is on the list, with the
argument both ways written out, and **this one is the owner's to rule on**: an
approved request is already disclosed through the stage history, but a
declined one carries a judgement about the person, written about them, which
is the kind of thing a records request is for.

## An approval starts the placement clock, and the rollback stops guessing (18 November 2026)

Six things the owner ruled on after the Part 3 report. Two of them are about a
check nobody watches, which is why they are first.

### The rollback only rolls back a broken screen

The deploy check puts production back when a screen throws. Two faults in how
it did that, both found by being asked about rather than by going wrong twice:

**It fired on any failure in the job.** `if: failure() && github.event_name ==
'deployment_status'` is true when `npm ci` fails, when Playwright cannot
install, when the step that writes the run summary falls over - none of which
is a broken screen, and all of which moved production off a deployment nothing
had found a single fault in. Worse, the step that *opens the issue* has always
been gated on the screens step specifically, so a runner-level failure rolled
production back and said nothing at all. The gate is now the same question the
issue asks: `steps.screens.outcome == 'failure'`.

And the issue is no longer gated that way. It opens on **any** failure, with
two bodies: a broken screen, or a check that could not run - which says that
nothing is known about whether the site works and that production was left
alone. A green tick and a red run that says nothing are the two ways this
check has failed the practice before.

**It rolled back to "the newest ready deployment that is not the current
one".** That is the deployment before the one under test only while production
is still serving the one under test. On the night of 17 November it was not - a
later deploy had taken over - so the rollback stepped *backwards* off a good
deployment onto the commit the check had just failed.

The question is now `scripts/rollback-target.mjs`, which states it the other
way round: find the commit under test in the list, refuse unless production is
still serving it, and go back to the newest deployment before it that is a
*different* commit. Everything it cannot answer it refuses in a sentence, and
the refusal goes in the issue - a rollback that moves production somewhere
nobody reasoned about is worse than a broken screen that is still broken,
because the broken screen is at least known about.

It is a module so that it can be asked questions on a laptop instead of only
at four in the morning. `scripts/check-rollback.mjs` (in `prebuild`) asks it
seven: the ordinary case, that night's case, a commit that is not in the
window, nothing older to go back to, the same commit deployed twice, a
deployment with no commit sha, and Vercel answering with nothing.

**And the gate is evaluated, not grepped.** The check parses the `if:` out of
the workflow and evaluates it under five worlds - a screen threw, the runner
fell over, a later step failed, a hand-run check, everything passed - with a
small evaluator that *throws* on any expression it has not been taught. A check
that reads the line and looks for the words "steps.screens" would pass a gate
with the condition inverted, which is the fault wearing the fix's clothes.

Three faults put back, all three caught: the old gate (the runner-fell-over and
later-step worlds both fail), the old target (four fixtures fail, and the 17
November one rolls onto the commit under test exactly as it did), and the smoke
job ungated from the live job's answer.

### Nothing checked is not a green tick

Owner, same day: the run that opens no screens shows as grey **skipped** with
the reason, never as a passing job. It used to step aside mid-job with a
notice - no SMOKE_EMAIL, or production never moved to this commit - and leave
the job green, which is the same lie as a check that does not run.

So the decision is a job of its own. `live` asks the two questions and nothing
else; `smoke` and `idle` both carry `needs: live` and
`if: needs.live.outputs.ready == 'true'`, so when there is nothing to check
both show as skipped and the reason is in the run summary. A step that steps
aside cannot do this - its job is still green - which is why this was a
restructure rather than a line.

### An approval starts the placement clock (0373)

The gap the Part 3 report named. The board's Move dialog has asked for the
employer and the start date since the kanban card did, and the *screen* wrote
the `placements` row - so the other door into Job Placement, an administrator
approving somebody else's request, wrote none. The retention checks and the
placement fee both hang off that row, so the clock simply never started.

The row is written in `move_client` now, for the reason the "already moved"
tidying up is there: it is the only door a stage changes through. Both doors
get it, one rule governs it, and `decide_stage_request` passes the two fields
through rather than writing a second copy of the rule. Two signatures changed,
so both functions were dropped and recreated - a defaulted parameter added to a
live function is a *second* function with the old one's grants still on it, and
a changed return type will not replace at all.

`move_client` now returns `said`: one sentence about the placement, or nothing
when the stage is not Job Placement. Which means the screens do not each decide
what to say. An approval into Job Placement with the employer left blank reads
"moved to Job Placement — no employer, so no placement is recorded and the fee
clock has not started", on the board and on the record alike.

Not a refusal, deliberately. Move has never insisted on an employer and this
does not either: the ask is answered where it can be, and where it cannot the
screen says what did not happen instead of looking finished. Making it a
refusal is a line in `move_client` if the owner wants one.

The same employer twice is the same placement, and a start date somebody typed
is not replaced by one inferred from a later move - the same line `0283` holds
on the hire path, so a spell out of placement and back does not leave two rows
and two clocks.

`verify_stage_requests.sql` is 29 assertions now: the placement and its start
date after an approval, the sentence that says so, the second spell at the same
employer, and the blank employer. Two faults put back, both rollback-wrapped -
`move_client` writing nothing, and `decide_stage_request` dropping the two
fields on the floor - and they fail differently, which is what proves the
pass-through rather than the write.

One assertion was wrong on the first run and right for the wrong reason: it
counted the client's placements and expected one. The client this script
borrows is a real one who may already have placements of their own, so "one
row" held only while the table was empty. It counts before and after now.

And `verify_the_clients_board.sql` had a signature written out by hand -
`move_client(uuid, text, text, uuid)` - which `has_function_privilege` answers
by raising on a function that does not exist. It asks by name over every
overload instead, which also catches a second overload nobody meant to leave
open.

### A declined request stays out of the records bundle

Ruled, 18 November. A declined stage change is an internal deliberation - two
members of staff working out what to do next - and not part of the client's
record. What the client is entitled to is what happened, and what happened is
in the stage history with both names on it.

The skip-list entry in `verify_records_request.sql` carries the ruling instead
of the argument both ways, and says which half is reversible: adding it later
discloses more, and taking it back out does not un-send a bundle. If that
changes, the decline form says above its reason box that this is part of the
client's record.

### What only Admin can see, the owner checks by hand

No automated account may be Admin (0295), so Approve, Decline and the
Stage-change requests tile are outside the deploy check's reach by
construction - as are the twelve HR and Admin screens nothing times. That is
now in the definition of done in `CLAUDE.md`: such a change is not done when
the deploy check is green, it is done when the owner has opened it as Admin.
The deploy check says the same in its own output, as a note rather than a
warning - it is true of every run, and a warning that is always there is a
warning nobody reads.

### Part 4, closed as far as it goes

Case Manager and Job Coach see neither Admin nor HR. `check-nav` asserted
almost none of this: its per-role screen lists cover four roles and these two
are not among them, so the only thing asserted about a Case Manager was that
they could not open the warrants folder. It now asks the groups - the hub where
there is one, and every screen listed under it - so a screen moved into Admin
next month is covered on the day it moves. The fault: `/admin/templates` opened
to Case Manager, caught by name.

The database half is `verify_job_coach_and_case_manager.sql`, which passes:
Case Manager has Reports' areas, not Billing's or Insights', and logs no
billable hours.

What is still open is the one thing that needs an account: the signed-in Case
Manager pass in the deploy check wants `SMOKE_CASE_EMAIL` and
`SMOKE_CASE_PASSWORD`, which do not exist. Making an account and issuing its
password is the owner's, so Part 4 is closed at the navigation and in the
database, and the per-role walk is waiting on two secrets.

## Job Placement needs an employer and a start date (19 November 2026)

Owner, the day after 0373: "Job Placement requires an employer and a start
date - `move_client` refuses without them, on both the Move and the Approve
path, with a sentence saying what is missing."

0373 asked for both and insisted on neither, on the grounds that Move had
never insisted either, and said so in the report. That was the smaller half of
the argument. The bigger half is what the stage means: a job, at an employer,
on a day. A move that cannot name either is not a move into Job Placement -
it is a note - and what it leaves behind is a client sitting in the stage with
no placement row, which is no retention milestone, no placement authorization
and no fee to claim. 0373 made that state say so out loud; 0374 stops it
happening.

### The refusal is one, in one place

`0374` replaces `move_client` - replaces rather than drops, because the
signature is unchanged and the grants 0373 set are worth keeping - and puts
the question with the other preconditions, above the stage read and the write
rather than beside the placement insert below it. Nothing has happened when it
raises, and nothing will: a move that cannot say where and when is refused
whole.

Three sentences, not one:

    Job Placement needs the employer and the day they started. Add both and move again.
    Job Placement needs the employer. Add it and move again.
    Job Placement needs the day they started. Add it and move again.

Because "what is missing" is three different facts, and a person who typed the
employer and left the date blank should not be sent looking for the field they
already filled in.

One refusal covers three doors, which is the reason it is in the database
rather than on a screen. The board's Move, the administrator's Approve and the
record's own picker all get it, `decide_stage_request` needed no change at all
- it passes the two fields through and the exception comes back up through it
- and the subtransaction that unwinds leaves the request waiting rather than
approved against a move that did not happen. That last part is asserted, not
assumed: a refusal that closed the request would be the request lost rather
than the move refused.

The `said` sentence 0373 added loses its one interesting case - the blank
employer - and keeps the other: "the placement at X is recorded".

### And a box to type the answer into

The record screen's picker was the third door and had no fields, so the
refusal would have reached it as a dead end. That is the fault the same form
already had once, in the opposite direction: "Move stage" answered "Say why
they are moving" every time it was pressed, with nowhere to say it. The select
is controlled now and the two fields appear under it when Job Placement is
picked, the way the board's Move dialog has always done. `setStage` sends
them.

On the board both forms mark the fields `required`, so the browser asks before
a round trip that would be refused anyway. The Approve dialog 0373 added was
deliberately not requiring them; it is now, which is the ruling.

### The check is about the doors, not the words

`scripts/check-stage-doors.mjs`, in prebuild. The database settles the rule;
what the database cannot do is put a box on a screen, and the thing that goes
wrong next is a fourth door written by somebody who does not know about the
refusal. So the check reads every call to `move_client` and
`decide_stage_request` in `app/`, works out which of them could carry somebody
into Job Placement - a call whose stage is a literal that is not Job Placement
cannot, which is how the intake's move to Assessment is left alone - and asks
that those pass `p_employer` and `p_start`; then that the forms behind those
actions ask for both by the names the actions read; then that every one of
those fields is `required`.

Three faults put back, all three caught: `setStage` dropping `p_employer`, the
record form renaming its employer box, and the Approve dialog's employer field
losing `required`. The form half is the loose half and says so in its own
prose - it can see that a form bound to the action carries the fields, not
that the right form shows them at the right moment. That is the hand check on
Clients › Board, which the definition of done already requires.

### What the verify script says now

`verify_stage_requests.sql` is 33 assertions. The new ones ask the approve
path three times - neither, the employer alone, the date alone - and each
checks that the sentence names what is missing *and not the other thing*,
which is the assertion that fails if somebody collapses the three messages
into one. Then that the refusal left the client where they were with the
request still waiting and no placement written, and then the Move path, in the
same words.

Two faults put back: the refusal removed entirely (six failures), and the
three messages flattened into one (two failures - exactly the two that are
about naming what is missing rather than about refusing).

And one assertion that had to change for a reason worth recording. The script
borrows a real client and puts them back where it found them, so a client who
*started* in Job Placement could no longer be put back - the restore is a move
into Job Placement, and this migration refuses it without an employer the
script has no business inventing for a real person. The borrow skips that
stage now. It is the same shape of fault as the placement count that only held
while the table was empty: a fixture cannot outvote the practice.

Nobody needed putting right. One active client is in Job Placement and they
have their placement row, so the refusal starts clean rather than against a
backlog.

## A paid date comes with its payment (19 November 2026)

Owner, on Billing: "Paid, Record payment and Done appear to do nothing.
V1045641 was paid; recording the payment as the owner does not take."

### What was wrong, which was not the button

Recording the payment on V1045641 as the owner - his staff row, his
`auth.uid()`, against production inside a transaction that was rolled back -
worked end to end: payment row written, status Paid, amount 560, and the
invoice settled to Paid. The database was refusing nothing and reporting no
zero-row write as success.

What was wrong is that `paid_on` was a typed field on the Edit form. The same
transaction, same identity:

    edit_authorization with a paid date and nothing else
      ACCEPTED  now Submitted, paid_on=2026-11-11, paid_amount=NULL, payments=0
    and with an amount typed as well
      REFUSED   The amount paid on … says 560.00 and its payments come to .00.

The amount was guarded - `authorizations_paid_amount` has insisted since 0292
that the figure is the sum of the payment rows - and the date was not. So the
hole was exactly one column wide, and on Sunday 15 November at 9:54pm somebody
typed a paid date into it. The record then said the money came and the ledger
said it had not, and the board drew both sentences on one row: "Paid on
2026-11-11" beside "Submitted 2026-10-27, no payment after 14 days".

Why the controls then looked dead: the date somebody was trying to enter was
already in the cell. The board's client row draws `paid_on` as read-only text
with nothing to click, and the sub-row's Paid-on cell arrives pre-filled, so
there is nothing on that row that looks like it needs pressing - and nothing
anywhere that offered to reconcile the two halves.

One row was in that state and no other. Every one of the 143 paid
authorizations had its date, its amount and its payment row; no payment sat on
an unpaid authorization; no invoice said Paid with nothing received. Money
counts on the `paid` flag rather than on the date, so November income was not
overstated either.

### The money has one door

The ruling: "One rule everywhere: typing a paid date records a payment. The
Edit form's Paid on box behaves exactly like the board's Paid-on cell, or it
comes off the Edit form; pick whichever leaves one path, and say which."

It comes off the form - which is to say out of `edit_authorization`, because a
rule that lives on a screen holds until somebody uses the other screen. There
was already one door for each act money can take: `record_payment` for money
arriving, which `add_authorization` calls for a historic payment typed in with
a new record and the board's Paid-on cell calls too; `correct_payment_date` for
the month it landed in, refused unless the record is Paid and a reason is
given; `remove_payment` for a payment taken back, which writes its own
correction row. Against that, the two boxes on the Edit form were a second way
to write the same two columns, and one of them could only ever fail.

The other way round would have left one button that sometimes writes money and
sometimes does not, depending on which of twenty boxes somebody touched. That
is two acts behind one button.

The refusals are refusals rather than silence, and they sit with the other
preconditions so nothing has been written when they raise:

    A paid date goes on by recording the payment - use Record a payment, or
    Date paid to move one already there.

    The amount paid is the sum of the payments - record or remove a payment
    rather than typing the figure.

And "filling a blank paid_on is a logged change like any other", which it was
not: the correction trigger logs a field that needs no reason only when a
reason was given, so an ordinary payment moved the status and wrote the date
with nothing in the log. `record_payment` now names the payment - "560.00
received 11 November 2026." - so the paid date and the status move are both
written down, attributed, and the log reads as the money history alongside
remove_payment's own row. Two rows rather than three: the amount is already the
sum by then, because inserting the payment fired `payments_set_the_total`.

One screen gained something. `RecordPayment` on the record was offered for
Submitted and Due only, but `record_payment` has taken a payment against an
Authorized record since 3 November - money arrives for work nobody got round
to marking as sent - so the one screen the rule is written on was the one
screen that did not offer it.

### A write that changed nothing is not a write that worked

Three writes behind those screens were `update(...).eq("id", id)` reporting
success on whatever came back, and what comes back from PostgREST includes "no
error, nothing changed": a policy that refuses, a row somebody deleted while
the list was on screen, an id that was never there. The screen then said "Ready
to bill" over a record that had not moved. That is the `sms_messages` fault.

The ruling named three. Reading the file to change them found four more of
exactly the same shape - the stale date, the service dates, the zero-hours
answer and the close that answer can make, which is a second status write
nobody had counted - and Money's follow-up, which was already counting its
rows. All eight go through `writeOne` in `lib/authorization-writes.ts`, which
returns the ids and insists on exactly one. Three fixed and five left would
have been the next report.

Exactly one, not at least one: the where clause is a primary key, so two would
mean something underneath had changed shape, and reporting success on that is
how the first fault happened. It lives in `lib/` because a `"use server"`
module may only export actions - exporting anything else from one is the
19 October outage, where React refused the module on first require and every
billing action answered "Application error".

### What holds it

`check-paid-date-one-door.mjs`, in prebuild: the form bound to
`editAuthorization` offers neither field, no `.rpc(` argument object carries
either as a key, and nothing writes them onto the table. It deliberately leaves
alone every other form that says `paid_on` - the typed-in authorization sends
one to `add_authorization`, Date paid sends one to `correct_payment_date`, and
the contractors' and bills' screens mean a different table. The first version
read `<form action={action}>` anywhere in a file and flagged Date paid, because
every component in panel.tsx names its dispatcher `action`; it is bounded to
the component that binds the action now.

`check-status-writes.mjs`, in prebuild: no server action writes the table, the
helper does exactly once, the actions call it, and it still insists on one. The
last of those four exists because a fault proved the hole - loosening the
helper's test from `=== 1` to `>= 0` left every call site still going through
the helper, so the first three rules all passed while the helper waved every
write through. Its first version also allowed three hundred characters between
`.from("authorizations")` and `.update(`, and read a `.select(` on
authorizations followed by a `.update(` on forms as one write.

Seven faults put back, seven caught.

`supabase/verify_billing_doors.sql`: every control that settles an
authorization, pressed as a Billing person, with the row asked afterwards -
Ready to bill, Waiting on payment, Record a payment, Date paid, taking a
payment back, Mark N paid, straight to Paid, Close and Open it again, plus the
correction-log row, the Edit form still saving what it is for, and the two
refusals. Sixteen assertions; two faults put back and both caught.

Its first assertion is about what is on file rather than about its own fixture,
and it is the one thing still failing: V1045641 carries a paid date with no
payment behind it. That is recorded through the screen rather than by SQL, which
is the owner's own instruction and his hand to do it with - no automated
account may write as Billing (0120).

The smoke presses five of those controls as Billing with an authorization id
that is not on file, so the module loads, the action answers, and the answer is
the refusal: twice the helper's sentence, three times the database's. It cannot
prove a state change and says so - the account it signs in as is a system
account and 0120 refuses it every write by design, so that a mistake in a check
cannot change anybody's record. A Billing account that is not a system account
would close that gap, and making accounts is the owner's.

Two controls are not pressed and are named as not pressed: the board's Paid-on
cell and its status pill exist only once a client row is expanded, and Mark N
paid only once rows are chosen. All three are drawn in the browser, so they are
not in the HTML a check without a browser receives. The database door under all
of them is `record_payment`, which the record's own Record a payment posts.

## Billing says whose a queued PDF is (19 November 2026)

Owner: "Billing › Authorizations › From the documents folder: each queued
authorization PDF gets two dropdowns beside the PDF before Confirm — Client
and Service. Confirm is disabled until both are chosen. If the form already
has either dropdown, report what it has and change only what differs."

### What it had

The Service dropdown, over the rate schedule's services, pre-filled from what
the agent read - but only on the "go by its number" branch, which is right:
when the PDF matches an authorization already on file the service comes from
the record. Not required, so Confirm went through with "Choose…" still
showing, and the answer came back from the database afterwards. And the
pre-fill was dropped in silence when the agent read a service that is not one
of the practice's, which happens, because the field is read off the form and
comes back as whatever the form printed.

No client control at all. The client came from the folder the agent found the
file in, set by Admin in Admin → Documents, and when that folder was not a
client yet Billing read: "Its folder is not a client yet. Once the
administrator has said whose it is, it can be confirmed here." A person
holding the document, able to read the name off it, and able to do nothing
about it.

### What changed

The picker is the one Admin → Documents already uses, moved rather than
written again: `assign_document_to_client` has allowed Billing since it was
written, and a second picker would have been a second set of rules about who
may be chosen. It gained three things, all three of them the ruling's:

**A search box.** The practice has a hundred and fifty clients on file and a
select of a hundred and fifty is a list nobody can use. Typing narrows it, and
whoever is chosen stays in the list whatever is typed, so the search cannot
quietly empty the answer.

**The parse's best match, chosen already.** Matched as sets of words rather
than as strings, because USOR prints "Surname, Firstname" and the practice
holds "Firstname Surname" - and because the parse reads the name as running
into the words the form prints after it, so every word of the client's name
has to appear in what was read rather than the two matching outright.
"Surname, Firstname Client ID 89914" still finds somebody. Two words at least,
so a one-word name cannot match everybody. It is chosen, not applied: nothing
is assigned until somebody presses the button, and the line the parse read is
printed underneath either way.

**"+ Add new client", last in the list.** A button beside the dropdown is what
was there; the ruling asked for it in the list, and it is right - choosing who
it is and saying it is nobody yet are the same decision, taken in the same
place. It opens the add-client form that was already there, filled from the
PDF, and lands back on the same panel.

### And Confirm waits

The database refuses both of these already: "Say whose folder that document
came from first", and "A new authorization needs its service" for a number it
has never seen. So the gate on the button is not the rule - it is so that
nobody meets the rule as a refusal. Confirm is disabled while either answer is
missing and says which: "Still to choose: whose it is and the service". The
service select is `required`, and when the agent has read a service that is not
one of the practice's the screen says so rather than quietly showing "Choose…".

### What holds it

`check-document-confirm.mjs`, in prebuild: the documents-folder panel renders
the picker and no longer tells Billing to wait for the administrator; the
picker has its search box, its best match and its "+ Add new client"; the
service is required; and Confirm is disabled on what is still to choose rather
than only on being in flight.

Four faults put back and four caught - the first of them twice. A check reading
`"<WhoseDocument"` passed a panel whose component had been renamed to
`<WhoseDocumentGone`, which is the shape of fault CLAUDE.md names: a question
asked merely near the rule. It reads the whole tag and the import now.

Two of its own regexes were wrong before any of that, and the faults are how
that was found: one read "up to the next `>`" and stopped at the `>` inside
`onChange={(e) => …}`, and one took the first gold submit button in the file,
which belongs to another form. Both passed a screen that was correct and would
have passed one that was not.

`verify_authorization_documents.sql` gains the two refusals the button now
waits for, because Admin → Documents and Billing → Authorizations are two
screens over one function, and a rule that lives on a screen holds until
somebody uses the other screen. The no-client fixture is written before the
script takes on a person's identity: `inbox_documents` accepts an insert from
the agent's service role and not from a signed-in person, which the first
version of that assertion found out.

## Needs review asks the record (19 November 2026)

V1045641 was recorded first, through `record_payment` - the function the
button calls - because no automated account can be Admin or Billing and the
owner said to go ahead: $560 received 11 November, no warrant number. The
board's outstanding reads $1,595, the invoice ledger $1,010 across 2, and
November's income $3,170 with the $560 dated the 11th. `verify_billing_doors`
is green and the suite is 158 of 158.

Owner: "Admin → Warrants › Needs review: (1) collapse repeated scans of the
same stub to one line; (2) a line whose authorization and amount match a
recorded payment exactly is auto-accepted as 'matches payment on record' and
leaves the queue - nothing new is written, the line is just no longer a
question; (3) a claim letter matches against its base authorization's
payments; (4) what remains is the real queue, with the reason each line is
there."

### What the 102 lines were

**95 of them were not questions.** `reconcile_warrant_line` decides a page's
problems before it looks for the money: a page whose lines do not add up to
its printed total, or whose total was never read, stops every line on it with
the page's reason, and the matching that would have recognised the payment
already on record sits below that gate and never runs. So a stub read in part
queued its good lines along with its bad one, and the good ones were money the
practice had written down months earlier.

**And the same stub arrives more than once.** A standalone PDF named for one
client, then the same page inside a nine-page scan. 102 readings were 62 lines
on the stubs.

The screen counted the readings. $129,505 was the sum of an `amount` column
that in one case read 27,250.00 where the description on the same line said
2,250.00 - so the figure was not even the readings, it was the misreads.

### The queue is a question, so it is asked

`warrant_review_queue` (0376) returns one row per line on the stub, with
whether a payment on file accounts for it. Nothing is written: a settled line
keeps the status the reader gave it, and take the payment back and the line is
a question again - which a cleared flag could never manage.

**One line, however many scans.** Keyed on the warrant number's digits and the
V-number read off the line, so the same stub inside two scans is one row that
says it was read twice and names both files. Not the page, not the document,
not the line number, which all differ between copies.

**And the copy number**, because two lines on one page for the same
authorization are two lines. The state bills a repeat claim against the same
authorization and prints each claim on its own line, so one stub can carry two
of them for the same money; collapsing those would make half a warrant
disappear. The nth such line on one page pairs with the nth on another.

**A figure, or the fact that there isn't one.** Every amount any scan read -
the amount column and the amount written in the description, from each copy.
One figure and the line's amount is known; two and it is not, and that is the
line's question. Taking the description over the column, or the column over
the description, settled six lines against a figure nobody had checked - one
of them the $900 on F15617525, which belongs to no authorization and must not
quietly become $2,250.

**The claim letter is the base authorization** (0299), and the letter is not
compared. The stub prints it before the slash and not in the description, so a
scan that lost the first copy reads the base number for a claim line, and a
payment entered from a remittance may carry no letter at all. Four of the
lines that left the queue are one of those two shapes; comparing letters would
have asked about all four.

**One payment answers for one line.** The lines wanting a figure are numbered,
the payments holding it are numbered, and they are matched one to one. "A
payment exists for this amount" would let one payment answer for two lines,
which is how a warrant comes to look accounted for while half of it is
unrecorded.

### The queue now

**102 lines for $129,505 are 7 lines.** Two are a line and the record
disagreeing: F15202394 reads $2,250 against an authorization holding $585, and
F15329585 reads $585 against one holding $2,250 - a pair that looks swapped.
Five are a figure two scans disagree about, and the sentence on each says both
figures. All seven are answerable off the page image, which is beside them.

The reason on each line is its own, not its page's: a page whose total does
not add up is a question about the page, and "Does not add up" has asked it
since 0326.

### What else moved

The tile counts the queue, because a figure and a list that come from two
sources disagree the day a stub is scanned twice. And a page in the Received
list says what it still has outstanding rather than the status the reader
stored - a page reading "Needs review" beside a count of nothing is the screen
contradicting itself, and the usual reason is that another copy of the same
stub is where the question is being asked. A page with nothing outstanding
reads "Read": looked at, nothing to ask, and not claimed to be reconciled when
its total may still not add up.

F15686394 - the stub that arrived on the 19th - leaves the queue, because the
$560 on it is now recorded. Its date was never read, so the payment still has
no warrant number, and "Warrant not on file" goes on saying so. That is the
screen that is about it.

### What holds it

`supabase/verify_warrant_queue.sql`: thirteen assertions as a ZZ Admin, with
two scans of one stub, a claim letter, two lines on one page for the same
authorization against one payment, a line whose scans disagree, a line the
record disagrees with, a page that is not a warrant, and a Billing person who
is answered nothing. Including that asking the queue writes nothing and that
taking the payment back makes its line a question again.

`scripts/check-warrant-queue.mjs`, in prebuild: the section asks the queue and
nothing else, the tile counts it, the list of pages says what a page has
outstanding, and a figure two scans disagree about is not filled in for
somebody.

Ten faults put back and ten caught - six in the function, four on the screen.
The one worth recording: removing the copy number from the key left every
assertion about collapsing scans passing, because collapsing two scans and
collapsing two lines on one page look identical to a check that only counts
rows. It is caught by asking the two questions separately - how many rows eight
readings of six lines come back as, and how many rows two lines on one page
come back as.

Nothing on this screen is in the deploy check's reach: Admin → Warrants is
`requireAdmin`, no automated account may be Admin, and the smoke signs in as a
system Billing account. The database half is the verify script; the screen is
the owner's own look.

## A request already satisfied closes in one click (19 November 2026)

Owner: "A stage-change request whose client is already in the requested stage
closes in one click from the requests panel, no employer/date asked, logged as
already there."

The database already did it. `decide_stage_request` has closed such a request
as approved, logged "already moved", and returned "they are already in X, so
the request is closed" since 0372 - before it reaches the move, which is why
it reads neither the employer nor the start date.

It was the screen. `placing` was `row.stage_request_to === "Job Placement"`
and nothing else, so Approve on a client already in Job Placement opened the
two boxes 0374 added and made them `required`. The browser then refused to
submit a close that the database would have taken with both fields empty -
two questions about a placement that had happened before the request was read,
whose answers went nowhere.

One term on the condition, and a line on the row saying why Approve is one
click here and that it moves nobody.

**It is reachable, which is why it is a test and not a guard.** `move_client`
closes a matching waiting request itself, but it is not the only thing that
writes a client's stage: `reactivate_client` writes it directly and closes
nothing, so a client who was asked for and then came back into that very stage
leaves the ask waiting with nothing to do. There is no request in that state
today - there is no waiting request at all - and the verify fixture reaches it
the way the practice would, by reactivating into the stage somebody asked for.

`verify_stage_requests.sql` gains section 10a: the state is reached through
`reactivate_client`, Approve is pressed with no employer and no start date, the
request closes as approved with "already moved" and the administrator's name,
the sentence says they are already there, and no placement row is written
because nobody moved.

`check-stage-doors.mjs` gains a fourth rule, asked of the gate rather than of
the file: whatever decides that the Job Placement questions are shown has to
take account of where the client already is. A check that looked for the
comparison anywhere in the file would pass a screen that worked it out and
ignored it.

Two faults put back and two caught. The second one is the interesting one: the
whole verify script run with one token of `decide_stage_request` patched out
inside its own rolled-back transaction, which refuses the close with "Job
Placement needs the employer and the day they started" - the owner's
complaint, in the function's own words.

Approve is Admin's, and no automated account may be Admin, so the screen half
is the owner's own look as the definition of done says.

## The reports board (20 November 2026)

The survey came first, and it is in `docs/timing/reports.md`. There was no
Reports screen at all. Nineteen October reports sat in Draft, every one a
fortnight past its date, and "which are overdue and whose are they" could not
be answered by anybody from any screen: My day showed each person their own
with no overdue flag, the administrator owned none and so saw none, and the
practice-wide answer was fifty-four taps through the client records and still
did not say who was writing them. The only thing that said it was the Friday
email, once a week, per person.

The owner's eight rulings on that survey are what this is.

**Anybody may write a report; fewer may sign one.** The update policy was
`is_admin() or owner_id = me`, so the sixteen October drafts belonging to the
Job Search owner could not be touched by the reports manager whose job it is
to get them out. The alternative on the table was reassigning sixteen drafts
one at a time; the owner widened the rule instead. Every active staff member
can now open, edit, assemble and mark Reviewed on any monthly report - in the
policy, not on the screen - and signing, sending and taking a signature back
are Reports', Admin's and the writer's. `report_hands` holds the narrow half,
and writes an access-log line whenever somebody changes a report that is not
theirs, which is the sentence of the ruling that keeps the widening honest:
"the log keeps who edited what". Unsigning is held to the same hands as
signing, which the ruling does not say in so many words and is the only way
the sentence means anything - taking a signature back is undoing a signature.

**The row is a report, not a client.** `(client, month, template)`, so a
client in two services is two rows and their name repeats. And the rows are
built from the caseload rather than from the table, which is what makes the
current month answerable: November had no row anywhere until 1 December, and
now it has twenty-eight on the 1st.

**Owed and offered are not the same thing, and the board would have lied
about it.** The practice owes one monthly report per client per month: that is
what the scheduler drafts and what goes with the invoice. The narrower reports
are written when a counselor asks. Eleven clients hold a coaching
authorization, so a board that offered each of them a Job Coaching Update row
and then called the unwritten ones overdue would have opened with eleven
reports late that nobody had asked for. `owed` is the column that tells them
apart; the monthly report carries the date the scheduler would have stamped on
it, and an unasked-for report has no date and is never late. The first version
of `overdue` left `owed` out and the tile said eleven.

**The chips count what the drafter reads and nothing else.** Notes, contacts
and calls, service hours, Rei's weeks, applications, placements. No texts and
no recordings: a text is in a report once somebody logged it as a contact and
a recording once it was confirmed, so a chip for either would tell the person
compiling the month that something is in it when it is not. Three of them go
red - no notes, no hours on an hourly service, a week nobody has confirmed.

The first look at November says something nobody had been told: **all
twenty-eight rows carry a red week chip, because no weekly report has ever
been confirmed.** Ninety-four of them, every one still Draft.

**To file moved half way.** It stays on My day and on the phone, each person's
own, and it is also above the board - everybody's, grouped by whose, for
Reports and Admin. One component, two filters, which is the owner's wording
and the right shape: two inboxes would be two things to keep in step. Of the
147 items waiting, 106 were somebody else's, and every one of those is a line
missing from a month the reports manager is the person being asked about.
`to_file_is_mine` widened to let her file them. Each item says which month
filing it lands in, because filing keeps the day the thing happened: an
October appointment filed in November goes into October's report.

**And a draft whose client has since been closed is still on the board.**
Three of October's nineteen are like that. The first version of the function
joined the caseload at the end and all three disappeared - three unsent drafts
in somebody's name that no screen showed.

`service_family` is a second copy, in SQL, of `FAMILY_OF` in
lib/report-shape.ts, which moved there from report-period.ts so a check can
import it: report-period is server-only. `check-reports-board.mjs` runs one
map against the other before every build, along with five other rules, each of
which is a mistake that was nearly made. `supabase/verify_reports_board.sql`
asks the database the nine questions above. Eighteen faults put back, eighteen
caught - and one of them was only caught after the verify script was fixed:
`r.due_on <> date '2026-11-05'` is null when the date is missing, and a null
`if` does not fire, so the assertion could not see the very thing it was
written for. Three comparisons in that script had the same hole.

## Appointments have reached a report, by the other road (20 November 2026)

Owner, ruling 8: "calendar_events never holding a row is a bug: the drafter
reads it, so appointments have never reached a report. Find why the Outlook
calendar sync writes nothing there and fix it in this pass."

The first half is right and the second half is half right.

The sync could only match an Outlook event to a client by a `[Client
#<number>]` tag typed into the subject. Nobody types it. The To file sweep had
read 64 appointments off the same calendars since 8 September, every one of
which names a client, and not one carried the tag - so `calendar_events` took
nothing from Outlook in the life of the system, and the practice's diary was
invisible to the Calendar screen, My day, the phone and the client record.

But the appointments did reach the reports, by the road the practice actually
uses: filing one from To file writes a contact-log entry, and the drafter
reads those. Of October's 21 appointments, 13 were filed and are in October's
reports as contacts. 8 were not, across 5 clients - so 5 of the 19 October
drafts are short of something the system had already seen. What had never
happened is an *appointment* line, which is the dead read the ruling found.

So both halves are fixed, and the second one is the one that mattered. The
sync now asks `clients_named_in` - the same question the To file sweep asks -
and writes a row only where exactly one Active client is named, because the
sweep's answer is an offer a person decides on and this is a row on somebody's
record. It also says `kind: 'Other'` rather than letting the column default to
"Coaching visit", which would have put every appointment read out of Outlook
into a report to a counselor as a coaching visit.

And the drafter leaves out an appointment somebody has already filed, matched
on the day and the title the filing wrote. Without that, filling
`calendar_events` would have put thirteen of October's appointments into a
redraft twice over - the fix creating the bug it was fixing.

## A redraft does not take the writer back (20 November 2026)

Found by asking what the new Writer column collides with. `draftMonth` and
`draftReport` set `owner_id` to whoever the client is assigned to on every
redraft, which was harmless for as long as nothing else could set it - and
which would have made the owner's ruling 1 hollow the first time somebody used
it. Reports sets the Writer on a row; the next "Assemble it again" on the
client's own Reports screen puts it straight back.

So a row that has a writer keeps it, and only its content is read again. A row
with nobody on it still gets the client's assigned staff member, which is the
case the original line was written for.

`client_weekly_reports` is deliberately left as it was: no screen anywhere
sets a week's owner, so there is no decision for a redraft to undo.

`check-reports-board.mjs` asks this of every update to `client_reports` rather
than of the file, so a third redraft path written next month is covered on the
day it is written.

## A group without an icon wears the dashboard's (20 November 2026)

`NavIcon` falls back to the four squares for a name it does not know, which is
the right thing for it to do and the wrong thing to find out about on screen:
Reports shipped to a local render wearing Home's icon and nothing said so.

It has one of its own now - a sheet with a signature line under the text - and
check-nav asks the question of every group rather than of that one.

Two things the rule got wrong before it worked, both worth keeping in mind:
`\s` inside a template literal is not an escape and collapses to a plain "s",
so the first pattern matched nothing and reported all eight groups iconless.
And the second version read only the object literal, which reported
Communication iconless - its icon is given by `PATHS.inbox = PATHS.mail` after
the object, and a check that reads half of how a thing is done reports the
other half as missing.

## The To file panel came back empty and said nothing (20 November 2026)

`to_file` points at `staff` three times - whose inbox it is, who the thing was
actually with, and who decided it - so `staff(name)` is ambiguous and PostgREST
refuses the whole query with PGRST201.

The refusal arrives as `{ data: null }`, which on the reports board looks
exactly like an empty inbox: the panel is drawn only when there are items, so
there would simply have been no panel, on every deploy, for everybody. The
screen returns HTTP 200 and the deploy check agrees with it.

Found by asking the REST endpoint by hand, which is the only thing that would
have found it - 142 screens opened without a server error on the commit that
shipped it. The foreign key is named now, and `check-reports-board.mjs` asks
whether it is, because the next person to add a column to that read will meet
the same thing.

## A read that failed is not an empty month (20 November 2026)

The entry above is a bug that was invisible because of how the screen draws:
the To file panel appears only when it has items, and the board's empty state
says the caseload is empty. A query that came back refused reads as "there is
nothing", which is why the ambiguous embed shipped.

So whatever the database refused is now said on the screen, in its own words,
above whatever did arrive. The house has said for a while that where the
database refuses something it refuses it in a sentence somebody can act on;
this is that rule applied to a read rather than to a write.

## One push at a time (20 November 2026)

Four commits went out in half an hour and three of their deploy checks
overlapped. Each deploy swapped production under the browser the previous run
was driving, so two of the three runs failed on things that were never about
the code: one lost the sidebar mid-walk, the other got a 404 on a path four
identical requests in the same run had just got 200 for. Every job passed on
that code and no single run was ever green on it, which leaves somebody
deciding by hand which failures to believe - and that somebody is the owner,
on an evening when the whole point of the checks was that he would not have
to.

The rule from today: never push while a deploy check is running on
production, wait for the verdict. It is enforced twice, because the two
halves stop different things.

The workflow queues its own runs. `cancel-in-progress: false` is the part
that matters - cancelling the run in flight would throw away a verdict that
is already half-collected, which is the thing being protected. Only the
checks on production share a group; a hand-run check and a preview's skipped
run get one of their own, because GitHub keeps a single pending run per group
and cancels the rest, so a preview sharing that group could cancel a
production verdict while it sat in the queue.

And the push refuses. `.githooks/pre-push` asks
`wait-for-deploy.mjs --before-push`, which reads the deploy check's own runs
and hands the answer to `scripts/push-guard.mjs`. Queuing alone was never
going to be enough: it stops two runs overlapping each other, but the deploy
still lands while the first run is mid-walk, and the push is the last place
that can be stopped. A push to the portal branch deploys nothing and goes out
without asking GitHub anything. The hook is tracked rather than left in
`.git/hooks`, where it would exist on one machine and nowhere else, and
`npm install` points git at it.

Two things it was easy to get wrong, both of them lessons the repository
already had written down.

Not knowing is not the answer "no". A rate limit used to read as "checks not
started" in this same file, and on 6 October a deploy was reported as failed
because of it. A guard that read it the other way would let the push out on
exactly the night the network was bad, so it refuses, in a sentence that says
which of the two happened, with `ZION_PUSH_ANYWAY=1 git push` named in it -
a rule with no way past it is a rule that gets turned off wholesale the first
time production is broken.

And a check that asks a question merely near the rule. The concurrency group
is evaluated rather than grepped: `deploy-check-${{ github.sha }}` contains
every word a grep would look for and queues nothing at all, because every
commit lands in a group of its own. So `check-push-guard.mjs` parses the
expression, runs it against two production events, and asks whether they come
out in the same group.

Eleven faults were put back and all eleven were caught - but only after the
twelfth, which was my own. "cancel-in-progress: true" was first injected by
replacing the first occurrence of that phrase in the file, which is the
comment above the setting rather than the setting, so the check passed and I
read it as a check that could not fail. The lesson is already in the memory:
a fault injection needs its own assertion. The harness now reads the setting
back before it believes the fault applied.

## One failure is not a finding (20 November 2026)

The second rule of the evening, and the other half of the one before it. The
queue and the pre-push guard stop two deploys landing under one another; this
one is about what the deploy check does with a single failure when it sees it.

It had just done the expensive thing twice. One of the overlapping runs got a
404 on a path four identical requests in the same run had already got 200 for,
and it put production back on the previous deployment - correctly by its own
rules, and wrongly by any other measure, because nothing was broken. The other
lost the sidebar halfway through a walk. Both were the overlap, which is fixed,
but a cold function, a dropped connection and a read that answered in nine
seconds instead of two are all still single failures that mean nothing.

So: a screen that fails is asked once more, ten seconds later, and two failures
in a row is a real one.

The rule is `scripts/retry-screen.mjs` rather than a dozen lines inside the
check, for the reason `rollback-target.mjs` and `push-guard.mjs` are modules -
a rule that can only be asked of production at four in the morning is a rule
nobody can test. It takes the opener it wraps and the wait it should use, which
is how `check-retry.mjs` drives the real loop over fixtures instead of sitting
through two minutes of it, and `scripts/smoke.mjs` passes the real wait and
nothing else. There is no environment variable anywhere near it: a workflow
that can set `SMOKE_RETRY_MS=0` is a workflow that can turn the rule off
without changing a line of the rule, and check-retry fails if `process.env`
ever appears in that file.

### The dangerous half

A second look is a way for a broken screen to pass, and that is the half worth
building carefully.

The second look is the same look - same path, same session, same assertions -
and the check asserts the path, because a second look at something easier is
how this becomes a rubber stamp. And a screen that failed once and opened the
second time is not silently green. It is marked `flaky` in the run's own list
of screens, listed again at the end of the run, and raises a `::warning` on the
run page. The run passes and the screen is visible, which is the point: a flaky
screen nothing shows is the same screen every week with nobody counting.

### Two things that are easy to get wrong

**Not every failure is worth asking twice, and the reason is arithmetic.** A
run opens more than a hundred screens. A failure whose answer cannot change in
ten seconds costs ten seconds and buys nothing - a session the check signed
itself out of, a redirect to /login or the dashboard, a redirect loop. The
15 October middleware fault is the case that matters: it signed the check out
halfway through, and every screen after that failed the same way. Asking those
twice spends the whole budget on an answer that was never going to change, and
the screens after them get failed on one look because of it.

Which failures those are is decided on a `kind` the failure carries, not on its
wording. The wording is a sentence for whoever opens the issue and has been
reworded three times in this file alone. check-retry finds every failure
`openOnce` can return by matching braces and asserts that each one carries a
kind at all - and an unlabelled failure is asked again, which is the safe side
to be wrong on but not a thing to be wrong about silently.

**A budget, because a job that is cancelled reports nothing.** Twelve second
looks at ten seconds each is two minutes on top of a job that takes three and
is cancelled at ten. Without the cap, a deploy that breaks every screen fails a
hundred of them, and a hundred second looks is sixteen minutes - the job would
be *cancelled* rather than failed, and a cancelled job opens no issue and rolls
nothing back. The cap is not patience; it is the check still being able to
speak. Past it a screen is failed on one answer and the run says that in as
many words.

A third thing, found on the way: `openOnce` did not catch a throw from `fetch`.
A dropped connection took the whole run down - which reads as "the deploy check
fell over", no rollback, nothing known about any screen after it - and it is
also the single likeliest thing a second look exists for. A retry that cannot
survive the first throw is a retry for nothing, so a request that never arrived
is now a failure like any other, with a kind of its own.

### Where the rule stops

The screen reads. `invokeOne` and `invokeActions` get their page through the
wrapped opener, so the GET is asked twice, and then post with their own fetch,
which is not retried - posting an action twice is writing twice, and the one
thing this check must never do on a deploy is write twice.

The timing job is not covered either. Its failures are a click that did not
land and a screen that never went quiet, and retrying those means walking back
to where the walk was, which is a different piece of work. Worth saying plainly
because one of the two failures that started all of this was in that job.

Twenty-two faults put back, twenty-two caught, and one of them is the kind this
exists to find: with `BUDGET` at 200 the fixtures still passed on their own
terms, and what failed was the arithmetic assertion - that the budget cannot
add more to the job than the job's timeout has to spare. The hardcoded
`/screen-14` in that fixture was a roster where a rule belonged, and it now
derives from the budget.

## The client threads board (23 November 2026)

Four screens answered "who is waiting on us" and none of them answered it.
The survey is `docs/timing/communications.md`, written before anything
changed; the number that decided the shape of this is that the three screens
which came closest gave **22, 8 and 4**:

- the texts inbox: 22 threads whose last word was theirs;
- the Inbox badge and Home: 8 conversations with something *unread*;
- and the truth, once an email, a logged contact or a note counted as an
  answer: **4 clients**, two of them waiting more than two days.

Fourteen of the twenty-two had been answered on another channel and no screen
could see it. A nag list that is wrong five times in seven is a nag list
people stop reading, so the owner's ruling 4 is that a reply is a reply on any
channel, and that the rule lives in a database function where a verify script
can put a fault in it.

### What the board is

One row per client with every number and every channel folded in, in the six
groups a person works: Needs a reply, Waiting on your approval, Failed or
stuck, Quiet 14+ days, Not a client yet, and Up to date collapsed. Six tiles
that are filters rather than counts. The same chrome as the other three
boards, because this is the fourth of the same screen.

Three kinds of row, which the groups force: a client, a Friday draft waiting
on somebody with its own Approve and its own Send, and whoever is not a client
yet — the website chats and the six text threads from numbers nobody has
placed, which were a seventh view of an inbox somebody had to know about.

Clicking a row opens the thread beside it: texts, logged calls and the
counselor email filed on the record, in one dated stream with chips for All,
Texts, Calls and Email. Nothing sends from a row. The reply box names the
number it will send to and the day that number agreed, because the number is
the thing this screen gets wrong if it gets anything wrong — a client, their
partner and their daughter-in-law are three numbers on one record and two of
them may not be textable.

### Dates and times are not the same question

A text and an email happened at a moment. A contact-log line and a note are
dated by the day. So the day-dated things count as a reply when their day is
on or after the day the client wrote, which is the owner's wording and also
the only reading that does not call a note written that afternoon "no reply".
The function carries both: `said_at` for the timestamped channels and
`said_on` for the dated ones.

### Calls got a home, and the chip got honest

`contact_log` has had a `method` column since the beginning and not one of its
369 rows said Phone. What was in there is a list of *events* — "End of day
report", "Stage change", "Billing submitted" — written by code, because the
only screen that ever offered a person the choice is the counselor contact log
and nobody has used it. So the practice made calls all day and the record said
nothing about them.

Two halves, and they are different columns on different tables:
`notes.method` is how a contact happened, in the person's own words from a
list of four; `contact_log.method` is what the line *is*, and now has Call,
Text and Email in it so that filing a text or a call onto a client's month has
something true to write.

The chip that counts them was counting everything. November holds 221
contact-log lines across 19 clients and **4 of them are contacts** — three
appointments and one emailed report. After ruling 5 the chip says 4 across 3
clients. October goes from 136 lines across 23 clients to 15 across 9. The
rest was the practice's paperwork about itself, and a counselor reading "11
contacts and calls" was reading the end-of-day roll-up.

### Three faults the survey found, and a fourth found on the way

**The client record's Messages tab was empty for two clients.** It asked for
one text thread with `maybeSingle()`, and a thread has been one number since
0332. Production answered `PGRST116: the result contains 3 rows`, the error
was dropped, and the tab rendered as though the client had never texted. It
reads every thread now, in one dated column, with each message carrying whose
number it came from.

**"Cannot text" on the inbox answered about the client, not the number.** The
chip read `client_sms_consent`; the row is a number. It reads
`sms_consent_numbers` now, which is the view the sending gate itself uses, so
a chip and a refusal cannot disagree.

**Two roles were shown a send box the database refuses.** `CAN_EDIT_CLIENTS`
is five roles and the policy on `sms_messages` admits three. A Job Coach typed
a text and was stopped by a row-level policy. They are offered Log a call now,
which is the thing they can do and had nowhere to go until this.

And the fourth, found while wiring Part 3: **every note added from the "+"
was refused.** `addNote` has required a category since the reports brief and
quick-add has never sent one, so the quick box — which exists precisely to
catch the note somebody would otherwise not write — answered "Say which
service this note is about" every time. It sends the category the client's
stage implies, the way the Notes tab guesses it.

### Two things that are worth knowing before changing any of this

**A fault that cannot be caught from one seat is not caught.** The
Personal-note assertion passed with the exclusion removed, because a Personal
note is invisible to a Job Search reader by row-level policy: the test could
not tell "the board leaves Personal notes out" from "the reader could not see
it anyway". For an **Admin**, who can see it, a board that relied on the
policy would quietly change its mind — the same client owed a reply for one
person and up to date for another. There is an Admin seat in the verify script
now, and that is what catches it.

**A changed return type needs a drop.** The board handed out `last_direction`
and `last_who` until `check-text-rows` refused it: deciding what "from them"
means is `lastLine`'s job and nobody else's, which is why the inbox and the
client's record cannot describe one text two ways. Fixing it changed the
function's column list, so 0379 drops before it creates and restates its
grants — `create or replace` cannot change what a function returns.

### What is proved, and how

- `verify_the_threads_board.sql`: fifteen sections, from a reply on any
  channel to who may write an outgoing text. **Thirteen faults put back,
  thirteen caught**, each inside one transaction that ends in rollback so
  production never holds a broken function.
- `check-threads.mjs`, in prebuild: the four method vocabularies against the
  migration that gives them to the database, the groups against the function
  that emits them, and the panel against ruling 6c. **Twenty-five faults put
  back, twenty-five caught** — after one of them proved my own assertion was
  asking whether a word appeared rather than whether the door was used.
- The deploy check opens the board as every role account, follows its own link
  into a thread, and asserts the reply box says which number it would send to.
  **It sends nothing**, by ruling 7: a deploy check that presses Send texts a
  real client every time anybody pushes.

### And the deploy check found the one fault nothing local could

The first push of this failed on production and rolled it back, forty seconds
into the run, with `ReferenceError: Cannot access 'unescape' before
initialization`. The threads block had been inserted above the `const` that
`actionForms` reads: a function declaration is hoisted and a const it closes
over is not, so the order of statements in a 1,900-line module is part of
whether it works. Nothing local could find it, because without SMOKE_BASE_URL
the module exits before it reaches its own first statement.

`check-deploy-check.mjs` asks both halves of that now, in prebuild, with no
credentials: the file parses, and every top-level call of a helper comes after
the consts that helper reads. Put the fault back and it says

    line 1095 calls invokeOne(), which reads "unescape" - and unescape is not
    declared until line 1188. It will throw "Cannot access before
    initialization" on the real run.

Two faults put back, two caught. The rollback worked exactly as it is built
to: production served the previous commit for the eighteen minutes it took to
find the fault, write the check, and push again.

And a second stale assertion, found the same way: the deploy check names two
screens whose back arrow it insists on - Billing → Hours and, until today,
Communication → Texts. The texts inbox stopped being a hub tab when the board
took its place, so the arrow was correctly absent and the run failed on a
screen that was behaving properly. One failure of 144, and production rolled
back a second time.

The name is declared once now, beside the two, and `check-deploy-check` asks
`hubBack` whether each named screen actually has a hub above it for somebody.
Three faults put back, three caught - the hoisting one, a stray brace, and
this.

### A migration never goes out ahead of the code it needs

The owner's rule, the same evening, from the twenty minutes the database spent
holding a rule the live code could not satisfy. A migration that changes what
a screen must send is applied only once that code is live, or it is shaped to
tolerate the old code until it is - never ahead of a push that can roll back.

`check-migrations.mjs` asks it of every migration from 0378 onwards, which is
the one that caused it. What it can see is the SQL and the repository, so that
is what it asks:

  - what in the file can refuse a write the live code already makes - a
    trigger whose function raises, a check constraint, a column that stops
    being nullable. A check constraint that permits null tolerates the old
    code by construction and is not flagged; a *function* that raises is not
    flagged either, because nothing already deployed calls a function the same
    migration introduces;
  - that each such file says which of the two shapes it is, in a line this
    reads;
  - and that a "needs the new code live first" migration names the field in
    backticks and the files that send it - which have to exist and have to
    mention it, because a refusal nothing sends breaks whatever is live
    whichever order it went out in.

What it does not claim to know is what is live, or when a migration was
applied: prebuild runs inside the deployment it would be asking about, which
is why check-deployed cannot live there either. It makes the hazard visible in
the file, at review time, in the words of whoever wrote it.

0378's declaration says the truth about itself - that it needed the new code
and was applied before it, and that the reason this was survivable is luck
rather than design.

Eight faults put back, eight caught. The sixth found a bug in the check: the
path pattern read `bottom-bar.tsx` as `bottom-bar.ts` and reported a file that
exists as missing, because the extension alternation tried `ts` before `tsx`.

## The agent reads the folders twice a day (23 November 2026)

The documents agent walked two thousand files and hashed every one of them
every fifteen minutes, for folders that change a few times a week. That is
most of what the owner's machine did all day. The folder walk moved to 10:00
and 19:00; the phone photos did not move, because somebody is standing in a
kitchen with a signed form and a phone, and a reading that arrives nine hours
later is not a reading they can use (the owner's option B).

So two tasks, one script:

    Zion CRM document agent            10:00 and 19:00, with -Scan
    Zion CRM document agent (photos)   every 15 minutes, and at logon

A light pass asks the CRM what it wants, reads the photos it is given, and
stops before the folder walk. The expensive half - the listing, the hashing,
the manifest, the warrants - happens on a full pass, and the last line of the
log says which kind of pass it was.

**Run now**, on Admin → Documents, is the other half: the folders are read
twice a day and an afternoon's dropped stub should not wait for seven
o'clock. It writes a row (0382), the quarter-hourly pass picks it up on its
next wake, and the manifest that walks the folder marks it done with the run
that did the work. So "somebody asked and nothing happened" is a state the
screen can show, which a flag could not. One open ask at a time: a second
press before the agent wakes would make two rows that one pass answers, and
the record would read as two passes.

The ask moved to the top of the script, which is the one structural change.
It used to be made halfway down, after the folder walk, because its only
reader was the OCR section; a light pass has to know about Run now before it
decides whether to walk anything. The photo pass moved with it, which left
its only save at the end of the file - a line a light pass never reaches - so
a photo Tesseract could not read would have been retried every fifteen
minutes for ever instead of being left for a week. `Save-FailedOcr` is a
function now, called by both ends, and `check-agent` asserts that the light
pass calls it.

`check-agent.mjs` is in prebuild and asks the thing that cannot be asked of
the machine: that the four files which each say when the agent runs say the
same thing. The installer registers the tasks, the script decides what a run
does, install.cmd is what somebody double-clicks, and the card in the CRM is
what the owner reads when deciding whether to worry. Ten faults put back, ten
caught - including the card quietly going back to promising a quarter-hourly
walk, which is the one a person would have believed.

And the installer keeps the configuration it already wrote. Re-running it to
change a schedule used to mean typing the AGENT_SECRET into a terminal again,
which is how a secret ends up somewhere it was not meant to be.

Nothing server-side moved: texts every fifteen minutes, the Friday drafts at
2pm, the Monday sweep, the Outlook sync, the recordings and the to-file sweep
are all as they were. Those are pg_cron jobs in Supabase and this was a
scheduled task on one PC; they share nothing but the subject.

## 24 November 2026 — the quarter-hourly pass says it ran, the second look asks the whole question, and a warrant number is not prose

Three rules, one push.

**The agent's other half can be seen.** The folder walk leaves a row in
`inbox_runs`, which is what the agent card has always shown. The pass that
reads phone photos leaves nothing - no manifest, no run - so the half that has
to be quick, because somebody is standing in a kitchen with a signed form, was
the half nobody could see had stopped. It stamps one row now, `kind = 'light
pass'` in `agent_heartbeat`, updated in place: ninety-six rows a day for the
right to read the newest one is a table something would have to trim, and the
something would be the next thing to stop quietly.

Where it stamps is the rule, not a detail. After the photos, so a run that
hangs on a page Tesseract cannot read does not report itself healthy on the
way in. Only when the quarter-hourly task invoked it - `-Scan` is the switch
the daily one passes - because the two tasks can stop independently and a
heartbeat both of them write cannot tell the owner which did. `check-agent`
asks all three of those by position and eleven faults were put back, including
the stamp moved below the light pass's own exit, where only a full pass would
ever have reached it.

**A screen that answers 200 and draws nothing has failed.** The retry rule
covered a status and not an assertion, which is how the client threads board
failed a run: `class="board"` in the page, `Needs a reply` not in it, one read
of a function that has answered every other time in 1.2 seconds, and the check
rolled production back a commit for it. The opener takes the question with it
now - same path, same session, same assertion, both times. The half that
matters is the second look asking the same question: a loop that ran the
assertion only the first time would call every broken screen flaky and green,
so `check-retry` puts that fault back and five in all were caught.

**And prose was the last way a warrant number reached Billing.** Warrants are
Admin's, and every structured route was closed on 14 November: the warrant
columns are not granted to `authenticated`, a correction whose field is
'Warrant' is Admin's alone, the warrant tables answer `warrant_hands()`. A
column grant cannot close prose, because the column it would have to close is
the one the note is typed into. So it is refused as it is saved, for every
role but Admin - who may read warrants, so a note of theirs naming one tells
nobody anything - with a sentence saying where the number belongs, and the
screens show it unchanged because they already return `error.message` as it
comes back.

The shape is this practice's, not numbers in general: F and eight digits, two
digits and two letters and eleven digits, or either word followed by six
digits or more. An authorization number is C or V and seven to thirteen, and
is deliberately not matched - staff write those all day, and a rule that
refused them would be turned off within a week and would deserve to be. Seven
faults put back, including the shape widened until it caught them.

`verify_no_warrant_in_prose` asks the same rule of the data, and asks the
catalog rather than a list of columns, because the list is what goes stale: a
text column added next month is in the scan the day it exists. It proves it
can fail before it is believed - an Admin writes a note with a warrant number
in it, the scan must find it, the note goes, the scan must then find nothing -
and it never prints what it found, because a script that reports a leaked
warrant number by quoting it is the leak, in a log that is not Admin's either.

It found two. Two task comments from 6 November, written by an Admin, each
naming a warrant number that is on file, and a Billing seat can read both of
them because it can read the task. They have not been touched: that is a
change to a record somebody wrote and it is the owner's to approve, the way
the authorization note was.

And two tables added this week - `inbox_scan_requests` and `agent_heartbeat` -
did not carry `apply_system_read_only`. Neither was reachable, because both
refuse every write from anybody signed in, but `verify_system_account` asks
the catalog rather than the author and found them in a second. That is twice
now, which is why it asks the catalog.

### The two comments, and what the whole scan found

The owner approved it the same evening and both comments were changed: each
warrant or voucher number became "(on the payment)", nothing else in either
sentence moved, and each is logged in `client_corrections` as
`task_comments.said` - beside the two `tasks.title` corrections already there,
because a change to something a person wrote about a client goes on that
client's record. That table is read by any active staff member, so the old
value is written with the number taken out and the reason says where it went.
`verify_no_warrant_in_prose` passes.

Then the same scan was run again with no row level security at all, over
every text column in the practice, to answer the other half of the question -
what is there that a Billing seat simply cannot see. Fourteen columns hold
something warrant-shaped:

  the five that are supposed to - `payments.warrant_no` and `.voucher`,
  `invoices.warrant` and `.voucher`, `authorizations.warrant` - none of them
  granted to `authenticated` at all;

  the warrant tables, which are the warrant stubs themselves: `warrant_lines`
  (raw, voucher, problem), `warrant_pages` (ocr_text, warrant_no) and
  `warrant_documents` (filename, relative_path). Those columns are granted,
  and the rows are not: every one of those tables answers `warrant_hands()`,
  which is Admin and nobody else;

  and `authorization_corrections`, which is the only one of the fourteen that
  a non-Admin can read rows from at all. Twenty-six matches, five in
  `new_value` and twenty-one in `reason`, and seventeen of them on fields that
  are not 'Warrant' - Amount paid, Paid on, Status, Closed reason. Every one
  of those seventeen is in `correction_is_admins`, which is the 0364
  mechanism: a correction whose words name a warrant is Admin's whatever field
  it is filed under. So the number a non-Admin seat can read is zero, and it
  is zero because of a rule rather than by luck.

That is the answer to the question the first scan could not ask. A scan run
as one seat says what that seat can see; a scan run as nobody says what is
there, and the two together say which rule is doing the work.

## 24 November 2026 — the three invoices, and the ledger says who did it

The owner confirmed it: the four payments of 23 November were his, recorded
from warrant stubs by another session working for him. Three of them were on
authorizations this practice had never raised an invoice for, which is what
`verify_invoices` had been failing on.

Rehearsed first, inside a transaction that was thrown away. That cost nothing,
because invoice numbers here come from max+1 under an advisory lock rather
than a sequence (0323) - the fix for a rollback that had spent 138 claim
numbers. Then raised for real through `raise_invoice`, in the owner's name,
and each existing payment linked to the invoice it pays: V1044403 claim
957908 at $560, V1044400 claim 957909 at $900, V1046527 claim 957910 at $585.
The numbers jump from 955636 because the floor reads the warrant stubs as well
as the ledger, so a claim number USOR has already paid against cannot be
handed out twice even when this practice never recorded it. Each invoice came
out Paid the moment its payment pointed at it, which is the trigger that
follows the money doing its job.

### The part that was missing

The money was right. What was wrong is that four rows in the money tables
named nobody: `recorded_by` null, and a `recorded_by_name` no account here
issues. Grants were never the gap - nobody signed in can write `payments`,
`invoices`, `authorization_corrections` or `warrant_lines` at all, which is
how the ledger has been held since 0114 - but the service role and a direct
connection go round grants and row level security both, and that is the door
0386 closes.

A write to those four tables now has to be one of two things: inside one of
the ledger's own ten functions, or naming a real active member of staff. The
first is how every real path works, including the ones with no person behind
them - the reader reconciling a warrant page runs as the service role with no
staff id, and `reconcile_warrant_line` is what vouches for it. The second is
what a repair by hand has to do: say whose act it is. Anything else is refused
with a sentence.

It asks by reading its own call stack, not a session variable. The practice
already has the variable convention - `zion.reconciling`, set and cleared by
the function around its work - and it is the right shape for telling a trigger
what is happening. It is the wrong shape for a rule about who may write, since
anybody who can write directly can set a variable. A call stack cannot be
arranged without calling the function.

Three things the faults taught, none of which was in the design:

The trailing bracket in `function <name>(` is load-bearing. A fault that
trusted `inline_code_block` - the name a DO block prints under - changed
nothing, because an inline block prints as `function inline_code_block line
13` with no parentheses. Had the check matched on the name alone, every hand
written DO block in the practice would have counted as a ledger function.

Dropping `raise_invoice` from the trusted list does not break raising
invoices, and should not: the function stamps a real active person, so the
attribution half lets it through. The only thing that notices is the
assertion that reads the list out of the function and compares it with the
catalog - which is why that assertion exists, and why it found
`reconcile_warrant_page` on the list writing nothing at all.

And the assertion about a staff id that does not exist is held by the foreign
key, not by the new rule. Worth knowing, because a reader would otherwise
think the guard was carrying it.

### What was not done

`payments.recorded_by` is not NOT NULL. 147 of the 164 payments on file have
none: they came from the workbook and from warrant stubs before there was a
person to record, and filling 147 rows in with the owner's name would be
inventing an authorship to satisfy a constraint. A NOT VALID check would
refuse any later edit of those rows, which is exactly what reconciliation
does to them - linking tonight's three payments to their invoices would have
been refused by it. So the rule is enforced where authorship is actually
decided, on the way in, and the 147 are left saying what they honestly know.

Nine fixtures across six verification scripts were writing ledger rows with
no author, and now name one; two more were already asserting that even an
Admin cannot write a payment or a correction directly, and those were left
exactly as they were. 164 of 164 scripts pass. The policy says it in words as
well, in `docs/data-handling-policy.md`: nobody writes the ledger from
outside the practice, and that section names the day it was written on and
why.

## 24 November 2026 — the Friday text lists the week, and a reply answers it

The portal brief was stopped and this replaces it: no new screens for the
client, no invitations, nothing to sign in to. The Friday text numbers the
places they applied to and ends with one line asking what they think, and
their reply lands on the application.

### What the report found before any of it was built

**The reply this asks for was already a consent keyword.**
`record_incoming_sms` reduced an incoming body to its letters -
`regexp_replace(body, '[^A-Za-z]', '')` - and matched the carrier keywords
against that. "3 YES" reduced to "YES", which is in the opt-in list, so the
exact reply the new text asks for would have been recorded as *consent given
by text* and never as a rating. It now strips punctuation and spaces only, so
a digit cannot vanish, and the rating is parsed before the keywords are
considered. One behaviour changed with it, deliberately: "YES 3" no longer
grants consent, because it is no longer the word YES. A bare YES, which is
what the carrier rules are about, is untouched.

**The text was already at the single-segment boundary.** Today's body is 146
to 164 characters, average 160 - and that average is the empty-week wording,
because nobody has logged an application since 2 November. A real week is five
applications (p90 six, max seven). The invitation line is 116 characters. One
employer on file is spelled with a typographic apostrophe, which would turn
every Friday text in the practice into UCS-2 at 67 characters a part, and one
job title on file is 342 characters long. So `sms_plain` folds the
punctuation, `cut_to` caps the label, and the result is measured rather than
hoped at: a four-application week came out at 308 characters and three parts,
and the worst week on file is also three.

**And the practice had already ruled the other way.**
`weekly_update_facts` carries a count and not a list on purpose - "a text
listing five employers is a text that reads as a report". The owner reversed
that for the client's own copy. It stands for a contact's copy, which still
gets the count: listing where somebody else's client applied is the half of
that ruling worth keeping, and nothing in the new one asks for it.

### What a reply is allowed to mean

The client's own number, an update actually sent to them inside seven days
that carried a list, and a number followed by YES, Y, NO or N. Several pairs
in one message all count. Everything else stays a message for somebody to
answer: a bare YES or NO, a number on its own, a number that was not on the
list, any other word, a reply from a contact's number, anything after seven
days - and the reversed form, "YES 3", because "NO 3" cannot be told from
"number 3" and a wrong guess there warns the next member of staff off an
employer the client never rejected.

The numbers are written down as they are sent, in `weekly_update_items`,
rather than recomputed when the reply arrives. A recomputed list renumbers
itself the moment anybody logs another application, and a fault proved it: the
answer lands on the wrong employer.

### What the faults taught

Nine put back, nine caught, and three of them were about the assertions rather
than the code:

The invitation assertion was self-referential. It asked whether the body
contained `weekly_update_invitation()`, and the body is built from that same
function - so a fault that reworded the line passed twice. It now checks the
owner's words.

The label cap was never exercised. The role is only printed when the same
employer appears twice in a week, and no fixture had that, so the
342-character title could not reach the text at all. The fixture now applies
twice to one employer.

And the guard against a contact's reply counting as the client's is in two
places - the parser and `record_incoming_sms` - so bending one proved
nothing. The fault bends both, which is what it would take for the rule to be
gone.

### The rest of it

A No shows as a warning on the employer when a new application to them is
started, said at the moment it matters rather than on the record afterwards.
The answer lands on the Jobs tab beside the application, as the client's
words. `client_activity` has one more branch so it is in the activity stream
too, with a chip of its own - and `check-activity-kinds` is in prebuild now,
because a branch added to that view without a kind added to the tab's list is
rows that exist, are counted in "All", and can never be filtered to.

It counts as a contact: one `contact_log` line per message, method Text, keyed
to the message so a provider retry is harmless.

Two things the checks found the moment the tables existed, both of which are
in the owner's own standing rules. `verify_system_account` wanted
`apply_system_read_only` on both new tables. `verify_records_request` wanted
`application_feedback` in the records bundle or on the written list of
exclusions - and it is not an exclusion: what a client said about where they
would work is their own sentence about themselves, so it sits inside
`jobs_applied_for`, beside the application it answers.

`client_activity` and the bundle function were both replaced by dumping their
own definitions and inserting one anchored block, rather than retyping 12,837
and 8,238 characters. The one that answers a legal request is not a thing to
copy by hand.

165 of 165 verify scripts pass.

## 27 November 2026 - the client line leaves GoHighLevel

The practice line 385-406-3432 moves to Twilio: texting, and calls in the
browser. Built on a branch, with the switch on GoHighLevel, so nothing about
what production does changed until the owner moved it.

### The switch is a row, not a deploy

`org_settings.sms_provider` is `ghl` or `twilio` and governs texting and voice
together. The reason it is a setting is the minute after a cutover goes wrong:
somebody has to be able to put it back without waiting twenty minutes for a
build. Admin -> System -> Client line sets it, and refuses a carrier whose
keys are not in the environment - which is the whole value of the screen,
because the alternative is finding out on the client line.

Two layers under it. `lib/text-provider.ts` is the only file that knows there
is more than one carrier; above it `lib/sms.ts` writes the record and asks the
database's permission without knowing which company carries the message;
below it `lib/ghl.ts` and `lib/twilio.ts` each know one company and nothing
about the practice. `check-twilio` asks that of every file under lib/ and
app/ rather than of a list, and the one exception - the portal's own sign-in
code path, which bypasses the recorded door because that door would refuse a
code to somebody who has just typed their own number in - is named with its
reason and listed for removal when the portal is retired.

Every message now records which carrier carried it without a line of sending
code saying so: the column default *is* the switch. A day either side of a
cutover reads message by message.

### What the checks caught that I did not

**`sending` and `receiving` were in neither status list.** Twilio sends both
and `record_text_status` knew neither, and a word it does not know is
deliberately not guessed at - so a text mid-flight would have come back as
"this does not know" and sat on Sent for ever.

**`verify_portal_rls` caught two pairs of functions**, 0392's and 0394's. A
SECURITY DEFINER function a signed-in session can call with no check of who is
calling reads with the practice's authority for somebody who may have none,
and `who_is_calling` is the serious one: it turns a phone number into a
client's name. Both times the obvious fix was wrong - a guard that raises
would have gone into a column default and into `record_call_started`, turning
"this number is not one we hold" into "the call could not be recorded". The
authority went instead of the guard: all four read as the caller now, and the
`coalesce` went with them, because it could not tell "no row" from "not
allowed to look" and would have answered `ghl` with a straight face.

**`verify_records_request` wanted the calls in the bundle** the moment the
table existed, and **`verify_client_documents` wanted the new restricted
category named.** Neither is an exclusion: a record of who rang whom is the
plainest thing a practice holds about somebody, and a voicemail is the
client's own voice asking a question.

**`attachments.source` allowed only 'Staff' or 'Portal', and `category` is a
foreign key.** Both would have raised on the first real voicemail. The
category is 'Phone' rather than 'Twilio' on purpose - a client's record is not
where the practice's choice of supplier gets written down.

**Re-running 0395 reverted 0397.** Create-or-replace means an out-of-order
re-run puts the older version back, which is in the memory notes and happened
anyway: the narrowed transcript trigger was silently replaced by the wide one,
and the verify script said so on the next run.

### What a voicemail is

The brief asked for a contact-log line with `is_real_contact false` and
`direction inbound`. Neither was a column: `is_real_contact` is a function of
the *method*, and there was no direction at all. So a voicemail's method is
'Voicemail', which is not in that function's list and therefore counts
towards nothing - nobody from the practice spoke - and `contact_log.direction`
is new and nullable, where null means what every line written before today
means: ours.

The consequence that mattered is the threads board. A contact-log line reads
there as *the practice having answered*, so a voicemail written naively would
have marked the thread answered by the very thing that needs answering - and
the row would have vanished off the board rather than appearing wrongly on
it, which is the kind of mistake nobody reports. Three of the board's CTEs
had to learn it, not one: `heard` read incoming texts alone and its own
comment said so, `said_on` took the whole contact log, and `seen` would not
have had a row for a voicemail-only client to be wrong about. The rule now: a
contact-log line is the practice's answer **unless nobody from the practice
took part in it**. An answered inbound call still counts, because somebody
spoke.

The board was changed by dumping its own 19,000-character definition and
editing it at six anchors. The records bundle the same way, at one.

### The transcript, and the one place this widens who can read something

A voicemail is read by the path that already reads recordings - an attachment
on the client, a `recordings` row waiting, and the quarter-hourly sweep. Read
on the practice's own account rather than on whoever was on the phones, so
voicemail has a bucket of its own that Admin can raise.

The owner's rule of 14 November is that a transcript never leaves the
recording, because it is a machine's record of an hour of somebody talking
about their own life. A voicemail is the narrow exception and it is now stated
rather than true by accident: as first written the trigger fired for any
recording a call pointed at, which was *narrow by consequence*, and a later
change pointing a call at a meeting recording would have moved an hour of
somebody's life onto their contact log with nothing failing. It asks the
attachment what kind of recording it is, and the verify script asserts both
halves.

So the audio is restricted, like any audio, and the words are not: the
transcript goes on the contact-log line where anybody who can see the client
can read it. That is a widening, and it is written down in 0399 rather than
discovered - a voicemail has to reach the board as something somebody can act
on, and "a message, not read yet" is a row somebody has to go and open.

### Calls in the browser

A token per member of staff with the staff id as its identity, because a call
answered by "reception" is a call nobody can be asked about afterwards. Asking
for the token is also how somebody says they are at their desk: one request
every minute rather than two things that can drift apart, and
`voice_presence_seconds()` in the database is how long one answer is trusted
for - when the browser's interval and the TwiML's window disagree, the symptom
is a caller ringing an empty desk, which reads as a broken telephone rather
than a mistuned number.

The SDK is a hundred kilobytes and loads only after a seat has been told it
may take calls. The microphone is asked for when somebody presses Answer and
not before: a permission prompt on page load is how somebody clicks Block
once and cannot answer the telephone for a week.

`/api/twilio` is in the middleware's public paths as a prefix, which is the
one thing that file's own comment says not to do - "a future API route that
forgets to authorize should be caught by this gate rather than quietly exposed
by it". So the gate moved into `check-voice`: every route under the prefix
either proves a Twilio signature or requires a session, and the one with a
session is named.

### The signature is the half that cannot be tested by using it

A wrong scheme either refuses every client's reply, which looks like a quiet
carrier, or accepts anybody's, which looks like nothing at all. It is a pure
module with no imports and no environment, run against Twilio's own published
worked example and against eleven requests built to fail.

Three of the forty faults were about the assertions rather than the code, and
two of those are the same mistake the repository has made before. The ordering
assertion took the index of "readSignedWebhook", which is in the import on
line three, so a route that read the body first and proved it afterwards
passed. A fault written with `\n` never applied to a CRLF file, and a fault
that never applies looks exactly like a check that cannot fail. And the
"unreadable switch refuses" assertion grepped for a sentence, so a fault that
added a fallback *above* the refusal passed with the words still in the file,
in a branch nothing could reach - which is why that rule is now its own
importless module the check runs over seven answers.

Two more were weak fixtures. The caller-ordering rule was asked of a number
only one person held, so reversing the order changed nothing; the database
refuses a contact on the number a client is texted at, so the fixture now uses
another client's relative on that number, which is the case the rule exists
for. And the "no screen writes a call" fault dropped a restrictive policy that
was never the thing refusing - `voice_calls` has no permissive insert policy
at all - so the fault had to open the door properly before the assertion could
fail.

40 faults put back, 40 caught: 11 on the texting half, 16 on calls, 13 on the
database. 64 checks in prebuild. 166 of 167 verify scripts pass; the one that
does not is `verify_billing_overview`, which this branch does not touch and
which fails on real data.

### Two rulings on it, the same evening

**Whose desk rings is a setting too.** `voice_mode` is `off`, `admin` or
`all`, default `off`, and it is one `case` inside `staff_on_the_phones` - the
one place that already decides whose browser to ring. Nothing else needed to
know: the token route refuses a token to anybody that function does not list,
so a seat outside the mode is handed no telephone and the panel draws nothing.
A second place deciding would be a seat that gets a token and never rings,
which looks like a broken telephone rather than a setting.

An unreadable mode falls back to `off`, and that is *not* the reasoning the
carrier switch uses. There a failed read refuses the send, because a default
would text a client from whichever number the practice is not using. Here the
harm runs one way only - a desk ringing when it should not is a client call
answered by somebody who should not have it, and a desk not ringing is a
voicemail - so this one falls back to silence on purpose.

**A voicemail's words, twice over.** The owner's second ruling was that
transcripts never appear in reports or exports and that a records request
carries the call row and the audio, not the transcript line twice. Both were
true risks rather than theoretical ones.

The monthly report and the period report read `contact_log.outcome` straight
into a document that goes to a counselor at USOR, so a client's voicemail
would have been quoted in their own monthly report. Both now exclude the two
methods whose words a machine writes, which is a fifth list in
`lib/contact-methods.ts` and deliberately not derived from the other four:
"not a real contact" leaves out a dozen things that do belong in a report.
Nothing is lost from any report ever produced, because both methods were
created the same day and no line on file carries either.

And the bundle carried the words twice - in `recordings`, where every reading
has lived since 0344, and in `counselor_contacts`, which hands over the whole
contact-log row. 0402 took them out of the new `calls` section and 0404 takes
them out of the contact-log row, so a client who asks for everything gets the
fact of the call, the recording, their own words and the line saying a message
was left. Once each.

### And a bug the new assertion found

`client_threads_board` compared `hd.at::date` - the **UTC** day a message
arrived - against `contact_log.date`, which is the practice's own local day.
Utah is seven hours behind, so from five in the evening the message's day was
already tomorrow and nothing the practice did that day could count as an
answer. A client who rang at ten past five, was rung back at half past and had
the call logged, stayed on the board as needing a reply until the next day.

It errs the safe way - a row that has been answered rather than one that has
not - which is why nobody reported it, and it is older than any of this: it
affects texts exactly as much, and the voicemail fixture is only what found
it, at 17:21 on 27 November. 0403 compares the practice's day with the
practice's day, which is what the owner's rule said all along. **It changes
what the board shows:** rows answered in the evening of the day they arrived
stop appearing under "Needs a reply".

Three more of the assertions were wrong rather than the code. Two bends
written with `\n` stopped applying the moment the files went through git and
came back with CRLF - the second time in one session, so the fault runner
normalises line endings now rather than each bend remembering to. And the
report rule looked for `NOT_IN_REPORTS_FILTER` anywhere in the file, which the
import line satisfies, so deleting the `.not()` and leaving the import behind
passed: the third time in one session that a check looked for a word instead
of a call.

One other thing worth writing down, because it cost an hour:
`check-unbounded-reads` walks a method chain to the first comma at bracket
depth zero and does not skip comments, so a comma inside a `//` comment in the
middle of a query makes every filter after it invisible. It reported
`lib/report.ts` as an unbounded read of `contact_log` because of a comma in a
sentence about voicemail. The comment moved above the chain, and the trap is
now written in the check.

57 faults put back, 57 caught. 65 checks in prebuild. 166 of 167 verify
scripts pass.

## One engine for what needs doing (Phase A)

Six things answered "what needs doing" and none of them asked another:
`client_next_actions` for the record's strip and the texts card,
`clients_board_rows`' own four columns for the Clients board, `lib/needs.ts`
in TypeScript for Home's counters, the `client_next_up` view for My day,
four categories inside `generate_notifications_on` for the bell and the
nightly alerts, and `client_threads_board` for a reply and a fortnight of
silence. Three more answered adjacent questions and stay where they are -
the money queues, the report queue, and message state.

The report asked for before any of this was written is in the session; what
it found, measured over twenty active clients on 27 November 2026:

| | |
|---|---|
| clients with an open task | 11, every one overdue |
| those records saying "Nothing is due for this client" | **4** |
| overdue tasks on active clients the bell raised | 25 |
| ... that `client_next_up` showed on My day | 0, it excludes anything overdue |
| clients quiet to the threads board at 14 days | 3 |
| ... to Home's "Inactive clients" tile at 30 days | 0 |
| meanings of "follow-ups due" | 2 - `contact_log.follow_up` and `lead_matches.follow_up_on` |
| scales a severity could be on | 4 |
| answers to "whose work is this" | 4 |

The owner's ruling: one engine, it returns the union, the board's single cell
shows the highest-severity item, the record lists all of them, and no
consumer suppresses a kind to keep its screen looking the way it looked. A
screen changing is the bug becoming visible.

### What the engine does not decide

`next_steps(p_scope, p_person, p_client)` - three required parameters,
because a defaulted one in this database is a second function granted to
everybody. Twelve kinds, and four of them are delegated rather than restated:

| the rule | where it already lived |
|---|---|
| the authorization sentence | `authorization_attention_for`, which the board and the bell already shared |
| what counts as a form missing | `client_paperwork` |
| a reply, quiet 14+ days, consent missing | `client_threads_board` - CLAUDE.md's rule, including that a reply is a reply on any channel |
| the next appointment | `client_next_up`, which knows a withdrawn Outlook appointment is not one |

A seventh definition written inside the function meant to end six would have
been the joke writing itself. The record's own authorization rule is the one
that goes: it required an end date within thirty days *and* money not yet
invoiced, and said so in different words from the sentence the board and the
bell were already showing - which is exactly what the comment in
`generate_notifications_on` says the shared sentence exists to prevent.

### What changed on screen

Nothing was suppressed and nothing disappeared: **no record lost a line.**

| | before | after |
|---|---|---|
| items on the twenty records | 16 | 57 |
| records saying "Nothing is due" | 11 | **4** |
| records that gained a line | — | 7 |
| records that lost one | — | 0 |
| records that read differently at all | — | 13 of 20 |

By kind, the record's strip before and the engine now: `text` 7 → `reply`
**1**; `task` 0 → **25** across 11 clients; `authorization` 0 → **18** across
11; `quiet` 0 → **3**; `consent` 1 → 2; retention, placement and stability
unchanged at 6, 1 and 1.

The `text` → `reply` fall is the most interesting number in the exercise. The
old rule was "their message is the last one in the thread", which fired for
seven clients. The threads board's rule - they spoke last and nothing
outbound has happened since, **on any channel** - fires for one. Six of the
seven had been answered by a call, an email or a note, and the strip was
telling somebody to reply to a client who had already been replied to. That
is the same finding as the twenty-two text threads in CLAUDE.md, reached from
the other direction.

The board moved the other way on authorizations: its own `attention` fired
for 13 clients where the engine fires for 11, because the board's `live` CTE
admitted every status but Paid and Closed - including Draft, Expired and kept
placeholders - while the bell's never did. Two clients were being shown an
authorization sentence no alert would ever raise.

### Two losses, both deliberate

**The task due date is no longer edited on the board.** The Next step cell
links to where the item is dealt with. A task is edited where tasks are
edited, which is the one-place rule, and C1 will make the cell a button that
starts the fix.

**The bell's addressing changed for two categories.** An overdue task and a
counselor follow-up went to Admin plus the role of whoever held it; the
engine's agreed columns carry a name rather than a staff id, so that role
cannot be resolved from a row. They now go to Admin plus the roles that work
the client. Somebody holding a task on a client who is neither theirs to bill
nor theirs to place stops getting the *bell* for it - and still sees it on
Home and My clients, where scope `'person'` includes every task assigned to
them. The owner was told; it is the only change to who sees what.

### A gap recorded rather than worked around

`client_next_up` is `distinct on (client_id)`, so it holds each client's
soonest item of any kind. An appointment sitting behind a sooner task is
therefore not listed as its own line. The task is listed, so nothing vanishes
from a screen, and the owner settled the appointment source. Fixing the view
would change My day, the phone home screen and the counselor record, none of
which is in this brief.

### Held to it

`verify_one_whats_next` compares the board row against the record's list for
**every** active client - kinds, worst sentence and severity, item by item -
rather than for a sample of twenty, because a rule asked of twenty rows
passes while the twenty-first is wrong. It sets a JWT claim rather than a
session role, because `clients_board_rows` asks `is_active_staff()` and the
engine asks `reader_may_answer()`, and run as the table owner with no claims
the first answers false while the second answers true: the board would have
returned nothing and the comparison would have passed having compared
nothing. It asserts that too.

`check-next-steps` asks the vocabulary of the migrations rather than of a
list kept beside them, because the list beside them is what went stale: the
strip's own `WORD` map covered six of the nine kinds the old function could
return, so a fifth shift rendered the lowercase word "placement" on a
client's record and nobody found out. `kindWord` now sentence-cases a kind
nobody has named, so the worst a new kind can look is plain.

One of the eleven cases is a **must-pass**: the first version of the "nothing
works it out for itself" rule read the word rather than the call and failed
two files whose only mention of the old function is a comment explaining why
it was replaced. A check that forbids writing down what happened is a check
that gets the comments deleted. It strips comments now, and the fault runner
proves a comment may still say it.

11 of 11 cases held. 66 checks in prebuild.

### What the suite said afterwards

0407 went in once the code was live, and then the whole suite ran. Seven
scripts failed on the engine and three on the clock. Two of the seven were
real, and one of them withdrew something already reported to the owner.

**A task's alert goes to the person it is on.** `verify_two_assignments` has
held that since it was written, and it stopped. 0407 addressed an overdue
task and a counselor follow-up to the roles that work the client, because
the seven agreed columns carried a staff *name* and a name is not something
to join staff on. 0408 gives the engine `whose`, the eighth column - the
task's assignee, the logger of a follow-up, the billing seat for billing
work, the job-search seat for job-search work - and the nightly addresses
each alert exactly as it always did. The visibility change reported to the
owner is withdrawn: nothing about who sees what moved. The shape was settled
at seven columns to get an engine working, not to stop it carrying the one
field an alert needs to reach a person.

**Consent is asked of the consent.** `verify_record_centre` said a client
with no texting consent recorded is raised, and it stopped. The engine took
that from `client_threads_board` on the principle that a rule written once
should not be written twice, and it was the wrong source: the board only
sees a client it has something to show for, so a number living on the
client's record that never reached `client_phones` was invisible to it. The
practice's consent rule lives in `sms_consent_events`, and 0409 reads it
there - no consent event at all, and some way to reach them. A client with
no number is still not raised, because a line telling somebody to record
consent for a client with no telephone is a line that teaches people to
ignore the strip.

The other five named things that are gone: `client_next_actions`,
`authorization_ends_on`, the kinds `task_overdue` and `followup_due`, and a
dedupe key whose second field used to be an authorization id. They say the
same rules in the words that are true now, and `verify_clients_board` gained
an assertion it could not make before - that the board's cell is one of the
things the record lists and never a sentence of the board's own.

165 of 168 pass. The three that do not send a text in their fixture and it
was ten to midnight in Utah.

### And one ruling left without a home

`verify_one_meaning` holds the owner's audit of 25 September 2026: each
figure said in the words it means - "not yet earned" for work still to do,
"earned and not yet invoiced" for the record header's own unbilled figure,
and a flat fee never told it is short of hours. That prose lived in
`client_next_actions`.

The engine shows the sentence the board and the bell already shared, and the
money words cannot move into it: the Clients board renders what the engine
returns, and that screen carries no money by a rule older than this one. So
the ruling needs somewhere to live - the Billing section of the record is
the obvious place, which is B3 - and that is the owner's call. Until then
both scripts assert what is still true and raise a PENDING notice naming
what is not, on every run, rather than dropping it quietly.

### Three pushes for one phase, and the code was not the problem

The engine built READY the first time. Both failures were in the checking
machinery, and neither was visible from the machine they were written on.

`scripts/smoke.mjs` read `lib/needs.ts` to learn which lists Home's counters
opened, and `lib/needs.ts` is the file the engine replaced. ENOENT, in CI,
against production, after the push - CLAUDE.md's warning about a check
outside prebuild, arriving on time. It reads the vocabulary now.

Then the rule written to stop that happening again - every file a script
reads by name exists - failed the next production build, because
`wait-for-deploy.mjs` reads `.env.local`, which is on the developer's
machine and is not in the repository and never will be. A rule true where it
is written and false where it runs, which is the same shape as the check
that compared paths `path.join` spells differently on Linux. It asks about
the trees the repository owns now, and it was proved both ways: with
`.env.local` moved aside, and with a script reading a `lib/` file that is
not there.

## B1 — who pays is a row

28 November 2026. The payer entity, the backfill, and nothing a person can
see yet. Migration 0410, `verify_payers.sql`, 169 of 169 verify scripts, 7 of
7 fault cases.

### What was counted before anything was written

Reported to the owner first, because the backfill changes existing data:

| | |
|---|---|
| clients, not merged away | 84, of which 20 Active |
| with a counselor | 67 — 17 have none |
| with a billing office that resolves | 68 — 16 have none |
| where the office comes from | 67 the counselor's, 1 the referring office |
| authorizations | 180, all on a client that is still there |
| distinct `funding_source` values | 1 — "Utah VR", for all 84 |

So the backfill wrote 89 rank-1 State VR payer rows - the 84 live records and
the 5 that have been merged away, because a record outlives the client it went
into and a records request about one of them should still say who was paying -
and stamped all 180 authorizations with their client's. `effective_from` is
the day each client was created rather than the day of the migration, which
would have claimed 89 payers started on one afternoon.

### Why a table at all

"Who pays" was three copies of one word and a join. The client carries
`funding_source`, which says "Utah VR" for every one of the 84 and therefore
says nothing; the authorization carries its own copy of the same word; and the
office a bill actually goes to is worked out at read time by
`client_billing_office`, from the client's counselor's office, else their
referring office. There was nowhere that said *who the payer is*, and so
nowhere to put a second one.

`rank` is the order they are billed in and rank 1 gets the bill. A partial
unique index allows exactly one *current* rank-1 row per client - current
meaning `effective_to is null` - so the owner's assertion holds by
construction rather than by convention, and a payer that ends is dated out
rather than overwritten.

Two triggers keep it true after the backfill. A new client arrives with their
rank-1 State VR row, so the invariant does not become false the moment
somebody adds a client. And an authorization inserted without a payer takes
its client's current rank-1 one, so the column could be nullable and no
deployed caller had to change - which is what lets this migration go in ahead
of any code.

### Which way the facts flow, and why that is temporary

The counselor and the billing office are edited on the client's record today.
So the payer row *follows* the client - the trigger keeps the current State VR
row's counselor and office in step - rather than the other way round, because
a copy that goes stale is exactly the two-truths problem this brief exists to
end. B3 moves the editing into the Billing section and B5 takes the old route
away; the trigger goes with it and the arrow turns round once there is one
place.

### Medicaid is in the vocabulary and refused elsewhere

The four types are the owner's: State VR, Medicaid, Private, Other. 0226
refuses an HCBS Medicaid *funding source* on a client, an authorization or a
rate, and that refusal is untouched - it reads `funding_source` and does not
read the payer. So a Medicaid payer row could be written today and an
authorization under it would not be refused. That is a gap rather than a rule,
and it is the owner's to settle when the first one is written; nothing to
decide yet, because all 89 rows are State VR. `verify_payers` raises a
`PENDING` notice the day that stops being true, rather than waiting to be
remembered.

### Two bugs, found by scripts about something else

Neither was visible from the feature.

**A merge cannot read a partial unique index.** `merge_clients` moves every
row pointing at the merged-away record onto the one that is kept, and where a
unique key would collide it drops the merged record's row first - the two say
the same thing and the kept record's survives. It found those keys by asking
the catalogue for every unique index on the table, *and only the ones with no
predicate*, which was true of every unique index in this schema until 0410
added two. So the first version of B1 broke every merge: the collision went
unseen, the blind move raised `unique_violation`, and that is not one of the
two errors the merge takes as an answer - so the whole merge failed rather
than one table of it. Four scripts said so at once and not one of them is
about payers: `verify_client_aliases`, `verify_client_corrections`,
`verify_client_merge`, `verify_job_lead_status`. The index's predicate now
comes out of the catalogue with it and is applied to both sides, so a
collision among the rows a predicate admits is a collision like any other, and
a payer that has been dated out moves across as the history it is.

**Refiling onto the right person is not an error.** The first version of the
authorization trigger saw a payer belonging to another client and refused the
write. It could not tell "somebody named the wrong payer" from "this
authorization has been moved to the person it is actually for", and the second
is routine - `verify_filing_by_filename` caught it, a script about reading a
name off a document. An authorization that changes client now takes its new
client's payer with it. The refusal stays for the first case, where it is
unreachable by anything deployed, because nothing live names the column.

Both were proved the way the house prefers: the fault put back, the script
watched failing, the fix watched making it pass. The seven standing fault
cases are in the session's scratch and each one was confirmed to be caught -
including two that at first were not, and said so: dropping one of the two
unique indexes proved nothing because the other one covers rank 1 as well,
and nulling an authorization's payer proved nothing because the trigger
refills it on update too. A fault that never applied looks exactly like a
check that cannot fail.

### What it is not yet

No screen changed. There is no insert, update or delete policy on `payers` for
a signed-in person and no function to write one: the only writer is the
trigger. The door a person uses arrives with the Billing section in B3, as a
function, for the same reason every other write in this schema is one.

### Medicaid is one rule, read from the payer

Settled by the owner on 28 November 2026, the day B1 went live, and built the
same day. Migration 0411, a setting on Admin → System,
`scripts/check-medicaid-gate.mjs` in prebuild, 169 of 169 verify scripts, 7 of
7 fault cases on the check and 5 on the rule.

B1 reported a gap and the ruling closed it: **the payer is the truth, not
`funding_source`.** There is one rule - no Medicaid work in this CRM - it is
written once, and it is read from the payer. Until Medicaid is deliberately
switched on, a payer of type Medicaid is refused exactly as 0226 refused the
funding source. When it is switched on, that refusal retires and the
payer-type rule is the only gate.

The switch is `Admin → System → Medicaid payers`, off by default.

### Why the refusal had to come off the check constraints

0226 is not a tidiness rule. The practice is a Medicaid / DSPD waiver provider
and therefore a HIPAA covered entity; it is a hybrid entity, the waiver work
is the covered component, its records live in CareSmartz360 under a business
associate agreement, and this CRM is outside that component **only while no
waiver client's record is kept here**. So the day that changes is a decision
about what this database is, and it is the owner's to take on a screen with
the sentence in front of him - not a migration somebody runs.

A check constraint cannot read a setting, so three constraints that refuse a
word could never retire on a switch. They are replaced by one trigger
function, which all four tables holding the word call with the column, the
word and the sentence a person reads - so the rule exists once and switching
the setting retires all four together, which is what "written once" has to
mean to be worth saying.

Two things were kept rather than simplified. The vocabulary stays closed:
'HCBS Medicaid' is added back to the list of words each column may hold and
the trigger is what refuses it, because a column that would take any string
at all is a looser rule than the one being replaced. And the refusal raises a
**check violation** - the SQLSTATE the dropped constraints raised - so
`verify_usor_funding_only`, which has caught this since October, caught it
unchanged without being rewritten to expect a new error.

The gate is granted to nobody with a session. It is a definer, because the
triggers must see the row whatever the person asking may see, and a definer
granted to `authenticated` has to check who is calling - which this one
cannot, since the check it would make is `is_active_staff()` and inside a
trigger there is no session to pass it, so the gate would answer no to
everybody and refuse every write. Nothing with a session needs it: the
triggers are definers themselves and the screen reads the column.
`verify_portal_rls` asked that of the catalogue the moment the function
existed, and was right to.

### The check, and the three faults it let through at first

`check-medicaid-gate` asks the half no SQL can see: that the gate is written
once, that every table holding the word is wired to it, that no later
migration quietly restates the old list, and that the screen the refusal
names exists, reads the setting and renders the switch. The tables are read
off `lib/database.types.ts` rather than from a list of four names, because a
roster is the thing that goes stale - a fifth table with a `funding_source`
column arrives at this check on its own.

Three of its seven faults passed the first time, all three the same mistake -
a question asked merely near the rule:

- the gate's name was looked for in the whole migration, and that migration
  also *defines* the gate, so a refusal that had stopped calling it still
  matched its own `create` line. It reads that function's body now.
- the page was searched for `medicaid_payers`, which the TypeScript cast
  `{ medicaid_payers?: boolean }` answers while the column has been taken out
  of the query. It reads the select list now.
- the page was searched for `MedicaidForm`, which an unused `import` answers.
  It looks for the JSX tag now.

Each was found by putting the fault back and watching the check pass anyway,
which is the only way any of the three would have been found.

### What is deliberately not done

Turning the switch on permits Medicaid in the database and on a payer row. It
does not add 'HCBS Medicaid' to the three funding sources a screen offers,
and it should not: the payer is the truth now, and `funding_source` is a
legacy word that B3 and B5 deal with. The payer form arriving in B3 offers the
four types with the Medicaid one gated by this setting, which is the place
that choice belongs.

## B2 — the identity rail

28 November 2026, per `docs/design/client-record/01-client-record-overview.png`.
`app/(app)/clients/[id]/rail.tsx`, `scripts/check-client-rail.mjs` in prebuild,
8 of 8 fault cases, 169 of 169 verify scripts. **The tabs are untouched**: the
seven sections are still seven tabs, and the push that replaces them is
announced to the owner first.

### What it replaced

Four lines across the top of every section. The name, the client number, the
USOR id, the funding source, the stage, the job-search seat, the billing seat,
the counselor, the billing office, whether they could be texted and what was
unbilled - a sentence somebody had to read to the end of to find a phone
number, redrawn seven times because it was in the header of all seven tabs.

It is a column now, in the same place on every section, and **nothing in it is
edited**. Every fact is read-only with a link to the one place it is edited,
which is the rule the whole brief turns on. Until B3 moves those fields into
their sections the links point at Profile, because that is where they are
edited today; when the fields move, the links move and nothing else has to.

What is left in the header is the billing seat and the unbilled figure, which
cannot go on the rail: the rail is the shape the Clients board reads, and that
board carries no money by a rule older than this one.

### The address is deliberately not on it

Reading a restricted detail is written to the access log on purpose - the same
reason the intake is opened on request rather than with the tab. A rail that
read it would have logged it on every section somebody opened, which turns the
log into noise and would have told a client who asked that six people read
their address in an afternoon. So the rail links to where it is read, and the
reading is still somebody asking for it. `check-client-rail` asserts the rail
never names that table.

### Found by looking at it rather than by reading it

The check passed and the screen said the counselor twice, a hand's width
apart: Overview's own contact strip carried the counselor, the numbers, the
family contact and the last contact, and the rail now carries two of those on
every section. The point of the rail was never to add a column - it was to
stop those facts being a four-line sentence - and if both survive the record is
longer than it was and nothing has been decided.

So the strip keeps the pair the rail cannot. The numbers come with the button
that rings them, and that is a control, which the rail does not carry by
construction; "last contact" is about the practice rather than about the
person. The counselor and the family contact are gone from it, and the check
grew a rule that says so.

One overlap is left on purpose and is B3's to settle: the number is printed on
the rail as a `tel:` link and again in Overview's call block, because those are
two different things - dialling from your own phone, and ringing through the
practice line so the call is logged.

### The rule the check holds

`check-client-rail` asks four things no SQL can see: the rail edits nothing -
no form, no field, no action, and no server action imported; every fact on it
that is edited somewhere links to that somewhere; it is drawn on every section
rather than on the one it was written for; and nothing else on the record says
the same facts beside it. The sections come from `lib/client-tabs.ts` rather
than a number written here, so a section added without the shell fails rather
than quietly losing the rail.

Eight faults put back, eight caught - including one that was not at first: the
"rail reads the restricted details" fault was written as a comment, and the
check strips comments on purpose, so it proved nothing until it was written as
code.

## B3 — the sections get their names

29 November 2026, per `docs/design/client-record/01-client-record-overview.png`
and the owner's B3 ruling of the same day. **Navigation only**: the record's
seven tabs became the brief's six sections plus Profile, and not one field
moved. The sections are

> Overview · Communication · Job search · Reports · Billing ·
> Notes & documents

with **Profile seventh and temporary**. Its fields go into the sections above
one push at a time, and it disappears with the last of them - which is the
rest of B3, and why this push was split off from it. A navigation change and a
field move landing together would be two things to blame when somebody cannot
find a phone number.

### What changed, and what did not

Dashboard is Overview, Messages is Communication, Jobs is Job search. Those
are three labels; every key, link and bookmark is as it was, because a key is
a word in a URL and no screen says it.

**Notes and Documents are one section.** What somebody wrote about a client
and what was filed on them were two places to look for the same afternoon -
the note saying the resume went out, and the resume. The notes are first in
it, because a note is written most days and a document is filed on the days
there is one, and `?tab=notes` lands on `#notes` rather than at the top: a
link written to "notes" was written to reach a note.

**Reports is a section rather than a button on Documents.** It was already a
page of its own (0260) - a table of months and a card list of weeks - reached
from a ghost button half way down another section. Nothing on it moved. It is
in the strip, and it now draws the same rail beside the same strip, so it is a
section like the other five rather than a screen somebody arrives at and has
to find their way back from. What it still does not carry is the record's
actions and the "what's next" line: those are the record page's, and one click
on the strip is where they are.

### One strip, written once

The record is a `?tab=` for five of its sections and a page of its own for
Reports, so the strip moved out of the page into `record-sections.tsx`. A
strip written out twice is a strip that lists six places on one screen and
five on the other, which is how the sidebar's "Dashboard → Tasks" sentences
survived two regroupings. `check-screens` allows the tab class in that one
component now, rather than in the record's page.

The rail did the same thing in the other direction: the record page holds
every fact the rail shows and passes them in, and Reports holds none of them,
so `rail-for.tsx` reads them there - the same columns, through the same
policies, and not one restricted detail. `check-client-rail` counts the
sections in two halves now: the five the record draws inside its shell, and
every section with a page of its own, which has to draw the rail itself.

### The names in the copy, swept with the names on screen

Fourteen files sent somebody to "the Documents tab", "the Notes tab" or "the
Messages tab" - a help line, an empty state, two back arrows, a sentence under
the paperwork strip, and the SOPs' "where does this go" table. They say the
section's name now.

`check-record-sections` holds all of it: the brief's names in the brief's
order, written out rather than read from the file it is checking; every
section opening something of its own; the strip drawn from the one component;
and no copy naming a section by a name it no longer has. A **comment** may
still say what a section used to be called - that is the house style, and the
must-pass case proves it.

9 of 9 fault cases held, and one of them only after the rule was rewritten:
"?tab=reports lands on the record's front" was asked as *does the page mention
`sectionWithPath`*, and a fault that replaced the call with `null` left the
import behind and passed. It asks what the record does with the answer now.
The three rules `check-client-rail` gained held 3 of 3.

**69 checks in prebuild.**

### And the link the database writes (0412)

`next_steps` writes the row's link as well as its sentence, so the counselor
follow-up pointed at `?tab=notes` - in 0405/0408/0409 rather than in the code.
It redirected correctly, and a redirect is for bookmarks rather than for our
own links.

It went in **after 8f2a014 was live and its checks had passed**, not before:
on the old code `?tab=documents#notes` opens Documents, which had no notes on
it, so the one line telling somebody to ring a counselor back would have
pointed at a filing cabinet. The declaration says so, in the line
`check-migrations` reads.

The list of what else to change was asked of the database rather than of the
migration files, which hold every version there has ever been:
`pg_get_functiondef` across `public` for `?tab=`. One function writes a client
tab that moved; the rest name dashboard, jobs, profile, messages, billing, the
billing tax tab and the texts inbox, and are left alone. The definition was
dumped live and spliced, so nothing else about the engine changed, and
`CREATE OR REPLACE` kept its grants.

169 of 169 verify scripts pass.

## B3 — Overview, and the sheet the rail edits

29 November 2026. The first of the six section pushes. What moved: the
identity fields off Profile and onto a sheet of the rail's own, the client's
number into one control, and Overview's contact strip into a tile.

### A field is edited in one place, and now it is checked

`updateClient` wrote every column it knew about from whatever the form sent.
That was harmless while there was one form with every field on it, and it is a
data-loss bug the moment there are two: a sheet carrying nine fields through a
writer that writes twenty blanks the other eleven on every save. So **a form
declares what it carries** and the action writes those and no others, and
`scripts/check-one-place.mjs` asks that no two forms ever declare the same
field. That is the brief's rule - a fact is edited in exactly one section -
made mechanical, and it is what the five remaining pushes move fields under.

### The bug that was already there

Saving the Details card with "Show more details" collapsed **wiped the
caseload, the schedule, the target jobs, the WSA tier and the WSA dates**. The
fields were unmounted until somebody pressed the toggle, a form sends the
boxes that are mounted, and the writer wrote every column from whatever
arrived - so a staff member correcting a funding source silently emptied five
fields they could not see. It had been true since the card was written, and no
check could see it, because the inputs are right there in the file.

Found by saving the card on the ZZ fixture and reading the row back, which is
the only way it could have been found. The fields are hidden now rather than
unmounted, and `check-one-place` fails a declared field that sits inside a JSX
conditional. Both halves were proved on the fixture: before the fix a
collapsed save blanked four armed values, after it the same save kept them.

### The number is one control

The owner's ruling of 29 November: on a desktop the rail's number opens the
softphone, where the call goes through the practice line and is logged against
the record; on a phone it is a `tel:` link, because there is no softphone to
open. Both are in the markup and the screen picks, because which one a person
is holding is not something a server can know. Overview's click-to-call block
is gone with the rest of its contact strip - `check-client-rail` now fails a
`<Dial` or a `tel:` anywhere in Overview's own components.

What was left of that strip was one fact, when somebody last got hold of them,
and it is a tile among the others now, linking to Communication. The tiles
also stopped sending anybody to Documents for this month's report: Reports is
a section.

### The sheet

`?edit=identity` opens over whichever section somebody is on and closes back
onto it, so correcting a phone number on the way to writing a note does not
lose the note. It carries the name, the agency id, the gender, the phone, the
email, the unit, where they will work and the job-search alias; beside it, the
restricted details and the numbers and contacts, which moved off Profile
unchanged.

**The box the database has asked for since 0314 is finally on the record**: a
client with no number has to say why, and until now the only form that asked
was the one that takes a client on. Clearing a number anywhere else met a
refusal with no field to answer it.

And the access log says something truer. `read_client_private` writes a line
every time it is called, and it was called on every Profile open - so checking
a phone number recorded that somebody had read the client's address. It is
called when the sheet opens now, which is somebody actually asking for it.

### What is left on Profile

The funding source, community employment, the status, the two seats, the
counselor, the referring office, the caseload, the schedule, the WSA tier and
dates, the target jobs - and the stage, the paperwork, the intake, the change
history, the texting panel and the portal. They leave in the four pushes
after this one, and Profile goes with the last of them.

9 of 9 fault cases held on `check-one-place`, 6 of 6 on `check-client-rail`.
**70 checks in prebuild.**

## What the collapsed save emptied, put back (0413)

29 November 2026, on the owner's instruction after the report.

**Twenty-six values, nine clients, nine saves, two staff, 23 October to 6
November.** Seven schedules, six target jobs, six WSA paid dates, three WSA
tiers, three WSA completed dates, one WSA submitted. No caseload. Every one of
them was emptied in a save that emptied two or more of the five at once, and
twenty-four were in a save that also changed something else - the field the
person had opened the card to change. **Not one was cleared on its own**,
which is what says this was the bug rather than somebody's decision.

### The migration carries no client data

It reads the log. For each of the seven fields it takes the last change the
log recorded, and where that change emptied a value which is **still** empty,
it writes the value back - so a value somebody has typed since is left alone
rather than overwritten by a stale copy, and no client, no id and no value is
written into the repository. Asking the log rather than carrying a list is the
same rule as everywhere else here: ask the rule, not the roster.

Each write goes through the change log with
`reason = 'restored after collapsed-save loss, 2026-11-29'`, so the record
says what was put back and why, and the restore is as auditable as the loss.

**It went in after 197a00b was live and green**, not before. On the code
before it, the next Details save would have emptied them again.

### What the verification asks

`verify_restored_fields.sql`, and the second half matters as much as the
first: a restore that put a value where it had never been, or over something
somebody typed since, would be a second loss wearing the clothes of a fix.

  1. **Nothing the log says was emptied is still empty** - asked as the rule
     rather than as the number 26, which would pass the day somebody empties a
     twenty-seventh.
  2. The restore touched **only those seven fields**, and every one of its
     writes filled an empty field rather than changing a full one.
  3. **Every restored value is the one the log recorded before it went** - the
     assertion a value put on the wrong client cannot survive.
  4. The fault: empty one again, and rule 1 finds it.

It was proved before it was applied, by running the migration and the
verification inside one transaction and rolling it back: 26 restored, four
assertions green, nothing kept.

### The seventeen days the log does not cover

The collapsing toggle landed on **5 October** (`55c7f9b`); the log's first
client row is **22 October**. The same loss in between left no trace - except
that the September import did, and the workbook it read is still on the
owner's machine, so the question could be asked from the other end: which
fields did the import fill that are empty now with no logged emptying?

**None.** All 74 clients that carry a `legacy_id` matched the snapshot, and
every one of their fields that the import filled and that is blank today is
already in the 26. Fifteen of the 26 are import-era values; the other eleven
were typed after it.

What is left is **7 clients added after the import and before the log began**,
with 44 blank field-slots among the seven fields and no earlier record of them
anywhere in the database. They are named in the owner's file, and they close
from intake paperwork or not at all. Eight more clients were added after the
log began and are covered by it.

The five other audit-shaped tables were checked and hold no client field
values: `access_log`, `client_stage_history`, `job_status_history`,
`staff_record_changes`, `contact_log`, `mail_log`.

## B3 — Communication, and the gear

29 November 2026, per `docs/design/client-record/02-communication.png`. The
second section push.

### One timeline, every channel

A text, a call, a voicemail and an email are the same conversation with the
same person, and they were in four places: the texts in a thread on this
section, the calls inside notes, the mail on Overview, the voicemails among
the documents. Somebody asking "when did we last get hold of them, and what
was said" read four screens and held the order in their head.

They are one table now, newest first, with a channel filter. It reads
`client_activity` narrowed to the kinds that are a conversation with the
client. Staff notes are **not** among them: a note is what we wrote about a
client rather than what we said to them, and it lives in Notes & documents.

**Nothing on the section decides whether a reply is owed.** That question has
one answer and it is `client_threads_board`'s - the rule CLAUDE.md records
after three screens gave three different numbers for it. The tile reads the
board's row for this client; the timeline says what happened and lets the
reader judge.

The bubbles went with it. The box to answer from stayed, and everything about
sending stayed with the box: the consent gate, the templates, the 8am-9pm
window and the texts waiting for it. What the thread drew and the timeline now
draws is the same words, which is why there is one of them.

### Consent is a setting, not a message

The owner's correction of 28 November: texting consent is a setting with a
legal record behind it - the number, the date, the staff member, how it was
given - and it is edited in Preferences. So **the gear is on the rail**, the
consent panel is behind it, and it is off Profile. Communication shows the
state read-only on a tile that says where it changes.

The panel gave up its list of the last eight texts at the same time. Those
texts are on the timeline, and keeping both would have been the same words on
two screens - so the things the list carried that the timeline did not came
across with it: whether the provider delivered it, the picture that came with
it, and the button that sends a refused one again. `check-text-rows` then
caught what the move had missed - the timeline was naming the sender its own
way - and it uses `senderOf` now, which is the rule the Inbox uses.

### Two faults the work found

**Communication never drew the sheets.** Each section renders one `{overlay}`
and that is how a sheet opens over it; Communication had never had one, so
"Send report" from that section had opened nothing since the dialog was
written, and the gear would have been the second thing there to do nothing.
`check-record-sections` counts overlays against sections now.

**A regex with a backspace in it.** Three of the new check's rules were
written through a Python patch script, and `\b` in a non-raw Python string is
a backspace character, not a word boundary - so `/<TextingPanel\b/` became a
pattern that could never match and the rule reported "edited in 0 places".
It is in the memory notes for this repository and it still happened.

### What the checks ask now

`check-one-place` gained the consent rules: the panel that edits it exists
once, in the Preferences sheet; the gear on the rail is the way there; and
Communication shows the state without a control and says where it changes.
4 of 4 fault cases held, and 9 of 9 on the field rules.
`check-record-sections` gained the overlay rule. **70 checks in prebuild.**

## B3 — Job search

29 November 2026. The third section push, and a small one: three fields move
and nothing else changes.

**What this client is looking for, and who is looking with them.** The target
jobs, the hours they can work and the job-search seat were on the Details
card, which is a card about who somebody is. They are read every day by the
person logging an application and by the Job search board, which draws the
same three under "Looking for" - one place, two views, as the brief's landing
mock-up puts it - and they were edited on a screen nobody doing a job search
had a reason to open.

The billing seat stayed where it is. Two people work a client (0121): the one
who runs the search and the one who bills, and the second is Billing's, which
is the push after next.

The rail's seat line links here now, because this is where that seat is set.

`check-one-place` earned its keep on the first run of this push: the three
fields were taken out of the Details card's declaration and left in its
markup, and the check failed with "shows assigned_staff_id, schedule,
target_jobs and does not declare it, so those edits are dropped in silence" -
which is exactly the bug it was written for, three pushes after it was
written.

### The Details card is nearly empty now

What is left on it: the funding source, community employment, the status, the
billing seat, the counselor, the referring office, the caseload and the WSA
tier and dates. Billing takes most of that in its own push; the rest goes with
Profile.

### One thing to settle

"Will work in" - `preferred_locations` - went to the identity sheet with the
address and the numbers, because that is where the approved mapping put it.
Reading the Job search landing mock-up again, it belongs with the target jobs
and the schedule: "Warehouse · days · bus ≤45 min" is one answer to one
question. It is the owner's to move, so it has not been moved.

## B3 — Reports, and where the looking is written down

30 November 2026. The fourth section push.

### Every report in one section

Notes & documents carried a **Progress reports** block: a heading, the list of
reports emailed to the counselor, a button to send one and a link to the
Reports screen. So a person asking "has this month's report gone?" could
answer it in two places, and the two lists were not the same list - the one on
Documents reads the contact log ("a report was emailed, by whom, when"), and
the one on Reports reads what the scheduler drafted, confirmed and signed.

They are one section now. **Sent to the counselor** sits under the weeks and
above the months, and the Send report button is there with it. Notes &
documents keeps the filing cabinet: the recordings, the USOR forms and the
files.

The dialog came with it, which meant `ReportTab` had to stop taking a tab key.
It takes **the href it was opened from** - a section of the record on one
screen, a page of its own on the other - and composes its own links with
`URLSearchParams`, because `check-nav` refuses a `&` appended to something
that may carry no query. That rule is there because eighty rows of the
document queue once answered 404 for exactly that reason, and it caught this
within a minute of the change.

### Where somebody will work

`preferred_locations` - "Will work in" - moved from the identity sheet to Job
search, on the owner's instruction of 30 November. An address is where
somebody lives; this is how far they will travel for work, which is the same
question as what work they want and when they can do it. The Job search board
draws all four under "Looking for".

### A note about the dev server, not the code

The Reports section threw `Cannot read properties of undefined (reading
'call')` in the browser while this was being looked at, pointing at the rail's
dial button. It was the service worker and a cleared `.next` serving chunks
from different builds: the same URL answered 200 with the whole page through
`curl`, and a reload with the worker unregistered drew it correctly. It is the
third time this session that the service worker has made a working page look
broken, and it is in the memory notes for this repository now.

## B3 — Billing, and the words the money is said in

30 November 2026. The fifth section push, and the one the 25 September ruling
was waiting for.

### Each figure said in the words it means

The owner's audit of 25 September 2026 found the same money described three
ways on three screens - "unbilled", "outstanding", "owed" - none of them
saying which of the two gaps it meant. There are two, and they are different
jobs of work:

  **not yet earned** - authorized, the work has not happened. Nobody can
  invoice it and nobody is late.
  **earned and not yet invoiced** - the work is done and no invoice has gone
  out. Somebody's job today.
  **invoiced and not yet paid** - gone out, not come back.

`authorization_economics` has carried the first two since 0045, as `committed`
and `unbilled`. What was missing was one place for the words, and for three
weeks there was none: the ruling lived in the prose of `client_next_actions`,
the one-engine phase removed that function, and **both verify scripts raised a
PENDING notice on every run** saying the wording had nowhere to live.

It lives in `lib/money-words.ts` now, the Billing section shows all three
figures in those words, and the record's header chip says "earned and not yet
invoiced" instead of "unbilled". **Both PENDING notices are gone**, replaced
by a line saying where the wording went; what stays in SQL is the half a
screen cannot be asked - the figures themselves, and that a flat fee is never
told it is short of hours.

`check-money-words` found two screens already writing those words by hand -
the Billing board's group note and Admin → Money's three stat labels, which
said "authorized, not yet earned" and "earned, not yet invoiced". They take
the constants now, so the practice has one wording for each figure across
three screens, which is what the audit asked for.

4 of 4 fault cases held, and the fault runner gained a rule of its own after
it reported HELD four times on a check that was crashing: **it asks the check
on clean code first**, because a check that cannot run fails every fault and
proves nothing.

### What moved

Billing takes the fields the billing seat reads: the billing staff member,
the counselor, the referring office, the caseload and the WSA tier and its
three dates. **The funding source came read-only**, because who pays is a row
now (0410) and the payer's type is what the funding source means. A box for
it here would be a second answer to the same question.

**Payers on this client** is the first screen B1's table has had. Read-only:
a second payer is a decision with money behind it, Medicaid payers are
refused until the owner switches them on (0411), and a form offering a type
the database refuses would teach people to ignore the refusal.

### The Details card is two fields

Community employment and the status. CE goes to Notes & documents in the next
push and the status is the Board's, so what is left of Profile after that is
the stage, the paperwork, the intake, the change history, the portal and
Delete - and B5 takes the card itself.

**71 checks in prebuild.**

## B3 — Notes & documents

30 November 2026. The sixth and last section push before Profile goes.

Community employment, the intake record and this record's change history move
off Profile. All three were there for the same reason: **Profile was where
everything went that had nowhere else**. CE came in with the import and had no
screen at all until the owner's unlock of 14 October, when it joined a card
about who somebody is; the intake and the change log sat beside it.

The intake is still opened on request rather than drawn with the section,
which is the point of reading it through the function that writes the access
log - somebody opening Notes & documents to find a letter should not record
that they read the client's accommodations. Its address moved with it, from
`?tab=profile&intake=1` to `?tab=documents&intake=1`.

The Details card is one field now - the status, which is the Board's. What is
left of Profile is the stage control, the stage history, the paperwork strip,
the portal and Delete, and **B5 takes the card and the section together**.

## B5, the half that needed no decision

30 November 2026. Profile gives up three things that were duplicates or dead.

**The stage control was a second door.** The Clients board has all three
halves of that rule for every role - an Admin moves, anybody else asks, an
Admin decides (0372) - and the record had its own copy, with its own reason
field and its own employer and start-date questions for a Job Placement move
(0374). Two doors into one rule is what this brief exists to remove, so the
record's copy is gone. Its history is a reading, and readings about this
record live together: it is on Notes & documents now, collapsed, beside what
has changed.

**And a strip nobody drew.** Profile's paperwork summary linked to
`?tab=billing#paperwork`. That anchor stopped existing on 7 October 2026,
when "Billing is two tabs, and the authorization is the screen" (b652652)
replaced the strip with the sentence that each authorization carries its own
forms, files, submission checklist and payment. **The link has landed nowhere
for eight weeks, and `PaperworkStrip` has been imported by the record and
rendered by nobody for the same eight weeks.** Both are deleted. The
per-authorization checklist does the job and always did.

Found while reading what was left on Profile before removing it - which is
the argument for doing B5 by reading rather than by deleting the file.

### What Profile still holds, and why it is still there

The import-review alert, the status, and Delete this client. The approved
mapping sends the first and the last to "Admin" and the status to the Board,
and neither of those places exists in the shape the mapping implies: the
Board has no status control, and "Admin" is a hub of twelve screens, none of
them about one client. Three questions for the owner, and B5 finishes when
they are answered.

## B5 — Profile is gone, and Admin is Admin's

30 November 2026. The owner's two rulings, and the end of the brief's B half.

**The seventh section is Admin, and only Admin is shown it.** It holds what
Profile had left: the note the import left on a record - shown and not edited,
because the import writes it and nothing else does - and Delete this client.

Two things have to be true of a section like that, and the second is the one
that matters: it is **not in the strip** for anybody else, and the record
**refuses the address** to anybody else. A section hidden from the strip and
served to whoever types its address is not hidden at all.
`check-record-sections` asks both, and both were read off a running server:
as Admin the strip has seven entries and `?tab=admin` draws; as Job Search the
strip has six and `?tab=admin` redirects to the record's front.

**The status is the board's.** Stage and status are one question asked twice -
where is this client, and are they still with us - so they are answered in the
same cell, by Admin, through `updateClient` declaring the one field it
carries. The board reads each client's status from the list the page already
has rather than changing `clients_board_rows`' return type, which would have
meant dropping and regranting a function for one column.

### What was deleted

`DetailsForm` (65 lines) had nothing left once the status moved.
`StageControl` (98 lines) was a second door to a rule the board already has
three halves of. `PaperworkStrip` (a file) had been imported and drawn by
nobody since 7 October. The record is six sections, a rail, three sheets and
no card that exists because nothing else would have it.

### Where the old addresses go

`?tab=profile` and the older `?tab=overview` land on the record with the
identity sheet open, because a link to Profile wanted the client's details and
that is where they are edited. Five links that still named Profile were
pointed at where their field went: the consent screen to the gear, the rail's
counselor to Billing, the report's "no counselor email" to Billing, a weekly
update to Communication, and the nightly "no number and no reason" alert to
the identity sheet, which is the only screen that has ever offered the box
that answers it.

### The rule, at the end of the B half

Every field of a client is edited in exactly one place: 23 of them across five
forms, each declaring what it carries, with the action writing what was
declared and nothing else. `check-one-place` has asked that of every push
since Overview and it caught three of my own mistakes on the way.

**71 checks in prebuild.** Fault cases: 9 of 9 on one-place, 9 of 9 on
sections, 6 of 6 on the rail, 4 of 4 on consent, 4 of 4 on the money words,
4 of 4 on B5's own.

## The deploy check ran out of minutes

30 November 2026. Two checks in a row were cancelled on the smoke job's
ten-minute timeout - `b3c7740` at 10m14s and `92f473e` at 10m12s. One failure
is not a finding and the second is, which is the rule that caught it.

**It is not a hang.** The timestamps in the cancelled run name the cost: two
gaps of **247 and 218 seconds**, and both are role sweeps - the stretch where
one role walks every screen the navigation offers and prints nothing until it
is through. The record went from seven tabs to six sections, a Reports page of
its own and an Admin section this week, each with the rail beside it, so each
role's walk got longer. The runs either side of the first cancellation took
3.8 to 7.3 minutes.

The budget is eighteen minutes now. **A budget that cannot fit the sweep is
not a stricter check - it is no check at all**: a cancelled job opens no
issue, rolls nothing back, and leaves the commit live with no verdict, which
is the one outcome this workflow must not produce. The 25-minute job in the
same file is the precedent for the number.

What it does not do is make anything faster, and a sweep that prints nothing
for four minutes at a time is why this was invisible until it hit the wall.
Timing each screen is the obvious next thing and it is the owner's call.

## The sweep says what it spent

30 November 2026, on the owner's instruction after the budget was raised.

Eighteen minutes bought room, not speed, and the log still could not say where
the time went: a role's sweep prints nothing until it is through, so four
minutes arrived as one gap between two lines. **Every look is timed now**, and
the run ends with three numbers - the total, each role's pass, and the ten
slowest screens with the role that opened them. A look of eight seconds or
more raises a warning on the run page as well, because a screen that takes
nine seconds on every deploy is a screen nobody is timing.

Timed around one look rather than around the wrapper. A screen asked twice is
two looks ten seconds apart, and the ten seconds belong to the rule.

`check-deploy-check` asks four things of it, all without credentials: the
timer exists, the retry wrapper is handed it, `openOnce` is reached from
nowhere else, and the figures are printed. `check-retry`'s two rules about the
wiring were written when the wrapper took `openOnce` directly; they accept the
timer between them now and still refuse a screen read outside the wrapper,
which was proved by putting that fault back.

### The backspace, for the third time today

One of the four faults passed first time. The rule's own regex was
`/<0x08>openOnce\(/` - a backspace where `\b` belonged, written by a Python
patch script where an escaped backslash-b in a non-raw string becomes `chr(8)`. It is in this
repository's memory notes, it has now happened three times in one day, and
each time the fault case is what found it. The check is repaired, and every
`.mjs`, `.ts`, `.tsx` and `.sql` in the tree was searched for the character.
There were no others.

## C1 — a pill that names a fix starts it

30 November 2026. The first of the boards phase.

Three screens drew the engine's answer: the record's strip, the Clients
board's Next step cell, and the list behind Home's counters. All three said a
word for the kind and the sentence the engine wrote, and all three sent the
reader to the screen where the work is done - which is not the same as
starting it.

**The pill is a button where the kind names a fix.** Consent is "Record
consent" and opens the consent capture. A form holding up billing is "Draft
the request" and opens the letter to the counselor, which picks the recipient
off the record and copies the billing office. An unanswered client opens the
thread. Everything else keeps its word and no button, deliberately: "quiet
fourteen days" is a judgement rather than a thing to press.

**One component**, because three screens drawing this themselves is how the
word "stability" reached a client's record in the first place.
`lib/next-steps.ts` holds which kinds have a fix and what each button says,
beside the word each kind is called, so `check-next-steps` runs the lot over
made-up input before every build.

### The fault it found

The engine has told people to record consent at `?tab=profile#texting` since
it was built. **Profile was removed yesterday**, and that address now opens
the identity sheet - the name, the phone, the address - which is not where
consent is recorded and has no `#texting` on it. 0414 points the row at
Preferences, where consent moved on 29 November, and the pill builds the same
address from the kind, so the two agree by construction rather than by
somebody remembering.

5 of 5 fault cases held. One passed first time: the rule accepted any file
that mentioned `ActionPill` anywhere, and the fault left the import in place
while drawing its own chip. It asks who calls `severityClass` now, which is
the thing itself.

## 30 November 2026 — the afternoon the database stopped answering

Staff lost the CRM from about 10:00 Mountain. Statement timeouts every
minute, pg_cron jobs that would not start, token refreshes answering 504, and
a member of staff locked out at 12:53. The owner halted every run against
production — the verify suite mid-run, the sweeps, the screen timing — and
asked what was holding it.

### What it was

Not load, and not ours. Three rows of `pg_stat_activity` had it:

```
Supavisor (auth_query)   waiting LWLock:pg_stat_statements   188s
Supavisor (auth_query)   waiting LWLock:pg_stat_statements   188s
supabase/dashboard       waiting LWLock:pg_stat_statements   158s
postgres_exporter        active on a pg_stat_statements sum  353s
```

`pg_stat_statements` had not been reset since **3 September — 88 days**. Every
read of it had grown to 13–18 seconds, Supabase's own metrics exporter reads
it every minute and the dashboard reads it too, so the readers queued and the
queue never drained. Everything that has to *record* a statement queues
behind the same lock, which is why the symptoms looked unrelated to each
other and unrelated to statistics:

- the two blocked `auth_query` backends **are** the pooler's authentication,
  so nobody could sign in and no token could refresh — that was Marge;
- PostgREST could not finish its schema-cache reload (76 timeouts), so the
  API answered errors even where a connection existed;
- six cron jobs reported "job startup timeout" from 17:45 UTC, because a new
  backend cannot start either.

Of 182 statement timeouts that afternoon, **one** was ours. Connection slots
were never the problem: 23 backends of 60, nine active, nothing idle in
transaction, no blocking locks, and not one application query in the list.

Two things about reading it are worth keeping. A backend waiting on a
lightweight lock **does not honour `statement_timeout`**, so the 5-second
limit the owner asked for was set and simply could not apply to the one read
that mattered — the diagnostic sat 370 seconds and became part of the queue
it was measuring. And `pg_stat_statements` has no time dimension, so "the top
ten since 10:00" does not exist in it: the figures are cumulative since the
reset, and reading them was the jammed operation.

The owner moved the compute from nano to Small and restarted. The restart
cleared it — **55 entries reading in 27 milliseconds**, 0 backends on the
lock, `max_connections` 90 and `shared_buffers` 512MB — so the reset the
report recommended was never needed.

### The two rules it left

**The working day belongs to the practice.** The suite and the sweeps do not
run against production between 7am and 7pm Mountain on a weekday, and a push
in that window waits for the evening, because a push starts a sweep. The jam
was not ours, but the suite and the sweeps were queued behind it and adding
to it while the owner was deciding what to believe.

`scripts/quiet-window.mjs` holds the hours and `check-quiet-window` asks
them — by freezing the clock and running every entry point at both ends of
the day, rather than by reading the source for the name of the rule. It
asserts the deliberate exceptions too: a migration still goes in during the
day (something done on purpose and watched, not a sweep), `ZION_PUSH_ANYWAY`
still gets a fix out, a sweep started by a push still runs because the push
already asked, and nothing in `prebuild` may ask the rule at all — a build
runs inside the deployment, and a build refused for the hour of the day would
make the working day unshippable.

**A check that spends over a minute of the database is reported, not just
run.** Nobody could say what the 91 verify scripts cost that afternoon,
because nothing had ever timed them: the suite printed "ok" and moved on.
`verify-all` now prints what each script spent, names its three slowest, says
out loud anything over 60 seconds, and records the total with the result.
Nothing is refused for being slow — a script that got slower is the evidence.

### Three faults the check found in itself

**`ECONNREFUSED` contains the word REFUSED.** The first version asked whether
an entry point's output contained "REFUSED", so every entry point that failed
to *reach* the database looked like one obeying the rule, and the check
cheerfully reported that the suite would never run at any hour. It asks for
the rule's own sentence now. This is the house failure exactly: a question
asked merely near the rule.

**The laptop is in Mountain time.** Delete `timeZone` from the rule and every
answer on this machine stays right, while every answer on the GitHub runner —
which thinks in UTC — comes out backwards, refusing the evening and
permitting the morning. That fault passed the check until the check started
asking the question again from a child process with `TZ=UTC`, at two instants
where the two zones disagree about whether the practice is open.

**No push ever reaches the sweep.** The gate let through
`GITHUB_EVENT_NAME === "push"`, on the reasoning that a push had already
asked the rule and refusing its check would leave an emergency fix live with
nothing looked at. The reasoning holds; the event does not exist. Vercel
reports the deployment and the report starts the workflow, so `smoke.yml`
fires on `deployment_status` and `workflow_dispatch` and never on a push —
which means the gate would have refused every deploy check in the working
day, the one case it was written to let through, and `ZION_PUSH_ANYWAY=1`
would have put a fix live with no check at all.

The check had asserted it anyway, in both directions: `push` is let through,
`schedule` is refused. Two event names the workflow cannot fire. It reads
`smoke.yml`'s own `on:` block now, asserts that the event the sweep trusts is
one of those triggers, runs the sweep under each of them, and refuses the
rest. Trusting `push` fails it on both counts. 13 of 13 cases hold.

It was found by asking what the deploy check had made of the live commit
before pushing on top of it, which is the answer to a different question:
**nothing**. `ae98710` went out at 10:30, half an hour into the jam, and its
sweep was cancelled on its own 18-minute timeout at 10:50 with 1,094 seconds
spent. A job cancelled on its timeout opens no issue and rolls nothing back,
so production kept serving it and no verdict was ever written. The commit has
been live and unchecked since.

## C2 — columns default per role, saved per person

The Clients list has drawn all twelve of its sortable columns for everybody
since it was built. A Reports seat needs seven of them and a Job Coach needs
six, and neither set is the other's: the twelve were a superset nobody had
ever been asked about. The owner's mock-up says it in four words — "columns
default per role, saved per person" — and puts the standing of the current
set on one line above the table rather than in a toolbar.

For Margaret's role, Reports, the before is every column there is:

    Client · # · Counselor · Office · Billing office · Stage · Staff ·
    Referred · Last activity · Availability · Applied (7d) · Next interview

and the after is the seven that intake and client reports actually work from:

    Client · # · Counselor · Office · Stage · Referred · Last activity

The five that go are the job search's three — availability, what has gone out,
what is booked — and Billing's own office, and the staff assignment. Hiding
Office and Counselor on top of that, as the mock-up draws her doing, leaves
five columns and the line reads *Columns: Margaret's view · Counselor and
Office hidden · change*.

There is no migration. `staff_prefs` has been the per-person key and value
store since 0012, with a policy that lets a staff member read and write their
own rows and nobody else's, so the whole of the security here is a table that
was already enforced and already verified. The saved views, the hints, the
theme and the caseload toggle are all kept the same way.

**Choosing the role's own default removes the row rather than storing a copy
of it.** This is the decision the rest of the design hangs off. A copy is
right on the day it is made and wrong every day after: change what a Job Coach
sees by default next month and every Job Coach who had ever opened the panel
would keep last month's columns, with nothing on screen to say why they are
the only one still looking at Last activity. No row means "whatever my role
sees", which is what somebody is asking for when they press Back to the
default.

The rules are `lib/list-columns.ts` and `check-list-columns` runs them over
made-up input before every build: which columns a role starts with, what a
saved set means when it disagrees with the columns that exist, and when a
choice is kept rather than removed. The screen decides nothing — it asks
`columnsFor`, and the save asks `columnsToStore`, because a decision made
inside a server action is a decision that can only be read.

### What the faults found

Two of the first twelve passed anyway, and both were the same fault in the
check rather than in the code: **the thing being asserted could not fail.**
The defaults are put through the table's declared order on the way in, and
that filter silently drops anything it does not recognise — so a typo in a
default produces a role quietly missing a column, not a broken one, and an
assertion reading the finished defaults sees nothing wrong. It reads the
lists as they are written now. The same filter made "nothing unknown is ever
written" unfailable, and a second `filter(isColumn)` in front of it was a
guard that could never fire; the guard came out and the assertion aims at the
one that does the work.

A third fault was found by writing the check rather than by injecting
anything. The line above the table measured what was hidden against all
twelve columns, so a Reports seat who had changed nothing was told "5 columns
hidden" — true, and about the product rather than about them. The mock-up
names two columns, which is only possible against the role's own default.
Measured there, somebody on their default is told nothing at all, because
nothing has been hidden.

13 of 13 fault cases held. 71 of 80 check scripts run in prebuild.

## C3 — the + finds the client by typing

"One + everywhere" turned out to be already true: the "+" is rendered by the
app layout, so every screen under it has had one since it was built. What was
not true was the second half. The "+" asked for the client with a `<select>`
of every client there is — fine at sixty-three, a scroll at two hundred, and
the wrong shape for a box whose whole purpose is catching the thing somebody
would otherwise forget between the car and the desk. The mock-up types three
letters and picks the name out of four.

The matching is `matchClients` in `lib/quick-add.ts`, which is where
`check-quick-add` can run it over made-up names rather than over the
practice's. The cases that matter are the ones nobody tries by hand: the
untyped state offers the first few, because an empty box with no list under
it reads as broken; capitals are ignored, so a name typed in a hurry still
finds somebody; a query matching nobody offers nobody, which is how the wrong
client gets picked by a tired hand; and at most eight come back, with a line
saying to keep typing.

**Taking the select out took a guard with it.** A hidden field cannot be
`required`, so the thing that had been stopping an empty client reaching the
server was gone the moment the dropdown was — and the failure would have been
a form that posts, is refused, and loses the typing. The submit button holds
it now, and the fault is one of the six put back.

One of those six passed anyway, and it is the same shape as the two from C2:
the rule "the picker asks matchClients" was asked with `includes()`, and the
import line contains that name as surely as the call does, so tearing the
call out of the body left the check perfectly green. It asks of the call now.

Nothing else moved. The nine kinds, which roles may use each of them, and
every form behind them are untouched, and the client still reaches the action
as `client_id`, exactly as the select sent it — so no role's "+" offers
anything different today than it did yesterday, only found differently.

6 of 6 fault cases held. 71 of 80 check scripts run in prebuild.

## C4 — search lands on the thing

The box has found clients since 0109 and nothing else. So somebody holding an
authorization number — off a letter, off a counselor's email — went to
Billing, read a list, and clicked through to the thing already in their hand.
The mock-up types the number and the authorization is the first row, with the
client under it.

It answers with four kinds now: clients as before, authorizations by number,
counselors by name, documents by filename. One list, one highlight, one
Enter.

Which makes the **order** load-bearing. "Enter opens the first result" is only
a feature if the first result is predictable, and merging four sources in
whatever order they replied would have made it a coin toss. So closeness is a
rule: an identifier that matches exactly comes first, then an identifier that
starts with what was typed, then a name that does, then everything that
merely contains it — and ties go to the kind, so the same query gives the
same answer every time. `check-search` runs the ranking over made-up rows.

Who may see what is the database's answer and not this code's. Every query
runs as the person, so a role that may not read authorizations gets none,
and the check asserts nothing about access because asserting it here would
be a second opinion about a question RLS already answers.

### Warrants are deliberately not searched

The mock-up lists them, Admin-only. They were left out, and **the reason
given was wrong**. It is corrected here rather than rewritten, because the
mistake is the useful part.

What was written: that the access path did not agree with itself — the RLS
policy on `warrant_lines` admitting Admin, Billing and anybody granted
billing-view, against a ruling of 14 November making warrants Admin's alone —
so reading a voucher would either be refused for everybody or answer somebody
it must not, with no way to tell which.

What is true: the live policy is `warrant_hands()`, which is
`current_staff_role() = 'Admin'`. The policy admitting Billing is the version
in **0092**, superseded by a later migration. The file was read and believed
over the database, which is the drift the notes have warned about since
October — *dump the thing before reasoning about it*. The column-grant half
was wrong too: `authenticated` holds SELECT on all twenty columns of
`warrant_lines`, and the whole of the gate is RLS. A Billing seat reading it
gets **no rows, not an error**, and `verify_warrants_are_admins` has been
asserting exactly that all along.

So there was nothing to decide and nothing to narrow. The owner upheld the
ruling on 1 December and asked for warrant search back, Admin only, which the
policy as it stands already delivers: the same query answers the owner and
returns nothing to anybody else.

### Two faults in the check

The warrant rule matched the word "warrant" anywhere, and so failed on the
comment explaining why warrants are left out. A check that punishes its own
explanation teaches the next person to delete the explanation; it asks what
the code reads now, not what it mentions.

And the case for "a number typed in full beats a longer one starting with it"
passed with the rule broken. Both rows were authorizations, so when the exact
match stopped outranking the prefix the alphabet put it first anyway. The
longer row is a client now, so the kind's tie-break pulls the wrong way the
moment the rule goes.

12 of 12 fault cases held. 72 of 81 check scripts run in prebuild.

## C5 — every role lands on its own work

The front door named two roles. Job Search and Intake & Client Reports landed
on their caseload; everybody else went to the practice-wide dashboard. Job
Coach and Case Manager were added later as exactly those two roles' work
under truer names, and nobody came back to the front door — so a Job Coach
started the day on a view of the whole practice while the Job Search seat
beside them opened the people they were seeing.

The pairing had been **prose** in `lib/roles.ts` since October: *Job Coach is
Job Search plus logging billable hours; Case Manager is Reports, under the
name that says what the person actually does.* A comment is not something the
rest of the application can ask, so every place that needed the pairing wrote
it out again — and the place that forgot is the one that drifted. It is
`SAME_WORK_AS` and `baseRole` now, and both the landing and the Clients
list's columns read it; C2 had written its own copy a day earlier, which is
why the columns had Job Coach right and the front door did not.

`check-landing` asks every role where it lands and then asks **`canReach`**
whether that role can open it. That is the same function the layout gates
typed URLs with, so the check cannot drift from what the navigation actually
allows, and the failure it prevents is circular: a landing somebody cannot
reach bounces to Home, and Home sends them to the landing again. It also
asserts the landing sits in that role's own navigation, because a screen
reachable only by being sent to it is a trap.

### Two circular assertions

Both twin rules passed with the rule broken, and for the same reason: they
asked the table under test which roles were twins, then asserted that each
twin landed where its twin landed. That is true of *any* pairing, including a
wrong one — pointing Job Coach at Billing passed cleanly, and so did adding
Billing as Admin's work.

The pairing is a ruling (Intake Automation Brief, 10 Oct 2026), so the check
writes it out and compares. A roster is the wrong instrument for a list that
grows and the right one for a ruling: a seventh role is a decision somebody
has to come here and make on purpose.

Nothing moves for Admin, Billing, Job Search or Reports — they land where
they landed yesterday. What changes is Job Coach and Case Manager, who now
land on `/my-clients` instead of `/dashboard`.

6 of 6 fault cases held. 73 of 82 check scripts run in prebuild.

## C6 — Home is the owner's view

Home showed the same six personal tiles to everybody: what you have clocked,
what is waiting for your reply, your tasks, your appointments, your clients,
your notifications. For five of the six roles that is exactly right. For the
owner it was a seventh copy of a view he already had on five other screens —
and the things only he can act on were spread across as many screens as there
were things.

Admin's Home is now the business and the decisions that are his alone: what
is delivered and not invoiced, the month's reports still unsent, clients
nobody has reached in fourteen days, and stage changes waiting on him.
Beneath them, what the month has invoiced and been paid, and where each
person lands. **Nobody else's Home changes at all.**

The mock-up's own rule is the one worth holding: *nothing here is typed in*.
Every number comes from the function the board it links to already uses —
`billing_overview`, `report_board_rows`, `client_threads_board`,
`client_stage_requests` — so Home and that board cannot give different
answers, which is the failure the client threads board was built to end.

Testing that is the interesting part, because a figure written into the
markup looks exactly like a figure read from a board. So the check moves each
count on its own and asserts that **exactly one tile moves with it**: a count
that changes nothing is a tile that is lying, and a count that changes two is
a number doing two jobs.

### A screen no automated check will ever open

No automated account may be Admin (0295), so the deploy check cannot open
this screen — not today and not ever, by construction. That is why
`check-owner-view` is longer than the screen deserves: everything answerable
without a browser is answered there. Every tile opens something Admin can
reach, none sends him back to Home, a tile draws the eye only when its own
number is not zero, and the landing panel asks `landingFor` rather than
working the answer out for itself, so it cannot say one thing while the front
door does another.

It is done when the owner has opened it and said so.

### Two things the mock-up shows that are not here

**The warrant-lines tile.** `check-warrants-stay` refuses a warrant read from
any file outside `app/(app)/admin/warrants/` — the ruling of 14 November, and
the half no column grant can hold. The check caught the tile on the first
build. A count is not a voucher number and Admin's Home is Admin's screen, so
the tile may well be fine; but relaxing a warrant rule is the owner's to do,
not something to do unattended at eleven at night to fit a tile in.

(Written at the time as "second time tonight warrants have been left alone
for the same reason", which they were not. C4's reason was a misreading of a
superseded migration and is corrected above; this one is the path rule, and
it holds. The owner's answer on 1 December was a link to Admin → Warrants
instead of a tile, which needs no warrant read at all.)

**Four of the six "This month" rows.** Invoiced and Paid come from
`billing_overview`. Authorized-not-yet-billed, applications logged,
placements and real contacts per active client have no function behind them
yet — and inventing one here is precisely what the screen's own rule forbids.

12 of 12 fault cases held. 74 of 83 check scripts run in prebuild.

## C7 — the job search board, and where the job search lands

A tab on Clients rather than a screen of its own, which is the mock-up's own
wording: *the same board anyone can reach from Clients*. A new route would
have meant a new navigation item, a new hub, and three checks that assume
every screen has one above it; a tab is a parameter on a screen everybody can
already reach. Job Search and Job Coach land on it now — *Rei never visits
Home*, as the footnote puts it — which is C5's rule pointed at C7's board.

Five columns, each one a thing somebody acts on: who they are, what they are
looking for from their own job-search preferences, what has gone out since
Monday, what the last employer's Friday answer said, and the one next step.
The next step is `ActionPill`, the component the record's strip and the
Clients board already draw, and the rows are the Board tab's own rows
filtered to the stages after assessment — so the three screens cannot say
different things about the same client, which is the whole reason the next
step was moved into one engine in the first place.

Three tiles, and **only two of them ever draw the eye**: clients with nothing
applied for this week, and a Friday update nobody has drafted. Interviews
booked are good news; a tile that shouts about every number teaches somebody
to stop reading all of them.

What each cell *says* is `lib/job-board.ts`, run over made-up clients: an
empty preference is left out rather than drawn as a dangling separator, a
client with none says "Not set" and offers to ask at intake, an answer reads
"ZZ Freight — yes" rather than shouting it back, an answer survives an
employer nobody could resolve, and the week runs Monday to Sunday as the
weekly update's own week does.

### What is not on it

**Intake and Assessment**, deliberately. A client who has not been assessed
is not yet the job search's, and counting them would have made "to apply for
this week" a tile that is large, true and no use. The mock-up shows one such
row, so this may be wrong — the stage list is one line if the owner wants
them.

**"Ratings waiting to be acted on."** `application_feedback` records the Yes
or the No from the Friday text and nothing records having acted on it, so the
tile would have had to invent its own meaning for "waiting". Third time
tonight something has been left out rather than invented.

**The "avoid" half of Looking for** — the employers-to-avoid list, which the
B-half report already carries as unbuilt.

One of the twelve faults passed anyway, and it is C3's fault again: the rule
that the board draws the one pill was asked with a bare name, and an import
line carries that name as surely as the call does. It asks for the drawn
element now.

12 of 12 fault cases held. 75 of 84 check scripts run in prebuild.

## The cron history stops growing (0415)

pg_cron writes a row to `cron.job_run_details` for every run of every job and
removes none. Eight jobs, between four and ninety-six runs a day each, since
6 September: **26,815 rows and 13 MB** on 1 December 2026, and the table had
never been analyzed, so counting it was a sequential scan of all of them.
Nothing reads it but somebody looking into why a job failed, and nobody has
ever looked further back than a week.

It keeps 30 days. 11,103 rows went; 15,712 remain, the oldest from 1
November. The file is still 13 MB, because a delete leaves the space for
autovacuum to reuse rather than returning it to the operating system, and a
VACUUM FULL takes a lock this table does not deserve.

Two details worth the line they cost. It deletes by `end_time`, so a run
still going when the migration is applied is never removed from under
pg_cron. And it is scheduled at 11:12 UTC rather than on the quarter hour,
because the practice eight jobs all fire on the quarter hour and a prune
holding a lock on the history table while eight jobs try to write to it is
the jam it exists to prevent, in miniature.

### The verify script had the bug

`verify_cron_history_is_pruned` asserts the prune is scheduled and active,
that it runs off the quarter hour, and that nothing over 31 days old is left
- 31 rather than 30 because the prune runs once a day, so a row that turned
30 days old an hour after it ran is tomorrow work rather than a fault.

Putting the fault back - asking for a job name that does not exist - made it
fail with `malformed array literal` instead of the sentence it had found.
Appending a bare quoted string to a `text[]` lets Postgres read the string as
an array literal; the `format()` calls beside it are typed and were fine,
which is exactly why it looked right. The literals are cast now, and the
fault reports what it is supposed to.

## A check that ran out of time says so

A job cancelled on its own timeout opened no issue and rolled nothing back,
which made silence one of the three things a deploy check could answer - and
the only one nobody can act on. `ae98710` went out at 10:30 on 30 November,
half an hour into the pg_stat_statements jam; its sweep was cancelled at the
eighteen-minute wall with 1,094 seconds spent; and the commit stayed live and
unverified for **ten hours** while there was no reason to think anything was
wrong.

It was found the next evening, and not by anything watching: by asking what
the deploy check had made of the commit C1 was about to be stacked on. The
owner asked the question. Nothing in the repository would have.

The `told` job opens an issue when the sweep or the timing is cancelled,
naming which of the two it was, what is therefore not known, and that
production was left where it is.

A **job** rather than a step inside the sweep, because a step added to a job
being torn down is racing the cancellation that triggered it - the runner is
already killing it. A separate job starts afterwards, and `always()` runs it
even though what it reports on was cancelled.

And it **does not roll back**, and must not. A sweep that ran out of time did
not find something wrong; it found nothing at all, and putting production
back on the previous deployment on no evidence is the most expensive thing in
that file. `check-deploy-check` asserts that it waits for the sweep, runs on
`always()`, asks whether the sweep was cancelled, opens an issue, and touches
nothing of production - and that the sweep own failure-only report stays
failure-only, because it reads a log and rollback outputs that a cancelled
job never produced.

7 of 7 fault cases held.

### Warrants reach the owner Home as a link

The owner ruling of 1 December: no warrant tile, a link to Admin -> Warrants
instead. A count is a read, and a warrant read outside
`app/(app)/admin/warrants/` is exactly what `check-warrants-stay` refuses -
so the mock-up fifth tile could not have gone on without relaxing the rule
that holds the 14 November ruling together. A link names the screen and reads
nothing.

`check-owner-view` asserts both halves now: that the link is there, and that
the screen names no warrant source or column. The mock-up still draws the
tile, so the obvious next edit is to put it back, and the check is what
notices.

## Warrant search comes back, Admin only

The owner ruling of 1 December, after the correction above: the ruling of 14
November stands, and warrant search returns for Admin.

It needed no migration and no change to any policy. `authenticated` already
holds SELECT on every column of `warrant_lines`; the policy is
`warrant_hands()`, which is `current_staff_role() = 'Admin'`; and the query
runs as the person. So the same search answers the owner with rows and
everybody else with none, and **nothing in the application repeats the rule**
for it to drift from.

Two things hold the shape of it.

The read lives in `app/(app)/admin/warrants/search.ts`, because a warrant
column may be named in that folder and nowhere else under `app/`. The search
action calls it and never names a warrant column - and `check-warrants-stay`
proved that was not a formality: the first version put `w.voucher` in the
search action and was refused. The field the warrants folder hands back is
called `number`, so the caller handles a number it cannot name.

And the result opens the warrant queue carrying nothing. There is no screen
for one warrant, but the reason that matters is the second one: an address is
written to history, to server logs and to whatever the browser syncs, and a
voucher number does not belong in any of them. `check-search` asserts the
address has no digit in it.

The check itself then failed on a `//` comment explaining why the number
stays out of the URL - the same trap as C4 own warrant rule, two days
running. It strips comments both ways now, as `check-warrants-stay` does: a
rule that fails the explanation of itself is a rule somebody deletes the
explanation to pass.

5 of 5 fault cases held.

## Those arriving are on the job board

The owner ruling of 1 December: Intake and Assessment clients appear, so the
job search sees who is coming in. First, not mixed into the active rows, and
with no applications yet.

They had been left off on the reasoning that a client who has not been
assessed is not yet the job search. That was the wrong half of a true
thought: they are not in the search, and they are the search business all the
same. So they are on the board and out of the counting. The first tile counts
those *in* the search with nothing out since Monday; an intake has not failed
to apply, because nobody has started applying for them.

They show a dash rather than `0 applied`, which is how the mock-up draws its
one such row. A nought is a number somebody has to look at and decide is not
a problem; a dash is not a number at all.

One of the five faults passed anyway, and it is the same lesson as the rest
of the week. The exclusion lived in the page - `jobRows.filter((r) =>
!r.arriving && ...)` - where no check could run it, so removing it left the
check green. It is `toApplyCount` in lib now, run over four made-up rows, and
the screen asks it.

## Reports starts with every column, and Case Manager does not

The owner ruling of 1 December: Margaret writes the reports and needs every
activity column to write them, so Reports starts with all twelve and hides
what she does not want. Case Manager stays at seven.

That splits a pair the rest of the application treats as one. Case Manager
has been Reports work under a truer name since October - it lands where
Reports lands, and C2 derived its columns from Reports for exactly that
reason. Columns are where the two part: the person writing the reports needs
every activity column, and the person carrying the caseload needs the seven
that say who is where.

So the divergence is **declared rather than derived**. Only Job Coach is
derived now. A role that declares its own set is saying it differs on
purpose, and `check-list-columns` asserts the split as well as the remaining
pairing - a Case Manager that quietly went back to matching Reports would be
this ruling undone without a line of code changing.

Two assertions had to move. "A column added beyond the role default" and
"hiding and adding at once" both used Reports as their baseline, and nothing
can be added beyond a default that is already everything; they ask Billing
now. The first version of the change reported `null` rather than a sentence,
which is what an unaskable assertion looks like from the outside.

14 of 14 fault cases held.

## C6 confirmed by hand, and Rei's landing stands

The owner opened Home as Admin on 1 December 2026 and said so: the tiles,
This month, Where everyone lands and the warrants line all look right.

That closes C6. No automated account may be Admin (0295), so the deploy check
cannot open that screen — not today and not ever, by construction — and nine
green runs said nothing whatever about it. The rule is that such a change is
done when the owner has opened it and said so, and this is that, written down
where the next person will look rather than left in a conversation.

**Rei's landing: keep.** Job Search and Job Coach land on the job search
board, `/clients?tab=job`, as C7 shipped it. She has raised no issue with it.
The alternative was back to `/my-clients`, where C5 had put her the day
before; it stays on the board.

### What the override cost, for the record

The three changes that afternoon — the arriving clients, the Reports columns
and the database-authority rule — went out under `ZION_DAYTIME_OK=1`, the
owner saying so, at around four in the afternoon. Three sweeps therefore
walked every screen against production while the practice was working, about
ten minutes each, and all three were green: 193s, 179s and 162s.

The owner called it a one-time override rather than a new pattern, and it is
recorded here as one. The 7am–7pm rule is untouched in
`scripts/quiet-window.mjs`, `check-quiet-window` still holds it, and this
entry itself waited until after seven.

## The softphone said "AccessToken Expired (20104)"

Reported 2 December 2026: the message on every open of the CRM. The cause was
a tab left open overnight, and the owner confirmed it.

What was ruled out first, and how. The route mints a correct hour - `iat` and
`nbf` at now, `exp` at +3600 - and a token minted with the real function and
decoded proved it. The route is `force-dynamic` and answers `no-store`; the
client asks with `cache: "no-store"` and keeps nothing in `localStorage`. The
service worker, the obvious suspect after it served stale HTML once before,
never touches `/api` at all.

The fact that settled it: **Twilio own debugger holds no alerts. Not no
20104 - none of any code, ever.** The credentials were checked to reach the
live account with real calls on it, and the endpoint checked to answer 200
rather than failing quietly, because a query that cannot answer looks exactly
like one answering "none". Twilio had never rejected a token. The 20104 was
the SDK raising it in the browser, comparing the token own `exp` against the
local clock, and never reaching Twilio at all.

Which leaves what kept a token alive. The minute timer did - and **a timer is
not a clock**: a backgrounded tab has its intervals throttled and a sleeping
laptop does not run them, so a tab left open overnight woke holding a token
hours past its hour. Nothing listened for `tokenWillExpire`, which is the
SDK own three-minute warning.

So: the warning is handled, the token is refreshed when the tab comes back as
well as every minute, and the panel says **"Calls unavailable"** with a Try
again that rebuilds the telephone. Rebuilding rather than reusing, because a
Device that has raised an error may be registered, unregistered or
half-connected and reusing it means guessing which.

The SDK words no longer reach the screen. `troubleFor` chooses between two
fixed sentences - there are two because there are two things a person can do,
plug in a microphone or try again - and `check-voice` runs every code the SDK
is known to raise and some it is not through it, asserting the answer is one
the panel has words for and that those words carry no number, no token and no
supplier name.

The check found a leak while being written: the wake listener was added and
never removed, so a torn-down telephone would have gone on asking for tokens
every time the tab came back. And one of the nine faults passed at first -
"no refresh when the tab comes back" - because the assertion matched the word
anywhere, and the removal line carries it too. It asks for the listener being
added now.

9 of 9 fault cases held.

## Reports › Team files, and what the warrant rule can actually read

A shared drawer for the reports the team writes for each other (owner, 2
December 2026): a monthly written for a counselor, an intake pack, the
billing summary a month was invoiced from. Work one person makes and another
person needs, which until now went by email and so lived in one inbox.

Built as the client documents are built, deliberately, so nobody learns two
upload forms. The bytes go browser → storage and never through a server
action; the row is recorded once the file is up; the four types are rows in
`team_file_categories` with a foreign key, not a list in a file; and every
write is logged by a trigger on the table rather than by a line in the
screen. The second item in the Reports group, which still has no hub page -
a group without one is a shape the sidebar already draws.

Three things it refuses, and each is refused by the layer that can actually
hold it. **No transcripts and no audio** is the bucket's own
`allowed_mime_types`: PDF, Word and Excel, so an .m4a is refused before a
byte of it moves, whatever a form happens to offer. **Delete is Admin's** -
the policy answers `is_admin()`, which is a change from a client document,
where the uploader may remove their own; a shared drawer anybody can empty is
a drawer nobody can rely on. And **a warrant number is not prose here
either**: 0384's `prose_is_not_a_warrant` on the name and the note, Admin
exempt, the database's own sentence passed through unchanged.

**What that last rule can read, said plainly, because the owner accepted it
as a known edge rather than a thing to discover later.** It reads the name and
the note. It cannot read inside a PDF, so a warrant stub uploaded as "October
paperwork" goes in. Closing that would mean reading every upload, which is a
different feature. The edge is in the migration, in the check and here.

Two rulings on the shape. The list is **ordered by the month it covers,
newest first, with a Month column** rather than drawn in bands: one sortable
list filters and sorts as a whole, and `DataTable` does not group. And a team
file that points at a client is **skipped from the records request**, with the
reason written into `verify_records_request` - the client link is a pointer
for finding, not a filing decision, and a bundle built from it would hand one
of eleven people named in a billing monthly a document about the other ten. A
document that belongs on a client's record belongs on their record.

`verify_team_files.sql` asks the live database the questions that matter: the
bucket's types, a month that is not the first of one, a non-Admin filing
under their own name and not under anybody else's, a warrant number in the
name and in the note, an authorization number left alone, somebody reading a
report they did not file, the filer unable to take it down and Admin able to,
both writes in the log with the names on them, nobody writing the log by
hand, and an invented type refused.

`check-team-files` asks the half a verify script cannot see: whether the code
still agrees. It asks the rule rather than the roster - every extension the
form offers is a type the bucket is declared to take, and every text column
in the table has the refusal, read off the table rather than from a list that
would miss the column added next month.

Two of its own faults showed up while it was being written, both the same
mistake in different clothes. The `"use server"` test matched the two words
written in a comment explaining why they must not be there. And the column
scan read every `text not null` in the file, so it reported `label`,
`detail`, `action` and `staff_name` - columns on two other tables - as
unguarded routes to a Billing seat. A third was an assertion that could not
fire: "no warrant refusal at all" reads well and is the same branch as every
column being unguarded, so it was removed rather than left looking like
cover.

12 of 12 fault cases held.


## The month a monthly form is owed for

The monthly USOR report had its own rule in the nightly alerts until 0405
folded "what needs doing" into one engine. That rule asked two questions of a
month: were there service hours in it, or is there a note saying somebody
worked the case. The engine asks `client_paperwork`, and `client_paperwork`
only ever knew about the hours.

`public.service_entries` has no rows. It has never had any. This practice
records what a coach did in the notes and bills from the authorization, so the
one piece of evidence the fold kept is the one that does not exist here, and
the reminder stopped without failing.

What that cost, read from the data on 3 December 2026:

- the last `monthly_forms` notification was raised on 1 November 2026, and
  there have been none since. `kind = 'form'`, the engine's replacement for
  it, had never raised one at all.
- eighteen monthly reports for November are not on file against an
  authorization that is live, for clients the notes say were worked that
  month. The engine was reporting none of them. It reports sixteen now; the
  other two are on clients outside the engine's scope.
- the verify assertion for this named `monthly_forms` for the week after the
  kind stopped existing, and passed every night of it, because it was gated on
  the day of the month and ran out of season. The gate is why nothing caught
  the fold: between 0405 going in on 27 November and 1 December there was no
  day on which the rule was in season and wrong.

So `client_paperwork` learns what the old rule knew. A month is owed a monthly
form when hours were logged in it, or when a note of a type that would go into
that form is dated in it. The types are the ones `lib/form-autofill.ts` reads
to fill USOR 96 - Job search, Application submitted, Interview, Employer
contact - plus Coaching session, which is the evidence for the monthly Job
Coaching report. That one addition is why this raises eighteen where the old
rule raises eight: the old four were written before the coaching note type
existed, and a rule that cannot see the only monthly service the practice
sells is not the rule being restored. Personal is excluded, as it is in the
autofill, because the category means this is nobody else's business and a
report goes to a counselor.

The reach is last month and this one, which is the reach the old rule had.
Every month on file would be the honest answer to "which monthly forms are
missing" and a list nobody can work; if the backlog is wanted it is one line
in `worked`.

Two things fell out of rewriting the view rather than patching it. A month is
now asked for once: the old `expected` unioned "months with hours" against
"the current month, zero hours", and those two rows differ in `hours_logged`,
so a current month with hours in it produced two paperwork rows - invisible,
because nothing has ever logged an hour. And the engine's label said "0. hours
logged" on every one of these items, which is a sentence saying nothing
happened in a month that is on the list because something did.

The assertion was put back as the rule rather than the kind: a client with a
Job Coaching authorization and a note dated last month must be asked for the
report, whatever day of the month it is. A second fixture client was added for
the half that leaks rather than the half that goes quiet - one whose only mark
on last month is a note categorised Personal, who must be asked for nothing.
That assertion did not exist in the first draft of this, and the Personal
fault passed the script until it did.

3 of 3 fault cases held: the note evidence taken out of the state, the month a
note proves never asked for, and Personal notes counted as evidence.


## The roster the scheduler is held to, held to the files

`verify_scheduler.sql` keeps the names of the jobs the practice expects in a
hand-written array, because a SQL script cannot read the repository. The
second half of that check - a job running that no file accounts for - is one
of the better questions in the suite, and it has now been wrong twice in the
same way.

0415 scheduled `zion-prune-cron-history` on the night of 30 November and
nothing added it to the array, so from the next morning the check reported a
job that no file accounts for, about a job a file accounts for perfectly well.
It failed for three days. The same thing happened on 6 November with
`zion-friday-week` and `zion-to-file`, and the comment about that is still in
the file.

The name is in the array now, which is what was asked for. The reason it could
go missing is in `check-scheduler`, which reads every `cron.schedule` in
`supabase/` and `supabase/migrations/` and compares that set with the array,
both ways round: a job scheduled by a migration fails the build until the
script that checks the live scheduler knows about it, and a name in the array
that no file schedules fails it too - which is the enable script that went
missing, said as a build failure rather than as a Monday email.

It cannot ask the live scheduler, because prebuild runs on Vercel with no
credentials. That half is `verify_scheduler` and stays there. What this closes
is the gap between the two.

2 of 2 fault cases held: the job taken back out of the array, and a name in
the array that no file schedules.


## The chase assertions ask about their own invoices

`verify_invoices` failed on the night of 30 November 2026 with "a forty-day-old
invoice was escalated before forty-five days", and nothing was wrong. The
assertion counted every open `invoice_unpaid_45` task in the practice, so what
it actually asserted was that nobody anywhere is forty-five days unpaid. A
claim submitted on 16 October crossed forty-five days that day, the escalation
reached the owner exactly as it should have, and the script read its own
correct behaviour as a fault. 30 November was the first date on which this
assertion could have failed.

The fixture's two invoices on V0000902 are forty and ten days old, which is the
question: does thirty days raise it at the intake desk and not above, and does
forty-five reach the owner. All three assertions are scoped to those two
invoices now.

They also ask the task the chase raises rather than the rows the call returned.
`chase_invoices` returns whatever `notify_person` hands back, and
`notify_person` answers with a row only when the bell or My day had something
new to say - so a count of returned rows is a question about notification, and
it answered zero for an invoice that had been chased properly. The first
version of this fix was written that way and failed the forty-day case on a
chase that had worked.

3 of 3 fault cases held, each put into `chase_invoices` inside the transaction
the script already rolls back: the owner escalated at thirty days, nothing
chased until fifty, and forty-five days never reaching the owner.

The invoice itself was not touched. Three of the practice's 164 invoices have
no number and all three came in through the backfill rather than through
Submit; the numbers are Melanie's to fill from the invoices themselves.


## Two shas are the same commit when one starts the other

`wait-for-deploy.mjs` asks two sources what commit production is serving.
`git` answers with forty characters or seven, depending on how it was asked,
and `/api/version` answers with seven. The script compared them with `===`.

Given the sha out of `git rev-parse HEAD` on 2 December 2026 it printed
`live=4b9578b` for twenty minutes and then `FAILED ... did not go live
(serving 4b9578b)` about a commit that was live the whole time with a green
sweep. That is the one answer this script gives that reads as "put production
back", and it gave it about nothing.

The rule is prefix either way round: whichever string is shorter has to be the
start of the longer. It is `scripts/same-commit.mjs`, which also refuses
anything under seven characters - git's own default short sha, and the length
`/api/version` returns - and refuses anything that is not hex, because two
paths that share a start are not a commit.

`check-same-commit` asks the rule in both directions and then asks the script
whether it still uses it: a comparison that went back to `===` would pass
every test of `sameCommit` ever written, so the check reads
`wait-for-deploy.mjs` for the `===` and for the import.

Two of its own assertions were written the wrong way round first. The
too-short case was derived from `SHORTEST - 1`, so lowering the floor to four
moved the test with it and the fault passed. And the hex test could be deleted
without a single assertion noticing, because every non-hex string in the list
was also too short - two paths that share a start were added for it.

7 of 7 fault cases held.

## The hours a job fires at, worked out from what it acts on

The owner asked where the Friday job's third firing came from. The file says
`0 21,22 * * 5` and the database says `0 20,21,22 * * 5`, and if nothing
explained the extra hour the database was to go back to the file.

Something explains it. `33e30a7` on 9 November 2026 - part B of the weekly
update - gave `/api/cron/week` a second thing to do: the updates are drafted
at 14:00 in Utah and the email goes at 15:00. pg_cron thinks in UTC and Utah
is UTC-6 from March to November and UTC-7 the rest of the year, so two hours
there are three UTC firings - 20:00 and 21:00 are two and three o'clock in the
summer half, 21:00 and 22:00 in the winter one. The live job was widened by
hand that week; `cron.job_run_details` has the first 20:00 firing on Friday 13
November, the first Friday after the commit.

So the database held the right answer and the file was the stale half. Putting
the database back to two firings would have stopped the drafting dead from
March to November - and not before, because 14:00 in Utah is 21:00 UTC in the
winter half, so nothing would have gone wrong until the clocks moved and
nobody would have connected it to this.

What let it sit for three weeks is the shape of the check. `check-scheduler`
asserted the literal `'0 21,22 * * 5'` and `hour === 15`: the two firings and
the one hour it had been written for in the first place. A second hour arrived
in the same route it was reading and there was nothing in the question that
could see it. The route's own header still carried both sentences, the old one
above the new one, saying two firings and then three.

The check now asks the route which hours in Utah it acts on - every
`hour === N` - and which day it holds itself to, works out the UTC firings
each of those needs in both halves of the year, and holds `enable_*.sql` and
`verify_scheduler.sql` to the answer. Adding a 16:00 action to one of these
routes fails the build until the job is widened to fire at it, and firing at
an hour the route does nothing with fails too. The Monday health run goes
through the same lines rather than its own copy of them.

`verify_scheduler` had no assertion at all on this job's schedule, which is
the half that would have caught the disagreement from the other side; it has
one now, and the Monday one was using `<>` where a null schedule would have
passed in silence.

7 of 7 fault cases held, the first of them the November bug itself: the file
left at two firings while the route acts at two hours.

## The expected schedule written once, so the failure can say what it is

The night's suite passed — 172 of 172, 82.5 seconds of database time, nothing
over the minute — and then the Friday assertion from `719daa5` was faulted to
prove it could fail rather than only pass. It failed, and said this:

    FAILED: the Friday week email is scheduled "0 20,21,22 * * 5" and not
    "0 20,21,22 * * 5", so either the 14:00 drafting or the 15:00 email is
    unreachable half the year

The rule was sound. The sentence was useless, and the sentence is the half
somebody acts on at seven in the evening. Both blocks wrote the schedule
twice — once in the `if`, once inside the `format` — so a fault in one left the
other asserting the opposite and the reader was told the live value differs
from itself. `v_want` now holds it once per block, and the comparison, the
failure and the notice all read it. The Monday block had the same two copies
and goes the same way.

**The check written to keep it that way passed the fault it was written for,
half an hour after it was written.** `check-scheduler` grew a rule that the
expected schedule appears once in `verify_scheduler.sql`, and it counted
`'0 20,21,22 * * 5'` — the SQL literal. The second copy it exists to catch is
not a literal: it sits inside the message as `and not "0 20,21,22 * * 5"`, text
in a string, so the count saw one copy and passed. The original defect was put
back and the check was green. It now counts the hours themselves over the
file's code lines, comments stripped — the comment above the rule quotes that
failure, and a comment is not a second copy, which is what the first run of the
proof flagged.

Six of six cases held afterwards: each expectation faulted, where the failure
has to name the live schedule *and* what it wanted — precisely what the old
shape could not do; the defect put back as a second copy in the code; the hours
gone from the code altogether; and each schedule written once. The seven cases
from `719daa5` were re-run against the changed check and all hold. One of them
had to be pointed at the new shape, because the line it faulted no longer
exists — a fault harness goes stale the moment the code it reaches into moves.

## The posting is editable, and a status says what it moved from

Rei asked for three things on the client's job board, through the owner on 4
December 2026. This is the first: edit the posting on any application, and a
status that keeps a history — date, from, to, who, never overwritten.

Three of those four were already here. `job_status_history` has recorded where
an application got to since 0270, append-only with a trigger that refuses an
update as well as a delete, and `application_status_lands_on_the_job` lands the
latest entry on the job's own column. What it never recorded was where the
application came *from*, so the history read as a list of arrivals with no
journeys in it: 'Interviewed 4 Dec' cannot say whether that followed an
interview being booked or came out of nowhere. 0419 adds `from_status`, filled
by a trigger from the row rather than taken from the form — two people on the
same job in the same minute would each send the word their page was drawn with,
and one of them would be wrong.

**The reason she asked is that the status really was being overwritten.** The
editor's own Status select wrote `lead_matches.status` directly, so the
previous word was gone with no record of it; and the chip above it reads the
history in preference to the column, so on any job that had a history her
change showed in the editor and nowhere else on the screen. The leads board's
status control wrote the column directly too, which left the person's own
record with no entry at all. Both now record an entry and let the trigger land
it, so the column has one writer. Four date branches went with the leads
board's version: they named 'Interview', 'Follow-up', 'Not selected' and
'Withdrawn', none of which has been one of the ten words since 0322 — dead for
a month, and the constraint on the column would have refused anything reaching
them.

Quick-add was worse than dead. Booking an interview from the "+" sent
'Interview' as a status to `updateClientJob`, which checks the word against
the ten and answers "Unknown status", so **every interview booked that way had
failed**, silently enough that nobody said so. It records 'Interview
scheduled' now.

The four fields Rei actually wanted — position, employer, job ID, pay — live on
`job_leads`, which is why they were editable nowhere: `updateClientJob` only
ever wrote `lead_matches`, and fixing a typo in a title meant removing the job
and adding it again. The editor carries them now, with the directory's own
employer control, and says before saving when the posting sits on other
clients' boards, because one posting with several clients against it is what
makes the leads board and the record two views of one pipeline. Edit in place
rather than fork, on the owner's ruling: a title that is wrong is wrong for
everybody.

Every field is now written only where the form carried it. Three screens call
this action with three different halves of it, and the read-back quick-add did
to protect four of them never covered the interview's time, kind, location or
result — so every booking from the "+" had been clearing those as well, in the
world where it got far enough to save anything.

**The new build check passed the fault it was written for, twice.** The rule is
that nothing writes the status column directly. First version asked for
`status:` and missed `const patch = { status };` — shorthand, one line, no
colon — which is the exact shape the leads board used. Second version brace-
matched the object and still missed it: a *read* of `lead_matches` a few lines
above the write matched first, the skip moved on, and `exec` resumed after the
write's own `.update(`, so the real one had already been eaten by the match
that was thrown away. The gap is tempered now so it can never span another
`.from(`. Three faults held after that, one per shape the fault took in the
code.

The verify script asks the stronger half, of the practice's own 275
applications rather than of a fixture: every one holds the word its own history
last recorded. Nought disagreed before the change and nought after, which is
what makes it a guard rather than a cleanup. Both halves were proved by
putting the fault back inside the script's own begin/rollback — the trigger
dropped, and a status written onto a live application behind the history's
back.

## A packet sent from Outlook is a question with two answers

There is one door that marks an authorization submitted and it is the one that
sends the packet: a form emailed from the client's record calls
`submit_authorization_on_send`, which moves Authorized → Due → Submitted,
raises the invoice and starts the fourteen-day chase. A packet put together in
Word and emailed from Outlook calls none of that. The only trace it leaves is
the copy filed in the client's folder, and the agent files that copy within
fifteen minutes of it landing.

So the copy is the question. Two kinds of paper raise it — an invoice, and a
signed USOR 148, which is the CRP billable-hours form a packet is built around
— and both answers are recorded, because a question nobody can say no to is a
list that stops being read. "It went out" goes through the send door itself, so
there is still one place a status moves and one place an invoice is raised.
"Not a submission" records that and nothing else. A 148 does not prove a packet
went out: it proves the client signed the hours, which is the step before, and
a second copy of an invoice already paid arrives after.

**The live answer rewrote the rule.** The view was written asking for open
authorizations without saying which of the two a monthly one is, and on 8
December it named 64 pieces of paper. Fifty-two of them proposed a *child* —
Job Coaching carries a parent holding the authorization and a child holding
each month — and every one of those children was December's, offered to answer
paper filed in September and October. Ten children of one client read as ten
authorizations to choose between. The send door had been right all along: it
resolves the family from whichever of them it is handed and finds or opens the
child for the month it is given. It was the question that was wrong. Asked of
the family instead, with a monthly family live while its dates still cover
today and a one-time authorization answered once, the list is six pieces of
paper across three clients, four of them on one Job Placement authorization.
Nothing proposes a child.

That is the whole reason the migration was applied before anything was built on
top of it. A view read in a migration file says what the question was meant to
be; the practice's own data says what it is.

**The queue announces itself.** 0430 adds one engine item for the whole
document queue, to whichever desk `org_settings.intake_staff_id` names, oldest
first, and only once the oldest has waited past a working day — so it is never
anything but work for today. Asked as a rule rather than written as a name,
which is the same source 0309's chase already uses.

Home would have dropped it. The scope-'person' loop had been discarding every
engine item with no client against it since 0405, which is most of the ways the
engine answers, so the queue item would have been invisible to the person whose
queue it is from the day it was added. Those rows now gather into "Waiting on
you" above the day's clients.

**A PDF with no ending is a list of its own.** 0431 asks the negation: a
document in no one of the five endings — filed on a record, sorted as not ours,
set aside, in the queue, or answered by a person. Over all 1,028 documents the
live answer is one row, a USOR 94 from 13 September that was filed as a note,
carries no client on the row and reached nobody's record. That is a data fault
and report-first applies, so it is reported rather than fixed. The first two
drafts of the view were both wrong — one forgot that 'Not ours' and 'Ignored'
are endings and named 42 rows, thirty-six of them correctly sorted circulars —
which is why the rule lives in the view and the verify script asks it. A verify
script holding its own copy of a five-part rule agrees with the practice on the
day it is written and never again.

**`check-packets` passed three of its own faults until they were put back.** It
reads the recogniser out of the migration, builds it, and runs it beside
`looksLikeAPacket` over the names this practice files — the scanner's
`2148_001.pdf`, `form 148 case mgr.pdf`, `billables.pdf`. Three assertions
passed the fault they were written for: `category = 'Invoice'` appears twice in
the view and the check found the label rather than the filter; a function's
name was read as a substring, so renaming it to `that_was_not_a_submission_`
passed; and the send door is named in the migration's own header, so a
migration that called `set_authorization_status` instead still matched. All
three ask for the call or the clause now, and eleven faults each fire their own
sentence.

## The outcome heard this week belonged to last week's application

Phase A's acceptance tests were asked for as a report, and they found two
faults in the assembly layer. Both are now fixed, both are held by
`check-client-period`, and the before and after were measured on the live
database rather than reasoned about.

**An outcome was dated by the application it belonged to.** The status line of
an application template — declined, hired, background check — was read inside a
block that had already been abandoned when the application's own date fell
outside the period. That is the ordinary shape of a week: you apply one week
and you hear the next. The week of 30 November 2026 lost seven client items
that way, across two clients, and three of them were the whole of one client's
week — one employer's decline on the Monday and two background checks on the
Wednesday, against applications typed up late for work done on 23 November.
His week reported "nothing to report from our side". The application is still
dated by the template's date line and still only reported when that date is in
the period; the outcome now has its own window, and nothing is counted twice
because the job-history board is read unwindowed and the board row wins.

The first measurement of this said six, and that is the more interesting half.
It asked the question by reading the same week twice — once from 30 November,
once from 9 November — and counting what the narrow read dropped. An outcome
whose application was typed before 9 November is absent from both reads, so
that number is a floor. **A window cannot be used to measure what a window
loses**, and the only measure that answers is the code with the fault and the
code without it, against the same database.

**The end-of-day rule existed twice.** `lib/period-shape.ts` carried
`endOfDayNeedsANote` and `NOTE_WITHIN_DAYS`, and the assembly layer computed
the flag from them with its own ±2-day read of `notes`, while Home → Today
asked the view. Two answers to one question, and nothing compared them. The
TypeScript copy is deleted; both consumers read `end_of_day_without_note`, and
`check-client-period` now asserts the copy is *gone* rather than asserting it
agrees — a check that two implementations agree is a check that passes the week
one of them changes.

Reading the view also brought 0432's rule with it, which is the point of having
one: the week went from 9 flagged client-days to 26. The four entries saying a
client had been hired are four of them.

## The day the packet went out was the day somebody noticed

Intake step 3 wanted one click to move an authorization to Submitted "with the
sent date". Everything else had been built in 1dee770. The date had not, and
the gap was two layers below where it looked.

`authorizations.submitted_on` already existed and was already the right
column: billing/board-actions.ts calls it the day the packet went to USOR and
a Billing seat can type it on the board. Six of 150 paid parent authorizations
carry a date and none of the seventeen that are Due do, which reads like a
column nothing fills.

**It was being filled, and that was the bug.** `authorization_transition` is a
BEFORE trigger holding "the stamps the flow is defined by, so no screen has to
remember them", and one of them sets `submitted_on` to today the moment a row
becomes Submitted. So a packet filed on 18 November and answered on 8 December
was recorded as sent on the 8th. Nothing was missing; something was wrong, and
the empty column was the evidence of rows that never went through the door.

The first draft corrected the column after the send door returned, guarded by
`submitted_on is null`. That guard can never fire, because the trigger has
already filled it, and the new verify assertion caught it on its first run by
reading 2026-12-08 where the fixture's paper said 2026-12-06. Putting the
fault back is the rule that found this; it found it before the migration was
applied rather than after.

**And the correction would have been worse than a no-op.**
`post_authorization` dates the AR journal entry from
`coalesce(new.submitted_on, practice_today())` as the status moves, so the
posting is made before any later update to the column. Correcting it
afterwards leaves the ledger on the day of the click and the authorization on
the day of the packet, disagreeing about one event, with the money already
posted to the wrong day. A column two triggers read is not a column you
correct after the fact.

So the date is set in the statement that moves the status, where the trigger's
own `is null` guard leaves a supplied value alone and the posting takes the
same value. One value, set once, read by both. That needed the date inside
`submit_authorization_on_send`, so the signature changed and the old function
was **dropped** rather than left beside the new one: a defaulted parameter
added by `create or replace` makes a second function, and the four-argument
call would then be ambiguous between them. `p_sent` is defaulted and last, so
the live RPC in clients/[id]/forms/actions.ts resolves to the new one and
still stamps today, which is the truth for a form emailed now. The dropped
function's grants were restated and then asked for: one copy, `authenticated`
and `service_role`, not PUBLIC.

Two things were left alone and reported instead. `invoices.submitted_on` is
`raise_invoice`'s and feeds `ledger_payment_lag`, so backdating it would move
reporting on 164 invoices; a packet answered late now leaves an authorization
dated the paper's day and an invoice dated the click's. And the by-hand send
route supplies no date, because a form emailed from a client record did go out
today.

**The queue's order was the other half of the stream.** 0430 put the
announcement in and said in its own header that the oldest-first half was the
screen's and was not there. One reader had since been put right and two had
not, and they were wrong in different ways: billing/pending-authorizations
asked for `first_seen` descending, and admin/inbox/inbox-view was already
ascending with a label that said "newest first" over it. A true order under a
false label is worse than either, because it sends somebody to the bottom of
the page for a row that is at the top.

**The entry above this one would have saved a wrong report.** Before any of
this, the two missing pieces were reported as the recognition of packets in
Sent Items and the capture of outgoing mail attachments. Neither was missing.
The Outlook case is covered deliberately by the filed copy, which the agent
picks up within fifteen minutes, and "A packet sent from Outlook is a question
with two answers" says so in as many words. The brief had steps 3 and 5 marked
open when 1dee770 had built both. `BUILD-LOG.md` says what has been done, and
it is the first thing to read before saying something has not been.

What the practice looks like now, asked rather than assumed: over the thirty
days step 5's rule governs, three pieces of authorization-like paper are on
file, none answered, and all three are on the queue - nothing unanswered and
invisible. The 146 unanswered over 120 days are older paper whose
authorizations are already invoiced, which is the view declining to ask a
question that has no answer. One document sits in none of the five endings,
the USOR form of 13 September, now 62 working days waiting.

One more thing came out of the suite rather than the work. Three verify
scripts failed at 9.55pm with "Texts go out between 8am and 9pm" - they send a
text, and the practice's own texting-hours rule refuses them. The suite is
meant to run after the evening's last push and the quiet window opens at 7pm,
so the two rules leave a two-hour window in which the suite can be green.
Reported rather than fixed: the choice between freezing those fixtures' clock
and exempting them is the owner's.

## A team file can be corrected, and withdrawn without being lost

Record brief item 1. Whoever added a report to Team files may now correct what
it says about itself — month, type, name, client, note — and may mark it
*added in error*, which takes it out of the drawer and keeps it. Remove is
still Admin's, and still the only thing that takes a file away.

Three of the four pieces of this were already in the database and did not need
building: `team_files_update` already admitted the uploader and Admin, and
`team_file_log` already watched exactly the five fields the owner named and
recorded each one's before and after. What was missing was the screen, and one
genuine widening: `authenticated` held UPDATE on **all twelve** columns of
`team_files`, `storage_path` among them, so the grant permitted a seat to point
a row at a different stored object while RLS was busy deciding whether it could
write the row at all. 0434 revokes the table-wide grant and names seven
columns — the owner's five, plus the two the withdrawal needs. Live, the seven
are `category, client_id, filename, in_error_at, in_error_by, month, note`, and
`created_at, id, mime_type, size_bytes, storage_path, uploaded_by,
uploaded_by_name` are no longer writable by anybody holding `authenticated`,
Admin included. RLS decides *whether*; the grant decides *what*.

A withdrawal is its own word in the log rather than a field change, because
"Added in error" is what the practice needs to read and `in_error_at: from null
to a timestamp` is what it would otherwise have got.

**The verify script found the fault the migration had just introduced.**
`team_file_events_action_check` allowed three actions — Added, Edited, Removed.
The new trigger writes a fourth and a fifth, so the first withdrawal anybody
attempted would have failed in production, and failed talking about a check
constraint on a table they have never heard of, over a column they did not type
into. Nothing about the migration looked wrong; the eleven new assertions were
run before the screen was trusted and the tenth of them raised it. The
constraint now holds five words, and the new set permits everything the old one
did, so nothing already in the log stopped being valid.

### The check that was asking a question near the rule

`check-migrations` is in `prebuild` and gates every deploy. It reports how many
migrations can refuse a write and how many of those say how they get along with
the live code. With 0434 written and declared, it reported **the same twelve it
had reported before 0434 existed**.

Its trigger-body lookup was
`function NAME\s*\(\)[\s\S]*?\$function\$`. `[\s\S]*?` is lazy, so it stops at
the **opening** `$function$` — the body was never in the match, and a
`raise exception` inside one was invisible. Migrations written `$$ ... $$;`
matched a second branch and were read correctly, which is why twelve were found
at all and every migration written with `$function$` was waved through without
its declaration ever being demanded. The fix captures the dollar-quote tag and
matches it, so the body runs from the quote that opens it to the same tag
closing it.

The count went twelve to thirteen, and all thirteen are declared — so the blind
spot had not yet let an undeclared migration through. Then the fault was put
back: 0434's declaration was removed and the check failed, naming the trigger.
Restored, it passes. A check that passes the bug it was written for is the first
thing to suspect, and this is the fourth time in this repository that the
question being asked was merely *near* the rule.

**Two things cost more than they should have.** `check-migrations` is read by
`prebuild` on every build and had been reporting a number nobody could check
against anything. And the fix to it failed twice before it applied, both times
for the same reason, already written down in this repository: a heredoc halves
backslashes, so a regex written through one arrives with half its escapes and
the replacement matches nothing. The lesson had been recorded and was not
reached for until after it had been paid for again.

## A note is corrected in the open, and nothing deletes one

Record brief item 2. The author corrects their own notes and an Admin corrects
any, both into a history that says who changed which field from what to what.
Nothing deletes a note. *Entered in error* takes one off the timeline and out
of every report, and keeps it.

The report that preceded this had found that who may edit already matched what
was asked — `notes_update` has admitted the author and Admin since it was
written — and that two halves were missing: no history was kept anywhere, and
deletion was allowed. Both are now the other way round, and two narrowings came
with them.

`authenticated` held UPDATE on **all seventeen** columns of `notes`, including
`client_id`, `staff_id`, `staff_name` and the timestamps. An edit could
therefore move a note to a different client or re-attribute it to a different
colleague, and the new version history would have faithfully recorded that
happening. The grant now names the six fields an edit is about. DELETE goes
entirely, policy and grant both: "nobody deletes" is not a rule a policy can
express on its own, because a policy decides *which rows* and a grant decides
*whether at all*. `lib/rls-writes.json` now records `notes` as insert, select,
update — and `note_events` as select only.

Nothing deployed updated or deleted a note, which is why the missing history
had never cost anything: there was no edit screen, so the policy had gone
unexercised since the day it was written. It also means the migration could
not refuse a write the live code makes, whichever order the two went out in.

### A row cannot be updated into invisibility

The first version hid a withdrawn note from everybody but Admin, in the read
policy, so that all nine readers of `notes` would stop showing it without any
of them being changed. The author could then not withdraw their own note at
all. Postgres refuses an update whose new row the updating seat could no longer
read — **"new row violates row-level security policy for table notes"** — and
that is exactly what the brief asks the author to do.

The message says nothing about the cause, and a plain text correction by the
same seat worked a few lines earlier, so it reads as a question about *who*
rather than about *what*. What settled it was taking the one clause back out
inside a rolled-back transaction and watching the withdrawal succeed.

So the policy keeps the author and Admin able to read it, and the **timeline**
does the hiding: the client record draws the live notes and puts the withdrawn
ones behind a count. Every other seat loses the row outright. The undo stays
with whoever made the mistake, which is the better place for it.

### RLS was never going to be enough on its own

Hiding a note in the read policy covers every reader holding a staff session.
It does not cover the service role, and one reader runs as it:
`lib/report-drafts.ts` calls `buildPeriodContent(admin, …)` three times. RLS is
not a rule the service role is subject to, so a withdrawn note would have been
hidden from every screen in the practice and still printed in a drafted report
— the one place it most needs not to be. The filter is therefore in the query
as well, in all five derived-content readers: `report.ts`, `report-period.ts`,
`client-period.ts` twice, and `form-autofill.ts`.

### What the checks and the suite found

Three faults, none of them in the part being built:

- **`check-reports`** refused the correction action for reading the category
  straight off the form instead of through `noteCategoryFromForm`. The rule is
  good and the check runs it rather than reading it — its own comment records
  that an earlier version matched the guard in the source and passed with
  `false &&` written in front.
- **`verify_activity` and `verify_no_warrant_in_prose`** both failed on
  `note_events_note_id_fkey`. Neither has anything to do with notes being
  corrected; both write a note, read it and delete it as the owner, where the
  revoked grant does not apply. The key is now `on delete cascade`.
- **`verify_system_account`** named the new table: a table with no write
  policies at all is not the same answer as a table that refuses the system
  account, and it asks the rule of every table rather than of a list.
  `apply_system_read_only` is now called on it.

`note_events` deliberately carries **no `client_id`**.
`verify_records_request` asks the catalog for every table holding one and
requires each to be in a client's records bundle or on a written list of
exclusions, so a `client_id` here would have forced a decision about what a
client is owed that the brief does not make. The note carries the client,
nothing deletes notes, so the path always resolves.

## 21 December 2026, evening — the grants gap, and the dump becomes a practice

### Half of the defaults granting new objects away are ours

The standing diagnosis was Supabase's: *"Supabase sets default privileges
granting new objects in `public` to `anon` and `authenticated`, and
`revoke … from public` does not say otherwise."* True, and incomplete. Two of
the defaults doing this were set here, deliberately, and are still in force:

```
0003_rls.sql:21   alter default privileges in schema public
                    grant select, insert, update, delete on tables to authenticated;
0086:77           alter default privileges for role postgres in schema public
                    grant execute on functions to authenticated, service_role;
```

0003 states its reason in its own comment — *"now and for any table a later
migration adds"* — and in 2026 that was the right call: it is what stops every
new table being unreachable until somebody remembers a grant. 0086 did the same
for functions while closing them to `anon`.

523 live grants rest on those two lines alone. That is the mechanism behind a
new function arriving callable, and it matters because **it is ours**: waiting
for the platform to behave differently will not close it.

### What the replay handed over for free

The replay database is the migration files with no default privileges at all,
so production-minus-replay is close to the list of grants no file asks for. Read
two ways that agree — a `pg_dump` parsed for its `GRANT` statements, and the live
catalogue asked again with `aclexplode`, `has_table_privilege` and
`has_function_privilege` — 1,996 grants to `anon` or `authenticated` on `public`
sort into 798 a migration names, 523 a standing default covers, and **675 that
no file asks for in any form**:

| | |
|---|---|
| MAINTAIN, REFERENCES, TRIGGER | 149 tables each, to `authenticated` |
| TRUNCATE | 126 tables, to `authenticated` |
| USAGE, SELECT, UPDATE on sequences | 17 sequences, to **`anon`** and to `authenticated` |

`grep` finds no `grant` naming TRUNCATE or MAINTAIN anywhere in the 472 files,
and the replay holds none of the four — two instruments, same answer.

Two of those matter rather than three. **TRUNCATE is the one write row-level
security does not see**, by design, there being no rows to filter: for the
sixteen record-keeping tables in that list the policies are not a backstop and
the grant is the whole of the gate. `access_log` — the evidence behind every
access question this practice asks — carries TRUNCATE, and DELETE on top, the
latter riding 0003. `migrations_applied` and `note_events` are clean on all
four, because somebody wrote those revokes by hand.

And **`anon` holds USAGE, SELECT and UPDATE on 17 sequences, which is the whole
of what `anon` can reach in this schema** — no table, no view, no function. The
seventeen are not a random seventeen: the access log, note events, client
deletions, staff record changes, authorization corrections, consent events,
retention dispositions. 0003 revoked everything from `anon` `on all tables in
schema public` and set a default privilege to keep doing it; a sequence is not a
table, so neither line ever touched them. UPDATE on a sequence is `setval` — it
reads no row and deletes none, but it can set the counter back so the next write
to an append-only table collides with an id already there and fails.

No route in the app issues TRUNCATE or `setval`: PostgREST has no such verb,
staff hold no database connection, and a seat cannot send arbitrary SQL. These
are privileges held, not doors standing open — which argues for closing them
cheaply rather than for leaving them.

### The rule as written is satisfied by a revoke naming three of seven

`read_rate_samples` arrived on 18 December granting SELECT and came out with
`authenticated` holding INSERT, UPDATE and DELETE as well. Those three were
revoked and are closed. TRUNCATE, TRIGGER, REFERENCES and MAINTAIN are open
today, because the revoke named the three privileges that had been noticed.
**A list of privileges is a list that goes stale**; `revoke all` followed by the
grants the object actually needs does not. Reported for the owner's ruling
rather than changed.

What is **not** a finding, checked and stated so nobody re-opens it: of all
1,996 live grants, the number whose last word in the files is a `revoke` with no
later grant is **zero** — every explicit revoke holds. `sms_provider_for` is
granted to `authenticated` by name in 0450 and again in 0452; what was wrong
last week was PUBLIC, and PUBLIC is closed.

The full list by object and grantee is
`../zion-schema-snapshots/2026-12-21-grants-no-file-asks-for.md`.

### The instrument's own three faults

All three found by putting a known answer in and watching the script get it
wrong, which is the only way any of this is worth reading:

1. The first run reported 22 root failures in the replay and 14 were the
   harness. The first run of the grant script reported 837 unasked grants, and
   the difference between 837 and 675 is almost entirely its own blind spots.
2. **Block comments.** It missed `grant select (direction) on public.contact_log`
   because 0394 puts a `/** */` above it and the parser stripped only `--`.
3. **Grants built at run time.** 0039 writes its column grants with
   `execute format()` out of the catalogue, so 43 column grants on four tables
   exist in no file as text. They read as unasked until 0039 was read properly.
   Function signatures are the third: the files write `f(uuid, text)` and the
   catalogue writes `f(p_client uuid, p_number text)`, so functions are matched
   on the bare name and a revoke on an old signature reads as the same object
   as a grant on a new one.

### The dump is a job now, not an evening

`scripts/dump-schema.mjs`, registered by
`scripts/install-schema-dump-task.ps1` as a per-user scheduled task at 02:00
every Sunday — no elevation, no stored password, `-StartWhenAvailable` for the
Sunday the machine was asleep. It writes a dated `pg_dump --schema-only` beside
the others, with privileges and every schema.

Three things it does that `pg_dump >file` does not: it writes to `.part` and
renames only after reading the file back and finding tables, policies and grants
in it, because a half-written dump that looks like a dump is worse than none; it
takes privileges on purpose, the first attempt on 21 December having used
`--no-privileges` and been thrown away; and it records `job_runs` **after** the
file is written, because a job that records itself first is a job that reports
health on the week it broke.

`supabase/verify_the_schema_is_dumped.sql` is what notices it stopping: over
eight days and the evening suite fails. It asks `job_runs` rather than the
folder, because the dated files are outside the repository and no builder and no
other seat can see them. Both faults were put back inside a rolled-back
transaction — the run set three weeks old, and the row deleted — and the check
caught both.

### The replay cluster has a durable home

`C:\Users\FrancisWeah\zion-replay`, outside OneDrive and outside the session
scratchpad that a reboot clears: `pg17/` (the EDB binaries-only build, no
installer and no service) and `pgdata/`, started on `127.0.0.1:55432` and
confirmed loopback-only from the running server. The replay is a thing this
practice runs now rather than a one-off, and `pg_dump` lives there too — it is
what `scripts/dump-schema.mjs` reaches for first.

## 22 December 2026, morning — a definition does not come back

0462 made a migration file apply once. This is the other half, and it is the
half that would have stopped 17 December: the same function body re-sent in any
other shape, by any client, from any machine.

**The guard is keyed on what, not on who.** An earlier design that unlocked for
the session holding the migration runner's own variable was withdrawn in the
brief, because the channel that evening *was* the migration runner. 0464's
`definition_history` is append-only: one row per function and body, in the order
the practice saw it. The newest row is what is live; an older one is a body the
practice has moved on from, and an event trigger on `ddl_command_end` refuses it.
Three cases, one refusal — a body never seen is recorded and allowed, which is
every ordinary migration; the body already live is allowed and not recorded
twice, so an idempotent migration stays idempotent; a body seen and superseded
is refused.

**Event triggers work here, which was checked first.** The `postgres` role on
this project is not a superuser (`usesuper` is false) and Supabase grants it
`CREATE EVENT TRIGGER` anyway. Both halves were proved in a rolled-back
transaction before anything was written: that one can be created, and that it
actually fires and refuses, while leaving a function it does not name alone.

**The seed is most of the file, and had to come from the replay.** A guard with
an empty ledger protects nothing — the first time any definition moves, the old
body has never been recorded, so it goes through, and the 17 December statements
would have been allowed. Production holds one version of each function; the
migration files hold the whole sequence. So the sequence was read out of them:
all 473 replayed into the local Postgres one at a time with every function's
rendering recorded after each file (`scripts/replay-migrations.mjs --history`).
574 functions, 799 bodies, 225 superseded, 224 of them seeded.

That the hashes are comparable across servers at all was checked rather than
assumed. `pg_get_functiondef` renders identically on the replay's 17.12 and this
project's 17.6 for three functions unchanged since they were written, and —
better evidence — the two 17 December bodies re-applied on production hash to
exactly what the replay recorded. The one body left out of the seed is
`authorization_is_coaching(pg_catalog.uuid)`: 0225 replaced 0180's and 0230 put
it back, so it is live today, and recording it as superseded would have the
ledger calling a live definition one the practice had moved on from. That is
also this repository's own example of a deliberate return, and the reason the
escape exists.

**The escape names one object.** `set local zion.definition_return =
'public.the_function()'` allows a return and records it as `returned
deliberately`, so it is visible afterwards rather than silent. An old file
re-run wholesale carries no such setting, which is exactly the 17 December case.
The alternative needs no setting at all: change one line of comment inside the
body and the hash is new.

**The first dry run was green on a probe and let the real statement through.**
This is the finding worth keeping. The synthetic test — create a function, move
it on, send the old body back — passed, and `invoice_number_from_the_ledger()`
went straight through, because the seed was keyed on `oid::regprocedure::text`,
which leaves the schema off when it is on the search path, while an event
trigger reports `public.invoice_number_from_the_ledger()`. Nothing matched, so
nothing was refused. Both sides now use `pg_identify_object`, which is where the
trigger's own `object_identity` comes from, so the two agree by construction
rather than by resemblance. A guard proved only with a statement *shaped like*
the one it was written for is a guard that has not been proved.

**The proof the owner asked for.** The dry run sends the two bodies of 23:29 on
17 December, extracted verbatim from 0323 and 0324, and both are refused. The
other two statements of that evening were `alter table public.invoices alter
column number set default 955900` and `... disable trigger invoices_number`,
which this guard does not refuse and should not — it is about function
definitions. `verify_invoice_numbers.sql` already fails on both, and the dry run
applies them and asserts that state rather than claiming it.

**What the suite found that the new script could not.** 0464's own verify script
was green while three things it had broken were true. Two verify scripts replace
a live function with a stub and put the real definition back from the database's
own text — which is, to the guard, a return to a body superseded a moment
earlier; both now name that one object with the escape, in a transaction that
rolls back anyway. And the new table did not carry 0120's three restrictive
system-account policies, which a new table never does: that is 0465, applied
after 0464 rather than folded into it, because the ledger now refuses a second
application of 0464 and a forward migration is the only route left. The rule
0464 enforces, enforced against its own author within the hour.

`verify_a_definition_does_not_come_back.sql` joins the suite. It names the two
17 December hashes explicitly, because a seed that quietly emptied would leave
every other assertion in it green over a guard with nothing to refuse. Three
faults were put back and each was caught: the event trigger disabled, 0323's
recorded body deleted, and a seat given the ledger to read.

## 22 December 2026, afternoon — the grants rule, and what 0464 left open

The rule for a new object in `public` changed from *"an explicit revoke naming
the privileges it must not have"* to **`revoke all`, then the grants the object
needs** (owner, 22 December). The old wording was satisfied by 0451's revoke,
which named three privileges out of seven and left `read_rate_samples` holding
TRUNCATE, TRIGGER, REFERENCES and MAINTAIN three days later. A list of
privilege names is a list that goes stale.

`scripts/check-new-object-grants.mjs` reads the migration's text in `prebuild`,
from 0466 on — judging the 465 files before it would have had the check turned
off within the hour, and what those files left behind is a separate question
under review. It strips `--` and `/* */` comments and dollar-quoted bodies, so
a revoke written inside a function body or a comment does not count as one; it
computes an identity sequence's name from the table and column rather than
guessing at it; and it fails a revoke that lists privileges as readily as one
that is missing.

**Seven faults were put back as fixture migrations before it was trusted, and
they earned it immediately: the first run had the wrong capture group and
passed all seven.** With that fixed it fails a file that never revokes, one
that revokes a list, one whose revoke is inside a block comment, one that
revokes from PUBLIC only, a function the file defines and never names, and a
table's identity sequence — and passes a correctly shaped file.

### What 0464 left open

The two fixtures in that list which are not hypothetical came from 0464 — the
migration written the night before to enforce the December rules. Found while
triaging the grants no file asks for, a day after applying it, with its own
verify script green on both:

- **`definition_history_id_seq`** held USAGE, SELECT and UPDATE for `anon` and
  `authenticated`. `revoke all on table` does not reach the sequence behind an
  identity column — it is its own object with its own default privilege. 0464
  revoked everything on the table and read the table's privileges back from the
  catalogue, and both of those were right, and the sequence was never named.
  Seventeen older sequences in this schema stand open for the same reason.
- **`definition_history_is_forward_only()`** was executable by every seat. 0464
  defines three functions and revokes two. The verify script asserted that
  *"neither new function"* was callable, which was true of the two whoever wrote
  it had in mind.

Neither exposed anything: the column is `generated always as identity`, so
Postgres performs the `nextval` itself and nothing needed the USAGE, and a
trigger function called directly raises *"can only be called as a trigger"*.
0466 closes both with `revoke all` and reads the result back from the catalogue.
Its dry run was generated from the migration **and its rollback**, so what was
proved was the two files: the state before, the migration, and that the
rollback restores all six grants and removes the ledger row.

The verify script was amended to stop naming functions. It now asks the
catalogue which functions touch the ledger — by body, so a rename does not hide
one — and asserts that none is callable by a seat, with a control that fails if
the search finds fewer than three. It also asks about the identity sequence.
Three faults were put back and each was caught, and the third was caught by a
different assertion than the one aimed at it: renaming the function out of the
name search left it findable by its body, which is the behaviour that was
wanted.

The suite ran 200 of 200 after 0466.

### The 675 grants nobody asked for, triaged

Review only; nothing was revoked. The ruling's discriminator — *a grant without
a permissive policy grants nothing* — is right, and the 675 turned out to be the
wrong set to ask it of: **none of them is a privilege row security is in the
path of.** They are MAINTAIN, REFERENCES, TRIGGER and TRUNCATE on 149 tables
and three privileges on 17 sequences, with no table SELECT, INSERT, UPDATE or
DELETE among them. Applied mechanically the rule would have called TRUNCATE on
`bill_by_defaults` harmless, where the grant is the whole of the gate.

What the triage found instead: **2 load-bearing** and now permanently exempt —
USAGE on `retention_dispositions_id_seq` and `sms_consent_events_seq_seq`, whose
columns are serial defaults rather than identity columns, so the `nextval` runs
as the inserting role and a real seat's insert spends it; **149 inert** —
REFERENCES, which needs ownership of a referencing table, and these roles own
nothing in `public` and hold no CREATE on the schema; and **524 real**, none of
which any channel reaches. That last was read rather than argued: all 611
function bodies in `public` contain no `truncate`, `setval`, `create trigger`,
`vacuum`, `reindex`, `cluster` or `add constraint`, against a control finding
166 of them say `insert`.

It is in `../zion-schema-snapshots/2026-12-22-grants-triage.md`, with every row
in the `.csv` beside it.


## 22 December 2026, evening — the practice records its schema changes

Item 6 of the December queue: `log_statement` is `ddl` on this project, so every
DDL statement reaches the Postgres log with the user and the client address, and
**the log holds seven days**. Measured rather than looked up: a 24-hour slice of
14 December returns 0 rows and one of 16 December returns 1,683.

### What was in the window, captured before it goes

The only record anywhere of the two bare statements of 16:29 Mountain on 17
December is that log, and it rotates away on 24 December. 0462's ledger records
migration files by content hash and those were not files; `definition_history`
records function bodies and those were a column default and a trigger. Both of
those answer *which file* and *which body*; neither answers *what ran*.

It is now written down, in
`../zion-schema-snapshots/2026-12-22-the-ddl-record-of-17-december.md`, and the
metadata answers the question that has been open since 17 December. Ten DDL
statements in the twenty-four hours, and the four of 23:29:07.126 to
23:29:08.703 UTC each arrived **on its own backend** — four process ids, four
session ids, each session starting in the same second as its statement, from
consecutive source ports on one host. That is a client that connects once per
statement, which is what `scripts/run-sql.mjs` does. Not a `psql` session, not
the management API, nothing holding a session open. **The statements came
through this repository's own SQL runner, from the machine the working clone is
on**, and the two bare `ALTER TABLE`s were sent the same way as the two
migration files either side of them. Client addresses are deliberately left out
of that file: there was one, it is the practice's own network, and it is in the
log until it rotates if it is ever wanted.

### The forward half

0467 adds `public.schema_changes` and two event triggers — one on
`ddl_command_end`, one on `sql_drop`, neither with a `when tag in (…)`, because
an audit that names the commands it cares about misses the command nobody
thought of. It records the tag, the object, the statement text, who connected,
who it ran as, the database, the client address, the application name, the
backend and the transaction. Append-only by trigger, the owner included;
`revoke all` on the table, on its identity sequence and on all three of its
functions, read back from the catalogue; 0120's three system-account policies
carried in the same file rather than in a second one.

**`application_name` was the half the log could never answer** — there is no
`%a` in `log_line_prefix` and that prefix is Supabase's to set. 0467's column
for it came out null on the first dry run, because nothing in this repository
had ever set one, and a column that is always null answers nothing.
`run-sql.mjs` now reports `zion run-sql <file>` and `verify-all.mjs` reports
`zion verify-all`.

Three things the dry run found, each of them worth more than the thing it was
checking:

- **`apply_system_read_only` was called before the event triggers**, so the
  three `CREATE POLICY` statements ran unrecorded and the record's coverage of a
  change to who can see what was never proved. The call moved below the
  triggers. A change to who can see what is the DDL this exists for above all
  others.
- **`check-invoice-numbers` failed the file** — correctly. The probe used a
  column called `number`, and that check reads every migration since 0323 for
  `alter column number set default` on any table. The probe's column is now
  `invoice_no`: the shape being proved is `ALTER TABLE … SET DEFAULT` and the
  column's name is not part of it.
- **But the header quotes the real statement**, which that check also read, and
  the answer there was not to stop quoting it. A commented-out ALTER gives
  nothing a default. `check-invoice-numbers` now strips comments before
  matching — and was shown to still fail on a real statement and to pass a
  commented one. A check that reads prose as SQL gets worked around by whoever
  hits it next, which is how a check stops being trusted.

0467 was **rolled back and re-applied** to make those changes, rather than
edited in place: the ledger's key is the content hash, so editing an applied
file leaves the file claiming one hash and the ledger holding another. The
rollback had been authored first and proved in the dry run, which is what made
that cheap.

`verify_the_practice_records_its_schema_changes.sql` asks the catalogue which
functions touch the record rather than naming them — the lesson 0464 taught —
and then puts the fault back: it runs the two shapes of 16:29 on 17 December,
plus a policy, a revoke and a drop, and asserts each is recorded with who sent
it and through what. Four faults were put back against it and each was caught,
and disabling the `ddl_command_end` recorder tripped the behavioural assertions
as well as the registration one, which is the half that matters.

The suite ran 201 of 201.

### The one deliberate weakness, stated

The handler swallows its own errors and raises a warning rather than refusing
the DDL. A silent gap in an audit is bad; a `CREATE TABLE` refused during a
Supabase platform operation, a restore or a branch creation is worse, and this
trigger fires on every DDL statement in the database including theirs. The
audit yields to the practice staying up, and says so in the log when it does —
which is itself a log that rotates. It is the honest trade-off rather than a
good one.


## 22 December 2026, evening — a gate answers false, never null

The definer partition's control found a hole, and it was live.

The owner's ruling asked for a sample of ten from the 89 definer functions that
call one of the house gates, to decide whether "names a gate" means "is gated".
All ten act on the gate's result; none names one and ignores it. But
`correct_payment` carries a comment nobody else had acted on — *coalesce,
because a gate that cannot identify its caller must refuse rather than wave
them through: `not null` is null, which is not true* — and it was the only one
of its class that was safe.

`current_staff_role()` selects a bare `s.role` and is null for any caller with
no active row in `staff`. Three gates are built on it by comparison rather than
by `exists`, so all three answered null. Proved against production, read-only,
before anything was written:

    current_staff_role() = NULL   warrant_hands() = NULL   billing_hands() = NULL
    keeps_client_records() = NULL
    guard "if not warrant_hands() then raise"        fired: f
    guard "if not coalesce(billing_hands(), false)"  fired: t

Twenty-eight functions a seat can call were guarded through those three and
twenty-five of them write: warrants, payments, authorizations, invoices, client
phone numbers, contacts, the texting number, SMS consent and the weekly
updates. A definer function runs as the owner, so row-level security is no
backstop inside one, and `warrant_lines.decided_by` is nullable, so the insert
survives. Two logins existed with no active staff row. It defeated the ruling of
14 November that warrants are Admin's alone.

### Four changes, not two

The ruling asked for `warrant_hands` and `billing_hands`, and asked that the
claim behind that number — that all seventeen are guarded through those two —
be proved before it was relied on. It is true of the seventeen and false of the
class. Asking the catalogue for every no-argument boolean function that decides
from the caller's identity found **`keeps_client_records`**, which no warrant or
billing search would ever have returned and which eleven writers negate. Asking
which functions compare `current_staff_role()` *directly* found
**`add_authorization`**, whose own first guard is such a comparison and goes
through no gate at all.

Four others compare it directly and are safe, each for a reason recorded in the
migration rather than left to be rediscovered: `days_to_account_for` and
`to_file_is_mine` compare inside a `where` and an `exists`, where null is simply
not a match; `can_record_job_search` puts `is_active_staff()` first, and `false
and null` is false; `request_hours_correction` refuses a null
`current_staff_id()` three guards earlier, and that function filters on
`s.active`.

### What the work turned up on the way

- **The rollback was refused by 0464.** Every restoration in it is a definition
  coming back, which the definition-regression guard exists to refuse. Its
  escape is `zion.definition_return`, which takes one object identity at a time
  and records the return as deliberate — so the rollback names each of the four.
  Good design, found rather than worked around.
- **`check-new-object-grants` failed the migration**, because `create or replace`
  of an existing function looks like a creation. It now reads the whole
  migration history and treats a name an earlier file created as a replacement,
  which keeps its privileges and needs no revoke. The rule is not weakened: a
  function genuinely new in this file, written as `create or replace` the way
  most of this schema is, is still judged as new, and a fault fixture proves it.
- **The standing check's second assertion was decoration when it was written.**
  It matched `in\b`, and Postgres regular expressions are not Perl's — `\b` is a
  backspace character. A function carrying exactly the forbidden guard passed.
  Found by putting the fault back, which is the only way a pattern that cannot
  match is told apart from a database that is clean.
- **Two verify scripts were passing because of the hole.**
  `verify_one_door` called `add_authorization` as postgres and called that "the
  door works"; `verify_billing_unlocked` called `bulk_close` the same way. Both
  now take a real seat for the call and assert the refusal with no seat, which
  is what they should have said all along. A fixture that passes through a hole
  is a fixture that reports the hole as a feature.

`verify_a_gate_answers_false_never_null` finds a gate by its shape — in
`public`, returns boolean, no arguments, decides from who is calling — and
asserts every one answers true or false, with a floor so that finding none
cannot pass. Three faults were put back and each was caught, including a
brand-new gate written the wrong way, which is the case it exists for.

The suite ran 202 of 202.


## 22 December 2026, late — the fixture sweep

Fix the instrument before pointing it at 171 functions. A suite that can
certify a hole is a suite whose green is not evidence.

**The answer is two. The two already found were a pair of mistakes, not a
habit.** Of 202 verify scripts and 110 caller-gated functions, fifteen call
sites hold no seat and every one of them is legitimate: eleven call
`generate_notifications`, whose guard is `if auth.uid() is not null and ...` and
which therefore admits a caller with no identity on purpose, because the nightly
sweep has none; and four sit inside a block asserting that the refusal happens.

What that cost was four faults in the sweep itself, each of which would have
produced a confident wrong number, and three of which were only visible because
the two known examples were used as a control:

- **The outer `begin`.** A verify script's body is `do $$ ... begin`, counted as
  an exception block, so all 106 call sites came back inside one — a number that
  does not change whatever the scripts do, which is the signature of a question
  asked beside the rule rather than at it.
- **Multi-line `set_config`.** Fifteen scripts take their seat as
  `perform set_config('request.jwt.claims',` with the value on the next line. A
  line-wise read saw the call and not the value, so every call after it looked
  unseated: 60 "success-expecting unseated calls" in a suite that is green.
- **String literals.** `has_function_privilege('authenticated',
  'public.add_authorization(uuid, ...)', 'execute')` names a function and calls
  nothing. `verify_access_grants` came back with ten unseated calls on one line,
  all of them privilege assertions.
- **Block comments with apostrophes.** The house style is long `/* */` comments
  written in English, so they contain "the practice's baseline". The scanner met
  that apostrophe, decided a string literal had begun, and swallowed every line
  to the next one — so line numbers and the seat state carried past any such
  comment were both wrong. `verify_money_baseline` was reported as an unseated
  call at line 154 when the call is at 146 and the line above it takes the seat.

And one the control found rather than the code: **the pattern is not "connected
as postgres".** `verify_billing_unlocked` was passing through the hole as
`service_role`, which never has an `auth.uid()`, so `current_staff_role()` was
null for it exactly as for nobody at all. The first sweep caught
`verify_one_door` and missed it — one of two known examples, which would have
turned an undercount into a report. `service_role` is now part of what "no seat"
means, except for the six functions that name `auth.role()` or
`filing_caller_role()` and so mean to admit it.

`check-verify-seats` holds it, in `prebuild`. It works out which functions gate
on the caller from the migrations' own text, because prebuild runs inside the
deployment and has no credentials — the last migration to define each function
wins, since almost everything here is `create or replace`. It agrees site for
site with the catalogue-reading sweep, which is two instruments written
independently reaching the same fifteen.

The declaration is `-- unseated: <why>` beside the call, not an exemption on the
file and not a list kept in the check: the reason sits where whoever changes the
call will read it. Three faults were put back — a declaration removed, a
declaration with no reason after the colon, and the body-reading broken so the
floor fires — and each was caught.


## 23 December 2026, evening — a gate answers false, never null: the texting half

0468 fixed three gates. These three answer null by a different route and 0468
did not touch them.

`filing_caller_role()` returns `auth.role()` for the service role and otherwise
falls through to `current_staff_role()`, which is null for a signed-in caller
with no active row in `staff`. The guard is `if v_who not in ('service_role',
'Admin', 'Job Search', 'Reports')`, and `null not in (...)` is null, which is
not true — so it refuses nobody. Proved against a real seatless login before
touching anything: the guard answered NULL and fired for no one.

`record_text_sent`, `record_text_failed` and `cancel_scheduled_text`. All three
write, all three are definer, all three are callable by any signed-in seat.
**`cancel_scheduled_text` is the sharpest: a seatless login stopping a client's
scheduled text is a client-facing effect, not a privilege question** (owner, 23
December 2026). Six sibling functions decide from the same value and all six
handle the null deliberately — three with `v_role is null or`, two with
`coalesce(v_role, '')`, one with both — so the remedy is the one the siblings
already use, and this was three omissions in a family that otherwise gets it
right.

**The standing check could not see it, and that is the more useful half.**
`verify_a_gate_answers_false_never_null` asked about `current_staff_role()` in
an `if not` shape. This is a different function, assigned to a variable, and
compared with `not in` — a question asked near the rule rather than at it, in
the check written the day before to stop exactly that. A narrow check is worse
than none, because it manufactures confidence (owner, 23 December 2026).

So section 2 now asks the **shape**: which functions take a value that answers
*who* rather than *may* — `current_staff_role()`, `filing_caller_role()`,
`current_staff_id()` — and then decide from it, inline or through a variable,
with `not in`, `<>`, or inside a boolean expression, without holding the null
down. Holding it down is a `coalesce` or an explicit `is null` test of the same
thing. `is distinct from` is excluded, because it is null-safe by construction
and is the idiom for this; a check that flagged it would be telling people to
stop using the remedy.

It was controlled the way the fixture sweep was controlled — against known
positives, live, before the fix. It failed on all three, by name, in their
pre-fix form, and went green on them the moment 0469 applied.

**And it found twelve more.** Six of them put the flagged guard in the function's
*first statement*, so no earlier gate refuses first. They are not fixed — that
was ruled to the three — but they are named in the script, printed on every run
as OUTSTANDING, and anything not on that list fails the suite. The same course
0466 took with the historical grants, and for the same reason: a check that
failed twelve functions on the day it landed would be turned off within the week.
`post_web_reply` among them is client-facing and wants a ruling first.

Also recorded, and corrected: the claim of "zero outbound SMS" in an earlier
report was wrong. The column holds `'Outgoing'`, and the query asked for
`'out'`. Six texts went out after 0468, the last at 09:55 on 23 December, each
with `sent_at` recorded — which is `record_text_sent` running as the service
role and succeeding, and far better evidence than the structural argument it
replaced.


## 24 December 2026, early — the ten, and the one the assertions found

The ruling was nine. It is ten, and the tenth was found by obeying the half of
the ruling that was not about fixing anything.

Three functions had been left alone on the strength of a reading — "I read them
as benign" — and the ruling asked that each reading be **proved rather than
recorded**: a comment is not a check (owner, 23 December 2026). Writing those
three assertions falsified one of them.

`note_staff_file_access` decides with
`if not (is_admin() or v_owner = current_staff_id())`. For a caller with no
active row in `staff` that is `not (false or null)`, which is null, so it skips
the refusal, skips the logging, and falls through to `return true`. **It
authorises a link to somebody's personnel file and leaves nothing in the access
log saying anybody looked.** Called for real before it was touched, it answered
`t` and wrote 0 rows. It carries the fault twice; the second comparison takes
`is distinct from`.

The other two stand, and now say why in the suite instead of in prose.
`offboard_staff` refuses on `is_admin()` in its first statement, and `is_admin()`
answers false rather than null, so the self-offboard check below it is only ever
reached by an Admin — who has a seat by construction. `note_staff_personal_access`
falls past `p_staff = current_staff_id()` into `if not is_admin()`, which refuses.
Section 4 of the verify script proves both by calling them, and the outstanding
list is two rather than twelve.

**Six of the ten put the flagged guard in the function's first statement**, so no
earlier gate refused first. What a signed-in caller with no staff seat could do
before this: post a reply into the website chat a member of the public is
reading, mint a link to anybody's personnel file without the log recording it,
confirm somebody else's auto-closed work session, withdraw anybody's team file,
assign and match and spam-mark conversations, create a referral, close a client,
set a credential requirement.

Two of the ten are proved by **being called** rather than by having their guards
read back — `post_web_reply` and `note_staff_file_access`, the two that reach a
client or a personnel file. That is safe inside a migration: a stray write aborts
the transaction and rolls back with it.

**And the probe for the second one passed by not running.** It read
`staff_files` after taking the seatless seat, where row-level security hides
every row, so `v_file` was null, the `if` fell through, and the run looked clean.
It reads the id as postgres before the switch now, and **raises** if there is
nothing to ask with. A fault injection that never applied is indistinguishable
from a check that cannot fail, which is the second time that shape has cost an
evening here.

Each function is re-emitted verbatim from `pg_get_functiondef` with one line
changed — two for `note_staff_file_access`. `confirm_auto_closed_session` takes
`is distinct from` rather than a coalesce onto a sentinel, because it compares
two uuids and that is the remedy `sign_tax_form` already uses on the same
comparison. The team-file trigger takes the coalesce around the whole
disjunction, because `false or null` is where its null lives.


## 24 December 2026, afternoon — the database is whoever has no session

`writing_as_the_database()` was `current_user = 'postgres' and
current_staff_id() is null`, and SECURITY INVOKER. Inside a postgres-owned
SECURITY DEFINER function `current_user` is already the owner, so the first half
is always true there and the gate collapses to its second half: **"has no staff
seat"**. Every guard built on it admitted any signed-in caller without an active
row in `staff` — a deactivated staff member who still holds a login, which on 22
December was two people.

Proved before anything was touched, and it is the control the fix is measured
against: such a login turned an authorization from `Due` to `Closed` through
`set_authorization_status`.

**The concept was wrong, not the caller** (owner, 23 December 2026). Narrowing
`set_authorization_status` would have left the next function that reaches for
this gate getting the same wrong answer, so the fix is in the gate.

`auth.uid()` is the discriminator it wanted all along. pg_cron has no JWT at all
and the service role has a JWT with no `sub`, so both answer null; a seatless
signed-in caller has a `sub` and answers non-null. `current_staff_id()` could not
tell the third from the first two, because it asks *whether there is a staff
row* and none of those three has one. `auth.uid()` asks *whether a person is
signed in*, which is the question a gate named for the database is trying to ask.

All three callers were enumerated and all three are postgres-owned definers
reachable by no unauthenticated seat: `set_authorization_status`, and the
triggers `e_delivery_consent_is_theirs` and `e_delivery_consent_on_insert`. The
two consent triggers get **stricter**, which is correct — they meant the
database, not anybody without a staff row.

### What the dry run caught, twice, before it mattered

**The gate is the owner's alone.** Its ACL is `postgres=X/postgres`: `anon`,
`authenticated` and `service_role` all hold no EXECUTE, because it only ever
runs inside the definers that call it. Two of the three proofs had been written
to call it directly and could not; and the grants assertion had been written the
wrong way round, claiming `authenticated` *keeps* an EXECUTE it never had. Both
proofs now run **end to end through `set_authorization_status`**, which is
better evidence than reading a gate, and the assertion now says what the catalog
says: callable by no seat.

**And a probe read a table from the seat it was impersonating.** It selected the
`Due` authorization *after* taking the seatless seat, where row-level security
hides it, so it passed a null id and failed with "That authorization does not
exist" — the right answer to the wrong question. It reads the id as postgres
before the switch now. That is the second time in two days the same shape has
cost a run: **a fixture that reads as the seat it is testing sees what that seat
sees, which is usually nothing.**

Both the service-role proof and the rollback's own check close an authorization
for real and undo it with a sentinel exception that rolls back only that block,
so neither a dry run nor a genuine rollback can leave a status changed by a
probe. A refusal propagates instead of being swallowed, so the migration aborts
rather than reporting success it did not earn.

## 28 December 2026, evening — a number can be on a record twice

The verify suite had been recorded FAILING since the evening of 24 December,
naming `verify_money_and_billing_agree`, `verify_portal_rls`, `verify_revenue`
and `verify_worklist_counts_once`. All four of those are green and have been
since half an hour after that record was written: they were red only while 0472
was applied, 0472 was rolled back, and **nothing wrote the record a second
time**. It was read as current for four days.

The four that were actually red tonight were four others —
`verify_portal_messages`, `verify_texting`, `verify_the_threads_board` and
`verify_web_chat` — and they were one fault.

### What was broken, and what it looked like on screen

`message_inbox` asked `sms_consent_numbers` for the consent on a thread's
number with a bare scalar subquery. That view sits on `client_numbers`, a
three-way union of the client's own number, their extra numbers and their
contacts' numbers, and nothing stops one number being in two of them. A contact
was saved on 23 December carrying the client's own mobile; it did nothing until
28 December at 14:46 Mountain, when consent was recorded and a text thread was
opened to that number in the same transaction. From that minute the subquery
had a row to evaluate and raised for every caller.

There are four callers — the dashboard, the sidebar waiting count,
Messages → Texts and the notification feed — and every one of them reads
`data ?? []`. So nothing broke. **The inbox drew empty, the badge read zero and
the dashboard said nothing was waiting, for every seat, with 56 conversations
behind it and a message that had arrived five minutes earlier.**

### Fixing the class, not the call

The gate, `sms_outgoing_requires_consent`, read the same view with `limit 1` and
no order. It never raised — it let the planner choose, so the same text could be
filed against the client or against their sister on different days and a refusal
could name either. Filing that as a finding would have left a known reader
guessing behind a green check, so it went into the same migration.
`client_threads_board` was already right: it aggregates and orders the client's
own number first.

0473 makes both readers choose, by the order the board already used — the
client's own number row wins — with the rest of the order leaving nothing to the
planner. What the preference settles is whose number it is, never whether it may
be texted: `sms_consent_events` is keyed on (client, number), so every row of a
repeated number carries the same answer. That was proved against the whole live
file, not against the one number that broke: **0 client+number pairs whose
consent disagrees across their rows.**

### The check asks the catalog, not a list

`verify_a_number_on_a_record_twice` builds the duplicate as a fixture and then
enumerates every function whose body names `sms_consent_numbers` **from
`pg_proc`**, asserting each answers rather than raises. A function it does not
know how to exercise is a failure, not a pass: a fourth reader added in March is
covered without anyone remembering to add it.

Building that fixture found the root. 0330 already forbids this shape — a
contact cannot be given the client's own number, and a number cannot be added to
the client's own record if a contact is reached on it. **The third direction,
changing the number on the client's own record to one a contact already has, is
not guarded**, and is how the live file got there. The fixture is built that
way, and says so if that route ever closes.

### Four scripts raised a cardinality error and not one named the function

That is what cost the four days. Postgres sends the context with the error;
nothing read it. `scripts/sql-error.mjs` pulls the innermost named frame off
`err.where`, skipping the script's own `do $$` block, and both `run-sql` and
`verify-all` now print it — so the recorded detail names the function too. Put
back as a fault: a cardinality error inside a named function reports
`raised in zz_blame_probe`, and a plain `raise exception` in a script's own
block reports no blame at all.

### And a verdict now says which database it was about

0474. `practice_health.at_migration` carries the content hash of the newest
applied migration at the moment the verdict was written, and
`practice_health_summary` gains `verify_stale`: if the ledger has moved on, the
verdict is about something else and the Monday email leads with **STALE**
rather than with the run's own result. A verdict carrying nothing — every one
written before this column — is stale by the same rule, because nothing about
it says which database it was about.

The return type is what changes, so the function is dropped and created, and the
privileges a drop takes with it are granted again and **read back from the
catalog** in the migration's own proofs rather than assumed from its text.

Applied in order, suite green between them: 0473, then 204 of 204, then 0474,
then 204 of 204 again with the verdict current and matching the ledger.

## 28 December 2026, late — the money view is the caller's

`authorization_economics` is the view every money screen reads. It runs as its
owner and grants SELECT to `authenticated`, which is what a portal client is,
so row-level security on `authorizations` was never applied to it. Measured
rather than argued: an owner-run view over that table hands a signed-in caller
with no staff row **all 212 rows**.

### The wall was an inner join

The `billed` CTE cross-joins laterally to `authorization_amount_for`. That
function is SECURITY INVOKER, so it reads `authorizations` under the caller's
own rights and under the policy; for a seatless caller it returns nothing, the
`JOIN billed b` finds no match, and the view comes out empty. Nothing in that
sentence is about access control. It is a filter that happens to be in the way.

0472 rewrites the money to come from the records and stops calling that
function. That is when the rows appear — so the wall goes in first, because the
hole is a property of the view as it stands and not of the rewrite.

`security_invoker = true` is what `billing_position`, a view sitting directly
on top of this one, already sets. The proofs count what four kinds of seat read,
before and after, and a staff count that moved would have aborted the migration
rather than been explained:

```
before: a live Admin seat 212 · a non-billing staff seat 212 · two seatless callers 0, 0
after:  212 · 212 · 0 · 0, and billing_position and staff_capacity unchanged
```

### Two places had written the accident down as a reason

`verify_portal_rls` swept every table and view for a portal client and swallowed
a refusal — *"refused outright is as good as empty"*. That is how this passed
for as long as it did. It now asks the catalog instead: no SELECT grant means
the wall is the grant; a grant means the object must answer, and answer nothing.
**A refusal from an object the seat can select from is a failure**, because
whatever is refusing is not the thing that was meant to. Both branches had the
fault put back — a view over a column no seat is granted, and a view handing out
a row — and both failed.

`verify_view_grants` kept a roster of the four views allowed to run as their
owner, with the comment that they *"gate themselves in their own WHERE"*. Three
do. `authorization_economics` gates nothing, and the suite caught the roster the
moment the option went on. It is three now.

### What the new check can and cannot fail on

`verify_the_money_view_is_the_callers` asserts the option from the catalog, that
a seat holds SELECT and nothing else, and that the view returns exactly what
`authorizations` returns to that same seat. The behaviour half **cannot fail
while that lateral join is still in the query** — take the option off and a
seatless caller still reads zero, because the join still empties it. The script
says so in its own comment rather than leaving somebody to find out. The catalog
assertion is the live wire, and it was the fault put back: run against the
database before the migration, it failed naming the view.

## 28 December 2026, night — the money reads the records

Property 1, the money half. `authorization_economics` is what the practice
reads for what it is owed, and it never joined `invoices` or `payments`: what
was billed came from the authorization's `status` and what was received from
`authorizations.paid_amount`. Both are derived figures stored as facts, which
is the thing the property exists to remove.

**`received` from the payment records moves nothing.** Not one row of 208, the
same total to the cent. The copy was being kept honest, so replacing it is
provably behaviour-preserving — the number does not move, only its source does.
That is the cheapest proof of the whole property available, and it is the
argument for the rest of it.

`invoiced` from the records moves twelve authorizations, both ways, and every
move is a correction: nine coaching parents read nothing while carrying real
invoices, and three flat-fee authorizations read a figure the fallback invented
for them with no invoice on file at all. Those three are now a case of their own
on the standing list rather than a number.

### One ruling was built for the data the practice is moving toward

The ruling was to drop the branch that returns nothing for a coaching parent
with monthly children. True of today's file, and false of the file being built:
`verify_worklist_counts_once` puts four hours at 50 on a month of a parent whose
ceiling is ten, and with the branch gone the month reads 200 and the parent
reads its whole 500 — **seven hundred for two hundred of work.** It cannot show
today only because no hours are logged anywhere, which is exactly the state the
practice is leaving.

So it moved rather than went: invoices, then hours, then a flat fee, and only a
parent with months and none of those three reads nothing. The nine get their
invoiced figure, which was the correction wanted; what stops is a parent
claiming a ceiling its own months are drawing down. The owner accepted the
deviation and made it a standing rule — **when a ruling is true of today's data
and false of the data we are building toward, build for the latter and say so.**

### Two fixtures were defending the old belief

`verify_revenue` expected a Submitted authorization with no invoice row to read
135 invoiced, and `verify_money_and_billing_agree` expected ten hours at 45 to
read 450 billed with nothing on file anywhere. Both assert that a status word
makes a money figure — the exact belief being removed — so leaving them would
have had the suite defending it against the new truth.

Both now create what the practice creates: an invoice with a number out of the
sequence's way, and a payment through `record_payment` or with the warrant date
the settling trigger reads `paid_on` from. `billed` and `billed_from_payment`
keep their meaning, deliberately: redefining a column the ruling did not name is
what caused the first failure on 24 December.

### And the view stayed the caller's across the rewrite

0475 is what keeps a seatless caller out of this view, and this rewrite removes
the per-row call that used to do it by accident. Whether `create or replace
view` carries a reloption forward is not a thing to assume, so the option is set
again here, the rollback sets it too, and the migration's own proofs read it
back from the catalog and count what a staff seat and two seatless callers see.

205 of 205 after it.

**Nothing reads the standing list yet.** `delivery_not_recorded` exists, is
closed to `anon`, runs as its caller and answers; no screen opens it. That is
the part that turns the structure into behaviour and it is the next thing.

## 29 December 2026 — the absence list reaches a desk

`delivery_not_recorded` went in with 0472 and nothing opened it for a day.
The owner's ruling names that for what it is: a view answering with nobody
reading it is the same failure as a screen answering 200 and drawing nothing.
The work is done and nobody is shown.

It is on Billing's landing page now. Thirty-four authorizations, $34,230, of
which $13,945 across 19 rows is over thirty days old — ordered so the tail leads, and only the
aged marked, because a list showing all of them as equally wrong is ignored
inside a week.

**The row carries the door**, which is the whole of the ruling. An hourly
authorization with nothing recorded takes hours from its own row; a flat fee
takes its completion date. Both post to `logServiceEntry` and `updateCompletion`
— the actions the Hours tab and the client record already use — so the three
rules in `lib/hours-door.ts` and the triggers that refuse a future date or an
overrun apply here without being restated. The forms open rather than sitting
there: thirty-four rows each holding a date field is a wall, and a wall is as
unreadable as no list.

"Paid, no invoice recorded" gets no door. §10 of the Billing Simplification
Brief removed "New invoice" — there is one door to a bill and it is entering an
authorization — so those three rows are a question for Billing rather than a
task, and the row says "Nothing to log" instead of naming a screen that cannot
fix it.

**A screen built to record one fact nearly deleted another.** `updateCompletion`
writes `start_date` and `completion` in a single update, and the row's control
was written sending the completion alone — which writes null over a start date
somebody entered. The save succeeds, the date disappears, and nothing anywhere
says so. The start date rides along in a hidden field now, and
`check-delivery-list` asks that of every form posting to that action rather than
only the one this brief added.

`check-delivery-list` is in `prebuild` and `verify_the_absence_list` is in the
suite. Between them: one caller, somebody reads it, one vocabulary held to the
migration's own `case` arms in both directions, the row records delivery through
the action rather than the table, a completion keeps its start date, and of the
live view — two cases, never a row for a monthly child, SELECT alone, read as
the caller, and on the list if and only if nothing is recorded, **asked both
ways**, because the half that fails silently is the gap it leaves out. Every one
had the fault put back: six against the check, six against the verify script,
the last of those a view narrowed to drop twenty-six rows.

**The check's first version failed a migration that was right.** It read five
case arms instead of two, because a non-greedy `case[\s\S]*?end as the_case`
starts at the *first* `case` in the file and 0472 has the economics basis case
above this one. It walks back from the end to the `case` it closes now. The
question asked merely near the rule, again.

### What the clock on a row counts from

The owner had two numbers in front of him and only one could be right: the list
tops out at 116 days and the oldest live authorization was received 13 May,
which is 230.

Both are right, and neither is an ageing artifact. A row ages from
`coalesce(received_on, start_date)` — the day the authorization reached the
practice, which is the first day anybody could have acted on it. `received_on`
is present on all 212, so the fallback never fires. `start_date` is earlier on
143 of the 147 that have one, by **up to 592 days**: it is the authorization
period's start, routinely backdated, so ageing from it would print the
counselor's paperwork lag as the practice's. `service_start` is populated on 5
of 212 and cannot be the clock at all.

The 13 May authorization is **not on the list**. One entry is recorded against
its one month, so the view calls it recorded, which is the rule working. 116 is
the oldest thing with *nothing* recorded; 230 is the oldest live
authorization, which has something.

### Recorded, not chased

`recorded` is "any entry anywhere", so a coaching parent with seven months and
one logged drops off the list entirely. No parent is part-recorded today — the
practice has logged almost nothing — so nothing is hidden right now. That is
precisely the state the practice is building toward, which is why
`verify_the_absence_list` counts them out loud rather than leaving it for the
week hours start being logged to find.

## 29 December 2026, later — the sweep reads the screen's content

The absence list went live and the only thing that confirmed it was an HTTP
answer. A Billing seat reached `/billing` on production and the rows reached
the seat in the database — two true facts that do not add up to the third.

The owner's rule: **build the observer before you change the observed.** No
migration changes a screen's content while that screen has no assertion reading
its content. Ruling 1's migration changes what this list contains, and if it had
gone first nothing in the system could have told "correctly empty" from "broken
and drawing nothing" — the failure that has now cost twice in eight days, the
threads board in November and `message_inbox` on Sunday, both answering 200 and
drawing nothing.

So the mechanism, not one more special case. Before tonight the deploy check
read the content of exactly **one** screen. A screen now marks its list
`data-list="<name>"` and `lib/must-draw.ts` reads what it must draw **out of
that same source file** — the heading and the empty sentence as the screen
spells them.

Reading it from the source rather than keeping a copy does two things. The
words stay in the TSX where `check-copy` and `check-words` read them: moving a
heading into a constant takes it out of "a title is a noun" and a button out of
"a button names the action", which is losing a check to gain one. And a rename
cannot leave a stale expectation behind — a sweep holding its own copy of a
sentence is a sweep that passes the day somebody rewords the screen.

The question goes **to the opener**, not after it. That is the whole of the 24
November rule: an assertion made after the opener has finished gets one look,
and one look is what rolled production back a commit for nothing.

Both halves, as ruled: the heading always, then either a `data-record` control
or the empty state's own words. An assertion that fired only on a list with rows
stops being a check the day the list empties, which is the day the practice is
working toward.

### The reader read the wrong section

Written as a forward search first, and two faults walked straight through it.
Wrapping the heading in braces made it take **"Forms owed"** instead, and the
same for the empty sentence — it found "Nothing delivered this month is waiting
for a form." The expectation then described a different list and would have
passed against a page where this one drew nothing. Twice in two days, on the
same feature: the question asked merely near the rule. The heading now has to be
the one that *opens* the marked section, and the empty sentence is bounded to
everything before the next section's heading.

### What it asks, and what was put back

`check-deploy-check` gained three, each proved by injection: the marker gone,
the heading no longer plain, the empty sentence no longer plain, the opener not
handed the question, and a marked list no screen registers. Five faults, five
failures. `check-delivery-list` gained two more — the registry points at the
screen that draws the list, and both doors carry the attribute the sweep reads
— the second proved by stripping `data-record` from one door.

**What this depends on, written down rather than discovered by a red deploy:**
it asks for a control on a list with rows, and a seat that may not act on a row
gets none. Safe today because only Admin and Billing have `/billing` in their
navigation and both may log hours and save a completion — checked against
`reachableFor`, not assumed. If a role that may do neither is ever given the
screen this fails, and failing is right: a seat shown thirty-four rows it cannot
act on is a screen worth a ruling, not a check worth loosening.

### And the log had to be able to say so

`d28d471` went live, the sweep passed, and the line it printed was
`ok  Billing  /billing` — which is exactly what it printed the deploy before,
when no content was read at all. A passing in-page assertion was silent, so the
run's log could not distinguish a question asked and answered from one never
asked. That is the gap this whole mechanism exists to close, one level up, and
it was in the mechanism itself.

A pass now says which half satisfied it:

```
drew    Billing      /billing - delivery-not-recorded: drew "Delivery not
        recorded" and at least one data-record control
```

`check-deploy-check` asserts the sweep says it, with the fault put back by
deleting the line.

## 30 December 2026 — a parent is recorded when its months are

`delivery_not_recorded` asked "does an entry exist anywhere under this parent".
A Job Coaching authorization seven months long with one month logged answered
yes, left the list, and took six unrecorded months with it. The test is now
`months_unrecorded > 0`, which the view already counted and nothing read, and
which the row already draws as "6 of 7 months".

The amount is **not** prorated. The parent's amount stands as the records have
it, and the count carries the information. A prorated figure would be a number
the records do not contain, which is the whole of what this property is against.

**It changes nothing today, and that was measured before it was written.** Zero
parents are part-recorded, so zero rows appear, zero drop, and the list stays at
35 rows and $34,500. The dry run asserts that equality rather than hoping for
it: a difference there is either the fault or the practice having begun to
record, and the run says which.

The clause it drops — an entry under any child counting for the parent — is
dead as well as wrong. No parent carrying months has an entry of its own,
because `route_entry_to_month` puts an entry on the month its date falls in.
Checked against the live records, not reasoned from the trigger.

### Which half fires, and when

The migration **widens** the list, so the content assertion built the night
before sees no change: the heading and a `data-record` control, same as
yesterday. The assertion earns its keep in the opposite case. When recording
starts in earnest the list shortens toward empty, and "drew the empty sentence"
becomes the half that fires — the half nobody will be watching, which is why the
observer went first rather than after.

### Putting the fault back

The migration's own green run proves nothing about a part-recorded parent,
because there are none. So one was built in a rolled-back transaction and the
two new assertions were asked about it **against the old view still live**:
both failed, naming one parent with a month unrecorded and not on the list.
The same fixture, after 0476, passes. That is the migration doing its job,
proved by behaviour rather than by reading the file.

`verify_the_absence_list` changed with the rule, in both directions. "Nothing on
the list has a delivery record" was true of the old test and false of this one —
a part-recorded parent belongs on the list *and* has a record — so it now asks
whether the delivery is **fully** recorded. The silent half asks the same
question the other way. And the part-recorded count the owner asked be spoken
aloud now carries an assertion behind it: every one of them is on the list.

### Two findings, recorded and not chased

**Six of the thirty-five rows read $0**, and all six are hourly parents with
months. `authorization_amount_for` returns 0 for them on purpose, so the
money line under the list counts no coaching parent at all. 0476 adds more rows
of that shape. What the right figure is — nothing, the parent's ceiling, or the
unrecorded months' ceilings — is a money rule and the owner's to settle. The dry
run asserts the zero rather than tolerating it.

**The verify suite went from 206 of 206 to 205 of 206 with nothing changed that
it covers.** One mailbox subscription lost its Microsoft grant overnight;
reconnecting an account is not this work's to do.

### The list caught an arrival inside a day

It read 34 the evening of 29 December and 35 the following morning. A WSA Tier 1
flat fee for $270 was entered at 18:07 Mountain with nothing recorded against it,
and was on the list the same evening. Stated as a measured fact rather than as a
hope: that is the behaviour the property was for.

## 30 December 2026 — one way of saying it passed

Ruling 2 of 30 December: the convention is the root, so it goes first. Not for
tidiness — because a pass line that names what was asked, emitted the same way
everywhere, makes the next check loud by construction rather than by whoever
writes it remembering.

The argument for it was the attempt to count. Measuring what this repository's
checks say when they pass took six tries and produced five wrong answers
first — a backtick `ok` missed, a `--- VERIFIED ---` banner missed, the
failure-in-the-else idiom missed, a pass paired to the wrong failure path,
numbered step confirmations missed entirely. Every one of them was caught only
by a file whose answer was already known. There were 82 checks each defining
their own `ok()`, 13 saying nothing at all when they passed, and seven printing
a pass when a *phrase* was absent from the problems array — a string comparison
standing in for a question, which fires anyway the day somebody rewords the
failure.

`scripts/says.mjs` is the helper. A group names what it asks, the helper counts
the asks, and three things hold that a habit did not:

- **A group that asked nothing fails.** `check-retry` carried 86 failure paths
  behind one pass line equally true of a run that asked all 86 and of a run
  whose guard returned before asking any.
- **A pass follows from its own asks**, never from grepping the failure list.
- **One prefix, exported**, so the next thing that needs to count them has one
  thing to look for.

`supabase/_says.sql` is the same shape in plpgsql, installed into `pg_temp` by
both runners — no object in `public`, no grants to get wrong, and it dies with
the session. Every helper returns `text[]`, so a script appends it to the
`failures` array it already keeps and its closing `raise exception` needs no
change. `pg_temp.asked` refuses a claim that answers null, for the same reason a
gate must answer false and never null.

And the thing that was actually throwing the evidence away: **`verify-all.mjs`
had no notice handler at all.** Every `raise notice` in all 206 scripts was
dropped on the floor, so the whole of the suite's evidence was one `ok` a
script, and a run that asked 2,416 questions read exactly like a run whose
guards skipped them. It counts them now — `ok 0.1s  11 said` — prints them when
a script fails, prints all of them under `--loud`, and **names any script that
passed without saying a word**. That last line is how the one mute script will
be found next time instead of by somebody counting by hand.

`check-says` holds it, in `prebuild`, and ten faults were put back before it was
trusted. **Two of the first six passed**, both for one reason: the check read
commented-out code as live code. The handler was commented out and the source
still contained `client.on("notice"`; the install was replaced with `select 1`
and run-sql's comment above it still named `_says.sql`. A check that reads a
comment as code passes exactly the change it was written to catch, and this one
did, twice, in a single run. Both assertions now read comment-stripped source
and ask for the thing itself — that the handler keeps what it hears, that the
runner reads the file into the session — rather than for a mention of it.

What it does not yet ask is the destination. 81 of 109 checks still define their
own `ok()` and 13 still say nothing; a check failing 94 files today would be
turned off today, which is what happened to the text half of
`check-new-object-grants`. So the distance left is **printed on every build**
and shortens with each conversion. `check-delivery-list` is the first converted:
nine loose `ok` lines and five of them inferred from the failure list became six
group lines over 26 asks.

### And then the two kinds it was built for

Ruling 5 was one script. `verify_phone_photo_ocr.sql` was the only one in the
suite that said nothing at all when it passed — five assertions, no notices, so
its whole contribution to a log was the `ok` the runner prints for anything
that finishes. It says them through `pg_temp.asked` and `pg_temp.says` now:
three groups, five asks. Three faults put back, including a group losing its
only ask, which comes back as `who can read it - nothing was asked, so this
group cannot have passed` rather than as a pass. **The suite's mute list is
empty**, and it is the suite that will say so next time rather than somebody
counting by hand.

Ruling 4 was `check-retry`, worst by ratio: **85 failure paths behind one pass
line**. That line read "a screen that fails is asked once more after ten
seconds, and the run says which", and it was equally true of a run that asked
all 85 and of a run whose first fixture came back wrong. It is **19 group lines
over 106 asks** now — 106 rather than 85 because the loops over settled kinds
and marked assertions run some asks several times; the mapping is exactly 1:1,
85 `bad()` calls to 85 `asked()` calls, audited by extracting every code token
the old conditions referenced and finding all but two of them in the new file.
The two were a local variable that got inlined and the old `problems.length`
tail. Four faults put back: the wait turned down, the wait read from the
environment, `open` pointed past the wrapper, and the board's assertion moved
out of the look. All four fail.

The conversion also caught a fault in `check-says` itself, which is the point
of converting anything. It asked whether a converted file had a binding called
`ok` — and `check-retry` has `const ok = { ok: true, body: … }`, a fixture
standing for a screen that opened. A correct file failed a check that was
asking a question near the rule rather than the rule. What it asks now is
whether the file **emits a pass line of its own**, which is the actual rule,
and the fault was put back to watch it fail.

## 30 December 2026 - what the list means by amount, and three silences

Six rows on the absence list read **$0**. Each is an hourly Job Coaching
parent whose delivery is carried by its months, and `authorization_amount_for`
answers 0 for exactly that shape - on purpose, so a parent and its children are
never counted twice in one total. On this list they cannot be: every row is a
parent, a month has never appeared, and the months are carried as two counts
beside the row. The 0 was not a safeguard there, it was a wrong number on a
screen somebody reads to find money nobody has billed for, wrong in the
direction that hides work.

Measured before it was written: all six parents carry their own rate **and**
their own hours - 180 hours between them - and all twelve of their month rows
carry a rate and no hours at all. So the amount is the parent's own authorized
figure, with a second branch for the records the practice has not made yet, and
nothing prorated. **The six total $8,100 and the money line goes $34,500 to
$42,600. The row count does not move.** 0477 puts it in the view rather than the
function, because four other functions and two other views read that function
and in a total its 0 is right. The dry run said 42600.00 across 35 rows and was
rolled back; the apply said the same.

The verify script asks it of the records: for every parent on the list carrying
months, is its amount what its own records say? The fault was put back without
touching the live view - the old formula was built in `pg_temp`, which needs no
lock on a list the practice was reading at half past six - and the assertion
caught all six.

**The deploy watcher now tells its silences apart** (owner, ruling 4). One
message covered three situations: nothing started, the run exists and had not
finished, and GitHub has never heard of this sha. All three printed "no check
run for it appeared in time" and all three exited 3. Twice on 30 December it
printed that line directly after printing `checks in_progress/running` about
the same commit - and we were using that answer to decide whether to push. Four
states now, four messages, four exit codes, and a running run is told it is
**not a verdict**. `check-deploy-waiter` drives the real script against a
stubbed GitHub and site for each one; five faults were put back, the original
one-size message among them, and all five fail.

Two things fell out of building it. The watcher slept a full twenty seconds
past its own deadline whatever was left - harmless at twenty-five minutes, and
the reason each fixture took twenty seconds to reach an answer it had already
decided; the check runs in 2.7 seconds now. And `check-checks` refused the new
check until it was in `prebuild`, which is the rule working rather than being
remembered.

**A rollback that rolled nothing back.** `rollback_0476` ended with a bare
`rollback;`: it restored the view, built fixtures to prove the restore, and
threw the whole transaction away - a file named for undoing 0476 that undid
nothing, and printed `rolled back: ...` on its way out. The notice is the
expensive half, because somebody reaching for that file is reaching for it
because production is wrong. It uses a savepoint now: restore, rehearse,
discard the rehearsal, commit. And the check is at the action rather than at
this instance - `check-migrations` reads the last transaction word of all 30
rollback files and fails one that ends by undoing its own restore.

**And two numbers printed on every build were wrong.** The first said "13 say
nothing at all when they pass"; measured by running all 109, every one of them
speaks - the 13 came from looking for one prefix when they print their pass in
another shape. The second named the file with the most failure paths behind one
reporter, and named `check-nav`: 74 paths and 33 pass lines, a ratio of 2.2 and
the best-behaved large check here. What is worth printing is the ratio, and the
ratio needs the pass lines counted by running each check, which prebuild cannot
do. So the line prints the conversion count and nothing else. A number printed
on every build is worse than no number when it is wrong, because it gets
quoted - and both of these were, to the owner, as the size of the work.


## 31 December 2026 - an expired authorization can still be billed

Billing staff could not log October hours on a coaching authorization that
ended 30 September, could not open that month, and could not record the
payment. A Life Skills authorization that had received $90 showed Paid with
$360 still left to bill, so Record a payment hid and Log hours dropped it.

The date refusals were real: `check_entry_in_dates` and the submission
trigger. The Log hours list was never filtered by end date. It was filtered
by status, and Paid is what a partial payment wrote. 0478 turns the date
walls into warnings that stay on the row, lets a payment land on anything
with a remaining balance, and sets Paid only when nothing is left to bill
and nothing claimed is unpaid. Hour caps and the duplicate-payment refusal
are unchanged. Dollar overpayment stays a flag on the worklist rather than a
new refusal, because a payment that already arrived is a fact.
