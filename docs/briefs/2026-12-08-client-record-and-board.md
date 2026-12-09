# Team files, notes, onboarding tasks, the client record and the board

> Briefed 8 December 2026. Five items, one push each, in this order. Reporting
> Phases B–D follow the last of them.

No person is named in this file, and no item needs one. Where an item is about
particular staff records it asks the staff table for them by rule, which is
what keeps it true as colleagues arrive and leave as well as what keeps a name
out of a git history it cannot be taken back out of.

## Steps

- [x] **1. Team files are editable by whoever uploaded them** — the uploader,
  and an Admin, may edit month, type, name, client and note on their own
  upload. The uploader may mark one *added in error*: hidden, kept, logged.
  **Remove stays Admin's.**

  Done in `db0fcaf`. Three of the four pieces were already in the database —
  the update policy already admitted the uploader and Admin, and the log
  already watched exactly those five fields, before and after. What was built
  is the screen, and one real narrowing: the UPDATE grant was table-wide, so
  `storage_path` was writable by any signed-in seat; it now names seven
  columns, those five and the two the withdrawal needs.

  Two findings worth keeping. The log's action check allowed three words, so
  the first withdrawal anybody attempted would have failed in production —
  found by the new verify assertions before the screen was trusted, not by
  reading the migration. And `check-migrations`, which gates every deploy, was
  reading a trigger body with a match that stopped at the dollar-quote opening
  it, so a refusal inside one was invisible; twelve became thirteen once it was
  fixed, and the fault was put back to watch it fail.

- [x] **2. Notes — report first** — before any code: who can edit a note
  today, and is any history kept? That report is the first deliverable and
  nothing is built until it has been read.

  Then: an author edits their own notes with **full version history** — who,
  when, before and after. An Admin edits any note, into the same log.
  **Nobody deletes.** *Entered in error* hides a note from the timeline and
  from reports and keeps it.

  Report delivered first, and it found: who may edit already matched what was
  asked, `notes_update` having admitted the author and Admin since it was
  written; **no history was kept anywhere** — no history table, no
  `updated_at`, no trigger — so an edit left no trace at all; and **deletion
  was allowed**, contrary to this brief. Built in `780a006`.

  Two narrowings came with it. The UPDATE grant covered **all seventeen**
  columns, so an edit could move a note to another client or re-attribute it
  while the new history recorded it faithfully; it now names the six fields an
  edit is about. DELETE goes entirely, policy and grant both, because a policy
  decides which rows and a grant decides whether at all.

  Worth keeping: **a row cannot be updated into invisibility.** Hiding a
  withdrawn note from its own author in the read policy meant the author could
  not withdraw it — Postgres refuses an update whose new row the updating seat
  cannot read. The policy keeps the author and Admin in and the timeline does
  the hiding, so the undo stays with whoever made the mistake. And RLS alone
  was never enough: `lib/report-drafts.ts` builds with a service-role client,
  so the filter is in all five derived-content readers as well.

  **Left undone, then done** in `aee30d9`:
  `client_threads_board` was counting a withdrawn note as a reply, so for its
  author and for Admin — the two seats a withdrawn note stays in reach of — a
  client answered only by a note since taken back still read as answered. It
  is excluded now from all three of the board's reads of `notes`: the reply,
  the fourteen quiet days, and which channels a client has been reached on.
  No note had been withdrawn, so nothing on the board was ever wrong.

  What held it was that `verify_the_threads_board` could not run outside
  8am–9pm, and **that turned out to be a fault rather than an
  inconvenience.** The sending window was being asked of every outgoing text
  row, including the ones that only record a text that had already gone: an
  import after nine, a text a member of staff sent from their own phone and
  wrote down at ten, a provider's late report — all refused, with a message
  about not waking the client, for a text sent hours before. Nothing sends
  such a row, which is why it is safe to let it through: `lib/sms.ts` inserts
  `Queued` with no provider id and calls the provider in the same request,
  and `sendScheduledTexts` only ever picks up `Scheduled`. The window now
  judges a row that is an instruction to send — queued, nothing back from the
  provider, no time of sending on it — and `Scheduled`, by its own time.

  And the scripts stop asking what hour it is. The rule is a pure function of
  a moment, so `verify_texting` **freezes its own clock**: inside the
  transaction the rule answers "no" for whatever moment the gate reads as
  now, which lets both halves be asked at any hour — a pending text refused
  for the hour, and a sent one filed regardless — and the real definition
  goes back from the database's own text rather than a copy typed into the
  script. The other two needed nothing but honest fixtures: a row a case
  calls sent now says so.

- [x] **3. Onboarding tasks, and what deactivation does** — two rules, asked
  of the staff table rather than of a list of people, so neither goes stale as
  colleagues arrive and leave.

  - **A staff record active more than 30 days whose onboarding tasks are still
    open:** close them as *completed*, closed by Admin, dated the day it runs.
    Briefed as *not needed* and ruled *completed* on 9 December, which is also
    the only one of the two the table can say: an item is done on a date by
    somebody, and there is no third state to put it in.
  - **A staff record being deactivated:** the open tasks that are theirs alone
    come off the list, and the ones about a client go to the client's assigned
    staff. **Standing behaviour on deactivation**, not a one-off sweep.

  This step changes existing data, so it reports what it would close, and for
  how many records, before it closes anything.

  **Ruled standing** (owner, 9 December 2026), so it has a home in the
  scheduler rather than a `once_` script: `zion-onboarding-sweep`, nightly,
  calling `close_stale_onboarding(practice_today())`. One firing rather than
  two, because it compares dates and not hours. Done in `4b98125`.

  The report came first and it changed what the item is. **Eleven of the
  fourteen onboarding items cannot be closed by anybody**: they carry an
  `auto_key`, the screen reads those as done only when the thing itself has
  happened, and `reject_manual_tick` answers an attempt with *"That item is
  answered by the system, not by ticking it."* So the rule reaches the three
  manual items — the SOPs read, the practice email set up, the introductions
  made — and the other eleven are open because a tax form is not signed or an
  address is not on file. A sweep that marked those would have been making a
  claim about a document while the screen carried on contradicting it.

  **An inactive record cannot have one closed either way.**
  `staff_record_frozen` refuses every write to an inactive record's
  onboarding, because the record is kept as it was for retention — which
  settles the question of whether the sweep should tidy up the people who have
  left. It may not, and it should not want to.

  The one-off closed **twelve items across four records**. One more active
  record was inside the rule and had nothing open; the two inactive records
  are out of reach as above. The **Admin's own record has no onboarding
  checklist at all** — every item applies to an Employee or a Contractor and
  that record's employment type is Owner — so the rule cannot catch it, which
  corrects what was said in conversation about who the 30-day rule reaches.

  On the deactivation half, **neither inactive record had an open task**, so
  the standing behaviour was proved on fixtures rather than on a backlog:
  a task about a client goes to that client's assigned staff, a task that is
  theirs alone comes off the list — off the list, not Done, which 0297 keeps
  apart on purpose — and a task whose client has nobody goes to Admin, because
  a task that cannot be handed on must not quietly stay with somebody who has
  gone.

  Worth keeping: **the tidying could have broken the deactivation itself.**
  `task_removal_stamp` wrote `removed_by` from the session's staff row, and a
  deactivation from a path with no seat would have left it null — which
  `tasks_removal_is_recorded` refuses, failing the whole deactivation for the
  tidying rather than for anything the Admin did. The stamp still prefers the
  seat where there is one; where there is none, the caller's value stands. Put
  back, that fault is the one assertion of the nine that fails.

- [x] **4. The client record, one row** — per the *Client Record, One Row*
  canvas. Done in `74af972`.

  - The action row is gone. One row of tabs under the name. **＋ Add stays.**
  - Each tab carries its own actions at the top of its panel, and nothing else
    offers them: Overview — Log a visit, Add note, Add task · Job search —
    Paste a list, Add job · Communication — Message, Email counselor ·
    Reports — Send report · Billing — Report & bill. The rail's own
    "Add note" and "Send text" pair went with the row, for the same reason:
    a pair of buttons standing beside every section is two controls for one
    thing, and both of the rail's were links to a section rather than the
    thing itself.
  - **Two of the named actions are not on their tab, and why.** "Job update"
    was never an action: it was a link to the Job search section from the row
    under the name, so on that section it would be a link to the page you are
    reading. What it led to — the status on each application's own row — is
    where it stays. And the Job search section's two controls keep the words
    they already had, "Paste a list" and "Add job", rather than the brief's
    shorthand: a button names the action, and "Paste in" names less of it.
    Both are a judgment call and both are the owner's to overrule.
  - Tasks are in the left rail under Contacts: a box to tick, the task, one
    grey line of when and who, small type. Open only, *"N open"* in the
    heading, *"All tasks (N)"* for the full list with the done ones, and
    ticking the box completes the task. The box is a new shape of the one task
    control in `app/(app)/tasks/task-actions.tsx` rather than a second
    control, because `check-task-actions` forbids a second one — and because
    the record's own last attempt at one was a circle that filled in and said
    nothing to a screen reader. The row that drew a task on the record, and
    the Tasks tab nothing had rendered since the September consolidation, are
    gone with it.
  - **Who-sees-what is unchanged.** Every condition that decided whether a
    button appeared decides it in the same place, from the same facts the page
    always read.
  - The dead link is closed: the authorization number is a link for a seat
    that can open `/billing/authorizations/<id>` and plain text for everybody
    else, asked of `canReach` rather than inferred from who can bill — reading
    an authorization and billing it are different permissions, and the roles
    that have the first without the second are the ones this got wrong.

  The announcement is **drafted for the owner to send in team chat himself**,
  because Report & bill moves to the Billing tab and the two Billing seats
  that use it will go looking for it. Never sent from a session. The draft is
  `docs/announcements/2026-12-09-report-and-bill.md`.

- [x] **5. The clients board** — four changes. Finished in `45462a7`; the band
  fix was `5b43b91` a day earlier.

  - **Bug:** stage bands stack on scroll. One band pinned at a time; the next
    pushes it off. The column header stays sticky. **Done, 5b43b91.** Every band
    is sticky at the same offset and a browser does not hold a sticky table
    cell inside its own tbody, so past three short stages four bands sat on
    one line; `.group-bar` set no background, which is what made the pile
    visible. The band is opaque now, so the one painted last covers the rest
    and that one is the group whose rows are under it. The motion is a
    replacement rather than a slide - a band that truly slides off needs each
    group in its own block rather than a tbody, which would mean fixing the
    column widths across six tables, and that is not done.
  - **Done.** Tiles: only the ones holding something are tiles; the rest are
    one grey line saying they are clear. A tile somebody is standing on stays
    one whatever it holds — the board is filtered to it, and a tile that
    vanishes under the hand that pressed it leaves no way back. `tilesSplit`
    in `lib/clients-board-shape.ts`, so the split and the number on a tile are
    the same arithmetic.
  - **Done.** *Group by* — stage or none, in the board's Columns menu, kept in
    `staff_prefs` the way the list's columns are. Reports and Admin get the
    bands, Job Search and Job Coach one list sorted by Next step. Case Manager
    and Job Coach are derived by the pairing the columns already use; **Billing
    is named by neither half of the ruling and keeps the bands**, which is what
    every seat had the day before — a role nobody has ruled on is not a role to
    guess about, and that one is worth a word when you next look at the board.
    The rule is `lib/board-grouping.ts`, read on the server and handed to the
    board: a board that regroups itself after the first paint moves the row
    somebody was reading.
  - **Done.** The Next step cell on one line: the step as the link with the
    colour the severity scale decided, a `+N` badge for the rest, and the
    chip's word gone because the sentence beside it said the same thing. The
    **fix button stays** — for consent, a form and a reply, the thing that
    starts the work is a different screen from the thing that shows it, so
    dropping it would take an action off the board rather than tidy one. Drawn
    by `ActionLine` in `action-pill.tsx` rather than by the board, because
    `check-next-steps` refuses a screen that colours a kind itself, which is
    how the three screens drifted apart the first time.
  - The checks are in `check-clients-board`, which is in `prebuild`: the split
    with the answer put in by hand, the default for every one of the six roles,
    a saved choice winning over it, six kinds of junk not being read as a
    choice, and the board drawing both shapes. Each of the three faults was put
    back and it failed on each.
