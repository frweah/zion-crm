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

  **Left undone, deliberately:** `client_threads_board` counts a note as a
  reply and does not yet exclude a withdrawn one, so for its author and for
  Admin a withdrawn note would still read as having answered the client. No
  note has been withdrawn yet, so nothing can act on it before it is fixed,
  and it is held because `verify_the_threads_board` is one of the three
  scripts the practice's 8am–9pm texting rule refuses outside that window —
  the fix and its proof belong in the same sitting.

- [ ] **3. Onboarding tasks, and what deactivation does** — two rules, asked
  of the staff table rather than of a list of people, so neither goes stale as
  colleagues arrive and leave.

  - **A staff record active more than 30 days whose onboarding tasks are still
    open:** close them as *not needed*, closed by Admin, dated the day it
    runs.
  - **An inactive staff record:** close its open tasks the same way, and
    reassign the **client-facing** ones to the client's assigned staff. This
    is the **standing behaviour on deactivation**, not a one-off sweep.

  This step changes existing data, so it reports what it would close, and for
  how many records, before it closes anything.

  **Open:** whether the 30-day close is also standing — a one-off sweep
  leaves the same backlog re-accumulating in a month, but a standing close
  needs a home in the scheduler rather than a `once_` script. Briefed as the
  sweep; the deactivation half is explicitly standing.

- [ ] **4. The client record, one row** — per the *Client Record, One Row*
  canvas.

  - The action row goes. One row of tabs under the name. **＋ Add stays.**
  - Each tab carries its own actions at the top of its panel, and nothing else
    offers them: Overview — Log a visit, Add note, Add task · Job search —
    Paste in, Add job, Job update · Communication — Message, Email counselor ·
    Reports — Send report · Billing — Report & bill.
  - Tasks leave the top strip for the left rail under Contacts: checkbox,
    task, one grey line of when and who, small type. Open only by default,
    *"5 open"* in the heading, *"All tasks (N)"* for the full list with the
    done ones. Ticking the box completes the task.
  - **Who-sees-what is unchanged.** A role that could not use a button before
    does not see it on its tab now.
  - Fix the dead link the sweep found: the Billing tab offers
    `/billing/authorizations/<id>` to a Job Search seat, which cannot open it.

  The announcement is **drafted for the owner to send in team chat himself**,
  because Report & bill moves to the Billing tab and the two Billing seats
  that use it will go looking for it. Never sent from a session.

- [ ] **5. The clients board** — four changes.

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
  - Tiles: show only tiles with a count worth pressing; zeros fold into one
    line.
  - *Group by* in the Columns menu — stage or none, saved per person the way
    columns are. Reports and Admin default to stage; Job Search and Job Coach
    default to none, sorted by Next step.
  - The Next step cell on one line: the most urgent step as the link, a count
    badge for the rest, the pill's colour on the link.
