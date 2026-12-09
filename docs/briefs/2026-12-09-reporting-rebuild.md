# The reporting rebuild: one classifier, three surfaces

> Briefed 9 December 2026, from the owner's reporting spec. Four phases, a
> push each. Phase A landed on 8 December; B is the Friday client text, C the
> Monday weekly report, D the monthly counselor report.

No client, colleague or counselor is named in this file. Where a phase is
about particular people the identities stay in the conversation and are
supplied when the step runs, and the step says so.

The whole of it rests on one idea, which is the reason the phases are in this
order: **what may be said to a client is decided once.** `lib/period-shape.ts`
classifies every item of activity by who it is for, `lib/client-period.ts`
assembles a client's window from structured fields alone, and the three things
the practice sends read that one answer. A second copy of the rule, in SQL or
in a renderer, is how a client comes to be told something a counselor was
meant to hear.

Two rulings from the owner hold over every phase. **No free-text note body is
auto-included and no AI call is made over client data** (7 December 2026) — the
assembler does not select the columns, which is stronger than a renderer that
declines to print them. And **nothing sends itself**: every one of the three is
drafted for a person to approve.

## Steps

- [x] **A. The assembly layer** — one function that reads a client's window
  and returns every item with its audience, the services authorized, the
  service hours and the end-of-day gaps. The classifier beside it, and a
  check that asks it rather than reading it.

  Done in `e0f51f3`. The acceptance tests ran read-only against production
  afterwards and found four things the tests did not ask for: a standing
  placement counting as the week's news, an employer recorded as a single
  letter reaching a client sentence, `internal` reading zero for all 21
  clients, and 26 end-of-day gaps across 9 clients.

- [x] **B. The Friday client text** — the week's client items, rendered as the
  text the practice already sends: an opening, two to five short lines, the
  numbered list of where they applied, and the invitation to answer it by
  number. The week with nothing in it asks about the week rather than
  announcing silence. A contact flagged to receive updates gets their own
  draft, which counts rather than lists.

  The text was written in the database and the words it
  chose were right; what was wrong was where it looked. `weekly_update_facts`
  reads `lead_matches` and nothing else, so a week holding a meeting, a
  coaching session, an interview being arranged and a start date came out as
  "We have nothing to report from our side", and nothing failed — a text that
  says the wrong thing is a perfectly valid text message. The renderer is
  `lib/weekly-text.ts` and the loop moved out of the database with it, into
  `lib/draft-week.ts`, because the classifier it has to read is in TypeScript.

  Done in `bee866e`. Two faults came out of a read-only dry run against
  production that the acceptance tests had not asked for: a week holding three
  job outcomes fell back to "nothing to report" because the renderer's line
  list had no sentence for that kind, and the drafting loop was handed a
  caller's client where both tables refuse every session but the service
  role's, silently. The check loops `ITEM_KINDS` now rather than a list
  written beside it.

  Three things are worth recording against the next phase. The **item number
  means the row written beside it**: the list is written from the same render
  that produced the body, in the day-then-employer order the SQL function
  used, so a reply of "3 NO" next week resolves against a row rather than a
  recount. A **job outcome is deliberately not a line** — the item's own
  sentence is the counselor report's language, and the wording for the nine
  statuses is the owner's to choose, not the build's. And the **stage gate is
  two conditions of the three the spec names**: a status that is not Active,
  and a closure the record carries. A *closure recommendation* has no
  structured home — it is typed into a note, which is the one thing this build
  may not read — so until a closure is recorded by setting the status or
  logging a Closed contact, the only thing between such a client and a text is
  the person approving the draft. That is the gap to put to the owner, not a
  thing to guess at.

- [x] **C. The Monday weekly report** — the week for the practice rather than
  for one client: what each client's week held, what was billed against it,
  and the end-of-day gaps. Reads the same assembly, one window per client.
  The audience is staff, so `counselor` and `client` items both appear —
  `internal` does not, which the first draft of this step said wrongly: §2
  makes `client` a subset of `counselor` and keeps `internal` out of every
  surface, and a step that said otherwise was describing a screen rather than
  the rule.

  Done in `71d2dcd`. The weekly had been drafting every Monday for months — 21
  rows for the week of 30 November, 20 the week before, not one of them ever
  confirmed — and what was in them was the practice's own writing, pasted: a
  note's body behind its type, a contact's topic and outcome, the free-text
  note on a service entry, somebody's end-of-day description, an email's
  subject, an Outlook appointment's title. Nothing failed while that was
  true, because a report with a staff member's shorthand in it reads exactly
  like a good one.

  The builder reads the assembly now, and `withheld` is gone from the shape,
  the drafts, the monthly and the card. Three findings came out of building
  last week against production rather than out of the tests:

  **A typed status was the second prose route.** The board has seven statuses
  and all 548 rows hold one of them; the status inside a note is whatever
  somebody wrote, and "For Interview (Hiring Event: 11 December)" was
  reaching a counselor through the classifier's own sentence. It is read for
  what it means and dropped now — one of five plain outcomes, or "Update"
  where it cannot be read — which also stopped "Waiting for an employer's
  reply" being announced as an outcome in a client's Friday text.

  **An appointment nobody filed was in no report at all.** The old builder
  read `calendar_events` and the assembler did not. It does now, for the day
  only, deduped against a filed appointment on the day alone: the title was
  the only other thing the two records had in common, and it is written by
  whoever made the invitation.

  **No hours anywhere attach to a client.** `service_entries` has never held
  a row, and all 128 work sessions are clocked without a client, so both
  figures are zero for every client in the database. The card prints neither
  where there is nothing to print — "0 hr billable" reads as a measurement of
  a week nobody measured. Which of the two the practice means to record is
  the owner's to say, and Phase D's hours removal rests on it.

- [x] **D. The monthly counselor report** — the month's `counselor` items for
  one client, in the counselor's own form. Service hours do not appear in it
  (spec §5). The monthly USOR report had been asked for by nobody since 1
  November, so the first question this phase answers is whether anything still
  calls it.

  **Nothing calls it.** Asked of the live database: `usor96` has never been
  created once, no form of any kind has ever been completed, the last form of
  any kind was made on 10 November, no task anywhere asks for a monthly
  report, and the view that would have flagged a missing one —
  `authorization_missing_forms`, which the generated types still declare —
  is not in the database at all. The DWS-USOR 96 is marked required for
  billing and 164 invoices exist, so the practice is producing it somewhere
  that is not this system. Whether the CRM should carry a form feature nobody
  has ever completed is the owner's, and it is not a thing to decide by
  deleting.

  Done in `3b05ae7`. A month is now built from the weeks somebody confirmed and
  from nothing else. It used to be a second reading of the record: a week with
  a row contributed its lines whatever its status, and a week with no row at
  all was filled in by reading the record directly, with one sentence under
  the report saying "2 stretches of the month taken from the record without a
  weekly account". **155 weeks have been drafted and none has ever been
  confirmed**, so every monthly report in the database was that second
  reading, and no counselor was ever told in terms they could act on.

  So the consequence is deliberate, and it is the finding of this phase:
  until somebody confirms a week, every month reads "None of 6 weeks this
  month was confirmed by the staff member who did the work, so nothing from
  them is in this report". The authorized services are still sections saying
  nothing was recorded under them — an unconfirmed month is not a month with
  no authorization, and a counselor can tell those apart. Nothing has ever
  been sent, so no counselor loses anything they were given.

  Hours leave the report and stay on the row: the summary counts visits, an
  entry carries no figure, and "How this was prepared" no longer opens with a
  total. An hours line keeps its figure in its own field rather than in its
  sentence, so the week card can print the number and the monthly can render
  the sentence alone.

  The stretches nobody confirmed are metadata. They are on the month screen
  for whoever is about to sign; 34 CFR 361.38 is the reason a counselor is
  told what the account rests on rather than which Monday somebody here
  missed. Three sentences on that screen said the report had been read off
  the record and were no longer true.
