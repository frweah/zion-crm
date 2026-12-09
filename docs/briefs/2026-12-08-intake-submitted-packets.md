# Intake stream — submitted packets, and a queue that announces itself

> Briefed 8 December 2026. Five steps, one push each. The stream's job is that
> a packet which has gone out is recorded as having gone out, and that the
> documents nobody has worked announce themselves instead of waiting on a
> screen only a billing grant reaches.

No person is named in this file. The desk that owns the queue is whoever
`org_settings.intake_staff_id` names, asked as a rule rather than written down
as a name — the same way 0430 addresses its engine item, and for the same
reason: a name in git history cannot be taken back out.

## Steps

- [x] **1. A document with no bytes is still a document** — the agent filed
  0-byte arrivals silently, so a scan that failed read as a scan that was
  never sent. Done in `d6e8122`.

- [x] **2. Three things were wearing one label** — the 193 rows the queue was
  holding "for a person" were a referral, a document for a client who is not
  ours, and paper nobody can act on. Split, with 'Not ours' as its own
  ending. Done in `4d57277`.

- [ ] **3. Submitted packets are recognised and queued** — a packet filed by a
  Billing seat into the client's OneDrive folder, or appearing in the
  `billing@` or `service@` Sent Items, is recognised and queued as
  *mark Submitted?* against its authorization. One click moves the
  authorization to Submitted with the sent date.

  **Nothing is marked without the click.** The recognition proposes; a person
  decides. `that_packet_went_out` is already the door and already refuses a
  seat without billing hands, so this adds the proposal, not a second door.

- [ ] **4. The queue announces itself** — a count on the intake desk's board
  and on Home: *"N documents waiting, oldest X days"*, oldest first. An engine
  item when anything waits past one working day, addressed to the intake desk.

  The database half is in and live: 0430 adds the `next_steps` arm, the
  one-working-day gate and the desk, and arrived in `1dee770`. What is left is
  the count on the two screens and the oldest-first order — the reader asked
  for newest first, which put the oldest row at the bottom of the page.

  Also fix the dead link the sweep found: the Billing tab offers
  `/billing/authorizations/<id>` to a Job Search seat, which cannot open it.

- [ ] **5. A verify script with no passing silence** — every
  authorization-like PDF seen by mail or folder in the last 30 days has a
  record, a queue item, or a needs-a-person item. **Nothing else is a passing
  state**, so a document in none of the endings fails the suite rather than
  sitting unnoticed.

## What this stream does not change

Who may mark a packet sent. That is Billing's or an Admin's, enforced in
`that_packet_went_out` and asked again by
`verify_a_packet_reaches_the_record.sql`. A proposal that let a seat past that
door would be the worst way to find out the gate was only on the screen.
