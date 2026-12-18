# The consolidated run

Briefed 17 December 2026, replacing a standing order and two amendments that
were agreed in conversation. No client data here, no authorization number, no
warrant number and no colleague named: anything about a particular desk is
named by the rule that finds it, and identities were given in conversation
when a step needed them.

Items 1 to 5 of the first order — the repair of the 16:29 regression, the log
capture, the thirty-day expiry on a scheduler hold, the suite and the push,
and the read-only hunt for what ran it — are closed, and their record is
[the 16:29 brief](2026-12-17-the-1629-re-run.md).

## The window and the standing authority

**Superseded 18 December 2026: no migration and no push waits for an hour.**
Apply when ready, day or night, weekend included. What every migration carries
instead, without exception: proved before and after in a rolled-back dry run
*before* it is applied for real; a written rollback — the actual forward
migration that undoes it, authored beforehand rather than sketched; the full
suite between migrations and never two before it; one at a time; and the
screens it could break named in the brief before it is applied.

The script enforcing the old hours outlived the ruling by an afternoon —
`quiet-window.mjs` was still refusing pushes at half past three on 18 December,
which is how a retired rule survives. Removed in `e2eb3b3`.

Without asking: push on a green suite, apply a forward migration that
restores an intended definition, run a read-only survey, and run more than
one migration in a sitting, each proved before and after.

Still stop and ask: anything that changes who can see what, any money rule,
any new capability, anything needing an override.

## What the 16:29 attribution changed about this plan

The four statements at 16:29 were run from this machine by `run-sql.mjs`,
under the `postgres` role — the migration runner itself, not the dashboard
and not a connector. Two things follow, and both are already in the items
below.

A guard the runner unlocks cannot stop the runner, so the event trigger that
refuses on a session variable (2d of the second amendment) is **withdrawn**.
What replaces it is refusal keyed on facts the sender does not choose: a
content hash already recorded as applied (item 5), and a function definition
whose hash is already recorded as superseded (item 6).

Recording is not the gap. `log_statement` is `ddl` for this project, so every
DDL statement is already logged with `parsed.user_name`,
`parsed.connection_from`, `parsed.session_id` and `parsed.process_id`. The
gap is that the log rotates, which is item 7.

## Steps

- [x] 1. `check-no-client-data.mjs`, joined to `prebuild`: authorization
      numbers, State warrant numbers, the client-facing phone number and any
      surname on the active client list, refused in the lines a commit adds.
      Done in `ba33e4b`. The colleague's name was already out of
      `scripts/check-nav.mjs` — `a1d5b74` took it out on 16 December, and it
      is live. Two things it cannot do from inside a Vercel build, both said
      out loud on their own line rather than passed over: the surname rule
      needs database credentials, and the phone rule needs
      `ZION_CLIENT_PHONE` set where the build can read it.
- [x] 2. The repeat claim, proved by failing first. Three payments are
      waiting on it. Done in `f5b5a0d`: the status gate was refusing the second
      payment outright, and underneath it the end-of-function update set
      `paid_amount` to this payment's amount rather than the sum, which the
      deferred check would have refused at commit. Both proved by running
      them, rolled back, before either was changed. The billing letter is
      not in it — `payments.claim` exists and no function sets one — so a
      repeat recorded today carries no letter saying which claim it is;
      that is step 1 of the by-hand brief and belongs to item 3.
- [ ] 3. Entering and correcting by hand, all seven steps. Two payments that
      cannot be corrected today, and the warrant and voucher fields nothing
      can edit.
- [ ] 4. A non-production target for fault injection — a Supabase branch,
      the suite proved green against it, and the rule written into
      `CLAUDE.md`: faults go back on a branch, never on production, and
      production gets the proof run only, before and after, rolled back. Any
      fault that genuinely cannot be reproduced on a branch is named rather
      than quietly put back here.
- [ ] 5. Forward-only, rebuilt. Every applied migration recorded by name and
      content hash, for all 446 files; 2a first, reconciling the files
      against both existing record paths — `run-sql` keeps none, and
      `supabase_migrations.schema_migrations` holds 25 — and reporting files
      with no record and records with no file. Then refusal keyed on that
      table, in the database, whoever sends it and through whatever channel.
      It also has to say plainly whether `check-migrations` has been
      reconciling against those 25 rows, because if it has, it has been
      reporting on 5% of the file set and calling it clean.
- [ ] 6. The definition-regression guard: the hash of each trusted ledger
      function's definition recorded as it is applied, and an event trigger
      on `ddl_command_end` refusing a `create or replace` whose result
      matches a hash already superseded. Proved by putting the exact 23:29
      statements back — each must be refused, and a legitimate forward
      migration must still apply.
- [ ] 7. DDL retention: the log copied somewhere durable, Admin-read only,
      with no client data in it.
- [ ] 8. The whose-phone marker on a client record, and the counselor and
      client-number fields.
- [ ] 9. The `carried_used` display survey, then the decision it points to.
- [ ] 10. The small queue.
