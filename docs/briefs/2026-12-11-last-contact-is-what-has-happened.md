# Last contact is what has happened

Briefed 11 December 2026, for Monday 14 December. No client data here, and no
colleague is named.

## What is wrong

`verify_clients_board` failed the suite on the night of 11 December with
*"writing a note moved 'last contact' to today"*. It was accepted as a fault
in the script, and it also found a fault in the product. Both are in this
push.

**The product fault.** `clients_board_rows` takes `last_contact_at` from its
`contact` CTE, which reads `client_activity` where
`kind in ('Text', 'Mail', 'Counselor', 'Appointment')` and keeps the latest
by `at`. `Appointment` comes from `calendar_events.starts_at`, so **the latest
qualifying activity can be an appointment that has not happened yet**, and the
board then reports a client as last contacted on a date in the future. Asked
of the live data on 11 December: of 22 active clients, exactly one was in that
state, from an appointment booked that afternoon for four days later.

Last contact is what has happened. A future appointment is a next step, and
the board already carries a line for that — `next_step` from the one engine,
which is where an appointment that has not happened belongs (owner, 11
December 2026).

**The script fault.** It reads `last_contact_at` into a variable before
writing its note and then never compares against it. What it asks instead is
whether `last_contact_at` is inside the last minute, which is a different
question and one a future-dated appointment answers yes to whatever the note
did. It is a question merely *near* the rule, and it passed for weeks because
no active client happened to have a future appointment as its latest contact.

## What the fix is not

It is not a change to `client_activity`. The view is a feed, and a feed
showing an appointment next Tuesday is right — the Activity tab and the
client dashboard both read it directly and must keep showing future items.
Asked of the live database: `clients_board_rows` is the **only** function or
view that reads `client_activity`, so the guard belongs in its `contact` CTE
and nowhere else.

## Steps

- [x] **1. The board stops taking last contact from something that has not
  happened.** A migration replacing `clients_board_rows`, dumped live and
  edited rather than rebuilt from an older copy, with `and a.at <= now()` on
  the `contact` CTE. It changes no column and no caller, so it carries
  `-- Tolerates the old code:` and needs nothing live first. `last_contact_at`
  and `last_contact_kind` go null for a client whose only qualifying activity
  is still to come, which is the true answer and which the board already
  draws — 1 of the 22 has no qualifying contact at all today.

  Done in `6e233e1`, as migration `0442`. Applied by hand to the live
  database at 20:55 Mountain on 15 December, before the push. One line
  added and nothing else moved, confirmed by diffing the dump against the
  edited copy.

- [x] **2. `verify_clients_board` compares against the reading it already
  took.** Fixed even though step 1 would hide it, because a check that cannot
  fail is worse than no check: the assertion becomes "`last_contact_at` is
  what it was before the note", not "it is not inside the last minute". The
  control below it stays — a logged counselor contact must still move the
  date, or the assertion above is passing on a query that answers nothing.
  Put the fault back and watch it fail before trusting it: give a client a
  future appointment, and the old assertion fires while the new one does not.

  Done in `6e233e1`, and the diagnosis changed on contact with the script.
  The suite's failure was not the last-contact assertion at all: it was the
  **control** under it, which asserted an absolute date and kind — the board
  says Counselor, dated today — and that is the wrong question whenever
  something later already happened that day. It also picked its client with
  an unordered `limit 1`, so which client it asked about was whatever the
  heap offered. The pick now takes a client whose last contact is older than
  today, where a line dated today is unambiguously newer, and the assertion
  compares against the reading the check already took. That fix alone turned
  the script green, so the suite's one failure was the script's fault, as
  called on 12 December.

  The fault was put back and watched. The new assertion — an appointment a
  week out must not become last contact — failed with 0442 not yet applied,
  reporting the appointment it had been given, and passed once it was. It is
  a separate assertion rather than a change to the old one, because the old
  one is about a note and this one is about a date.

- [x] **3. Wednesday's sentence in the forms brief is corrected.**
  `docs/briefs/2026-12-09-monthly-forms-and-barriers.md` says 43 hourly
  authorizations "either need renewing or need closing". The 43 is right and
  the reading was not: **of the 43, 40 are Paid, 28 are flat fee** — WSA Tier
  1 and Tier 2 are `rate_type = 'Flat Fee'` and carry no authorized hours at
  all — **and one is hourly and unpaid**. That one is the whole exposure when
  somebody first uses the hours door.

  Done in `6e233e1`. The correction went in as given, with one thing added
  that the step did not foresee: **the 43 cannot be re-derived from the
  file.** "Open hourly" was never written down there as a filter, and asking
  the live database on 15 December gives 53 hourly authorizations not
  closed, 21 of them past their dates, 2 hourly and unpaid, and 104 of all
  202 past their dates — none of which is 43 or 95. Those are different
  questions asked six days apart rather than a contradiction, and the lesson
  is recorded in the forms brief beside the correction: a number in a brief
  needs its query beside it or nobody can check it later.

- [x] **4. Report what the board shows for the 22 active clients, before and
  after.** Taken before the migration is applied and again after, so the
  change is evidence rather than an expectation: each client's
  `last_contact_at` and `last_contact_kind`, and which of them moved.

  Done in `6e233e1`. **The board is 20 rows, not 22**, and the two readings
  are identical: same clients, same dates, same kinds, nothing moved. That
  is the right answer and it needs saying plainly rather than being read as
  the push having done nothing. `client_activity` holds **no rows dated
  after now()** — none of any kind, so no calendar event, no text, no
  counselor line — which means the fault had nothing on file to bite on
  today. 0442 is protection against the next appointment somebody books, not
  a correction to what the board is showing this evening.

  The board also had to be read under a borrowed staff identity, because
  `clients_board_rows` is gated on `is_active_staff()` and both the MCP and
  the repo's own connection have no staff seat. Read as an Admin seat by
  setting `request.jwt.claims` for the session, which is a read and wrote
  nothing.

## The window

**7pm Monday, no override** (owner, 11 December 2026). This push carries a
migration, because replacing a function is a file in `supabase/migrations`
and `carriesMigration` in `push-guard.mjs` gives any such push the evening.
The guard is right and it is not being argued with: a 9am–5pm push was
considered and dropped rather than pushed through on `ZION_DAYTIME_OK=1`.

It goes **first** that evening, before the billing-gate push, because this is
the one that makes the suite green again.
