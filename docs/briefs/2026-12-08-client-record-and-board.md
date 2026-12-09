# Team files, notes, onboarding tasks, the client record and the board

> Briefed 8 December 2026. Five items, one push each, in this order. Reporting
> Phases B–D follow the last of them.

No person is named in this file. Where an item is about particular staff
records, the identities stay in the conversation and are supplied when the
step runs — a staff name in git history cannot be taken back out. Each item
says so where it applies.

## Steps

- [ ] **1. Team files are editable by whoever uploaded them** — the uploader,
  and an Admin, may edit month, type, name, client and note on their own
  upload. The uploader may mark one *added in error*: hidden, kept, logged.
  **Remove stays Admin's.**

- [ ] **2. Notes — report first** — before any code: who can edit a note
  today, and is any history kept? That report is the first deliverable and
  nothing is built until it has been read.

  Then: an author edits their own notes with **full version history** — who,
  when, before and after. An Admin edits any note, into the same log.
  **Nobody deletes.** *Entered in error* hides a note from the timeline and
  from reports and keeps it.

- [ ] **3. Onboarding tasks, and what deactivation does** — close the open
  onboarding tasks on three staff records as *not needed*, closed by the
  owner, dated the day it runs. The three are named in the conversation and
  deliberately not here.

  Then the rule, which is the lasting half: **deactivating a staff record
  closes their open tasks the same way and reassigns the client-facing ones to
  the client's assigned staff.** Apply it to the record being deactivated now.

  This step changes existing data, so it reports what it would close before it
  closes anything.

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
    pushes it off. The column header stays sticky.
  - Tiles: show only tiles with a count worth pressing; zeros fold into one
    line.
  - *Group by* in the Columns menu — stage or none, saved per person the way
    columns are. Reports and Admin default to stage; Job Search and Job Coach
    default to none, sorted by Next step.
  - The Next step cell on one line: the most urgent step as the link, a count
    badge for the rest, the pill's colour on the link.
