# The screen timing has not run since it was moved off the push

Briefed 11 December 2026. No client data here, and no colleague is named.

## What is wrong

On 9 December the screen timing was moved off every push and on to one
nightly run, because four pushes in an evening were paying twenty-five
minutes each and buying four readings of a number that moves over weeks.
That was the right change. What nobody asked afterwards was whether the
nightly run had ever happened.

It has not. In the three nights since, **the timing has not timed a single
screen.**

`smoke.yml` declares two crons, `0 6 * * *` and `0 7 * * *` — one of which is
the practice's midnight whichever side of the time change the year is on.
`isNightlyHour` was asked directly and is right: it answers true for 07:00
UTC in December and for 06:00 UTC in July. The gate is not the fault.

The firings are. GitHub has recorded **three** scheduled runs of this
workflow, ever, and none of them was at either declared hour:

| fired (UTC) | Mountain | the `idle` job | what it said |
|---|---|---|---|
| 10 Dec 22:16 | 15:16 | ran, 7s | not the nightly hour |
| 10 Dec 23:57 | 16:57 | ran, 8s | not the nightly hour |
| 11 Dec 23:09 | 16:09 | ran, 7s | not the nightly hour |

Seven seconds is the gate stepping aside. The walk takes twenty-five minutes.

## What started them

Asked of the Actions API, because the hours match neither cron and a guess
about a scheduler is worth nothing:

- All three report `event: schedule`, on `.github/workflows/smoke.yml`,
  on `main`, attempt 1. A scheduled run is attributed to the account that
  owns the schedule, which is what the API shows and says nothing about who
  was at a keyboard.
- There is **no second trigger**. `smoke.yml` is the only workflow file in
  the repository and the only one with a `schedule:`. No `workflow_dispatch`
  or `repository_dispatch` run exists at those times.
- The crons were `0 6` and `0 7` at **every** commit involved — asked of
  `git show <sha>:.github/workflows/smoke.yml` for the sha each run checked
  out, not read off the current file.

So nothing inside this repository can account for the hours. Whatever moves
them sits on GitHub's side of the line, and that is the point: **a rule that
depends on the firing hour is a rule this project does not control.** The
hour was the wrong thing to ask.

## The rule (owner, 11 December 2026)

The timing runs when **both** are true:

1. the timing has not run in the last **20 hours**; and
2. the clock is **outside 7am–7pm Mountain on a weekday**.

Both, not either. A late-arriving cron must never start a twenty-five-minute
walk against production in the middle of the working day — that is the whole
reason the practice has a quiet window, and a gate that only asked "has it
run lately" would have started tonight's walk at 16:09 on a Friday.

The second half is already written and already tested: it is
`inTheWorkingDay` against `PRACTICE_DAY` in `quiet-window.mjs`, read in
Mountain time rather than the runner's. The new half is the first.

**Both crons stay.** They cost nothing, they are the only thing that offers
the job a chance to run, and under the new rule a firing at the wrong hour is
simply one of several chances rather than the single one that has to land.

## Steps

- [ ] **1. The rule, as a module that can be asked.** `scripts/should-time-the-screens.mjs`
  takes the moment the timing last ran and the clock, and answers yes or no
  with the sentence saying which half refused. The hours stay in
  `quiet-window.mjs`, because the practice's day is written down once; the
  twenty hours and the conjunction live in the new module, because *how often
  a reading is worth taking* belongs to the timing. `check-deploy-check`
  extends to ask it at the four corners — timed recently or not, inside the
  working day or not — and the fault is put back and watched to fail before
  the check is trusted.

- [ ] **2. An artifact says the timing actually ran** (owner, 11 December
  2026). `idle` concludes `success` both when it times every screen and when
  it steps aside, so the job's own conclusion cannot answer the question —
  which is how three nights of nothing read as three green runs. So the walk,
  and only the walk, uploads an artifact of its own; the gate finds it by
  name across this workflow's recent runs and reads its run's finish time.
  That needs `actions: read` added to the workflow's `permissions:`, which
  today is `contents: read` and `issues: write`, and no credentials beyond
  the token the runner already has.

  **No database credentials in GitHub Actions — not now, not later** (owner,
  11 December 2026). A row in the database was the other candidate and it is
  refused, so the reading stays in the artifact and whatever reads it later
  reads it from there.

- [ ] **3. The gate reads both.** `idle`'s `if:` and its "Is it the
  practice's midnight?" step are replaced by one step that asks the module,
  and the notice it writes names the half that refused, so a skipped night
  says *why* on the run page instead of reading as a green tick. Nothing
  else about the job changes: still `needs: [live, smoke]`, still `always()`,
  still never on a deploy, still twenty-five minutes.

- [ ] **4. The alarm goes down the path that already opens an issue.** A
  timing that has not run for days must say so, and this project already has
  exactly one route for *"a check answered nothing at all"*: the `told` job,
  which opens an issue when the sweep or the timing is cancelled. Its `if:`
  grows a second reason — no timing artifact inside the window step 1 asks
  about — and the issue says how long it has been. Two things about `told`
  stay as they are, because both are the reason it is a separate job: it runs
  with `always()` so a torn-down dependency cannot skip it, and **it does not
  roll back and must not**. A timing that never ran found nothing wrong; it
  found nothing. Putting production back on no evidence is still the most
  expensive thing in that file.

- [ ] **5. Watch one night, then say it works.** A green run is not evidence
  here — three green runs are what the fault looked like. Done means the run
  page shows a walk that timed every screen it can reach, and
  `node scripts/check-deployed.mjs` and the sweep agree about what was live
  while it ran.

## What this does not do

It does not try to work out why GitHub fires the cron when it does. That
question has no answer this repository can hold, and the rule above is
written so the answer stops mattering.

It does not change the sweep. The per-push deploy check is the build and the
sweep, and that is unchanged — only the timing is gated on the clock, because
only the timing costs twenty-five minutes.

It does not touch `PRACTICE_DAY` or `PUSH_DAY`. The hours of the practice's
day are not in question; what was in question was which clock the timing was
reading, and the answer is that it was reading GitHub's.
