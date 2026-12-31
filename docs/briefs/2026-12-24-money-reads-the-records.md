# The money reads the records

Property 1 of the four properties: nothing derived is stored. This is the money
half, and the standing list that makes an absent record visible.

The principle the property rests on is that **a fact is entered once and
everything else is derived**. A number is *derived* when a record created
tomorrow would change it, and *recorded* when it would not. Wrong in the derived
direction and the practice loses its evidence; wrong in the stored direction and
you rebuild a maintained copy that drifts.

## Why the money half goes first

Because it is finishable now and nothing in it waits on anybody's behaviour. The
invoices and the payments are already on file and already complete; the view the
practice reads simply does not look at them. It computes what was billed from
the authorization's `status` and what was received from `authorizations.paid_amount`,
and never joins `invoices` or `payments` at all.

One measurement is the argument for the whole property, and it is why this is
the right place to start: **switching `received` from the stored copy to
`sum(payments.amount)` moves nothing.** Not one row of two hundred and eight,
and the same total to the cent. The maintenance trigger and the deferred check
had been keeping the copy honest, so removing it is provably
behaviour-preserving — the number does not move, only its source does. That is
what a correct derived column looks like, and it is the cheapest possible proof
that the rest of the property is safe to do.

`invoiced` is the opposite case and the reason this is worth doing: it moves on
twelve authorizations, in both directions, and every move is a correction.

## The ruling behind it

Coaching money sits on the **parent**, not on the months. Of the parents that
have monthly children, nine carry invoices and payments and **not one child
carries either** — not an invoice, not a payment, not a warrant, not a paid
amount. The months carry the routing: which month an entry belongs to.
`authorization_amount_for` had this backwards for the life of the data, returning
nothing for a parent on the grounds that "a coaching authorization is not a bill;
its months are", so nine authorizations that had really been billed and really
been paid reported nothing billed.

Confirmed from the month records rather than taken on trust, with one correction
to the structure as stated: the **per-month hours ceiling is not on the months
either**. `total_hours` is null on every child, and the hours guard reads the
ceiling from the root for exactly that reason. The children carry the grouping
and nothing else.

## Steps

- [x] 1. `authorization_economics` reads the money records. Done in `7ed1087`,
  with one deviation the owner accepted: the "not a bill" branch moved below the
  records rather than being deleted, because deleting it bills 700 for 200 of
  work the week a coaching parent's months start carrying hours. The view was
  made the caller's first, in `7cfd254`, because the per-row call this step removes
  was the only thing keeping a signed-in caller with no staff row out of it.
   `received` from
  `sum(payments.amount)`, `invoiced` from the records, `outstanding` as the
  difference rather than a status word, and `status` out of the arithmetic. The
  amount function is called **once with every id**, as its array parameter was
  designed for, rather than once per row through a lateral. The four correlated
  subqueries become grouped passes. `invoices.auth_id` gets an index in the same
  migration: every row carries one and there is none.
  The status gate stays on `unbilled` and `committed`, where it scopes the
  question to live work rather than standing in for a record: nothing paid or
  closed is at risk.
- [x] 2. The standing list of what has no delivery recorded. The view is done in
  `7ed1087`, and step 4 is the screen that reads it.
   Live authorizations
  with nothing recorded against them — no completion date where the service is a
  flat fee, no hours where it is hourly — carrying the age and the money, and
  **ordered by age so the tail leads**. Most of the list is ordinary working
  stock a fortnight old; a handful are months old, and those are the product. A
  monthly child does not get its own row: the row is the parent, which carries
  the money, saying how many of its months have nothing recorded. The list
  carries a second case of its own — **paid, with no invoice recorded** — which
  the flat-fee fallback had been hiding behind an invented figure.
- [x] 4. The list reaches a desk, done in `9edbdb8`. It sits on Billing's landing
  page, ordered so the tail leads, with the age and the money on the row and the
  two cases distinguished as the view distinguishes them. Recording delivery is
  reachable **from the row** rather than from a screen somebody remembers to
  open: an hourly authorization takes hours there and a flat fee takes its
  completion date, both through the actions the rest of Billing uses. "Paid, no
  invoice recorded" gets no door, because the Billing Simplification Brief
  removed the invoice one and the row says so rather than naming a screen that
  cannot fix it. Built before step 3, on the ruling of 29 December 2026 that a
  view answering with nobody reading it is the same failure as a screen
  answering 200 and drawing nothing.
- [x] 5. A parent is recorded when its months are, not when any of them is. Done
      in `79ffc85`, applied as 0477's predecessor 0476.
      `delivery_not_recorded` tests "an entry exists anywhere under this parent",
      so a seven-month parent with one month logged drops off the list entirely
      and six-sevenths of it goes invisible. The test becomes
      `months_unrecorded > 0`, which the view already carries and the row already
      draws as "6 of 7 months". The amount is **not** prorated: the parent's
      amount stands as the records have it, and the count carries the
      information.

      **The migration widens the list, so today it changes nothing.** Measured
      before writing it: zero parents are part-recorded, so zero rows appear and
      zero drop, and the count stays where it is. The assertion earns its keep in
      the opposite case — when recording starts in earnest the list shortens
      toward empty, and "drew the empty sentence" becomes the half that fires.
      That is the half nobody will be watching, which is exactly why the observer
      was built now rather than then.

      Screens it can change, named before it is applied: Billing's landing page
      (the Delivery not recorded section, its count and its two money figures).
      No other screen reads the view — `check-delivery-list` asserts one caller.
      The sweep's content assertion is live as of `d860856` and will read the
      heading and a control, or the empty sentence, on the deploy that carries
      this.

- [ ] 6. What the list means by amount. Migration 0477, applied; the commit
      that carries it is named here once it is resolved.
      Six hourly Job Coaching parents read **$0** on the list.
      `authorization_amount_for` answers 0 for a parent whose months carry its
      delivery — correct in a total, where counting the parent and its children
      both would double the money, and wrong here, because a month has never
      appeared on this list. The amount is the parent's own authorized figure
      where it carries its own hours, and the sum of the unrecorded months'
      ceilings where it does not. Nothing prorated. **The six total $8,100 and
      the money line goes $34,500 → $42,600; the row count does not move.** The
      owner checked the records himself before ruling. The fix is in the view,
      not the function: four other functions and two other views read it.

      **Recorded, not chased (owner, 30 December 2026):** those twelve month
      rows carry **no hours and no money** — they are pure delivery containers.
      Anything that assumes a month has a ceiling of its own must not assume it
      for these six.

      Screens it can change, named before it was applied: Billing's landing page
      (Delivery not recorded — its two money figures; the count is unchanged).
      No other screen reads the view.

- [ ] 3. `service_entries` becomes a view over the sessions that carry an
  authorization, with `invoice_lines` repointed. The condition: the three guards
  move first — the month routing, the hours ceiling and the service dates — each
  conditional on an authorization being present and each proved firing on the
  session insert, with the fault put back, before the view replaces the table.
  Three things have to survive: the order the triggers fire in, the row lock the
  hours guard takes on the root, and the exemptions. Deriving the month from the
  date rather than routing it is approved in principle and belongs here, not in
  the money half.

## Not this work

Recorded as findings and waiting: the housekeeping grants, the ungated definer
functions, the two outstanding null-gate functions, the render loop. Warrants are
the owner's and are not touched by any step above.
