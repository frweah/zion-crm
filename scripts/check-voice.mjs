/**
 * Calls in the browser, asked of the code.
 *
 *   node --experimental-strip-types scripts/check-voice.mjs
 *
 * The database half of part B is `verify_a_call_is_on_the_record`, and it is
 * where the rules about what a call *is* are held. This is the half no SQL can
 * see: that every route under a prefix the middleware waves through proves who
 * is asking, that the greeting is the owner's words, that a token is one
 * person's for an hour, and that the telephone does not cost a page anything
 * until somebody is allowed to use it.
 *
 * The first of those is the one worth having. `/api/twilio` is in
 * PUBLIC_PATHS as a prefix, and the middleware's own comment says why that is
 * normally refused: "Listed one by one, never /api as a whole: a future API
 * route that forgets to authorize should be caught by this gate rather than
 * quietly exposed by it." A prefix is exactly the shape that can forget, so
 * the gate moves here: each route under it either checks a Twilio signature
 * or requires a session, and this says which.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { GREETING, RING_SECONDS, VOICEMAIL_SECONDS, PRESENCE_REFRESH_MS, SAY_VOICE, LEAD_IN_SECONDS, SPOKEN_NAME, spokenWords, dialable, voiceToken, inboundTwiml, outboundTwiml, refusedTwiml } from "../lib/twilio-voice.ts";
import { NOT_IN_REPORTS, NOT_IN_REPORTS_FILTER } from "../lib/contact-methods.ts";
import { MICROPHONE_CODE, TROUBLE_WORDS, troubleFor } from "../lib/softphone-words.ts";

const problems = [];
const ok = (m) => console.log(`  ok  ${m}`);
const fail = (m) => problems.push(m);
const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

// ── every route under the prefix proves who is asking ────────

const dir = "app/api/twilio";
const routes = [];
(function walk(where) {
  for (const entry of readdirSync(new URL(where, root))) {
    const rel = `${where}/${entry}`;
    if (statSync(new URL(rel, root)).isDirectory()) walk(rel);
    else if (entry === "route.ts") routes.push(rel);
  }
})(dir);

if (routes.length < 2) {
  fail(`only ${routes.length} route(s) found under ${dir}, so this is asking almost nothing`);
}

const unguarded = [];
for (const route of routes) {
  const body = read(route);
  const signed = /readSignedWebhook\(request\)/.test(body);
  const sessioned = /await (getCurrentStaff|requireStaff)\(\)/.test(body);
  if (!signed && !sessioned) unguarded.push(route);

  // And a signed route must prove it before it reads the body.
  if (signed) {
    const proves = body.search(/readSignedWebhook\(request\)/);
    const reads = body.search(/request\.formData|request\.json|request\.text/);
    if (reads >= 0 && reads < proves) {
      fail(`${route} reads the body before it has proved who sent it`);
    }
  }
}

if (unguarded.length > 0) {
  fail(
    `${unguarded.join(", ")} sit under a prefix the middleware waves through and prove nothing - ` +
      "no Twilio signature and no session, so anybody on the internet can call them",
  );
} else {
  ok(`all ${routes.length} routes under /api/twilio prove a signature or a session`);
}

/**
 * The one with a session rather than a signature is the token.
 *
 * Said out loud, so that a second one appearing is a decision somebody took
 * rather than a thing that happened: every other route here is Twilio's own
 * and arrives with no session at all.
 */
const sessioned = routes.filter((r) => /await (getCurrentStaff|requireStaff)\(\)/.test(read(r)));
if (sessioned.length !== 1 || !sessioned[0].includes("voice-token")) {
  fail(
    `the routes with a session are ${sessioned.join(", ") || "none"}, and the only one that should ` +
      "have one is voice-token - everything else under this prefix is Twilio calling us",
  );
} else {
  ok("the token is the one route with a session; the rest are Twilio's");
}

// ── the greeting is the owner's words ────────────────────────

const WORDS =
  "You've reached Zion Voc Rehab. We can't take your call right now. " +
  "Leave your name, number and a short message and we'll call you back, " +
  "or text this number for a quicker reply.";

if (GREETING !== WORDS) {
  fail(
    "the greeting is not the owner's words any more. It is the one sentence in this system a " +
      `member of the public hears, and it now reads:\n      "${GREETING}"`,
  );
} else {
  ok("the greeting is word for word what the owner wrote");
}

// It has to actually reach the caller, in the TwiML.
const empty = inboundTwiml({
  callerId: "+13855550123",
  ring: [],
  callerLabel: "ZZ Nobody",
  clientId: null,
  recordingStatusCallback: "https://example.test/api/twilio/recording-status",
});
if (!empty.includes(spokenWords(WORDS))) {
  fail("the greeting is not in the TwiML a caller gets when nobody is at a desk");
}
if (/<Dial/.test(empty)) {
  fail(
    "nobody is on the phones and the caller is still made to listen to twenty-five seconds of " +
      "ringing before the greeting",
  );
}
if (!empty.includes(`maxLength="${VOICEMAIL_SECONDS}"`)) {
  fail("the recorder has no limit on it, so one caller can leave an hour");
}
if (!/recordingStatusCallback=/.test(empty)) {
  fail("a message is recorded and nothing is told about it, so nobody ever hears it");
}
if (/transcribe=/.test(empty)) {
  fail(
    "the TwiML asks Twilio to transcribe the message, and the owner's instruction is that it goes " +
      "through the practice's own Azure path",
  );
}

const ringing = inboundTwiml({
  callerId: "+13855550123",
  ring: ["11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222"],
  callerLabel: "ZZ Somebody & Son",
  clientId: "33333333-3333-3333-3333-333333333333",
  recordingStatusCallback: null,
});
if ((ringing.match(/<Client>/g) ?? []).length !== 2) {
  fail("two desks are at their desks and the TwiML does not ring both");
}
if (!ringing.includes(`timeout="${RING_SECONDS}"`)) {
  fail("the ring has no timeout, so a caller waits as long as Twilio feels like");
}
if (!ringing.includes("ZZ Somebody &amp; Son")) {
  fail(
    "a caller whose name has an ampersand in it produces TwiML Twilio refuses, which is an error " +
      "tone for somebody called Fisher & Son",
  );
}
if (!ringing.includes('name="caller"') || !ringing.includes('name="clientId"')) {
  fail("the browser is rung without being told who is calling, so the banner says a phone number");
}
ok("a caller hears the greeting when nobody is there, and every desk is rung when somebody is");

// ── and it is spoken in the practice's voice, after a breath ───

/**
 * Two rules about how the greeting is spoken (owner, 27 November 2026).
 *
 * The fault to refuse is not a particular voice name - it is `<Say>` saying
 * nothing about the voice, because that is the one that gets Twilio's
 * default, and the default is what a caller got before today.
 *
 * And the pause has to come *before* the words. A pause after the greeting
 * quietens nothing while looking exactly like the fix, so the order is what
 * is asked rather than the presence: `<Pause/>` anywhere in the document
 * passed the first version of this with the greeting still clipped.
 */
const spoken = [...empty.matchAll(/<Say\b[^>]*>/g)].map((m) => m[0]);
if (spoken.length === 0) {
  fail("nothing is said to a caller at all, so everything above about the greeting asks nothing");
}
const voiceless = spoken.filter((tag) => !tag.includes(`voice="${SAY_VOICE}"`));
if (voiceless.length > 0) {
  fail(
    `${voiceless.join(" ")} speaks to a caller in whichever voice Twilio defaults to, and ` +
      "the greeting is the one sentence in this system a member of the public hears",
  );
}
const quiet = empty.search(/<Pause\b/);
const words = empty.search(/<Say\b/);
if (quiet < 0 || !new RegExp(`<Pause length="${LEAD_IN_SECONDS}"\\s*/>`).test(empty)) {
  fail("there is no second of quiet before the greeting, so the caller loses its first word");
} else if (quiet > words) {
  fail("the quiet comes after the greeting, which clips the first word exactly as before");
}

// A refusal is the same line talking to the same person.
const refusal = refusedTwiml("That number cannot be dialled from here.");
if (!refusal.includes(`voice="${SAY_VOICE}"`) || !/<Pause\b[\s\S]*<Say\b/.test(refusal)) {
  fail("a refusal is spoken in a different voice from the greeting, or clipped where it is not");
}
ok("the line speaks in one voice, and waits a second before it starts");

// ── and it says the name of the practice ────────────

/**
 * The name is spoken differently from how it is written (owner, 27 November
 * 2026): Polly reads "Voc" as "voke", and it rhymes with rock.
 *
 * The first of these is the one that matters. Strip the markup out of the
 * spoken form and what is left has to be exactly the written greeting,
 * escaped - no word added and none dropped - because a substitution that
 * quietly loses "Rehab" is a greeting nobody is reading any more. The
 * comparison is made here rather than against the library's own escaping,
 * so the thing under test is not also the thing it is measured by.
 */
const asSaid = spokenWords(GREETING);
if (asSaid.replace(/<[^>]+>/g, "") !== GREETING.replace(/'/g, "&apos;")) {
  fail(
    "the spoken greeting is not the written one with a pronunciation on it. Stripped of its " +
      `markup it reads:\n      "${asSaid.replace(/<[^>]+>/g, "")}"`,
  );
}
if (asSaid.includes("Zion Voc Rehab")) {
  fail('the practice is still named in the TwiML as it is written, so a caller hears "voke"');
}

// The markup reaches the caller, inside the <Say> and with a sound in it.
const ph = empty.search(/<phoneme\b/);
const opens = empty.search(/<Say\b/);
const closes = empty.search(/<\/Say>/);
if (ph < 0) {
  fail("nothing tells Polly how to say the name, so the greeting mispronounces the practice");
} else if (ph < opens || ph > closes) {
  fail("the pronunciation is outside the <Say>, where it is markup nobody reads aloud");
}
if (!/ph="[^"]+"/.test(SPOKEN_NAME) || !/alphabet="ipa"/.test(SPOKEN_NAME)) {
  fail(`the spoken name carries no sound to make: ${SPOKEN_NAME}`);
}

/**
 * And escaping still happens, which is the half a substitution can undo.
 *
 * Everything but the practice's own name has to come through as text. A
 * caller called "Jones & Son" whose name reached the TwiML raw is a document
 * Twilio refuses, which is an error tone rather than a greeting.
 */
const awkward = spokenWords("Jones & Son's <line>, \"the one\"");
if (!/&amp;/.test(awkward) || !/&apos;/.test(awkward) || !/&lt;line&gt;/.test(awkward)) {
  fail(`words reach Polly unescaped: ${awkward}`);
}

// A refusal names the practice the same way, through the same helper.
if (!/<phoneme\b/.test(refusedTwiml("Zion Voc Rehab cannot dial that number."))) {
  fail("a refusal that names the practice says it the old way, so the line has two names");
}
ok("the practice is named as it is said, the words are otherwise exactly the written ones");

// ── a number this practice will dial ────────────────────────

const dialling = [
  ["+13855550123", "+13855550123"],
  ["385-555-0123", "+13855550123"],
  ["(385) 555-0123", "+13855550123"],
  ["13855550123", "+13855550123"],
  ["+447700900123", null],
  ["+2348012345678", null],
  ["900", null],
  ["", null],
];
for (const [raw, want] of dialling) {
  const got = dialable(raw);
  if (got !== want) {
    fail(`dialable(${JSON.stringify(raw)}) is ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
  }
}
ok(`${dialling.length} numbers are judged, and nothing outside the US and Canada is dialled`);

// ── the token is one person's, for an hour ──────────────────

const { token, expiresAt } = voiceToken({
  accountSid: "ACzz",
  apiKeySid: "SKzz",
  apiKeySecret: "zz-secret",
  identity: "44444444-4444-4444-4444-444444444444",
  applicationSid: "APzz",
});
const [header, payload] = token
  .split(".")
  .slice(0, 2)
  .map((part) => JSON.parse(Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString()));

if (header.cty !== "twilio-fpa;v=1") {
  fail(`the token's content type is ${JSON.stringify(header.cty)}, which Twilio's SDK will not take`);
}
if (payload.iss !== "SKzz" || payload.sub !== "ACzz") {
  fail("the token is issued by the wrong thing: Twilio wants the API key as issuer and the account as subject");
}
if (payload.grants?.identity !== "44444444-4444-4444-4444-444444444444") {
  fail("the token does not carry the staff id, so a call answered on it names nobody");
}
if (payload.grants?.voice?.incoming?.allow !== true) {
  fail("the token does not allow incoming calls, so the client line rings nothing");
}
if (payload.exp - payload.iat > 3600) {
  fail(
    `the token lasts ${payload.exp - payload.iat} seconds. An hour at most: a token that outlives ` +
      "the session it was issued for is somebody else answering the client line",
  );
}
if (expiresAt < Date.now()) {
  fail("the token is already expired when it is issued");
}
const withoutApp = voiceToken({
  accountSid: "ACzz",
  apiKeySid: "SKzz",
  apiKeySecret: "zz-secret",
  identity: "zz",
  applicationSid: null,
});
const noAppPayload = JSON.parse(
  Buffer.from(withoutApp.token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString(),
);
if (noAppPayload.grants?.voice?.outgoing) {
  fail("a deployment with no TwiML app is handed an outgoing grant pointing at nothing");
}
if (noAppPayload.grants?.voice?.incoming?.allow !== true) {
  fail("a deployment with no TwiML app cannot even take calls, which is the half that matters");
}
ok("a token is one staff member's, allows incoming, and lasts an hour at most");

// ── the outbound caller id is a number we own ───────────────

const out = outboundTwiml({ to: "+13855550123", callerId: "+13854063432" });
if (!out.includes('callerId="+13854063432"')) {
  fail("an outbound call does not show the practice's number, so nobody answers it");
}

const voiceOut = read("app/api/twilio/voice-out/route.ts");
if (!/TWILIO_FROM_NUMBER/.test(voiceOut)) {
  fail(
    "the outbound caller id is not the number the Twilio account holds, and Twilio refuses a " +
      "caller id it does not own - which during the move is the test number, not the practice line",
  );
}
if (!/dialable\(/.test(voiceOut)) {
  fail("the outbound route dials whatever it is given, which is the one place this could call Nigeria");
}
// The call, not the word: `/staff_on_the_phones/` also matches
// `staff_on_the_phones_x`, so a fault that renamed the call to a function
// that does not exist passed the first time this was run.
if (!/rpc\("staff_on_the_phones"\)/.test(voiceOut)) {
  fail("a token that has outlived its session can still place calls on the practice's account");
}
ok("an outbound call shows a number the account owns, and only a signed-in desk places one");

// ── the telephone costs a page nothing until it is used ────

const panel = read("app/(app)/softphone.tsx");
if (!/await import\("@twilio\/voice-sdk"\)/.test(panel)) {
  fail(
    "the voice SDK is imported at the top of a component mounted in the shell, so every page in " +
      "the practice carries a hundred kilobytes of telephone whether the seat answers calls or not",
  );
}
const askedFirst = panel.search(/fetch\("\/api\/twilio\/voice-token"/);
const imported = panel.search(/await import\("@twilio\/voice-sdk"\)/);
if (askedFirst < 0 || imported < 0 || imported < askedFirst) {
  fail("the SDK is loaded before anybody has said this seat may take calls");
}
if (/getUserMedia/.test(panel)) {
  fail(
    "the panel asks for the microphone itself. It must not: a permission prompt on page load is " +
      "how somebody clicks Block once and then cannot answer the telephone for a week",
  );
}
if (!/Calls off — allow the microphone/.test(panel)) {
  fail("a refused microphone says nothing, so the telephone looks broken rather than switched off");
}
if (!new RegExp(String(PRESENCE_REFRESH_MS)).test(panel) && !/refreshMs/.test(panel)) {
  fail("the panel never says it is still there, so the desk drops off the phones after ninety seconds");
}
const layout = read("app/(app)/layout.tsx");
if (!/<Softphone \/>/.test(layout)) {
  fail(
    "the telephone is not in the shell, so a call arriving only reaches somebody who happens to " +
      "be on the right screen",
  );
}
ok("the telephone loads nothing until a seat is allowed it, and asks for the microphone only to answer");

// ── and the words a person reads ────────────────────────────

const dialButton = read("app/(app)/dial.tsx");
if (/window\.Twilio|voice-sdk/.test(dialButton)) {
  fail("a phone number on a screen carries its own telephone, so a client record loads a dozen");
}
if (!/zion:dial/.test(dialButton) || !/zion:dial/.test(panel)) {
  fail("pressing a number does not reach the one telephone in the shell");
}
ok("a number on a screen asks the shell's telephone to dial rather than holding one");

// ── a voicemail's words do not go out in a report ───────────

/**
 * The owner's second limit, 27 November 2026: a voicemail transcript never
 * appears in a report or an export.
 *
 * It is a real risk and not a theoretical one. The transcript is on
 * `contact_log.outcome` so that the threads board can show it, and the
 * monthly report and the period report both read that column straight into a
 * document that goes to a counselor at USOR. Before this, a client's
 * voicemail would have been quoted in their monthly report.
 *
 * Asked of `lib/` rather than of those two files by name, so a third report
 * next month fails this instead of leaking - and of `lib/` rather than of
 * everything, because that is the structural line in this repository: `lib/`
 * builds the documents that leave the practice, and `app/` draws the screens
 * that stay inside it.
 *
 * The screens are deliberately not asked. A voicemail's words are meant to
 * show on a client's record and on the threads board - that is the owner's
 * ruling and the whole point of reading the message at all - and a check that
 * demanded the filter everywhere would have been a check demanding the words
 * be hidden from the practice. The first version of this did exactly that and
 * named three screens, two of which cannot show a voicemail anyway because
 * they filter by counselor or by method.
 */
const sources = [];
for (const top of ["lib", "app"]) {
  (function walk(where) {
    for (const entry of readdirSync(new URL(where, root))) {
      if (entry === "node_modules" || entry.startsWith(".")) continue;
      const rel = `${where}/${entry}`;
      if (statSync(new URL(rel, root)).isDirectory()) walk(rel);
      // The generated types name every column in the database, including the
      // two this file has rules about, and are nobody's decision.
      else if (/\.(ts|tsx)$/.test(entry) && !entry.endsWith(".d.ts") && entry !== "database.types.ts") {
        sources.push(rel);
      }
    }
  })(top);
}

const documents = sources.filter((f) => f.startsWith("lib/"));

const readsOutcome = documents.filter((f) => {
  const body = read(f);
  return /from\("contact_log"\)[\s\S]{0,200}?\.select\([^)]*outcome/.test(body);
});

/**
 * The call, not the import.
 *
 * `/NOT_IN_REPORTS_FILTER/` is satisfied by the import line, so a fault that
 * deleted the `.not(…)` and left the import behind passed - which is the one
 * shape this exists to refuse, and the third time this session that a check
 * has looked for a word instead of a call.
 */
const unfiltered = readsOutcome.filter(
  (f) => !/\.not\(\s*"method"\s*,\s*"in"\s*,\s*NOT_IN_REPORTS_FILTER\s*\)/.test(read(f)),
);
if (unfiltered.length > 0) {
  fail(
    `${unfiltered.join(", ")} read contact_log.outcome without excluding the lines whose words ` +
      "never leave the record, so a client's voicemail would be quoted in a report sent to USOR",
  );
} else if (readsOutcome.length === 0) {
  fail(
    "nothing reads contact_log.outcome any more, so this check is asking nothing - either the " +
      "reports changed shape or the pattern has stopped matching",
  );
} else {
  ok(
    `${readsOutcome.length} of ${documents.length} files in lib/ read the outcome, and every one ` +
      "excludes a voicemail",
  );
}

if (NOT_IN_REPORTS.length === 0 || !NOT_IN_REPORTS.includes("Voicemail")) {
  fail("the list of lines whose words never leave the record does not include a voicemail");
}
if (!/"Voicemail"/.test(NOT_IN_REPORTS_FILTER)) {
  fail(`the PostgREST filter is ${NOT_IN_REPORTS_FILTER}, which will not exclude anything`);
}

/**
 * And whose desk rings is read in one place, which is the database.
 *
 * A second reader in the application would be a seat that gets a token and
 * never rings, or one that rings without a token - and both look like a
 * broken telephone rather than a setting.
 */
const readsMode = sources.filter(
  (f) => /voice_mode/.test(read(f)) && !f.includes("admin/system"),
);
if (readsMode.length > 0) {
  fail(
    `${readsMode.join(", ")} read the voice mode. Only the Admin screen that sets it should: ` +
      "whose desk rings is decided in staff_on_the_phones and nowhere else",
  );
} else {
  ok("whose desk rings is read by the database alone, and set on one screen");
}

/**
 * And what the practice sounds like is named in one file.
 *
 * The owner's instruction was a single constant, which is a rule about the
 * repository rather than about any one document: a second `voice="..."`
 * written at a `<Say>` somewhere else is a line that answers in two voices
 * and a change that only half lands.
 */
const namesAVoice = sources.filter(
  (f) => f !== "lib/twilio-voice.ts" && /Polly\.|<Say\b[^>]*voice=/.test(read(f)),
);
if (namesAVoice.length > 0) {
  fail(
    `${namesAVoice.join(", ")} name a voice of their own. There is one constant for what ` +
      "this practice sounds like, and it is in lib/twilio-voice.ts",
  );
} else if (!/Polly\./.test(read("lib/twilio-voice.ts"))) {
  fail("nothing names a voice anywhere, so the line is back to whatever Twilio defaults to");
} else {
  ok("the voice is named once, in lib/twilio-voice.ts");
}

// ── the panel says nothing the SDK wrote ─────────────────────

/**
 * On 2 December 2026 somebody opening the CRM was shown "AccessToken Expired
 * (20104)" - a thing they do not have, in words they cannot act on, about a
 * token they did not know existed. The error handler passed `err.message`
 * straight to the screen, so whatever the SDK happened to say, staff read.
 *
 * `troubleFor` chooses between two fixed sentences and the error contributes
 * none of its own. Asked of every code the SDK is known to raise and of some
 * it is not, because the point is the ones nobody has seen.
 */
{
  const CODES = [
    undefined, null, 0, 20104, 20101, 20103, 31000, 31005, 31009, 31208,
    31401, 31402, 31403, 53000, 53405, 99999,
  ];

  const said = new Set();
  for (const code of CODES) {
    const kind = troubleFor(code === undefined ? undefined : { code });
    if (!(kind in TROUBLE_WORDS)) {
      fail(`an SDK error with code ${code} gives "${kind}", which the panel has no words for`);
    }
    said.add(TROUBLE_WORDS[kind]);
  }
  if (troubleFor({ code: MICROPHONE_CODE }) !== "microphone") {
    fail("the microphone error is not recognised, so a desk with no microphone is told calls are unavailable");
  }
  if (troubleFor({ code: 20104 }) !== "unavailable") {
    fail("an expired token is not reported as calls being unavailable");
  }
  if (said.size !== Object.keys(TROUBLE_WORDS).length) {
    fail(`the panel can say ${said.size} things and has words for ${Object.keys(TROUBLE_WORDS).length}`);
  }

  /*
   * And what it says carries no code, no token, and no supplier's name. A
   * sentence with a number in it is a sentence somebody reads out over the
   * phone to whoever they think can fix it.
   */
  for (const [kind, words] of Object.entries(TROUBLE_WORDS)) {
    if (/\d/.test(words)) fail(`"${words}" has a number in it, and ${kind} is a thing a person is being told`);
    if (/twilio|token|sdk|error code/i.test(words)) {
      fail(`"${words}" names our plumbing rather than their problem`);
    }
    if (/\.$/.test(words)) fail(`"${words}" ends in a full stop`);
  }

  const panel = readFileSync(new URL("../app/(app)/softphone.tsx", import.meta.url), "utf8");
  if (/\berr\??\.message\b/.test(panel)) {
    fail("the telephone panel reads the SDK's message, which is how 20104 reached a member of staff");
  }
  if (!/troubleFor\(/.test(panel)) {
    fail("the panel decides for itself what to say about an error, where no check can run it");
  }
  if (!/TROUBLE_WORDS\[/.test(panel)) {
    fail("the panel writes its own words rather than the ones asked of above");
  }

  /*
   * A token that outlives its hour is the bug itself. Three things keep it
   * alive, and the minute timer is the weakest of them: a backgrounded tab
   * has its intervals throttled and a sleeping laptop does not run them at
   * all, which is exactly how a tab left open overnight woke up dead.
   */
  if (!/on\("tokenWillExpire"/.test(panel)) {
    fail("nothing listens for tokenWillExpire, so the SDK's own warning goes unheard");
  }
  // The listener being added, not the word: the removal line and the
  // comments carry it too, and matching those passed with the listener gone.
  if (!/addEventListener\("visibilitychange"/.test(panel)) {
    fail("the token is not refreshed when the tab comes back, which is when it is most likely to be dead");
  }
  if (!/removeEventListener\("visibilitychange"/.test(panel)) {
    fail("the wake listener is never removed, so an unmounted telephone keeps asking for tokens");
  }
  if (!/updateToken\(/.test(panel)) {
    fail("nothing hands a fresh token to the Device");
  }
}

if (problems.length) {
  for (const p of problems) console.error(`  - ${p}`);
  console.error(`\n  FAILED  ${problems.length} problem(s) with calls in the browser`);
  process.exit(1);
}
console.log("\n  ok  every route proves who is asking, the greeting is the owner's, and the token is one person's");
