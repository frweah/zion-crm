# Moving the client line to Twilio, and back

The client line **385-406-3432** moves from GoHighLevel to Twilio. Moving it
is one setting on one screen. Nothing is deployed, nothing is built, and
nothing in the application changes while this is being run.

Rewritten 18 December 2026, around the switch that is actually there.

## The one thing to know

The line is moved from **Admin → System → Client line**: choose GoHighLevel
or Twilio, then press **Move the line**. Putting it back is the same screen,
the other choice, the same button. It takes effect on the next text or call —
there is no wait and nothing to restart.

The screen refuses a carrier whose keys are not set, and says which ones are
missing, rather than accepting the move and then failing on every text.

## Before the day

These four have to be true. None of them is in this list because the switch
needs it — the switch works either way — they are what makes Twilio able to
carry traffic once it is chosen.

1. **The A2P 10DLC campaign is approved** on the Zion account. Traffic from an
   unregistered number is filtered rather than delivered, and a filtered text
   reads on our side as sent. Nothing below is worth starting until this is
   done.
2. **The number has arrived** from GoHighLevel — a hosted-number or port
   request for 385-406-3432. While it is in flight the line still rings and
   texts at GoHighLevel, and the switch stays on GoHighLevel.
3. **The number is attached** to the messaging service and to the approved
   campaign.
4. **The inbound webhook is set on the number**, POST, to exactly
   `https://crm.zionvocrehab.com/api/twilio/sms`. The address is part of what
   Twilio signs, so a trailing slash or a different host means every incoming
   text is refused. Delivery statuses need nothing set here: every message is
   sent carrying its own callback.

Voice is part B and is left at GoHighLevel until then.

## The steps

1. Open **Admin → System → Client line**.
2. Check what it says now. The chip at the top names the carrier the practice
   is on.
3. Choose **Twilio**.
4. Press **Move the line**.
5. Read what the screen says back. If it refuses, it names the variables that
   are missing — stop here and get those set in Vercel.
6. Prove it, with the next section, and stop at the first step that does not
   work.

## Proving it took

In this order. Each one is a different half of the path, and the order
matters: there is no point testing a reply before an outgoing text has
arrived.

1. **One text out, to your own phone.** Open the client record, type it on the
   Messages tab, send it. Watch it reach **Delivered** rather than staying on
   Sent. It should arrive from **385-550-3422** while the practice is on the
   test number, and from 385-406-3432 once the real one has been ported.
2. **One reply in.** Answer from that phone and see it on the thread.
3. **STOP.** Text STOP from that phone, then look at the client's record: the
   number should be shut, with the reply recorded as the reason.
4. **START.** Text START, and check it comes back open.
5. **A rating.** Text `3 YES` against a weekly update that listed three
   applications, and check the rating lands on the third one on the Jobs tab.
6. **One call in**, answered in the browser. *(Part B.)*
7. **One call in, unanswered**, and check the voicemail, its transcript and
   the contact-log line appear on the client. *(Part B.)*

## Putting it back

Admin → System → Client line, choose **GoHighLevel**, press **Move the line**.
That is the whole of it. Anything already handed to Twilio stays with Twilio —
a text it has taken is its to deliver, and its status still comes back — but
the next one goes out through GoHighLevel.

## What the move does not change

Nothing about who may be texted, or when.

| Rule | Where it is kept |
|---|---|
| Consent, per number, not per client | the database refuses the message as it is written |
| Texts go out 8am–9pm Mountain | the same refusal |
| STOP shuts that number, START reopens it | the database, on the way in, whichever carrier delivered the reply |
| Nothing texts a client unasked, beyond the day-before reminder and a text somebody scheduled | the two unattended senders both go through that same door |

All four hold on either carrier, and
`supabase/verify_the_provider_is_a_setting.sql` asks the first two again with
the switch on Twilio, because a cutover that quietly started texting people
who had said no would be the worst way to find out they were per-carrier
rules.

**English is not in that table, and the old version of this page wrongly said
it was.** Nothing refuses a text for being in the wrong language. What
actually happens is that the weekly update is drafted in English whatever the
client's language says and flagged for rewriting, and a person presses send.
That is enough for a text somebody writes. It is not a rule the database
keeps.

## The opt-out list is ours, not Twilio's

Twilio will not take an imported opt-out list. Its Consent Management API is
not enabled on this account, and its own documentation says the opt-out list
cannot be changed or read through the Console or the REST API either. So the
seven numbers GoHighLevel had shut were carried across by hand into the
practice's own consent record, and **that record is the list that counts**.

What that means in practice:

- The gate on the way in is the whole of the protection, not half of it.
  `supabase/verify_a_number_without_consent_is_refused.sql` asks every number
  on file whose consent is not in force whether a text to it is refused.
- **Turn on Advanced Opt-Out** on the messaging service anyway, and leave it
  on. It answers STOP itself and stops a message to a number that has opted
  out at Twilio. It cannot be loaded with what GoHighLevel knew, so it starts
  empty and fills from real STOP replies. It is the second lock, not the
  first.
- Twilio's own refusal, when it fires, is error **21610**.

## The keys

The owner enters all of these in Vercel. None of their values is written down
in this repository — not even the account and messaging-service identifiers,
which are not secret but stop being not-secret once they are in a git history.

| | what needs it |
|---|---|
| `TWILIO_ACCOUNT_SID` | everything |
| `TWILIO_API_KEY_SID`, `TWILIO_API_KEY_SECRET` | signing outbound calls to Twilio; scoped, and destroyable without touching the account |
| `TWILIO_MESSAGING_SERVICE_SID` | texting. The service carries the sender, the campaign and the opt-out handling — **which is why texting needs no "from" number** |
| `TWILIO_AUTH_TOKEN` | proving an incoming webhook is Twilio's. Not interchangeable with the API key: Twilio signs with this and there is no choice about it |
| `TWILIO_TWIML_APP_SID`, `TWILIO_FROM_NUMBER` | calls only, part B. `TWILIO_FROM_NUMBER` is what an outgoing call shows; no text reads it |

`NEXT_PUBLIC_SITE_URL` has to be set for delivery statuses to come back. It
already is. Without it nothing breaks — the quarter-hourly catch-up settles
each status instead, which is slower.

## Where the opt-out notice lives

Neither carrier's STOP line comes from this repository, so it can be switched
off somewhere nobody here would see:

- **GoHighLevel:** the sub-account's periodic opt-out setting — first message
  to a contact, then once every thirty days.
- **Twilio:** Advanced Opt-Out on the messaging service.

If it is ever switched off at whichever carrier is live, nothing carries the
notice at all, and the sentence has to come back into `reminderText` in
`lib/sms.ts`, where there is a comment saying so.

## Afterwards

1. **Release the test number** once the real one is carrying traffic.
2. **Remove `GHL_API_KEY`** and the other GoHighLevel variables from Vercel,
   in a follow-up commit, after a week on Twilio with nothing to go back for.

`clients.ghl_id` is **left in place**. It is the cached GoHighLevel contact id
for the clients who came across from there, Twilio never learns one, and it is
exactly what a move back would need.

**`lib/portal/deliver.ts` still calls GoHighLevel directly**, on purpose. It
sends the client portal's sign-in code, and it bypasses the recorded door
because that door would refuse a code to somebody who has just typed their own
number in. The portal is no longer planned, so:

> **Remove once the portal is retired:** `lib/portal/deliver.ts`,
> `lib/portal/notify.ts`, and the `portal_claim_notice` / `portal_note_notice`
> path behind them. Until then they are the one remaining direct caller of
> GoHighLevel, and after step 2 above they will fail with "Texting is not set
> up", which is the right answer for a retired feature.
