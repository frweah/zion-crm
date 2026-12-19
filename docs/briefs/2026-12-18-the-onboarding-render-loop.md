# The onboarding render loop

Briefed 18 December 2026. Like the telephony stream, this one had already
spent a push before anything in the repository said what it was for, which is
the failure the brief rule exists to prevent. Written now, mid-stream.

No client data, no authorization number and no colleague named. The seat that
had the screen open is named by that fact alone, and the identities were given
in conversation when a step needed them.

## What happened

On 17 December a single minute produced about ninety renders of
`/paperwork/onboarding` from one seat. The shape is specific and it is the
whole of the evidence:

- the twelve tables that page reads were each read 86 or 87 times
- every table the shared layout reads was read exactly **twice**
- `staff_prefs`, which the layout reads three times per render, was read 8

The layout is not cached — plain Supabase calls, no `unstable_cache`, no
`revalidate` — so a document load re-runs all seven of its reads. Ninety
document loads would therefore have read the layout's tables ninety times, and
they were read twice. **Whatever repeated, it re-rendered the page segment and
not the layout**, which is the signature of a soft navigation, a prefetch or a
server action, not of a browser reloading a page.

A second burst ran 22:17–22:23 UTC the next afternoon — about 950 reads over
seven minutes, roughly half the rate, ending two minutes before the logging
deployment went live. Nobody reported it. Nobody was meant to know.

## Steps

- [x] A. Name the route and get staff off it. `/paperwork/onboarding`, and
      staff were asked to leave it alone rather than to stop working: nothing
      on it is urgent for a day.
      Done outside the repository: the Supabase edge logs, read from this
      machine on 18 December 2026.
- [x] B. Whether the press at 11:58 was the owner's own seat. Withdrawn on the
      owner's ruling: the unexplained press is answered by proving the number
      on a real handset, not by attributing a click nobody can see, and
      chasing it would have cost a colleague a second interruption for an
      answer that changes nothing.
      Done outside the repository: ruled on in conversation, 18 December 2026.
- [ ] C. Fix the loop. **Stopped by order, deliberately, and not abandoned.**
      Two candidates were read and ruled out: there is no `router.replace`
      anywhere in the application, the only two `router.push` calls are on
      other routes and behind a click, and the one direct `action(formData)`
      on this route is a form's own submit inside an upload handler, which
      cannot fire without a click. The instrumentation that will name the next
      occurrence is live in `a0697ed`: every render of that page logs its
      method and whether it carries an action, a prefetch or an RSC header,
      and nothing identifying. It stays up until the loop fires again. A
      reproduction was attempted once and did not reproduce — four plain
      document loads in twenty-one seconds, no query string, no action header.
      If another is tried, the owner's own Admin seat goes first: a stale
      client against a current deployment would reproduce there too, and only
      if it does not is the other seat's step state implicated.
- [ ] D. An alarm on request volume, so the next one reports itself. Ahead of
      0448 and 0449 in the queue. See **The alarm** below.
      Built as 0451 and applied, with its rollback authored first and a dry run
      generated from the migration. **Not finished**: the suite then failed it
      twice and both findings are real, so 0453 is written and waiting to be
      applied. The dry run had already caught a third fault before it went
      anywhere near production — the alarm took its baseline from a window that
      included the burst being judged, so with a short history a burst had to
      beat ten times itself to be noticed, and the verify script's fixture
      happened to carry enough samples to pass. That is three faults in one
      migration found by three different checks, and none by reading it.

## The alarm

Why it is worth building, in one fact: **`access_log` recorded nothing during
the burst.** It holds 5 rows for 17 December and 12 for 18 December in total,
because it records particular events rather than traffic. Asked across both
bursts it returns zero — not because nothing happened, but because nothing
that happened was the kind of thing it records. No signal the practice already
keeps could have caught either burst, and the only reason anyone knew about
the first one is that somebody happened to be looking at the right minute.

**What it will be: a sampled read-rate alarm.** A `pg_cron` job snapshots
Postgres's own per-table read counters every few minutes, compares each table
against its own trailing rate, and raises when one jumps. The counters are
already there and already counting — `staff_onboarding` stands at 96,039 reads
and has never been reset — so this costs **nothing on the request path**: no
extra write per render, no new work in the page, nothing that can itself
become the next performance problem. Against that evidence, ~950 reads in
seven minutes is not a subtle signal.

**What it deliberately will not do is name the seat.** That is the thing the
owner asked for, and it is left out on purpose rather than overlooked. Naming
the seat means attributing requests, which means the application writing a row
for every page render, forever, to catch something that has happened twice.
The sampled alarm answers "the practice is reading this table abnormally",
which is enough to know an incident is running and to go and look; it is not
enough to know whose screen it is. If it fires and cannot say who, the per-seat
counter is the next step and this brief is where it gets added.

It is not `pg_stat_statements`. That extension jammed sign-ins, cron and
PostgREST for three hours on 30 November under an exclusive lock, and nothing
here reads it.

**Vercel Web Analytics is not enabled on this project.** It would have
answered the first burst's shape without touching anybody's browser, and it
only records forward from the moment it is switched on, so enabling it today
costs nothing and buys the next one. It is the owner's switch to throw. It is
not a substitute for this alarm — it sees requests, not database reads, and it
cannot watch the sweeps — but it is the other half of the same gap.

**Screens this could break**, named before it is applied: none, as applied.
The migration adds a table and a scheduled job. Nothing deployed reads either,
no existing screen queries them, and no page's behaviour changes. The reading
surfaces afterwards on Admin → System, and that is a second push.

**The order it goes in.** It is a migration, so it waits for 0450's full suite
to run first — one at a time, suite between, never two batched and then the
suite. It carries a rollback authored before it is applied, a dry run
generated from the migration itself, and this paragraph.
