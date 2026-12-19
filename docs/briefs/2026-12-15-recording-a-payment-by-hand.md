# Recording a payment by hand

Briefed 15 December 2026. No client data here, no authorization number, no
warrant number and no colleague named: each live example is named by the rule
that finds it, and the identities were given in conversation when the brief
was written. The counts below were read off the live database on 14 December,
not off a migration.

## What already exists

More than expected. This is not a new feature; it is four gaps in one that is
mostly built.

| Asked for | Today |
|---|---|
| Record a payment | `record_payment(auth, received, amount, warrant, voucher)` — live, wired to the authorization screen and the billing board |
| Remove one, with a reason | `remove_payment(payment, reason)` — live, reason required, writes the correction log, frees the warrant line |
| Correct the date | `correct_payment_date(auth, on, reason)` — live, reason required |
| Correct the rest | **nothing** |
| The billing letter | **column exists** — `payments.claim` and `invoices.claim`, both `CHECK (claim ~ '^[A-Z]$')`, 31 of 166 payments and 33 of 164 invoices already carry one. No function sets it |
| The Zion invoice number on a payment | **column exists** — `payments.invoice_id`, 163 of 166 already linked. `record_payment` does not take it |
| Refuse a duplicate payment | **nothing**. The only unique index on `payments` is `payments_one_per_line`, on the warrant line |
| A warrant by hand | **nothing**. `warrant_pages` requires `document_id`, `page_no`, `image_path`, `ocr_text` and `warrant_no` — all NOT NULL — so a warrant exists only as a scan the reader has been through. 217 pages and 608 lines are on file that way |
| CTRL on a warrant | **no column** |
| Lines must add to the total | `warrant_pages.total` and `lines_total` both exist and `reconcile_warrant_page` compares them, but it records the difference in `problems` rather than refusing the save |
| A warrant line by hand | `add_warrant_line` and `correct_warrant_line` exist in the database and are **called from no screen** — only `lib/database.types.ts` mentions them |
| Mark an invoice sent | `raise_invoice` and `submit_invoice` exist in the database; `raise_invoice` is **called from nowhere in the app**, `submit_invoice` from the types only |
| Find the unnumbered invoices | `invoices_without_a_number()` — live, returns **3**, used by the chase cron and by no screen |
| Correct an authorization's number | **already possible.** `number` is in `edit_authorization`'s logged text fields, so a wrong number can be corrected today, by Billing or Admin, with a reason and a correction-log row |
| An amended authorized amount | **nothing.** No amendment table, and the only amount columns are `total_hours`, `rate` and `paid_amount` |

Everything money-side is gated on `billing_hands()`, which is Admin, Billing,
or a `billing`/`edit` grant.

## Three things the survey found that change the work

**A warrant number is Admin's, so Billing cannot record one.** `record_payment`
refuses a warrant or voucher unless `warrant_hands()`, which is
`current_staff_role() = 'Admin'`, with the sentence *"A warrant number goes on
in Admin → Warrants, not here."* `edit_authorization` refuses the `warrant`
field the same way. That is the 14 November ruling working as designed, and it
means step 1 as written — one person typing authorization, amount, date,
warrant and voucher together — is Admin's screen only unless the ruling is
changed. Which it is, is the owner's; nothing here assumes it.

**A second payment on one authorization is refused today.** `record_payment`
ends with `paid_amount = <this payment's amount>`, and
`authorizations_paid_amount` — a deferred constraint trigger running
`paid_amount_is_the_sum` — compares `paid_amount` against the sum of the
payment rows at commit. For a first payment the two agree. For a second they
cannot, so the commit raises *"The amount paid on … says … and its payments
come to …"*. Ten authorizations hold more than one payment and every one of
them was loaded by the workbook import, which inserts the row directly and
lets `payments_set_the_total` compute the sum; none went through
`record_payment`. So the repeat claim the billing letter exists for is exactly
the path nobody has walked. **Read from the function definitions, not yet
proven by running it** — step 1 proves it before changing it.

**The same guard is installed twice, and one copy is a no-op.**
`paid_amount_is_the_sum` reads `coalesce(new.id, old.id)` as an authorization
id. On `authorizations_paid_amount` that is right. The identical trigger
`payments_agree_with_the_total` on `payments` passes a *payment* id, so the
lookup finds no authorization, `found` is false and it returns without
checking anything. The invariant is held — by the authorizations-side trigger
— so this is duplication rather than a hole, and it is noted here so nobody
later reads the payments-side trigger as the thing doing the work.

## Steps

- [x] **1. Prove the second claim is refused, then make it possible.** Put the
  fault back first: record two payments against one authorization inside a
  rolled-back transaction and watch the commit raise, so the refusal is
  observed rather than inferred. Then `record_payment` stops writing
  `paid_amount` at all — `payments_set_the_total` already sets it to the sum
  on insert — and grows `p_claim` and `p_invoice`, writing `payments.claim`
  and `payments.invoice_id`, both of which already exist. The claim letter is
  validated by the column's own check, and a letter already used on that
  authorization is refused by name. Drop the no-op `payments_agree_with_the_total`
  trigger in the same migration, or fix its argument; not both.

  **The screens this could break**, named before it was applied: Billing →
  Authorizations → the authorization record, whose Record payment action calls
  the function at `app/(app)/billing/authorizations/actions.ts:459`; and
  Billing → Board, whose "Paid on" column calls it at
  `app/(app)/billing/board-actions.ts:95`. Both send named arguments and
  neither sends the two new ones, so both resolve unchanged. The third caller
  is `bulk_mark_paid`, which passes five **positional** arguments — the reason
  the old signature is dropped rather than left beside the new one, and the
  reason the dry run calls the five-argument shape and proves it still
  resolves. Nothing else in the repository calls `record_payment`.

  Done in `69f24eb` (0448). The dry run watched the old trigger pass the fault it
  was supposed to catch - an authorization saying 999999.00 was paid against
  payments of 100.00, and `payments_agree_with_the_total` silent, because it
  read the payment's own id as an authorization id and returned having checked
  nothing - and then watched the repointed trigger refuse the same fault. The
  no-op trigger was fixed rather than dropped, which was the choice the step
  left open. A reused letter is refused by name, and the five-positional-argument
  shape `bulk_mark_paid` uses still resolves.

- [x] **2. Refuse a duplicate unless somebody says it is a second claim.** The
  rule as the owner gave it: same authorization, same amount and same warrant —
  or same amount and same date where the warrant is blank — is refused unless
  the caller passes the claim letter that says plainly it is a repeat. Nine
  duplicates were one paste away on the evening of 14 December, which is the
  reason this is a step of its own and not a line in step 1. It belongs in the
  function rather than in a unique index, because the index cannot tell a
  genuine second claim from a slip, and because an index violation is not a
  sentence anybody can act on. A verify script asks it with the fault put back.

  Approved by the owner on 19 December 2026: "ship it. The screen offers the
  letter now, so the refusal can be answered, which was the only thing holding
  it." The detection half landed first and runs nightly as
  `verify_no_payment_is_recorded_twice`; 0456 is the same rule asked at the
  moment of recording. The two share one wording on purpose, so they cannot
  drift apart into a screen that refuses what the suite calls fine.

  **The screens this could break**, named before it was applied: Billing →
  Authorizations → the authorization record, whose Record payment action calls
  `record_payment` from `app/(app)/billing/authorizations/actions.ts`;
  Billing → Board, whose "Paid on" column calls it from
  `app/(app)/billing/board-actions.ts`; and `bulk_mark_paid`, which passes
  five positional arguments and is unaffected because the signature does not
  change. The workbook import inserts into `payments` directly and never
  comes through this function, so a historical load is not refused.

  **It runs after step 3's Billing half, not before it.** The refusal's answer
  is "give each payment its billing letter", and 135 of the 166 payments on
  file carry none. Where the payment already recorded has no letter, a second
  genuine claim is refused and the only way out is to letter the first one —
  which needs the claim letter to be correctable from a screen. Shipping the
  refusal first would have been a refusal nobody could answer, which is the
  thing the 23 November rule exists to prevent. The ruling numbered them the
  other way round; the dependency is the reason they went in this order.

  Done in `6e49697` (0456). The refusal went on both doors: `record_payment`,
  which the rule was written for, and `correct_payment`, which never carried
  0448's reused-letter check and so could have put one letter on two payments
  and hand-built the state the other door refuses. The dry run put both faults
  back and watched them - the same payment recorded twice, and the correction
  path lettering both rows A - then asked eleven questions of the new pair,
  including the A/B group the owner named: a lettered second payment is still
  refused while the first carries none, and once both carry a letter, A, B and
  C are each accepted. A lower-case letter is refused in a sentence rather than
  by the column's own constraint, which would have shown somebody the words
  `payments_claim_is_a_letter`.

- [x] **3. Correct a payment, not just its date.** `correct_payment_date` takes
  an **authorization**, requires its status to be Paid, and moves
  `authorizations.paid_on` — it never touches the payment row, so a payment
  dated wrong keeps its wrong `warrant_date`. The live example is the two
  payments recorded with a blank warrant, a blank voucher and a December
  warrant date, against authorizations whose work was done earlier. What is
  needed is a correction keyed on the **payment id** covering amount, date,
  warrant, voucher, invoice number and claim letter, each one logged. The
  warrant and voucher halves stay behind `warrant_hands()` unless the owner
  moves that line.


  The function was built by 0444 and no screen has ever called it. A screen
  now does: Billing → Authorizations → the authorization record carries
  **Correct a payment**, keyed on the payment rather than the authorization,
  offering the amount and the day the money arrived, with the reason required.
  Two of the six fields, deliberately. The warrant number, the voucher, the
  claim letter and the received date are correctable in the database and are
  **not** offered, because no signed-in seat can read them - the column grants
  on `payments` were taken away when warrants moved to Admin, and a column
  grant goes to the one role every signed-in person shares. A box over a value
  nobody can see asks somebody to type blind. Offering those four needs a
  reader that answers with them, which is a decision about who sees what, so
  it waits for the owner rather than being taken here.

  The two December payments the step names are fixable with what is there: the
  day is the field that is wrong on them.

  **The Billing half of the four, 0455** (owner, 19 December 2026: "split them,
  do not widen"). The claim letter and the received date come back to Billing
  through `payments_for_billing`, so the correction screen can show the value
  it is about to change. One correction to the ruling's premise, and the reason
  0455 is shaped as it is: that reader is not a view scoped to Billing but a
  SECURITY DEFINER function gated on `is_active_staff()` — every active seat.
  Adding the two columns plainly would have returned them to the whole practice
  rather than to Billing. They are gated on `billing_hands()` inside the
  function instead, so a Billing seat or an Admin sees them and every other
  seat sees null, which is what it sees today. Narrower than the ruling, which
  is the only direction this may go without asking.

  **The screens this could break**, named before it was applied: Billing →
  Authorizations → the authorization record and its payments list
  (`app/(app)/billing/authorizations/[id]/page.tsx`); and Clients → one
  client → the Billing tab, which renders the same list from
  `app/(app)/clients/[id]/client-authorizations.tsx`. Both select named
  fields and neither asks for the new two, so both tolerate the change. The
  function is dropped and recreated rather than replaced, because a changed
  return type needs a drop — and the drop takes the grants with it, so they are
  written again and read back from the catalog.

  The warrant number and the voucher are **not** in 0455. They are Admin's by
  the ruling of 14 November and stay so; restoring Admin's own sight of them is
  a separate migration with its own gate.

  Done in `686cae5` (0455). The dry run read six columns before and eight
  after, and watched a Billing seat get the letter and the day while a
  non-Billing seat kept its own three payments with null in both - the gate
  proved by impersonating each candidate seat and asking `billing_hands()`
  itself, rather than by picking a seat by its role, which would have passed a
  seat holding the billing area at edit level without anybody noticing. The
  suite was green at 195 of 195 afterwards. The correction screen gained the
  letter and a second date, and the existing date field was relabelled
  **Warrant date**, because it had been labelled "Date received" while writing
  `warrant_date` - two different days under one name on the one screen that
  exists to correct them.
- [ ] **4. Removing a payment keeps the fact that it was recorded.**
  `remove_payment` requires a reason, writes an `authorization_corrections`
  row naming the amount, the day and the person who recorded it, and sets any
  warrant line that pointed at it back to "Needs review" with the reason — all
  of which is what was asked. Two gaps. It **deletes** the payment row, so the
  fact that somebody once recorded it survives only as a sentence in the log,
  and the owner's rule is that it must be possible to say a payment is not
  supported without deleting that. And when the last payment goes it sets the
  status to `'Submitted'` unconditionally, not back to what it was — an
  authorization that was Due or Authorized when the money was recorded comes
  back as Submitted. So: a withdrawn payment is marked rather than deleted,
  and the status returns to what the record says it was. The live example is
  the one payment inside the reconciled period carrying no warrant number and
  no voucher, which no State warrant supports.

- [ ] **5. A warrant by hand.** Today a warrant is a scanned page: `document_id`,
  `page_no`, `image_path` and `ocr_text` are all NOT NULL, so there is no shape
  for one typed in. Needed: a warrant that can be created from its number,
  date, total and CTRL with the scan attached afterwards rather than first —
  which means a **new `ctrl` column**, the four columns above made nullable or
  a sibling row shape, and `add_warrant_line` / `correct_warrant_line` given
  the screen they have never had. **It refuses to save unless the lines add to
  the total**: `total` and `lines_total` already exist and
  `reconcile_warrant_page` already compares them, but it writes the difference
  into `problems` instead of refusing, so the refusal is the new part.

- [ ] **6. An invoice by hand.** Mark one sent with its number, date, amount and
  the office it went to, and add a number to one that has none.
  `invoices_without_a_number()` returns **3** today and is read by the chase
  cron and by no screen, so the three live examples are already identified by
  a rule and only need somewhere to be acted on. `raise_invoice` is the
  function that takes the number off the ledger and is called from nowhere in
  the application; `invoice_number_from_the_ledger` and
  `invoice_status_follows_the_money` are triggers already holding the rules
  underneath. This step is mostly a screen over functions that exist.

- [ ] **7. An amended authorized amount, recorded rather than overwritten.**
  Correcting the number needs nothing built — `edit_authorization` already
  covers `number`, logged, with a reason — so the five authorizations whose
  number does not match `^V[0-9]{7}$` can be fixed the day somebody opens
  them, and that is worth saying before anybody builds a screen for it. The
  amendment is the real work: there is no amendment table and no amount column
  beyond `total_hours`, `rate` and `paid_amount`, so an amended figure today
  can only overwrite the original. Needed: the amended amount, the date of the
  amendment and where it came from, kept beside the original rather than on
  top of it, with `authorization_amount()` reading the latest. The live
  example is the one hourly authorization whose payments exceed
  `rate × total_hours` — by $250 on $2,250 authorized.

## What is deliberately not here

**Hours drawn.** `carried_used` is wrong across the file — it matched the
hours actually billed on none of the three authorizations checked on 11
December — and the survey of where it is displayed has not run. **Nobody types
a correction into a number we do not yet trust** (owner, 14 December 2026). It
comes back once that survey has run and the field is either fixed or retired.

## The window

Every step here carries a migration, so each gets the 7pm window, and the
migration is applied by hand before the push as every migration here is.
Steps 1, 2 and 3 narrow or extend a function and tolerate the old code by
construction. Step 5 adds a column and relaxes four NOT NULLs, which the old
code tolerates. Step 7 adds a table nothing deployed reads yet. None of them
needs new code live first.
