# No automated account touches the money

Briefed 11 December 2026, for an evening after 7pm; carried to Tuesday 15 December. No client
data here, and no colleague is named.

## What is wrong

`billing_hands()` is `current_staff_role() in ('Admin', 'Billing') or
staff_has_area('billing', 'edit')`. Asked of the live database on 11
December, four seats satisfy it, and **one of them is an automated account** —
the check account that is Billing by role. 0295 keeps automated accounts out
of Admin; Billing was never excluded, so the exclusion has a hole the width
of a role.

What that account can do today, through functions granted to
`authenticated`: close an authorization, reopen a closed one, record a
payment, correct a payment date, mark paid in bulk, submit an invoice, edit
an authorization, and say a packet went out or did not. Nothing exercises any
of it — the sweep does not post actions — so this is a capability rather than
an incident. It is still the wrong answer to "who may touch the money".

`staff.is_system` already marks the three check accounts, so the test exists;
`billing_hands()` simply does not ask it.

## The second half

`close_empty_coaching_months` updates `authorizations` directly rather than
through `set_authorization_status`, which is why the four coaching months it
has closed carry a reason and a date and **no person**. That is honest as far
as it goes — the closer was a scheduled job, not somebody — but it means a
close can happen down a path that skips the gate, the reason check and the
`authorization_events` row's actor.

It should go through the one function, and say who it is. The two halves are
one push because they are the same question asked from both ends: the gate
must refuse an automated *seat*, and a scheduled *job* must still be able to
do its work and be named for it.

**The four existing rows stay as they are** (owner, 11 December 2026). They
are not wrong; they are what happened.

## Steps

- [x] **1. `client_aliases_write` does not decide a read — asked and answered,
  15 December 2026.** *A write gate must never be what decides a read*
  (owner, 11 December 2026), and on this table it does not. `client_aliases`
  carries **two** permissive policies: `client_aliases_write`, `polcmd` ALL,
  on `billing_hands()`; and **`client_aliases_read`, `polcmd` SELECT, on
  `is_active_staff()`**. Permissive policies are OR-ed, so a SELECT passes on
  either, and `billing_hands()` implies active staff — the read is already
  `is_active_staff()` and nothing else.

  So no split, and nothing to build. Narrowing `billing_hands()` cannot take
  a read away from any seat, the check account's included, because the read
  never came from the write policy. The `polcmd` of ALL reads like the fault
  and is not one, which is why this was asked of the live database rather
  than reasoned about from the column.

  Asked in the same breath, because it is the other half of step 2: the table
  **already refuses an automated seat.** Every RLS table in the schema — all
  six ledger tables among them — carries restrictive
  `system_read_only_insert`, `_update` and `_delete` policies on
  `current_staff_is_system()`, and no table has a policy with RLS switched
  off. Settled by the state of the database, so step 2 may go in tonight.

  Done in `6e233e1`, which wrote the answer down. Nothing was built, because
  the answer was that there is nothing to build.
- [x] **2. `billing_hands()` refuses an automated seat.** Step 1 says where
  the hole actually is. It is **not** the tables, which already refuse a
  system seat on every write. It is that the money functions are
  `SECURITY DEFINER`, so they run as the definer and RLS does not apply to
  them at all — which is why an automated seat can still close an
  authorization and record a payment while being refused a direct write to
  the same row. The table half was done and the function half was never
  asked.

  So: the role test and the grant test in `billing_hands()` both get
  `and not public.current_staff_is_system()` — the function already exists,
  reading `staff.is_system` for `auth.uid()`, and `request_stage_change`
  already calls it, so this is the test the schema already has rather than a
  new one. Thirteen functions change and no policy does.

  Done in `8c53c31`. Proved against the live database before and after, in a
  rolled-back transaction: the automated Billing seat went from reaching the
  row lookup to being refused by all three money functions, and the real
  Billing seat still reaches the row lookup.
- [x] **3. `close_empty_coaching_months` goes through
  `set_authorization_status` and records itself as the actor.** This is the
  design decision of the push: the function the job must call is gated on
  `billing_hands()`, and step 1 makes that gate refuse everything without a
  staff seat even harder than it does now. So the system path is explicit
  rather than accidental — a named system actor the job sets and the gate
  admits **only** when there is no staff seat at all and the caller is
  `postgres` or `service_role`, never something a signed-in session can set
  for itself. The `authorization_events` row then names the job instead of
  nobody. A verify script asks the whole of it: a staff seat cannot borrow
  the system path, the job can close an empty month, and the event row says
  which job did it.

  Done in `8c53c31`. `writing_as_the_database()` turned out to be the test the
  schema already had - `current_user = 'postgres'` and no staff seat - so the
  system path is the one that already existed rather than a new flag. The
  trigger was left alone: it already writes the event row, so what was missing
  was only the name, and the job fills that in on the row it has just written.
  Driven 400 days forward it closed 14 and named all 14.
- [x] **4. The suite, and the four rows left alone.** `verify_warrants`,
  `verify_records_request` and every script that asks who may touch an
  authorization are run before the push, because a change to
  `billing_hands()` is a change to thirteen functions at once. The four
  existing closed rows are not backfilled and not touched.

  Done in `780ccf3`, which is the verify script, plus the suite: **188 of 188
  passed** in 107.4s of database time, slowest `verify_view_grants` at 22.0s
  and nothing over 60s. The four closes carrying no person are counted before
  and after by the new script and are untouched.
## The window and the order

Migration-bearing, so the 7pm window, and the migration is applied by hand
before the push as every migration here is.

**This push is second on Monday evening, and conditional** (owner, 11
December 2026). The board push goes first, because that is the one that makes
the suite green again. This one goes only if the board push is clean *and*
step 1's question is answered. **Two migration pushes in one evening is the
limit, and neither of these is urgent** — if step 1 is unsettled at that
point, this whole push waits for Tuesday rather than being squeezed in.

On the ordering of the migration against the code: steps 1 and 2 **narrow**
permissions, which the old code tolerates by construction — a screen that
calls a function it is now refused gets the function's own sentence, and a
seat that loses a read gets no rows rather than an error. Step 3 adds a path
nothing deployed calls yet, which is not a refusal at all. So no part of this
needs new code live first, and every part carries
`-- Tolerates the old code:`.
