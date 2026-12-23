# Zion Vocational Rehab CRM

Notes for anybody — person or agent — working on this codebase.

The long-form record of what was built and why is `BUILD-LOG.md`, newest at
the bottom. This file is the short version of the rules that outlived their
briefs.

## Writing and screen standard

The practice has one voice on screen. These are the rules it follows, and
`scripts/check-copy.mjs` and `scripts/check-words.mjs` hold it to them before
every build, so the standard is checked rather than remembered.

### The voice

**Write to a colleague, not to a user.** "Say why it is being reopened", not
"Please provide a reason". The house voice is direct and assumes competence.
No *please*, no *sorry*, **no exclamation marks anywhere**.

**No sales words.** *Seamless, effortless, powerful, smart, magic, AI-powered,
journey.* None of them says anything a staff member can act on, and a screen
that describes itself that way is a screen that is not sure what it does.

**Say what happened and what to do about it.** An error is **one sentence**
naming the thing and the next move: *"That file is over 3MB — scan it at a
lower resolution, or put it on the client's record and read it from there."*
It does not apologise and it does not blame.

**A button names the action.** "Take it down", "Say it", "Do not send",
"Place hold". Never "OK", "Submit" or "Yes". **A confirmation is one or two
words** — "Remove", "Take it down" — not a question about whether somebody is
sure.

**The button says what the person wants, not what the database does** (owner,
9 December 2026). A note's two controls said "Correct" and "Entered in error",
which are the column's words: the row gets `in_error_at` and drops off the
timeline and out of reports. What the person wants is to **edit** it or to
**delete** it, and those are the two words, on a note, on a job the board is
carrying and on a team file. What the table actually does with it belongs in
the sentence beside the confirmation — "Removed from view. It stays on the
record and Admin can put it back." — where it is a reassurance rather than a
job title. `check-copy` reads the labels, conditional ones included, because
every one of those four was written as `{pending ? "…" : "Withdraw"}` and a
check that only read literal button text saw none of them.

**A person reads about their work, not about ours.** No RLS, no RPC, no
Postgres, no stack traces. Where the database refuses something it refuses it
in a sentence somebody can act on, and the screen passes that sentence through
unchanged — which is why so many actions return `error.message` directly.

**Sentence case everywhere**, except names that are capitalised anyway: Admin,
Billing, USOR, I-9, Job Coach. No full stop at the end of a label or a button.

**Feature names are plain nouns.** Money, Reports, Assistant, Clients, Hours.
Not "Money insight", not "Co-pilot", not "KPI dashboard". If a name needs a
qualifier to make sense, the screen is probably two screens.

### Titles and helper text

**A title is a noun, never a sentence.** "Access log", "Document inbox",
"Problems reported". Not "What this does not cover" and not "Still to do
before you are fully set up". A heading over four words with a verb in it is
a sentence wearing a heading's clothes, and `check-copy` fails it.

**No helper prose unless it changes what the person does next.** Under a
heading, in an empty state, in a dialog — if the sentence would not alter a
single action, it is decoration and it goes. What survives is **twelve words
or fewer**; anything longer belongs in the one-time hint or the knowledge
base, or is a sign the screen needs changing rather than explaining.

**An empty state is one sentence.** Two means the screen is apologising. Join
the second clause on rather than deleting it: *"Nothing yet — add the first
job this client has applied for."*

### What a screen is made of

**One typeface.** The scale is `--text-*` in `tokens.css` and nothing else
sets a size.

**No decoration that carries no information.** No eyebrow labels above
headings, no gradients, no sparkles, no emoji. Colour means something —
good, warning, critical, the accent — or it is not used.

**One header, one tab strip, one table.** The title, the line of context and
the actions come from `PageHead`. A filter or a period is `.segmented`; tabs
stacked under tabs is how a screen stops being findable.

**Tables for lists. Cards only when an item needs more than one line of
context.** A list of records is `DataTable` — sortable, filterable, with a
sentence when it is empty. A table laying out something that is not a list
says so with `data-layout="why"`.

**A screen named in copy has to exist.** "My work → Tasks", "Admin → Money".
The navigation has been regrouped three times and the sentences pointing at
screens were not regrouped with them, so some were still sending staff to
"Dashboard → Tasks" and "Billing → Invoices" — a screen that had been
deleted. `check-copy` reads every such reference against the live navigation.

### What the rules do not cover

The **public website chat** speaks to a member of the public, not to a
colleague. Courtesy to a stranger is not padding, so "Please start a new one"
stands and `check-copy` exempts it.

**Billing, authorizations, forms and warrants** are exempt from the length
rules, as the design-language brief exempts them. Judging screens by a rule
the brief says to leave alone would be rewriting what was asked to stay put.

**Comments** are never judged as screen copy. The house style is long comments
explaining *why*, and a rule written for a button applied to one of those is
nonsense.

## Checks

Everything in `prebuild` runs before every build and gates the deploy. Add a
check rather than a convention whenever a rule is worth keeping: a rule that
is only written down is a rule that drifts.

**A check outside `prebuild` is a check that rots.** `check-quick-add` named
the six kinds the "+" offered and the number each role got; three kinds were
added over the following month and every assertion went stale at once. Nobody
found out, because nothing ran it. Ask the rule rather than the roster, and
put it in `prebuild`.

Two checks need database credentials and so are run by hand rather than in
`prebuild`, which runs on Vercel:

- `node --env-file=.env.local scripts/run-sql.mjs supabase/verify_*.sql` — the
  verification suite. Every enforced rule has a rollback-wrapped script.
- `node --env-file=.env.local scripts/check-hours-race.mjs` and
  `scripts/check-end-of-day.mjs` — behaviour that needs two connections or a
  real transaction.

**The suite runs after the evening's last push, not only when a new table
lands** (owner, 2 December 2026). It had been treated as a thing you run when
you have changed the schema, and what it actually does is ask every question
the practice has ever written down of its live database — most of them about
rules nobody touched that day. How many that is, `verify-all` says when it
runs; a number typed here was 91 scripts and 172 questions when it was typed
and was wrong by half within the week. Run on the night of 2 December it found three faults in the hour's work,
and two that nobody could put a date to: the monthly USOR report had been
asked for by nobody since 1 November, and `verify_scheduler` had been failing
on a job scheduled on 30 November and never added to its roster. Neither would
have been found by looking at what had just been written.

**A new script proves the new rule; only the suite proves you did not break an
old one** (owner, 17 December 2026). 0444 added a column to `payments` and a
function that writes the correction log, and its own verify script was green
while two things it had broken were true: the column arrived with no grant, so
it was closed to every signed-in seat, and `the_ledger_says_who` did not know
the twelfth function that writes a ledger table. Neither was within a mile of
what the new script was asked to prove, and both were found by the suite.

**The working day belongs to the practice.** The smoke sweeps walk every
screen against production, and `check-hours-race` and `check-end-of-day` need
two live connections or a real transaction, so those three do not run against
it between **7am and 7pm Mountain on a weekday**. A push waited for the
evening too, because a push starts a sweep; the paragraph below says why it no
longer does. **The verify suite does not wait either** (owner, 18 December
2026) — it builds fixtures and rolls them back, which is not what made the
sweeps expensive, and on 18 December its window held the whole queue for four
hours over a question the owner had never ruled on: *"that question sat
unanswered for four hours and that was mine, not a ruling."* The hours are
deleted from `verify-all.mjs` and `run-sql.mjs` rather than widened, and
`check-quiet-window` now asserts the opposite of what it did — it drives both
suite entry points at 10:00 and at 19:30 and fails if either is held for the
clock, while still proving the three above refuse at 10:00 and go ahead at
19:30. `ZION_DAYTIME_OK=1` is asserted against the sweep now, because the
suite no longer has an hour to be let past. On 30 November 2026
that traffic arrived on a database already labouring: from 10:01 Mountain,
PostgREST could not reload its schema cache, the pooler could not run its
authentication query, six pg_cron jobs reported "job startup timeout", and a
member of staff was locked out at 12:53. The jam itself was not ours — 88 days
of `pg_stat_statements` being read under an exclusive lock — but the suite and
the sweeps were queued behind it and adding to it, while the owner was
deciding what to believe and the practice was trying to work.

**No push waits for an hour** (owner, 18 December 2026). A migration is
applied when it is ready, day or night and weekend included, and a code push
on a green suite was any-hour already. What each migration carries instead is
in **The forward plan** below: a rolled-back dry run before it is applied for
real, a rollback migration authored first rather than sketched, the full suite
between migrations and never two before it, one at a time, and the screens it
could break named in the brief beforehand. Anything that changes who can see
what still stops and asks first, which was never a rule about the clock.

The push had been refused for the hour since 30 November and, from 9 December,
for a shorter hour when it carried no migration. What removing that found is
worth keeping: by 18 December the ruling had been given and `quiet-window.mjs`
was still refusing pushes at half past three in the afternoon, so **the script
was the thing enforcing a rule nobody held any more** — which is the quietest
way for one to survive, and an argument for deleting the hours rather than
widening them. `PUSH_DAY`, `PUSH_STARTS`, `PUSH_ENDS`, `windowFor` and
`windowForPush` are gone, `wait-for-deploy --before-push` no longer asks the
clock at all, and `carriesMigration` went with them, because what a push
carried was only ever used to pick between two windows and there is one left.
`check-quiet-window` now asserts the opposite of what it used to: it drives a
real push of each kind out of this repository's own history — carrying a
migration, carrying none, and a pair of shas git cannot resolve — at 10:00 and
at 17:30, the hours the old rule refused, and fails if any of the six is held
for the clock. The sweeps keep the practice's day, because what made *them*
expensive has not changed; the suite's own hours went the same evening, for
the reason the paragraph above gives.

**A new object in `public` is open to every seat until you say otherwise, and
what says it is `revoke all` — never a list of privilege names** (owner, 18 and
22 December 2026). Supabase sets default privileges granting new objects in
`public` to `anon` and `authenticated`, and revoking from PUBLIC does not touch
a grant made to a named role. Two of the standing defaults behind this are the
practice's own — `0003_rls.sql:21` for tables and `0086:77` for functions — so
waiting for the platform to change will not fix it. Every new object gets:

```
revoke all on <object> from anon, authenticated;
grant <exactly what it needs> to <exactly who needs it>;
```

and **the resulting privileges are read back from the catalog** —
`has_table_privilege`, `has_function_privilege`, `has_sequence_privilege` —
never inferred from the migration's own text, because the migration says what
was asked for and the catalog says what happened.

The rule used to ask for a revoke *"naming the privileges it must not have"*,
and that is the half that failed. 0451's `read_rate_samples` arrived granting
SELECT and holding INSERT, UPDATE and DELETE as well; those three were revoked,
the file read as closed, and three days later `authenticated` still held
TRUNCATE, TRIGGER, REFERENCES and MAINTAIN on it. **A revoke naming three
privileges out of seven satisfied the rule as it was written.** A list of
privilege names goes stale; `revoke all` and then the grants the object needs
does not.

**Every object the migration creates, not the ones whoever wrote it had in
mind.** Both halves of that were found in 0464 — the migration written to
enforce these rules — within a day of applying it. A table's identity sequence
is its own object and `revoke … on table` does not reach it, so
`definition_history_id_seq` came out holding USAGE, SELECT and UPDATE for
`anon` and `authenticated`; seventeen older sequences in this schema stand open
for exactly that reason, and nothing in any migration asks for one of them. And
a trigger function is a function: `definition_history_is_forward_only` stayed
executable by every seat while the migration's own verify script asserted that
*"neither new function"* was, because it asked about the two the author had in
mind rather than about every function the file defines.

So the rule has two halves and either alone is half of it.
`check-new-object-grants` reads the migration's text in `prebuild` — it knows
what a file asked for, it computes an identity sequence's name rather than
guessing at it, and it fails a revoke that lists privileges as readily as one
that is missing. The verify script asks the catalog. The text half starts at
0466, because a check that failed four hundred and sixty-five historical files
would be turned off within the hour, and what those files left behind is a
separate question under review.

Three times in one evening is what made it a rule rather than a coincidence.
0450 handed every seat a definer function over an Admin-only table and
`verify_portal_rls` caught it; 0451 did the same to three more and the same
check caught those; and 0451's table came out writable, which nothing caught —
until then it was refusing writes only because no permissive policy happened to
exist. Every time the migration read as though it had closed them, and every
time the live grant said otherwise. A read-only view has the same fault and the
same remedy: it arrives writable, and wants `security_invoker` set and the
write grants revoked.

**A gate answers false, never null** (owner, 22 December 2026). `not null` is
null, which is not true, so `if not <gate>() then raise` does not fire when the
gate returns null. The caller is waved through and the function carries on as
though the gate had said yes.

`current_staff_role()` selects a bare `s.role` and is null for any caller with
no active row in `staff` — a deactivated staff member who still holds a login,
which on 22 December was two people. Three gates were built on it by comparison
rather than by `exists`, so all three answered null: `warrant_hands()`,
`billing_hands()` and `keeps_client_records()`. Twenty-eight functions a seat
can call were guarded through them and twenty-five of those write — warrants,
payments, authorizations, invoices, client phone numbers, contacts, the texting
number and SMS consent. A definer function runs as the owner, so row-level
security is no backstop inside one, and `warrant_lines.decided_by` is nullable,
so the insert survives. It defeated the 14 November ruling that warrants are
Admin's alone.

`correct_payment` had already said so, in a comment nobody else read:

> coalesce, because a gate that cannot identify its caller must refuse rather
> than wave them through: `not null` is null, which is not true.

That function was the only one of the twenty-eight that was safe, and it was
safe because somebody wrote that sentence and acted on it. **A comment is not a
check.** `verify_a_gate_answers_false_never_null` is: it finds a gate by its
shape — in `public`, returns boolean, takes no arguments, decides from who is
calling — and asserts every one answers true or false. It asks the catalogue
rather than a list of names, because the three were not a coincidence and the
fourth will be written next month.

The fix is `coalesce(..., false)` **in the gate**, never in `current_staff_role()`
and never at the call sites. Null in `current_staff_role()` is true and useful —
it genuinely means "no seat" — and 173 functions depend on it, some testing
`is null` to detect exactly that. Fixing the call sites leaves the next call
site to be written wrong.

**But a gate is not the only thing that decides.** `add_authorization` carried
its own first guard, `if not (current_staff_role() in ('Admin','Billing') or …)`,
which no amount of fixing a gate would have reached, because it does not go
through one. So the check asks that too, and the question that found it was
"which functions compare `current_staff_role()` directly" — not "which call a
gate". Four others compare it directly and are safe, each for a reason worth
recording rather than rediscovering: a comparison inside a `where` or an
`exists` is a filter, where null is simply not a match, and `false and null` is
false, so putting `is_active_staff()` first is its own remedy.

The check's second assertion was decoration when it was written. It matched
`in\b`, and **Postgres regular expressions are not Perl's — `\b` is a backspace
character, and `\y`, `\m` and `\M` are the word boundaries.** A function
carrying exactly the forbidden guard passed. It was found by putting the fault
back, which is the only way a pattern that cannot match is ever told apart from
a database that is clean.

**Never read the practice's clock by hand. Run `node scripts/now.mjs`.** The
rule about which zone the hours are in was written down in this file and in a
memory note that says in bold not to read it with `TZ=America/Denver`, and it
was read that way twice in two days anyway — 17 December, reported to the
owner as "the quiet window is open" at 15:10 on his working afternoon, and 18
December, reported as "past seven, the suite can run" at 16:35. The zone name
does not resolve in this Git Bash: it falls back to UTC and prints `GMT`,
which looks like an answer, and because UTC is ahead of Mountain the failure
always runs the same way — the working day reads as the evening and the thing
that should have waited goes ahead. Remembering was tried and did not hold, so
the clock is a command: it reads the zone through `Intl`, which resolves it,
and asks `quiet-window.mjs` for the window rather than keeping a second copy
of the hours. No sentence about the practice's clock is written without
running it first.

**The screen timing is one nightly run, not something every push pays for.**
It walked every screen twice over for twenty-five minutes behind an
eighteen-minute sweep, to answer a question whose answer moves over weeks:
four pushes in an evening paid for it four times and bought four readings of
the same number. It runs at midnight Mountain now, and the per-push deploy
check is the build and the sweep. GitHub's cron is UTC and the practice's
midnight is 07:00 UTC for part of the year and 06:00 for the rest, so
`smoke.yml` asks at both and the job asks `isNightlyHour` which of the two it
is standing in — the same rule as everything else about the practice's clock,
read in Mountain time and written down once. `check-deploy-check` works out
what each job's gate actually answers for a deploy, a nightly run and a hand
run, rather than looking for the words in it: "the gate mentions schedule" is
true of a gate that still runs the timing on every deploy. An expression it
cannot parse is reported rather than assumed fine.

When the owner says so: `ZION_DAYTIME_OK=1`. `ZION_PUSH_ANYWAY=1` stays what
it was and passes this rule too, because production being broken is the case
that exception exists for. A **migration is deliberately not refused** — a
migration is something being done on purpose and watched, not a sweep — and
**nothing in `prebuild` may ask the rule**, because prebuild runs inside the
deployment and a build refused for the hour of the day would make the working
day unshippable. The sweep a **deployment** starts is let through for the same
reason: refusing it would leave a commit live with no check at all, which is
worse than the traffic it saves. Until 18 December the reason given was that
the push had already asked the rule; the push no longer asks anything about
the hour, and the reason that survives is the unchecked commit. That event is `deployment_status` and not `push` —
Vercel reports the deployment and the report starts the workflow, so no push
ever reaches the sweep. The first version of this rule trusted `push`, which
would have refused every deploy check in the window, and the check asserted
the same two event names the workflow cannot fire; `check-quiet-window` now
reads `smoke.yml`'s own triggers and refuses an event the workflow cannot
start it with. The rule is `scripts/quiet-window.mjs`, read in Mountain time
rather than the machine's — a GitHub runner thinks in UTC, and a rule about
the practice's morning that reads UTC refuses the evening and permits the
morning. `check-quiet-window` asks it, by freezing the clock and running every
entry point at both ends of the day.

**A check that spends over a minute of the database is reported, not just
run.** Nobody could say what the suite cost that afternoon, because nothing
had ever timed them — the suite printed "ok" and moved on. So
`verify-all` now prints what each script spent, names the three slowest, says
out loud anything over **60 seconds** of database time, and records the total
alongside the result. Nothing is refused for being slow: a script that got
slower is the evidence, and killing it throws the evidence away.

**A check that asks a question merely near the rule passes the bug it was
written for.** This has happened often enough to be the first thing to
suspect: `check-nav` asserted a hub *had a page* when the rule was whether
anybody could *open* one; `check-upload-limits` compared a promise against a
limit it was already equal to; the first `check-copy` read spread operators as
ellipses. Put the fault back and watch the check fail before trusting it.

**When a check cannot get an answer, that is not the same as getting the
answer "no."** The middleware read an auth error as "revoked"; `getCurrentStaff`
read a failed query as "no access" and signed the whole practice out. Both now
tell the two apart.

## The forward plan

**A multi-push brief is written to `docs/briefs/<date>-<name>.md` before its
first push, and each step marks itself done there.** The forward plan lives in
the repo, not in a conversation.

This is a rule because the alternative happened on 8 December 2026. The intake
stream's steps 3 to 5 had been briefed in conversation and nowhere else. Two
of the five were built and pushed; the conversation was then summarised, the
wording of the remaining three went with it, and the work stopped until the
owner retyped them. Nothing in the repository could say what the stream was
for — `BUILD-LOG.md` says what has been *done*, which is a different question,
and `docs/` and the screen inventory said nothing at all.

A brief holds **no client data, and names no colleague.** A desk is named by
the rule that finds it — `org_settings.intake_staff_id` rather than the person
sitting at it, the way 0430 addresses its engine item. That keeps the brief
publishable, and keeps a name out of a git history it cannot be taken back out
of. Where an item really is about particular people, the identities stay in
the conversation and are supplied when the step runs, and the brief says so.

`scripts/check-briefs.mjs` holds the shape: the file name carries the date, a
`## Steps` section lists the steps, every step says whether it is done, and a
step claiming to be done names the commit that did it — resolved, never typed.

**A step no push could have done says where it was done instead**, in the fixed
form `Done outside the repository: <where>` (owner, 15 December 2026). Naming
the commit was written for steps that are pushes and not every step is one:
step 1 of the assistant brief was adding a key in the Vercel dashboard, and
step 4 of the forms brief was the owner opening a screen as Admin, which no
automated account may do at all (0295). Both were done, neither has a sha, and
the check called them both a lie. The form is fixed rather than free prose,
because a check that accepted any sentence mentioning Vercel would pass a step
that merely talked about it; something has to follow the colon. What the rule
has never done is prove the work happened — a sha only ever proved a push — so
what it asks for is that a done step be accountable, by a commit where one
exists and by a named place where one cannot.
It deliberately does **not** try to detect a name. A check that guessed at a
name list would pass the week somebody new is referred, and would read as
enforcement of a rule only a person can keep.

## Definition of done

**"Deployed" means production reached READY and somebody checked.** The
production deployment at `crm.zionvocrehab.com` is serving the commit, and
that was confirmed rather than assumed. A commit that is pushed and not yet
live is reported as **"pushed, not live"**, with both hashes. A commit whose
deploy failed is reported as failed, with the reason.

**Every report states the live production hash.** Not the local one, not the
one that was pushed — the one the site is actually serving.

**Never type a commit hash. Resolve it.** `git rev-parse` it, or take it from
the output of the command that made it. A hash typed from memory is a hash
that is wrong, and it fails in the worst way available: the deployments and
workflow-runs APIs answer a sha they do not recognise with an empty list, not
an error, so a made-up hash reads as *"no runs on that commit"* — which is
also what a genuinely unchecked commit looks like. On the night of 30
November three were typed in one run. One sent a check-waiter after a commit
that does not exist, and it would have waited the full thirty-five minutes
and reported nothing wrong. The short sha has the same failure: it is fine
for `git`, and the deployments API treats it as unknown.

**The database is the authority on its own state. A migration is history.**
Any claim about what a policy, grant, function or setting does *today* is
proven by running the verify script or querying live — never by reading a
migration. A migration says what was done once; `create or replace` and a
later migration say what was done after, and the file that reads most like
the rule is usually the oldest one.

This cost a feature. Warrant search was left out of C4 on the reasoning that
the access path contradicted itself: 0092's policy on `warrant_lines` admits
Admin, Billing and anybody with billing-view, against a ruling of 14 November
making warrants Admin's alone. The live policy is `warrant_hands()`, which is
`current_staff_role() = 'Admin'`, and 0092 was superseded. The column-grant
half of the same reasoning was wrong too: `authenticated` holds SELECT on all
twenty columns, so RLS is the whole of the gate and a Billing seat reading
the table gets no rows rather than an error. `verify_warrants_are_admins` had
been asserting exactly that all along and was not run until the owner asked a
question it answered in three seconds.

So: `pg_get_functiondef`, `pg_policy`, `information_schema`, or the verify
script that already covers it. The suite is the evidence, and it is cheap.

**One push at a time.** Never push while a deploy check is running on
production: wait for the verdict. Four commits went out in half an hour on
20 November and three of their runs overlapped, each deploy swapping
production under the browser the run before it was driving. Two of those runs
failed and neither failure was about the code — a sidebar that stopped
expanding mid-walk, a 404 on a path four identical requests in the same run
had just got 200 for — so every job passed on that code and no single run was
ever green on it, which left the owner deciding by hand which failures to
believe. Two things hold the rule now: `concurrency` in the deploy-check
workflow, so the runs queue instead of overlapping and the one in flight is
never cancelled, and `.githooks/pre-push`, which refuses the push that would
start the second one. The rule is `scripts/push-guard.mjs`, the answer comes
from `wait-for-deploy.mjs --before-push`, and `check-push-guard` asks both.
When production is broken and the fix cannot wait for a check with twenty
minutes left to run: `ZION_PUSH_ANYWAY=1 git push`.

**A reply is a reply on any channel.** On the client threads board, a client
needs a reply when they spoke last and nothing outbound has happened since —
a text out, an email filed on their record, a contact-log line or a note
dated on or after the day they wrote. "Quiet 14+ days" reads the same way.
The rule is `client_threads_board` and `verify_the_threads_board.sql`, not a
query on a screen, because the three screens that answered this question
before gave three different numbers: 22 text threads whose last word was
theirs, 8 conversations with something unread, and 4 clients who had actually
had no answer. Fourteen of the twenty-two had been answered another way and
no screen could see it.

**A call is a note that says how it happened.** `notes.method` — in person,
phone, video, text — is required on a hand-written contact note, derived for
a Phone call, and left empty where a document is the record of how it
happened. `contact_log.method` is a different column answering a different
question: what the line *is*. A contact-log line counts towards a client's
month only if it says Call, Text, Email, Appointment or In person — never
"End of day report", which was 200 of November's 221 lines. The two
vocabularies live in `lib/contact-methods.ts` and in migration 0378, and
`check-threads` holds them to each other.

**One failure is not a finding; two in a row is.** A screen that fails in the
deploy check is asked once more ten seconds later, and only a screen that
fails both times fails the run. The rule exists because of what the first
failure can be: the run that rolled production back on 20 November got a 404
on a path four identical requests in the same run had already got 200 for. A
cold function, a dropped connection, a read that took nine seconds instead of
two — none of them is a broken screen, and putting production back on the
previous deployment is the most expensive thing this check does.

The dangerous half is the other one, so it is the half that is held: a screen
that failed once and opened the second time is marked in the log, listed at
the end of the run, and raises a warning on the run page. It is green, and it
is visible. A flaky screen nothing shows is the same screen every week with
nobody counting. Three things are not asked twice, because their answer cannot
change in ten seconds — a session the check signed itself out of, a redirect
to /login or the dashboard, and a redirect loop — and twelve second looks is
all one run will pay for, because a job cancelled on its timeout still rolls
nothing back. The rule is `scripts/retry-screen.mjs` and `check-retry` asks
it; the action posts are not retried, because posting twice is writing twice.

**A check that ran out of time says so.** It used to open no issue either,
which made silence one of the three things a deploy check could answer — and
the only one nobody can act on. `ae98710` went out at 10:30 on 30 November,
its sweep was cancelled at the eighteen-minute wall with 1,094 seconds spent,
and the commit stayed live and unverified for ten hours while the owner had
no reason to think anything was wrong. The `told` job in `smoke.yml` opens an
issue when the sweep or the timing is cancelled. It is a job rather than a
step inside the sweep, because a step added to a job being torn down is
racing the cancellation that triggered it; and it **does not roll back**, and
must not — a sweep that ran out of time did not find something wrong, it
found nothing at all, and putting production back on no evidence is the most
expensive thing in that file. `check-deploy-check` asks all four, the fault
put back.

**A screen that answers 200 and draws nothing has failed**, so what the page
must draw is part of the question the second look asks. The client threads
board failed a run on 24 November with `class="board"` in the page and
`Needs a reply` not in it — one read of a function that has answered every
other time, in 1.2 seconds — and the rule did not cover it, because the
assertion was made after the opener had finished. An opener takes the
question with it: same path, same session, same assertion, both times. A loop
that asked only the first time would call every broken screen flaky and
green, which is why `check-retry` puts that fault back.

**A warrant number is not prose.** Warrants are Admin's (14 November), and
every structured route was closed that week — the warrant columns are not
granted to `authenticated`, a correction whose field is 'Warrant' is Admin's
alone, the warrant tables answer `warrant_hands()`. Prose is the route a
column grant cannot close, because the column it would have to close is the
one the note is typed into. So a warrant or voucher number typed into a note
is refused as it is saved, for every role but Admin — who may read warrants,
so a note of theirs that names one tells nobody anything — and
`verify_no_warrant_in_prose` asks the same rule of the data: no text column a
Billing seat can read holds one. It asks the catalog rather than a list of
columns, because the list is what goes stale, and it never prints what it
found: a script that reports a leaked warrant number by quoting it is the
leak. An authorization number is deliberately not matched. Staff write those
all day, and a rule that refused them would be turned off within a week.

**A migration is applied once, and the database is what refuses the second
time** (owner, 21 December 2026). Almost every function here is `create or
replace`, so applying an old file again silently reverts every later version of
everything it touches — which is why "re-running a migration undoes later ones"
was already a standing hazard, and why on 17 December statements were applied
that this would have refused. Supabase's own migration history does not help: it
records only what went in through the management API, which was **25 entries
against 470 files**, so for most of this database there was no record anywhere
that it had been applied at all.

0462 is the ledger — `migrations_applied`, every migration by name and content
hash. Three things make it a rule rather than a convention:

- **The refusal is the primary key on `content_hash`**, not a function. That is
  the half that holds against a client nobody thought of — `run-sql.mjs`, the
  management API, psql, a hand-typed INSERT.
- **The claim travels inside the file**, as its last statement before `commit`,
  so it rolls back with a migration that fails. A migration that did not apply
  must not be recorded as applied, and a runner that computed the hash itself
  would be a rule only one client keeps.
- **The ledger is forward-only.** A trigger refuses UPDATE and DELETE, the owner
  included. Without it, anyone who can re-apply a migration can first delete its
  row, and the hash is theatre.

The database cannot read a file, so it cannot know that the hash a migration
claims is the hash of that migration: `check-migrations` recomputes it in
`prebuild` on every build. **Either half alone is half the rule.** The hash is
defined once, in `scripts/migration-hash.mjs` — line endings normalised,
because the repo is CRLF here and LF on the builder, and the claim line itself
excluded, because a file cannot contain the hash of its own bytes.

A backfilled row says what it does not know: `applied_at` and `sent_by` are
null for the 470, enforced by a check constraint, because the alternative was to
default the date to the moment of the backfill and then have every refusal tell
a person those files were applied on 21 December. **A column that lies quietly
is worse than one that admits a gap.**

**A migration never goes out ahead of the code it needs.** A migration that
changes what a screen must send — a trigger that refuses, a constraint that
can fail, a column that stops being nullable — is applied only once the code
that sends it is **live**, or it is shaped to tolerate the old code until it
is. Never ahead of a push that can roll back.

The deploy check rolls production back one commit when a screen fails, and
the migrations here go in by hand before the push, so the two together can
leave the database holding a rule the live code cannot satisfy. On 23
November 2026 they did: 0378's trigger went in at 19:20, the push failed its
check at 19:45 on a fault in the check itself, and for twenty minutes a
Meeting note typed on the Notes tab would have been refused with a question
that screen had no field to answer. Nobody wrote one.

Each such migration says which of the two it is, in a line
`scripts/check-migrations.mjs` reads: `-- Tolerates the old code: <why>`, or
`-- Needs the new code live first: `<field>`` with
`-- The code that sends it: <paths>` — and those paths have to exist and
mention the field, because a refusal nothing sends breaks whatever is live
whichever order it went out in. A constraint that permits null tolerates the
old code by construction and needs no declaration; a new function that raises
is not a refusal at all, because nothing deployed calls it yet.

**What only Admin can see, the owner checks by hand.** No automated account
may be Admin (0295), so every Admin-only control is outside the deploy check's
reach by construction: today that is Approve, Decline and the Stage-change
requests tile on Clients → Board, and the twelve HR and Admin screens nothing
times. A change that touches one of them is not done when the deploy check is
green — it is done when the owner has opened it as Admin and said so. The
database half of such a rule is still a verify script, which is where the
evidence lives; the hand check is about the screen.

The question is one HTTP GET:

```
node scripts/check-deployed.mjs
```

It asks `crm.zionvocrehab.com/api/version` what commit is live and compares it
with HEAD. `scripts/wait-for-deploy.mjs <short-sha>` waits for one to land and
reports what the deploy checks made of it.

This is a rule because the alternative happened. Eight consecutive production
deployments failed and all eight were reported as deployed: a check written on
Windows compared paths that `path.join` spells differently on Linux, so it
passed every local run and failed every build, and nobody read the build log.
`wait-for-deploy.mjs` had been in the repository for a month and had never been
run. For two days production served code from before a release against a
schema from after it.

**A build cannot tell you whether it worked**, which is why this one check
cannot live in `prebuild` — prebuild runs inside the deployment it would be
asking about. It is in `check-checks`'s list of checks that cannot, with that
reason, and it is the last thing to run before the word "deployed" is written.
