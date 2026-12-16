# What Monday reads

Briefed 11 December 2026, for Monday 14 December. No client data here, and no
colleague is named.

Four questions, asked of the live database and the code, in this order. **No
push comes out of this file.** It exists because the four were agreed in a
conversation and a conversation is not where the forward plan lives — each
answer either settles a step in another brief or decides whether something
becomes a brief at all.

## The ruling that governs two of them

**Do not correct `carried_used` on the three rows** (owner, 11 December
2026). The field is wrong in general — on the three authorizations asked
about on 11 December it matched the hours actually billed on none of them —
and *correcting three while every screen still presents it as truth is fixing
records instead of the system.* So step 3 is a survey and nothing else. What
to do about the field is decided after the survey says how many places
present it.

## Steps

- [ ] **1. `client_aliases_write`.** Does it govern reads; who can read
  `client_aliases` today, seat by seat; and what does the check account use
  that read for. It goes first because **Monday evening's second push is
  conditional on it** — see step 1 of
  `2026-12-11-no-automated-account-touches-the-money.md`, which does not go
  in until this is answered, and waits for Tuesday if it is not.

- [ ] **2. Monthly forms with no authorization covering the month.** One row
  per client-month with no cover: client, service, month, which form, and the
  nearest authorization either side. Vicki Kuhn's October is the known case —
  her Job Coaching authorization ended 30 September and October's USOR 93 and
  95 were filed on 1 December.

  **It cannot be asked of the `forms` table.** Asked on 11 December: `forms`
  holds **7 rows, 3 of them monthly**, while **160 monthly USOR documents (93,
  95, 96) have been filed as notes** through the document inbox. The inbox is
  the population; `forms` would find three client-months and miss the rest,
  including the one already known about.

- [ ] **3. Every report or screen presenting hours used** for an
  authorization predating the hours door. List them; change nothing. Governed
  by the ruling above.

- [ ] **4. Does the document linker refuse a link when its own OCR disagrees?**
  `WSA auth.pdf` reads V1028879 in the document, the client has V1028879 on
  file, and it is linked to V1037989 — a different service. Report only.

## What each answer decides

| Step | What it feeds |
|---|---|
| 1 | whether the billing-gate push goes Monday evening or Tuesday |
| 2 | whether a billing-cover problem becomes a brief of its own |
| 3 | whether `carried_used` becomes a brief of its own, and how wide it is |
| 4 | whether the linker becomes a brief of its own |

## The evening, unchanged

Board push first — it is the one that makes the suite green again. Then the
billing gate, only if the board push is clean and step 1 here is settled.
Two migration pushes in one evening is the limit and neither is urgent.
