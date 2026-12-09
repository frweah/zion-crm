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

- [ ] **C. The Monday weekly report** — the week for the practice rather than
  for one client: what each client's week held, what was billed against it,
  and the end-of-day gaps. Reads the same assembly, one window per client.
  The audience is staff, so `counselor` and `client` items both appear and
  `internal` does too.

- [ ] **D. The monthly counselor report** — the month's `counselor` items for
  one client, in the counselor's own form. Service hours do not appear in it
  (spec §5). The monthly USOR report had been asked for by nobody since 1
  November, so the first question this phase answers is whether anything still
  calls it.
