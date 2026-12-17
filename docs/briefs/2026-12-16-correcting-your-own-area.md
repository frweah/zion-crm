# Correcting your own area

Briefed 16 December 2026, from the survey in
`docs/2026-12-15-who-can-change-what.md`. No client data here, no colleague
named: each live example is named by the rule that finds it. This supersedes
`2026-12-15-recording-a-payment-by-hand.md`, which covered the money half of
the same ground; its steps are carried in here in the same order and that
file is closed out by step 1 of this one.

## The rule

A person doing the work can correct their own area's record, and no
correction is ever silent. Who changed it, when, from what to what, and why
where a reason belongs (owner, 15 December 2026).

## What stays fixed

Five constraints, quoted, that no step may bend:

- **Admin only moves stages, and only Admin asserts a warrant exists.**
- **No automated seat writes to the ledger.**
- **Nothing is deleted outright: a wrong entry is marked wrong, with a
  reason, and stays visible in history.**
- **A correction never widens who can see a client's record.**
- **Every button says what the person wants to do, in plain words.**

The survey tested all five against the live database. Two hold today and
three do not, which is what the steps below are.

The first holds, in the functions and the policies both:
`reconcile_warrant_page` refuses anybody whose `filing_caller_role()` is not
`service_role` or Admin, the three warrant-line functions are
`warrant_hands()`, and `edit_authorization` and `record_payment` both refuse
the warrant field to anybody else.

The second is tonight's second push and is not repeated here.

## The pattern this brief applies

`remove_payment` already does, in one function, everything the rule asks:
it refuses without a reason, it writes who and when and from what to what,
it marks what depended on the payment as needing review, and it puts the
authorization back to what it was when the last payment goes. The pattern
does not need inventing. Every step below is that function's shape applied
somewhere else, and where a step departs from it, the step says why.

## The order

The money first, because that is where a wrong figure is a wrong figure to
the State. Then the record, then the two areas that can already mark a row
wrong and do not.

Each step is one push. A step touching `supabase/migrations` takes the 7pm
window; a step that is only screens and copy takes 5pm. Which window a push
gets is decided by its own diff, not by this list.

## Steps

- [x] **1. A payment is corrected, not removed and put back.** Today only
  its date can be corrected, and `correct_payment_date` moves
  `authorizations.paid_on` while leaving the payment row's own
  `warrant_date` untouched — so the two disagree afterwards. Amount, warrant
  number, voucher number and invoice number cannot be corrected at all.

  `correct_payment(p_payment, p_fields jsonb, p_reason)`, shaped on
  `edit_authorization`: a text list of `warrant`, `voucher`, `claim`; a
  number list of `amount`; a date list of `received_on`, `warrant_date`. A
  reason is required. Every field that changes writes its own
  `authorization_corrections` row — field, was, new, reason, who, when — and
  `paid_amount` is never set by hand, because
  `authorizations_paid_amount` already keeps it equal to the sum.

  `warrant` and `voucher` stay `warrant_hands()` inside this function, the
  same refusal `record_payment` gives: *"A warrant number goes on in
  Admin → Warrants, not here."* The three live payments carrying a blank
  warrant and voucher are the example, and two of them are dated wrong as
  well, so they exercise the date and the warrant in one correction.

  **`remove_payment`'s gate is fixed in the same push.** It is
  `current_staff_role() in ('Admin','Billing')` where everything else in the
  area is `billing_hands()`, so the seat holding the `billing`/`edit` grant
  can record a payment and cannot take one back. One word.

  Done in `7ce453c`, with migration 0444 applied to the live database first and
  `verify_correcting_a_payment.sql` green on it. Three things in this step were
  not as written here, each settled by asking the database:

  - **There is no `received_on` on `payments`.** `record_payment` writes the day
    the money arrived into `warrant_date`, the State's date for its own warrant,
    and into `authorizations.paid_on`, which belongs to the authorization. Ten
    authorizations carry more than one payment and one carries four, so no single
    `paid_on` can be a payment's date. The column is its own now (owner, 16
    December 2026), backfilled from `coalesce(warrant_date, created_at::date)` —
    **inferred, not evidence**, and the migration says so. A corrected payment's
    received date wants confirming by hand before anybody reports on it.
  - **The correction log's vocabulary is a check constraint**, not a convention,
    and had no word for anything about a payment. It carries six more.
  - **A warrant number would have leaked into that log.** `was_value` and
    `new_value` are read by anybody who can open the authorization, so warrant
    and voucher corrections record whether there is a number, never the number.
    Admin still gets the values back from the function.

  The field keys are the column names — `warrant_no`, not `warrant` — because an
  alias is a trap for whoever writes the screen.

  Two faults were put back before this was trusted. The first showed the check
  naming the wrong reason: `failures || 'text'` resolves as array-to-array and
  dies as a cast error. The second showed the automated-seat assertion passing
  with the gate removed — **there are two active system seats with logins, one
  Billing and one Job Search**, and the script asked whichever sorted first. It
  asks every one of them now, and with the pre-0444 gate restored it fails with
  "an automated Billing seat took a payment back".

- [ ] **2. A payment is marked wrong, not deleted.** `remove_payment`
  deletes the row. The correction row survives and says what the amount was,
  so the fact is not lost — but the payment is gone from the ledger rather
  than marked wrong, and *nothing is deleted outright*.

  `payments.in_error_at` and `in_error_reason`, the same shape `notes`,
  `team_files`, `client_job_history` and `lead_matches` already use.
  `remove_payment` sets them instead of deleting, keeps everything else it
  does, and `payment_settles_the_invoice` and `payments_set_the_total` both
  learn to skip a row in error — which is the whole risk in this step, since
  a total that still counts a withdrawn payment is worse than a deleted row.
  The migration **needs the new code live first**: the trigger change and
  the function change go together, and the column is nullable, so it
  tolerates the old code by construction.

  The live example is the payment marked Paid on 26 October that no State
  warrant supports. It must be possible to say so without deleting the fact
  that somebody once recorded it.

- [ ] **3. The screen refuses a payment that matches one already recorded.**
  Nine duplicates were one paste away on the evening of 14 December. No
  unique index guards this today — the only one is `payments_one_per_line`
  on `warrant_line_id`, which a hand-recorded payment does not have.

  `record_payment` refuses a payment matching one already on the same
  authorization by amount and warrant, or by amount and date where the
  warrant is blank, unless the person says plainly it is a second claim. The
  State's billing letter is that word: `payments.claim` already exists with
  a `^[A-Z]$` check and is set on 31 of 166 payments, so a second claim is a
  second letter, and saying so is choosing it rather than ticking a box. The
  refusal names the payment it matched by its date and amount, never by its
  warrant number.

- [ ] **4. A warrant, by hand.** `add_warrant_line` and
  `correct_warrant_line` exist in the database and are called from **no
  screen** — only the generated types mention them. A warrant exists today
  only as something the reader filed: 217 pages and 608 lines, all of them
  arriving through `/api/agent/warrants/page`.

  Admin → Warrants gets the hand path: number, date, total, **CTRL** — a new
  column, `warrant_pages` has none — the scan attached, and the lines. It
  **refuses to save unless the lines add to the total**, which is a change of
  mind about `reconcile_warrant_page`, and that function is deliberately
  left as it is: the reader records a difference in `problems` because the
  reader is reporting what it saw, and a person typing a warrant is
  asserting one. The two are different acts and only the second is refused.

  Admin alone, by `warrant_hands()`, because **only Admin asserts a warrant
  exists**.

- [ ] **5. An invoice, by hand.** `raise_invoice` and `submit_invoice` are
  called from nowhere in `app/`, and `invoices_without_a_number()` returns 3
  and is read only by the chase job. There is no way on any screen to mark
  an invoice sent or to number one that has none.

  Billing → Authorizations gets both: mark sent with its number, date,
  amount and the office it went to; and add a number to one that has none.
  `billing_hands()`. `edit_authorization` already requires an invoice number
  before a submission date, so this step closes the only route by which a
  numberless invoice can currently exist and then never be fixed. The three
  live examples are the two with no number and the one Submitted without
  one.

- [ ] **6. An amended authorized amount, rather than overwriting.** There is
  no amendment table, and the only amount columns on `authorizations` are
  `total_hours`, `rate` and `paid_amount`. Changing `total_hours` today
  overwrites what the State first authorized, with no record of the
  amendment or where it came from.

  `authorization_amendments`: the authorization, the new authorized hours or
  amount, the date of the amendment, where it came from, who recorded it,
  and a reason. `authorizations.total_hours` follows the newest amendment
  rather than being typed. The live example is the authorization with 50
  hours at $45 authorized and $2,500 paid against it — $250 over — which is
  either an amendment nobody recorded or an overpayment, and today the
  record cannot tell those apart.

- [ ] **7. `client_corrections` gets wired.** The table exists, with exactly
  the right shape — `field`, `was_value`, `new_value`, `reason` — and
  **nothing in the database writes to it and it holds no rows**. A client's
  name, number, counselor or service corrected today is a bare table update:
  no before, no after, no reason, and nothing on the record saying it
  happened.

  `correct_client(p_client, p_fields jsonb, p_reason)` on the same shape as
  step 1, writing a `client_corrections` row per field. The client record's
  edit panel goes through it instead of writing the table.

  **This step must not widen who can see a client's record.** It is the step
  where that constraint bites, so it carries its own check: of the eighteen
  functions that write a client's record, their contacts, their
  authorizations or their payments, **not one asks `can_see_restricted`**,
  and every one is `SECURITY DEFINER`, so row-level security does not stand
  behind them either. `correct_client` asks it, and
  `verify_corrections_respect_restricted` asks the same question of the
  catalog — of every function that writes a client-facing table, which ones
  ask — so the next one written is caught rather than joining the eighteen.
  The existing eighteen are **not** changed in this step; that is its own
  push and its own before-and-after, because narrowing a write that has been
  open since the beginning is a thing to do on purpose and watch.

- [ ] **8. A contact, a phone number and a team file are marked wrong, not
  deleted.** `client_contacts` and `client_phones` have no marker column, so
  a number removed is gone and there is no way to say it was wrong rather
  than that it never existed. `team_files` is worse: it **carries**
  `in_error_at`, and `team_files_delete` still lets Admin remove a file
  outright. That is the one place in the survey where the rule and the
  schema contradict each other directly.

  `in_error_at` and `in_error_reason` on both client tables;
  `remove_client_contact` and `remove_client_phone` mark instead of
  deleting; `team_files_delete` goes, because the column it would need is
  already there.

- [ ] **9. Every button says what the person wants to do.** The survey did
  not read labels, so this step starts by reading them: every control added
  or changed by steps 1 to 8, against the rule that the button says what the
  person wants and the table's words go in the sentence beside the
  confirmation. "Correct this payment", "Mark it wrong", "Say it went out",
  "Add the number" — not "Update", not "Set in error", not "Submit".
  `check-copy` reads conditional labels, so a `{pending ? … : …}` is read
  too.

## What is deliberately not here

**Hours drawn.** `carried_used` is wrong across the file — it matches the
billed hours on none of the three authorizations checked by hand, and
`service_entries` holds no rows at all, so it is the only source and it is
not evidence of service. *Do not correct `carried_used` on the three rows.
The field is wrong in general, and correcting three while every screen still
presents it as truth is fixing records instead of the system* (owner, 14
December 2026). The survey of where it is presented has not run. Nobody
types a correction into a number we do not yet trust, so no step here lets
them.

**The eighteen functions that do not ask `can_see_restricted`.** Named in
step 7 and changed in neither it nor any other step here. Narrowing a write
that has been open since the beginning needs its own push, its own
before-and-after seat by seat, and an evening where it is the only thing
going out.

**The document linker's disagreement.** `confirm_authorization_document`
does not compare the number its own reader found against the authorization
it is linking to, and one document on file reads one number and is linked to
another. It is a real gap, it is in the survey, and it is not in this brief
because it is about reading a document rather than correcting a record.

## The window

Nine steps is a stream, not an evening. Steps 1, 2, 6, 7 and 8 carry
migrations and take the 7pm window; steps 3, 4, 5 and 9 are screens and take
5pm, except step 4's CTRL column, which makes step 4 a 7pm push.

Two migration pushes in one evening is the limit, and none of these is
urgent. The order above is the order, and the first thing that happens is
step 1, because the three payments with a blank warrant are being carried by
hand until it lands.
