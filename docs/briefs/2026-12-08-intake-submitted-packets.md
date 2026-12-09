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

- [ ] **3. Submitted packets are recognised and queued** — all but the sent
  date was built in `1dee770` and is live. `packets_to_confirm` recognises a
  filed invoice or a signed 148, pairs it with the open authorizations of the
  family rather than a monthly child, and offers both answers; the billing
  screen reads it; `that_packet_went_out` is the one door and refuses a seat
  without billing hands. Six pieces of paper are on it today.

  There is deliberately **no separate Sent Items path**. A packet emailed from
  Outlook leaves one trace — the copy filed in the client's folder — and the
  agent files that within fifteen minutes, so the copy is the question. A
  packet emailed from the CRM attaches a document that already exists, so it
  is already recognised.

  **Still to do:** the sent date. The door stamps `now()` and the screen sends
  only the month, so an authorization records when somebody noticed rather
  than when the packet went out. The date wanted is the copy's own
  (`packets_to_confirm.dated`). This is a signature change on two
  `SECURITY DEFINER` functions, so it is its own push: a defaulted parameter
  would create a *second* function with its own grants, and a required one
  would break the live caller until the code shipped.

- [ ] **4. The queue announces itself** — a count on the intake desk's board
  and on Home: *"N documents waiting, oldest X days"*, oldest first. An engine
  item when anything waits past one working day, addressed to the intake desk.

  The database half is in and live: 0430 adds the `next_steps` arm, the
  one-working-day gate and the desk, and arrived in `1dee770`. Home's
  "Waiting on you" gathers the clientless engine rows, and the inbox section
  already counts and names its oldest.

  **Still to do:** two readers still ask for newest first, which puts the
  oldest row at the bottom of the page — `admin/inbox/inbox-view.tsx`, whose
  own label says "newest first", and `billing/pending-authorizations.tsx`.
  `admin/inbox/section.tsx` was already put right.

  Also fix the dead link the sweep found: the Billing tab offers
  `/billing/authorizations/<id>` to a Job Search seat, which cannot open it.

- [x] **5. A verify script with no passing silence** — done in `1dee770`.
  0431 asks the negation as a view, `documents_with_no_ending`, and
  `verify_no_pdf_goes_unanswered.sql` asks it of the practice inside the
  suite. The five endings are: filed on a record, sorted as not ours, set
  aside, in the queue, or answered by a person. **Nothing else is a passing
  state.**

  The rule lives in the view and the script asks the view, because a verify
  script holding its own copy of a five-part rule agrees with the practice on
  the day it is written and never again.

  Its live answer today is **one** document — a USOR 94 from 13 September
  filed as a note, carrying no client and reaching nobody's record. That is a
  data fault, so report-first applies and it is reported rather than fixed.

## What this stream does not change

Who may mark a packet sent. That is Billing's or an Admin's, enforced in
`that_packet_went_out` and asked again by
`verify_a_packet_reaches_the_record.sql`. A proposal that let a seat past that
door would be the worst way to find out the gate was only on the screen.
