/**
 * The paper that raises the question, and the two answers to it.
 *
 *   node --experimental-strip-types scripts/check-packets.mjs
 *
 * A packet emailed from Outlook calls nothing, so the copy filed in the
 * client's folder is the only trace it leaves, and 0429 turns that copy into a
 * question with two answers. Two halves have to agree on which paper raises
 * it: `packets_to_confirm` recognises it in SQL, and `lib/packets.ts`
 * recognises it in TypeScript for whatever screen asks next. Two recognisers
 * are two chances to disagree, and the disagreement would show up as a 148
 * nobody was asked about — the exact thing being fixed.
 *
 * So the words are not compared as prose. This reads the regular expression
 * out of the migration, builds it, and runs it beside `looksLikeAPacket` over
 * the names this practice actually files: the scanner's `2148_001.pdf`, the
 * case manager's `form 148 case mgr.pdf`, `billables.pdf`. A recogniser that
 * disagrees with the other on any one of them fails here.
 *
 * It then asks the three things the screen has to carry for the question to be
 * answerable at all: both answers offered, both answers handled, and the month
 * asked only where a month means something.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { looksLikeAPacket } from "../lib/packets.ts";
import { KIND_WORD, kindWord, kindCount } from "../lib/next-steps.ts";

const root = path.resolve(import.meta.dirname, "..");
const problems = [];
const ok = (m) => console.log(`  ok  ${m}`);
const read = (p) => readFileSync(path.join(root, p), "utf8");

const MIGRATION = "supabase/migrations/0429_a_packet_sent_by_hand_still_reaches_the_record.sql";
const LIB = "lib/packets.ts";
const ANSWER = "app/(app)/billing/packet-answer.tsx";
const ACTIONS = "app/(app)/billing/packet-actions.ts";
const SECTION = "app/(app)/billing/packets.tsx";
const PAGE = "app/(app)/billing/page.tsx";

const migration = read(MIGRATION);
const lib = read(LIB);

// ── 1. the two recognisers hold the same list of words ───────
//
// Read out of both files rather than written here. A list typed into the check
// is a third recogniser, and it would be the one that is right while the other
// two drifted together.
const sql = migration.match(/filename\s+~\*\s+'([^']+)'/);
const words = lib.match(/const PACKET_WORDS = \[([^\]]*)\]/);

if (!sql) {
  problems.push(`${MIGRATION} has no filename pattern this check can read, so the two recognisers cannot be compared.`);
} else if (!words) {
  problems.push(`${LIB} has no PACKET_WORDS list this check can read, so the two recognisers cannot be compared.`);
} else {
  // The alternation, not every run of letters in the pattern: the character
  // classes around it are spelt out of the same letters and would read as
  // words of their own.
  const alternation = sql[1].match(/\(([a-z0-9]+(?:\|[a-z0-9]+)*)\)/);
  const inSql = alternation ? alternation[1].split("|") : [];
  const inTs = [...words[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const missing = inTs.filter((w) => !inSql.includes(w));
  const extra = inSql.filter((w) => !inTs.includes(w));
  if (missing.length || extra.length) {
    problems.push(
      `the two recognisers hold different words: the database knows ${inSql.join(", ") || "none"} and ${LIB} knows ${inTs.join(", ") || "none"}.`,
    );
  } else {
    ok(`both recognisers know the same words (${inTs.join(", ")})`);
  }

  // ── 2. and agree on the names the practice files ───────────
  //
  // The database's own expression, not a copy of it. `~*` is case-insensitive,
  // which is the `i` flag; the rest of this pattern means the same thing in
  // both dialects.
  const rule = new RegExp(sql[1], "i");
  const roster = [
    ["148.pdf", true],
    ["form 148 case mgr.pdf", true],
    ["ZQ Billable Hours Oct.pdf", true],
    // The scanner names a batch by its own counter, and "2148" is not a 148.
    ["2148_001.pdf", false],
    ["x148.pdf", false],
    ["zq 1480 hours.pdf", false],
    // "billables" is a word of its own, and the plural is how the folder of
    // somebody's spreadsheets is named.
    ["billables.pdf", false],
    ["zq monthly report.pdf", false],
    ["zq plan amendment.pdf", false],
  ];
  const disagreed = [];
  for (const [name, expected] of roster) {
    const bySql = rule.test(name);
    const byTs = looksLikeAPacket({ filename: name, category: null }) !== null;
    if (bySql !== byTs) {
      disagreed.push(`"${name}": the database says ${bySql}, ${LIB} says ${byTs}`);
    } else if (bySql !== expected) {
      disagreed.push(`"${name}": both recognisers say ${bySql}, and it should be ${expected}`);
    }
  }
  if (disagreed.length) {
    for (const d of disagreed) problems.push(`the packet recognisers are wrong on ${d}.`);
  } else {
    ok(`both agree on all ${roster.length} names, the scanner's batch counter among them`);
  }
}

// ── 3. an invoice is the other way in, by category ───────────
//
// The filter, not the label. `category = 'Invoice'` appears twice in the view
// — once choosing what to call the paper and once deciding whether to show it
// — and a fault that broke the second one passed a check that found the
// first. This asks for the disjunction the where clause is made of.
if (!/\(\s*t\.category = 'Invoice'\s+or\s+t\.filename\s+~\*/.test(migration)) {
  problems.push(`${MIGRATION} no longer puts an invoice on the list, so a duplicate invoice copy raises no question.`);
} else if (looksLikeAPacket({ filename: "zq anything.pdf", category: "Invoice" }) !== "An invoice") {
  problems.push(`${LIB} does not read a document filed as an Invoice as an invoice, which is what the database does.`);
} else {
  ok("a document filed as an Invoice raises the question on both sides");
}

// ── 4. both answers are offered ──────────────────────────────
//
// Held to the list rather than to two strings, so an answer added to
// `PACKET_ANSWERS` without a button fails here rather than being unreachable.
const answer = read(ANSWER);
const actions = read(ACTIONS);
const fromLib = [...lib.matchAll(/PACKET_ANSWERS = \[([^\]]*)\]/g)].flatMap((m) =>
  [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]),
);
if (fromLib.length < 2) {
  problems.push(`${LIB} has no PACKET_ANSWERS list this check can read.`);
} else {
  for (const a of fromLib) {
    if (!new RegExp(`value="${a}"`).test(answer)) {
      problems.push(`${ANSWER} offers no button for "${a}", so that answer cannot be given.`);
    }
    // The answer as the action compares it, not as a substring of something
    // else: `answer === "Submitted!"` holds the string and means nothing.
    if (!new RegExp(`(answer === "${a}"|answer !== "${a}")`).test(actions)) {
      problems.push(`${ACTIONS} does nothing with "${a}", so pressing it says nothing to the database.`);
    }
  }
  if (!problems.length) ok(`both answers are offered and both are handled (${fromLib.join(", ")})`);
}

// ── 5. and each goes through its own door ────────────────────
//
// Both halves are asked as the call and the definition, not as the name
// appearing anywhere in the file: a renamed function left a comment behind
// that spelt it correctly, and the first version of this check read the
// comment and passed.
for (const [fn, why] of [
  ["that_packet_went_out", "so nothing marks the authorization submitted"],
  ["that_was_not_a_submission", "so paper that was not a submission stays on the list for ever"],
]) {
  if (!new RegExp(`rpc\\("${fn}"`).test(actions)) problems.push(`${ACTIONS} does not call ${fn}, ${why}.`);
  if (!new RegExp(`create or replace function public\\.${fn}\\(`).test(migration)) {
    problems.push(`${MIGRATION} no longer creates ${fn}, which the screen calls.`);
  }
}
// The send door is the one that raises the invoice, and there is only one of
// it: a function that moved the status itself would be a second place an
// authorization becomes Submitted. Asked as the call, for the same reason —
// the header of this very migration names the door in prose.
if (!/public\.submit_authorization_on_send\(/.test(migration)) {
  problems.push(
    `${MIGRATION} does not go through submit_authorization_on_send, so marking a packet sent is a second door onto Submitted.`,
  );
} else if (/update\s+public\.authorizations/.test(migration)) {
  problems.push(
    `${MIGRATION} writes to authorizations itself, which is a second place a status moves and a place no invoice is raised.`,
  );
} else {
  ok("both answers go through the database, and Submitted still has one door");
}

// ── 6. the month is asked only where a month means something ──
//
// Job Coaching is the one monthly service and its hours live on a monthly
// child. Asking for a month on an hourly authorization would be a field with
// no answer; not asking on a monthly one opens the child for whatever month
// the document was filed in.
if (!/type="month"/.test(answer)) {
  problems.push(`${ANSWER} does not ask which month, so a monthly service opens a child for the wrong period.`);
} else if (!/\{monthly && \(/.test(answer)) {
  problems.push(`${ANSWER} asks which month without asking only of a monthly service.`);
} else {
  ok("the month is asked of a monthly service and of nothing else");
}

// ── 7. and the list is on a screen ───────────────────────────
const page = read(PAGE);
if (!/<PacketsToConfirm\b/.test(page)) {
  problems.push(`${PAGE} does not render the packets list, so nobody is ever asked.`);
} else if (!/canBill && <PacketsToConfirm/.test(page)) {
  problems.push(`${PAGE} renders the packets list to anybody, and marking a packet sent is billing's.`);
} else {
  ok("the list is on Billing, to the people who can bill");
}
const section = read(SECTION);
if (!/packets_to_confirm/.test(section)) {
  problems.push(`${SECTION} does not read packets_to_confirm, so it is asking something else.`);
} else if (!/\.limit\(/.test(section)) {
  problems.push(`${SECTION} reads the list unbounded.`);
} else if (!/ascending: true/.test(section)) {
  problems.push(`${SECTION} does not read the list oldest first, and a queue is worked from the end that has waited.`);
}

// ── 8. the queue announces itself in words ───────────────────
//
// 0430 adds one engine item for the whole queue. `kindWord` sentence-cases an
// unknown kind, so a missing entry is invisible rather than broken — which is
// why it is asked here rather than left to look right.
if (KIND_WORD.queue === undefined) {
  problems.push(`lib/next-steps.ts has no word for the "queue" kind, so Home calls it whatever its kind is spelt like.`);
} else if (kindWord("queue") !== KIND_WORD.queue) {
  problems.push(`kindWord does not use the word lib/next-steps.ts holds for "queue".`);
} else if (/^1 documents/.test(kindCount("queue", 1))) {
  problems.push(
    `kindCount says "${kindCount("queue", 1)}" of one document queue, and "1 documents" is not a count of anything.`,
  );
} else {
  ok(`the queue item reads as "${kindWord("queue")}", counted as "${kindCount("queue", 1)}"`);
}

if (problems.length) {
  console.error(`\n${problems.length} problem(s):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log("\n--- THE PAPER RAISES THE QUESTION AND BOTH ANSWERS REACH THE RECORD ---");
