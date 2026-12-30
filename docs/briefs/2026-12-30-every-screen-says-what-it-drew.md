# Every screen says what it drew

A screen that answers 200 and draws nothing has failed, and for forty-four of
the practice's forty-five screens nothing anywhere would say so. The deploy
sweep opens them, reads the status code, and moves on.

This is not a hypothesis. It has happened twice. The client threads board
answered 200 on 24 November with `class="board"` in the page and `Needs a reply`
absent from it, in 1.2 seconds, on a function that has answered every other
time. And a view can fail the same way from the other end: `delivery_not_recorded`
was live and green for a day with no screen reading it at all.

The mechanism exists. `lib/must-draw.ts` holds what a screen must have drawn —
the heading, the empty sentence, and the control a row must carry — and
`scripts/smoke.mjs` hands that question to the opener, so the second look asks
the same thing as the first. One screen is registered. This brief is the other
forty-four.

## What this brief is not

It is not forty-four hand-written assertions (owner, 30 December 2026). The
registry is the mechanism and every screen registers through it; what differs
per screen is the heading, the empty sentence and the marker, which are three
strings read off the screen's own source rather than three new checks.

## The two halves, and why they are different checks

**Registration is a prebuild rule, not a sweep rule.** The sweep cannot fail a
screen it never opens, and it never opens fifteen of them: no automated account
may be Admin (0295), and the deploy sweep signs in as exactly two seats — the
automated-check account and Billing. Measured against `reachableFor`, those two
reach **30 of the 45**. So a screen that joins the navigation with no
registration has to fail in `prebuild`, where every screen is in reach of a
file reader; the sweep's job is to fail a screen whose registration it can read
and whose page does not match.

The other direction already exists: `check-deploy-check` fails a `data-list`
marker under `app/` that the registry does not know.

**The fifteen the sweep cannot reach are the owner's hand check**, which is
what CLAUDE.md already says about anything only Admin can see. They register —
so the heading and the empty sentence are written down and a refactor that
moves them fails in prebuild — and nothing automated opens them.

## The order, by what a blank screen costs

Ordered by the cost of drawing nothing, not alphabetically and not by how often
a screen is opened. The question asked of each is: if this screen answers 200
and draws nothing for a week, what has the practice lost by Friday?

### Reachable by the sweep

**1 — money, or a person waiting.**

| # | Screen | What a blank one costs |
| - | ------ | ---------------------- |
| 1 | `/billing` | Authorized work with no delivery recorded behind it. **Done** — the one registered screen. |
| 2 | `/communication/threads` | Every client waiting for a reply. This screen has already failed in exactly this shape. |
| 3 | `/mail` | A client's message, and anything filed to a record. A mailbox subscription lost its grant overnight on 29 December; a blank screen is the same outcome with no error anywhere. |
| 4 | `/billing?tab=authorizations` | Authorizations expiring, and work going on unauthorized. |
| 5 | `/billing/invoices` | Nothing sent and nothing chased. |
| 6 | `/billing?tab=hours` | The hours that become the bill. |
| 7 | `/hours` | The week nobody confirms — and until a week is confirmed the month reports nothing. |

**2 — a deadline, or a client's next step.**

| # | Screen | What a blank one costs |
| - | ------ | ---------------------- |
| 8 | `/my-clients` | Every client's next step, for the person responsible for it. |
| 9 | `/paperwork?tab=certifications` | A certification expiring with nobody told. |
| 10 | `/paperwork` | Forms owed. |
| 11 | `/forms-and-checklists` | Forms owed to USOR, which is the other end of the same deadline. |
| 12 | `/leads` | Job applications waiting on somebody. |
| 13 | `/tasks` | Work assigned and not done. |
| 14 | `/clients` | The front door. Loud when it breaks, which is why it is not higher. |
| 15 | `/requests` | A purchase waiting on a decision. |

**3 — the day's record of work.**

| # | Screen | What a blank one costs |
| - | ------ | ---------------------- |
| 16 | `/end-of-day` | The day's report, which is most of what the contact log carries. |
| 17 | `/time-clock` | Hours not clocked. |
| 18 | `/my-day` | A person's own day. |
| 19 | `/dashboard` | Today. |
| 20 | `/calendar` | Appointments. |

**4 — attention, not money.**

| # | Screen | What a blank one costs |
| - | ------ | ---------------------- |
| 21 | `/client-reports` | A report somebody is waiting to read. |
| 22 | `/admin/documents` | The document inbox, as Billing sees it. |
| 23 | `/books` | Reconciliation. |
| 24 | `/counselors` | Who to call at USOR. |
| 25 | `/team-files` | A file somebody went looking for. |
| 26 | `/team` | Team chat. |
| 27 | `/messages/weekly-updates` | Friday updates. |
| 28 | `/updates` | What changed. |
| 29 | `/assistant` | A question nobody gets an answer to. |
| 30 | `/sops` | The knowledge base. Last, because a blank one is noticed the moment somebody looks something up and costs nothing until then. |

### The fifteen the sweep cannot reach

They register in the same order of cost, and the owner opens them as Admin.
`/admin/warrants` is on the list as a screen like any other; nothing in this
brief touches a warrant or its contents.

| # | Screen |
| - | ------ |
| 31 | `/admin/hours` |
| 32 | `/admin/warrants` |
| 33 | `/insights/money` |
| 34 | `/admin/offers` |
| 35 | `/admin/consent` |
| 36 | `/end-of-day/team` |
| 37 | `/admin/people` |
| 38 | `/admin/people?tab=contractors` |
| 39 | `/insights/capacity` |
| 40 | `/insights/outcomes` |
| 41 | `/insights/referrals` |
| 42 | `/insights/reports` |
| 43 | `/admin/templates` |
| 44 | `/admin/system` |
| 45 | `/admin/settings-hub` |

Settings last, as the ruling says.

## Steps

- [ ] 1. The registry becomes the rule. `prebuild` fails a navigation screen
  with no entry in `DRAWN_BY`, the sweep fails a registered screen whose page
  does not match what it registered, and a screen outside the sweep's two seats
  says so in its entry rather than being absent from the registry. The count of
  registered screens is printed on every build, as `check-says` prints the
  count of converted checks, so the distance left is in the log.
- [ ] 2. Tier 1, screens 2 to 7. Six screens, one push, each with the fault put
  back — heading moved, empty sentence moved, marker dropped — and watched to
  fail before it is trusted. The two faults that passed on 29 December passed
  because the reader searched forward from the marker rather than within the
  marked section, so a section wrapping its heading in braces read the next
  section's words instead.
- [ ] 3. Tier 2, screens 8 to 15.
- [ ] 4. Tier 3, screens 16 to 20.
- [ ] 5. Tier 4, screens 21 to 30.
- [ ] 6. The fifteen outside the sweep's reach, registered and hand-checked.

## What is already done, elsewhere

- The mechanism: `lib/must-draw.ts`, `d28d471`.
- A passing content assertion says what it found rather than printing the same
  `ok` line as a deploy that read nothing: `d860856`.
- `/billing`'s own registration, in the same two commits.
