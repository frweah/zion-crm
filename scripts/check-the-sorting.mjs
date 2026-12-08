/**
 * Three kinds of post, and only one of them is the queue's.
 *
 * 0426 gave every waiting document a reason, and the reason said the queue
 * was 244 rows deep with 193 of them on "No client match". 139 of those were
 * USOR offers — nobody is a client yet, so no folder could ever match — and
 * 41 were circulars to every provider. The thirteen documents the practice
 * actually had to act on were 7% of what it was being asked to read.
 *
 * What this asks: that the rules still answer the shapes they were written
 * from, that no word which recognises a circular could also recognise a
 * client's paperwork, and that a sorted document is out of the queue and out
 * of the needs-a-person list in the database rather than only on a screen.
 *
 * Every case below is the form a real arrival took with the practice's own
 * details replaced by ZZ and ZQ, the way the fixtures do it.
 *
 *   node --experimental-strip-types scripts/check-the-sorting.mjs
 */
import { readFile, readdir } from "node:fs/promises";
import { whatItIs, WHAT_IT_IS, WHAT_BECOMES_OF_IT, isWhatItIs } from "../lib/what-it-is.ts";

const problems = [];
const bad = (line) => problems.push(line);
const root = new URL("../", import.meta.url);
const read = (p) => readFile(new URL(p, root), "utf8");

const [rules, filenameRules, intakeRoute, offersPage, queueView, queueActions, roles] =
  await Promise.all([
    read("lib/what-it-is.ts"),
    read("lib/filename-rules.ts"),
    read("app/api/cron/intake/route.ts"),
    read("app/(app)/admin/offers/page.tsx"),
    read("app/(app)/admin/inbox/inbox-view.tsx"),
    read("app/(app)/admin/inbox/whose-actions.ts"),
    read("lib/roles.ts"),
  ]);

const migrations = (await readdir(new URL("supabase/migrations/", root)))
  .filter((n) => n.endsWith(".sql"))
  .sort();
let sql = "";
for (const name of migrations) sql += await read(`supabase/migrations/${name}`);

/** The last definition wins, because that is what the database has. */
const lastDefining = (needle) => {
  const at = sql.lastIndexOf(needle);
  if (at === -1) return "";
  // To the end of the statement. Reading a fixed number of characters past it
  // swept up the next three migrations, and every word in them read as part
  // of the vocabulary being checked.
  const end = sql.indexOf(";", at);
  return sql.slice(at, end === -1 ? at + 4000 : end + 1);
};

/** A function body runs to its own terminator, not to the first semicolon. */
const lastFunction = (name) => {
  const at = sql.lastIndexOf(`create or replace function public.${name}`);
  if (at === -1) return "";
  const end = sql.indexOf("$$;", at);
  return sql.slice(at, end === -1 ? at + 6000 : end);
};

// ── 1. the rules answer the post they were written from ──────
//
// Shapes, not documents. A rule that stops recognising one of these puts that
// kind of post back in front of somebody as a client document.
const cases = [
  // An offer announces itself, in the subject or in the attachment's name.
  [{ filename: "ISO_SLN.pdf", subject: null }, "An offer"],
  [{ filename: "ZQ_ISO_SNL.pdf", subject: null }, "An offer"],
  [{ filename: "iso-invitation-to-submit-offers-11-24-26.pdf", subject: null }, "An offer"],
  [{ filename: "attachment.pdf", subject: "ISO RHS DSG for ZQ (00) a county" }, "An offer"],
  [{ filename: "a.pdf", subject: "Invitation to Submit Offers" }, "An offer"],
  // A circular names what it is for.
  [{ filename: "ZQ joblist 11.4.2026.pdf", subject: null }, "Not ours"],
  [{ filename: "a.pdf", subject: "A job corps centre's current job openings" }, "Not ours"],
  [{ filename: "flyer.pdf", subject: null }, "Not ours"],
  [{ filename: "a.pdf", subject: "Virtual lunch and learn information session" }, "Not ours"],
  [{ filename: "provider 2 on 3 training.pdf", subject: null }, "Not ours"],
  // And a client's document is the queue's, which is the answer that matters
  // most: a sorting is a document nobody will look at again.
  [{ filename: "V1000000.pdf", subject: "Authorization Number V1000000" }, null],
  [{ filename: "11 ZQ form 94.pdf", subject: null }, null],
  [{ filename: "Monthly report October.pdf", subject: null }, null],
  [{ filename: "a.pdf", subject: "Plan Amendment needs signatures" }, null],
  [{ filename: "0000_001.pdf", subject: "Attached Image" }, null],
  // A word that contains another word is not that word.
  [{ filename: "isolation precautions.pdf", subject: null }, null],
  [{ filename: "a.pdf", subject: null }, null],
];
for (const [input, expected] of cases) {
  const got = whatItIs(input);
  if (got !== expected) {
    bad(
      `"${input.filename}" / "${input.subject ?? ""}" reads as ${got ?? "a client document"}, not ${expected ?? "a client document"}`,
    );
  }
}

// ── 2. an underscore is not a word boundary ──────────────────
//
// The bug this rule was written around. `\biso\b` reads straight past
// `ISO_SLN.pdf`, because a regular expression counts an underscore as part of
// a word, and that filename shape is most of the offers that arrive.
// The comments are not the code: the file explains the bug by naming it, and
// a check that read the explanation as the fault would fail the fix.
const ruleCode = rules.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
if (/\\b/.test(ruleCode)) {
  bad("the rules use a regular expression word boundary, which does not break on an underscore");
}

// ── 3. no circular word may also name a client's paperwork ───
//
// The one way this change could lose a document: a word that recognises a
// circular also appearing in the vocabulary that recognises the practice's
// own documents. "Plan", "report" or "opening" in the circular list would
// file a client's paperwork as nobody's.
const circulars = [...rules.matchAll(/^\s*"([a-z ]+)",$/gm)]
  .map((m) => m[1])
  .filter((w) => !["an offer", "not ours"].includes(w));
if (circulars.length < 15) {
  bad(`only found ${circulars.length} sorting words in lib/what-it-is.ts, so this is reading the wrong thing`);
}
const clientVocabulary = filenameRules
  .slice(filenameRules.indexOf("const NARRATIVE"), filenameRules.indexOf("function familiesIn"))
  .toLowerCase();
for (const word of circulars) {
  // The whole phrase, because the whole phrase is what the rules match. "Job
  // list" is not a collision with "task list" or with "job history": it is
  // the pair of words together that recognises a circular, and the pair does
  // not appear in the client vocabulary at all.
  if (new RegExp(`[^a-z]${word}[^a-z]`).test(clientVocabulary)) {
    bad(`"${word}" recognises a circular and also names a client document in lib/filename-rules`);
  }
}

// ── 4. one vocabulary ────────────────────────────────────────
const constraint = lastDefining("inbox_documents_what_it_is_known");
const inSql = (constraint.match(/'([^']+)'/g) ?? []).map((w) => w.slice(1, -1));
for (const answer of WHAT_IT_IS) {
  if (!inSql.includes(answer)) bad(`the database does not accept "${answer}"`);
  if (!WHAT_BECOMES_OF_IT[answer]) bad(`"${answer}" does not say what becomes of the document`);
}
for (const word of inSql) {
  if (!isWhatItIs(word)) bad(`the database accepts "${word}", which the rules never produce`);
}
for (const answer of Object.keys(WHAT_BECOMES_OF_IT)) {
  if (!isWhatItIs(answer)) bad(`"${answer}" says what becomes of a document that cannot be sorted that way`);
}

// ── 5. a sorted document is out of both lists ────────────────
//
// Asked of the views rather than the screens. A screen that filters is a
// screen; the queue being client documents only has to be true of whatever
// reads it, including the count on a board and the next report somebody runs.
for (const [view, needle] of [
  ["the queue", "create or replace view public.inbox_pending"],
  ["the needs-a-person list", "create or replace view public.needs_a_person"],
]) {
  const body = lastDefining(needle);
  if (!/what_it_is is null/.test(body)) {
    bad(`${view} does not leave out an offer and a circular, so they are still in front of somebody`);
  }
}
const offersView = lastDefining("create or replace view public.offers_from_usor");
if (!offersView) {
  bad("there is no offers list in the database");
} else {
  if (!/what_it_is = 'An offer'/.test(offersView)) bad("the offers list is not the offers");
  // The column, not the helper appearing somewhere in the view. `late` uses
  // it too, so asking whether the name is present anywhere passed a view
  // whose age column had been changed to calendar days.
  if (!/business_days_between\(d\.first_seen, now\(\)\) as working_days_waiting/.test(offersView)) {
    bad("the offers list ages an offer in days rather than working days");
  }
  // Asked of the whole file, not of the view's own statement: `create or
  // replace view` drops security_invoker, so the setting is always a separate
  // line after it, and Supabase grants every new view to `authenticated` on
  // creation whether anybody meant it or not.
  if (!/alter view public\.offers_from_usor set \(security_invoker = true\)/.test(sql)) {
    bad("the offers list reads as its owner, so it would show an offer to anybody who can open it");
  }
  if (!/revoke all on public\.offers_from_usor from authenticated/.test(sql)) {
    bad("the offers list arrived writable, as every new view does, and nothing revoked it");
  }
}

// ── 6. the reader sorts before it writes a reason ────────────
{
  const from = intakeRoute.indexOf("async function stillWaiting");
  const body = from === -1 ? "" : intakeRoute.slice(from, from + 3000);
  if (!body) {
    bad("cannot find where the intake route writes a reason");
  } else {
    const asked = body.indexOf("whatItIs(");
    const wrote = body.indexOf("stopped_because: inTheWay");
    if (asked === -1) bad("the intake route writes a reason without asking what the document is");
    else if (wrote !== -1 && asked > wrote) {
      bad("the intake route asks what the document is only after it has written a reason");
    }
    // Asked of the update that writes the reason. The two updates above it
    // carry the same guard, so asking the whole function passed a reason
    // written with no guard at all.
    const writing = wrote === -1 ? "" : body.slice(wrote, wrote + 600);
    if (!/\.is\("what_it_is", null\)/.test(writing)) {
      bad("the intake route would write a queue reason onto an offer or a circular");
    }
  }
}

// ── 7. the two doors, and whose they are ─────────────────────
for (const [door, needle, who] of [
  ["answering an offer", "answer_the_offer", ["Admin", "Reports"]],
  ["saying a document is nobody's", "that_is_not_ours", ["Admin", "Reports"]],
]) {
  const body = lastFunction(needle);
  if (!body) {
    bad(`there is no door for ${door}`);
    continue;
  }
  if (!/security definer/i.test(body)) bad(`${door} does not run as the practice`);
  for (const role of who) {
    if (!new RegExp(`'${role}'`).test(body.slice(0, 1200))) {
      bad(`${door} does not let ${role} do it`);
    }
  }
  if (/'Job Search'|'Billing'|'Case Manager'|'Job Coach'/.test(body.slice(0, 1200))) {
    bad(`${door} is open to a role the owner did not put on it`);
  }
  // A finished document has nothing in its way — the table has said so since
  // 0426 — and both doors set state to 'Filed'. 0426's trigger clears the
  // reason for them, so a door that leaves it out works today and stops
  // working the day that trigger is dropped, with a constraint error on every
  // row it was written for: all 193 of them carry 'No client match'. So each
  // door says it. Asked of the update rather than the whole function, because
  // a `stopped_because` mentioned anywhere in the body would otherwise pass
  // an update that never cleared it.
  const finishing = body.slice(body.lastIndexOf("update public.inbox_documents"));
  if (!/state\s*=\s*'Filed'/.test(finishing)) {
    bad(`${door} does not finish the document`);
  } else if (!/stopped_because\s*=\s*null/.test(finishing)) {
    bad(`${door} finishes a document without clearing its queue reason, which the table refuses`);
  }
}

// ── 8. and the screen that shows them ────────────────────────
if (!/offers_from_usor/.test(offersPage)) bad("the offers screen does not read the offers list");
{
  // Both halves: a column read from the database and not drawn is a column
  // nobody sees, and one drawn but not read is a column that is always empty.
  const selected = offersPage.slice(offersPage.indexOf(".select("), offersPage.indexOf(".order("));
  const drawn = offersPage.slice(offersPage.indexOf("cells: {"));
  if (!/working_days_waiting/.test(selected) || !/working_days_waiting/.test(drawn)) {
    bad("the offers screen does not show how long one has waited");
  }
}
if (!/answer_the_offer|answerOffer|Answer /.test(offersPage)) {
  bad("the offers screen shows offers but offers no way to answer one");
}
{
  const at = roles.indexOf('href: "/admin/offers"');
  const item = at === -1 ? "" : roles.slice(Math.max(0, at - 200), at + 200);
  if (!item) bad("the offers screen is in no navigation, so nobody can open it");
  else if (!/OFFERS|\["Admin", "Reports"\]/.test(item)) {
    bad("the offers item is not Admin's and Reports'");
  }
}
// Wired up, not merely imported. The name appears four times in that file,
// so a missing import left the check green.
if (!/useActionState\(notOurs/.test(queueView) || !/that_is_not_ours/.test(queueActions)) {
  bad("the queue has no one-click way to say a document is not ours");
}

if (problems.length) {
  console.error("check-the-sorting:\n" + problems.map((p) => `  - ${p}`).join("\n"));
  process.exit(1);
}
console.log(
  `check-the-sorting: ok (${cases.length} shapes, ${circulars.length} sorting words, ${WHAT_IT_IS.length} answers)`,
);
