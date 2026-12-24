# A gate answers false, never null

A guard that decides from a value which is null for a caller with no active row
in `staff` does not refuse that caller - it waves them through, because
`not null` is null, which is not true. The stream closes that class, in the
order the practice ruled, and leaves a check behind that asks the shape rather
than the name.

No client data and no colleague is named here. A seat is named by the rule that
finds it - "a login with no active row in `staff`" - rather than by who holds
it.

## Steps

- [x] **1. The three boolean gates** — `warrant_hands()`, `billing_hands()` and
  `keeps_client_records()` answered null for a caller with no active row in
  `staff`, so twenty-eight functions guarded through them waved that caller
  through, twenty-five of which write. Fixed in the gate with
  `coalesce(..., false)`, never in `current_staff_role()` and never at the call
  sites. `add_authorization` carried its own guard, through no gate at all, and
  was fixed with it. Commit `9d736b29346bbf91e9de3f962376fceb5b4f7e15`.

- [x] **2. The fixture sweep, and a check that a fixture holds a seat** — two
  verify scripts were passing *because of* the hole. Swept all 202; the answer
  was two, and what it cost was four faults in the sweep itself.
  `check-verify-seats` holds it in `prebuild`. Commit `7c1d1417ed0e96da73ee595b91c6d9db8b219251`.

- [ ] **3. The texting half, and the check widened to the shape** — three
  functions decide from `filing_caller_role()`, which falls through to
  `current_staff_role()` and is null for a seatless caller: `record_text_sent`,
  `record_text_failed` and `cancel_scheduled_text`. All three write; the third
  can stop a client's scheduled text, which is a client-facing effect rather
  than a privilege question. Section 2 of the standing check is widened in the
  same push to ask the shape — inline or through a variable, `not in`, `<>`, or
  inside a boolean expression — controlled against all three in their pre-fix
  form.

- [ ] **4. The twelve the widened check found** — awaiting a ruling. Twelve more
  functions carry the same shape and are named in the check, printed on every
  run, and not fixed: that was ruled to the three. Of them, `post_web_reply` is
  client-facing. Anything not on that list fails the suite.

- [ ] **5. `writing_as_the_database()` and who it admits** — awaiting a ruling.
  It is `current_user = 'postgres' and current_staff_id() is null` and is
  SECURITY INVOKER, so inside a postgres-owned definer `current_user` is already
  postgres and the gate collapses to "has no staff seat". Three callers, all
  postgres-owned definers, none reachable by `anon`. Reported, unchanged.

- [ ] **6. A verify script for the unattended senders** — proving every
  unattended sender works as the service role, with a `prebuild` check that the
  roster it names still matches what the cron routes call, so it cannot go
  stale. The assertion does not exist, which is why 0468 could have broken the
  sweeps silently.
