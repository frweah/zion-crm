# Telephony readiness

Briefed 18 December 2026, late — and that is the first thing worth recording.
This stream has been running since 17 December across several pushes, a
migration written but unapplied, two attempts at a live proof and a summarised
conversation, with **nothing in the repository saying what it was for**. The
rule that a multi-push brief is written before its first push exists for
exactly this, and it was not followed. The wording of the steps below was
reconstructed from the rulings and is now in the repo rather than in a
conversation that can be summarised away.

No client data here, no authorization number, no warrant number and no
colleague named. A number is named by the rule that finds it — "the one open
number on an inactive client's record" — and the handset 1e will be proved on
is not written down.

## Where this is going

The practice texts through GoHighLevel today. It is moving to Twilio. The
switch is one row, `org_settings.sms_provider`, read by `sms_provider()`, and
it moves every number at once — which is right for a cutover and useless for
proving one. The work below is what has to be true before that row is turned
over for good.

## Steps

- [x] 1. The numbers GoHighLevel is holding closed, read rather than assumed.
      Seven, in SMS DND states `active` and `permanent`. The first filter
      asked only for `active` and would have reported five, which is the kind
      of wrong that reads as a clean result.
      Done outside the repository: the GoHighLevel v2 API, read-only, from
      this machine on 18 December 2026.
- [x] 2. The one open number on an inactive client's record, closed. A
      `Withdrawn` consent event with method `Staff` and an evidence note that
      says what was seen at the carrier and does **not** claim the person
      withdrew — no refusal is asserted that nobody witnessed. The call to
      that person was dropped on the owner's amendment: they are not an
      active client, and if they re-enrol intake captures consent fresh.
      Done outside the repository: a consent event written against the live
      database on 18 December 2026.
- [x] 3. Suppression, so that granting consent again cannot reopen a number
      the carrier is holding shut. A withdrawal cannot do this job: `can_text`
      reads the latest event, so a later `Granted` steps over it and the
      number opens. Written as `0450`'s predecessor in the sequence with its
      own verify script, proved by granting consent on a suppressed number in
      a rolled-back test and watching the gate still refuse.

      **The screens this could break**, named before it was applied. The gate
      it changes is the trigger on `sms_messages`, so every screen that sends
      a text passes through it: the client record's Messages tab and its text
      action (`app/(app)/clients/[id]/text-actions.ts`), the threads board
      (`app/(app)/communication/threads/actions.ts`), the weekly updates
      (`app/(app)/messages/weekly-updates/actions.ts`), the portal's delivery
      (`lib/portal/deliver.ts`), the reminder path through `lib/sms.ts`, and
      the scheduled sends the cron makes. None of them has to change: the new
      refusal arrives as a sentence in `error.message`, which every one of
      those already passes through unchanged, and the table starts empty so
      nothing is refused that was not refused before the rows go in. The two
      views it replaces are read by Admin → Consent, the client record and its
      rail, and the weekly updates page; the new columns are added at the END
      of both views, so a screen selecting by name sees exactly what it saw.

      Done in `69f24eb` (0449), after a rolled-back dry run generated from the
      migration, with the suite green at 193 of 193 before it and 194 of 194
      after. The seven numbers are loaded: 2 who sent STOP, recorded as the
      refusal they gave, and 5 the carrier cannot deliver to at all, recorded
      as the carrier's state with no refusal asserted.
- [x] 4. Advanced Opt-Out, settled from the documentation before anybody threw
      a one-way switch. It does **not** intercept STOP, START or HELP before
      the inbound webhook — it adds an `OptOutType` parameter to the request
      the webhook already receives, so `record_incoming_sms()` keeps firing
      and the consent table does not go stale. Two real divergences, both
      failing safe: Twilio sends its own confirmation reply where the CRM
      sends none, and the keyword lists become two lists.
      Done outside the repository: Twilio's published documentation on
      Advanced Opt-Out and on TwiML.
- [x] 5. The per-number override, so one handset can be carried by Twilio
      while every client on the books stays on GoHighLevel. Migration `0450`,
      its rollback authored first, proved in a rolled-back dry run before
      being applied. Then the code that passes a number to it, and an
      Admin-only list on Admin → System → Client line. See **What 0450 could
      break** below.
      Migration applied and proven from the database, committed in `cec2f00`;
      the code that passes a number to it, and the Admin-only list, in
      `da7802c`. **Then the suite failed it**, which is the part worth keeping:
      `verify_portal_rls` found that `sms_provider_for` was an elevated
      function any signed-in seat could call with no check of who was calling,
      so the care taken to make `sms_number_carrier` Admin-only was undone one
      statement later by a definer function over it. 0450's own verify script
      was green throughout. Fixed forward by 0452, whose first gate would have
      broken every unwatched send — the sweeps connect as `service_role` and
      carry no `auth.uid()`, so a bare `is_active_staff()` check refuses them —
      and whose dry run is what caught that before it was applied.
- [ ] 6. The proof on a real handset: a text out, a reply in, STOP recorded
      and consent withdrawn, an outbound refused while withdrawn, START
      recorded and consent restored. Attempted twice on 18 December and
      proved neither time — the first went out through GoHighLevel because
      the switch had not been thrown, and the second held the practice on
      Twilio for nineteen minutes while nobody sent anything. The refusal
      while withdrawn is the item still open on both carriers.
- [x] 7. The flip procedure, rewritten around the screen and the button
      rather than around the environment. Three corrections went in:
      `TWILIO_FROM_NUMBER` is outbound voice only and texting never reads it,
      Advanced Opt-Out cannot be loaded with GoHighLevel's list so it starts
      empty and is the second lock rather than the first, and English-only is
      not a rule the database keeps.

      Done in `df33d3a`. The line saying it was not yet committed was already
      wrong when it was written: the document went out in that commit, swept
      in by a `git add -A` in the same run that said two migrations were being
      held back. The procedure now opens on the screen and the button -
      Admin → System → Client line, **Move the line** - and says the screen
      refuses a carrier whose keys are not set and names the missing ones.
      `TWILIO_FROM_NUMBER` being outbound voice only is in **The keys** in the
      document's own body, beside the key, rather than only in its changelog.

## What 0450 could break

Named before it was applied, as every migration now is.

**As applied, nothing.** `0450` adds a table and a function. It does not touch
`org_settings.sms_provider` or `sms_provider()`, nothing deployed calls
`sms_provider_for`, and the table starts empty — so every send reads the
practice-wide switch exactly as it did. The dry run proved that first: with no
override, a number answers whatever the switch answers.

**When the code lands**, the screens that would show it are every place a text
leaves the building:

- a client's record, where a text is typed and sent
- the client threads board, where a reply goes out
- the reminder sweeps, which send without anybody watching
- Admin → System → Client line, which gains the list of overrides

The fault that would matter is not a screen failing to draw. It is a text
leaving by the wrong company while the screen says it has gone, and the
client's reply arriving at a number nobody is watching. Two things in `0450`
are there to stop it: the key is held to its own normal form by a constraint,
so an override typed as `801-555-0123` cannot be stored as a row that never
matches, and `sms_provider_for` is SECURITY DEFINER, so a seat that cannot
read the override table is not quietly told the practice-wide answer.

**Who can see what does not change.** The override table is Admin's to read as
well as to write, so it is not a new place where every seat can read client
phone numbers. That is the opposite choice from the suppression table, and
deliberately: nothing joins this one, and the only reader is a function that
asks as its owner.

**To undo it:** `supabase/rollback_0450_one_number_can_go_the_other_way.sql`,
authored before `0450` was applied. It drops the function first, which is the
step that restores the old behaviour, then the table. It cannot change which
carrier the practice is on, because it does not touch the switch.
