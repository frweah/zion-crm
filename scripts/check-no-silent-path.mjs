/**
 * A PDF is never dropped.
 *
 * Ninety days of arrivals were reconciled against the record on 7 December
 * 2026 and 42 authorizations across 22 clients had been read correctly and
 * lost. Every one of them went the same way: the reader found the V-number,
 * wrote "is not on file: confirm it to create the authorization" into the
 * document's outcome, and marked the document `Filed`. The queue reads
 * `state = 'Pending'`. The oldest had waited 86 days and nothing was counting.
 *
 * The code was not even wrong about what had happened. `fileByName` returned
 * `needsAPerson: true` and the backfill route acted on it — but
 * `/api/agent/file`, the route every live arrival comes through, read the
 * result, built a log line out of two of its fields and dropped that one. So
 * the fault was not a bad decision. It was a decision nobody wrote down.
 *
 * Which is what this asks about: not whether the words are right, but whether
 * every path that stops writes down that it stopped, and whether anybody can
 * quietly stop reading it again.
 *
 *   node --experimental-strip-types scripts/check-no-silent-path.mjs
 */
import { readFile, readdir } from "node:fs/promises";
import {
  STOPPED_BECAUSE,
  MAIL_DECISIONS,
  MAIL_NEEDS_A_PERSON,
  WHAT_TO_DO,
  isStoppedBecause,
} from "../lib/needs-a-person.ts";

const problems = [];
const bad = (line) => problems.push(line);
const root = new URL("../", import.meta.url);
const read = (p) => readFile(new URL(p, root), "utf8");

const [rules, filing, intakeMail, mail, arrival, queue, pendingView, intakeRoute, agent, manifest] =
  await Promise.all([
    read("lib/needs-a-person.ts"),
    read("lib/file-by-name.ts"),
    read("lib/intake-mail.ts"),
    read("lib/mail.ts"),
    read("app/api/agent/file/route.ts"),
    read("app/api/cron/file-the-queue/route.ts"),
    read("app/(app)/admin/inbox/inbox-view.tsx"),
    read("app/api/cron/intake/route.ts"),
    read("agent/zion-agent.ps1"),
    read("app/api/agent/manifest/route.ts"),
  ]);

/**
 * The migration is found rather than named.
 *
 * A check that names 0426 goes stale the first time somebody supersedes it,
 * and goes stale silently — it would read an old file and pass. So the
 * constraint is looked for wherever it is defined last, which is what the
 * database has.
 */
const migrations = (await readdir(new URL("supabase/migrations/", root)))
  .filter((f) => f.endsWith(".sql"))
  .sort();
let sql = "";
for (const f of migrations) sql += await read(`supabase/migrations/${f}`);

const lastConstraint = (name) => {
  const all = [...sql.matchAll(new RegExp(`add constraint ${name}\\s*\\n?\\s*check \\(([\\s\\S]*?)\\)\\);`, "g"))];
  return all.length ? all[all.length - 1][1] : null;
};

/** The words inside a `= any (array[...])` or an `in (...)`, in order. */
const words = (expr) => (expr ?? "").match(/'([^']+)'/g)?.map((w) => w.slice(1, -1)) ?? [];

// ── 1. the vocabulary is one vocabulary ──────────────────────
//
// The reason has to mean the same thing in the type the code writes and the
// constraint the database enforces, or the reader sends a word the row refuses
// at the far end of a cron run where nobody reads the error.
const stoppedSql = lastConstraint("inbox_documents_stopped_because_known");
if (!stoppedSql) {
  bad("no migration defines inbox_documents_stopped_because_known");
} else {
  const inSql = words(stoppedSql);
  const inTs = [...STOPPED_BECAUSE];
  for (const w of inTs) if (!inSql.includes(w)) bad(`lib/needs-a-person.ts has "${w}" and the constraint does not`);
  for (const w of inSql) if (!inTs.includes(w)) bad(`the constraint has "${w}" and lib/needs-a-person.ts does not`);
}

const decisionSql = lastConstraint("intake_mail_decision_known");
if (!decisionSql) {
  bad("no migration defines intake_mail_decision_known");
} else {
  const inSql = words(decisionSql);
  for (const w of MAIL_DECISIONS) if (!inSql.includes(w)) bad(`the reader can send the decision "${w}" and the constraint refuses it`);
  for (const w of inSql) if (!MAIL_DECISIONS.includes(w)) bad(`the constraint allows the decision "${w}" and lib/needs-a-person.ts does not list it`);
}

// ── 2. every reason has a next move ──────────────────────────
//
// A reason without one is a category, and a category tells a person they have
// a problem without telling them what to do about it.
for (const w of STOPPED_BECAUSE) {
  if (!WHAT_TO_DO[w]) bad(`"${w}" has no next move in WHAT_TO_DO`);
}
for (const w of Object.keys(WHAT_TO_DO)) {
  if (!isStoppedBecause(w)) bad(`WHAT_TO_DO has "${w}", which is not a reason`);
}

// ── 3. mail that needs somebody is on the list ───────────────
for (const [decision, reason] of Object.entries(MAIL_NEEDS_A_PERSON)) {
  if (!MAIL_DECISIONS.includes(decision)) bad(`"${decision}" needs a person and is not a decision the reader may record`);
  if (!sql.includes(`'${decision}'`)) bad(`no migration mentions the decision "${decision}", so the list cannot show it`);
  if (!sql.includes(`'${reason}'`)) bad(`the list has nowhere to show "${decision}" as "${reason}"`);
}

// The view is what makes the list a list. Every needs-a-person decision has
// to be in the rows it selects, not only in the case that labels them: a
// decision in the case and not the where is a label on a row nobody fetches.
const viewBody = sql.slice(sql.lastIndexOf("create or replace view public.needs_a_person"));
const where = viewBody.slice(viewBody.indexOf("where m.decision in ("));
for (const decision of Object.keys(MAIL_NEEDS_A_PERSON)) {
  if (!where.slice(0, where.indexOf(")")).includes(`'${decision}'`)) {
    bad(`needs_a_person labels "${decision}" and does not select it`);
  }
}

// ── 4. the queue shows the reason ────────────────────────────
//
// Asked of the view's select list and not of the whole view, because the
// `case` that labels the reason mentions the column too: a view that labels a
// column it does not select reads as fine to a check that only greps.
const pendingSelect = (() => {
  const body = sql.slice(sql.lastIndexOf("create or replace view public.inbox_pending"));
  return body.slice(0, body.indexOf("from public.inbox_documents"));
})();
if (!/^\s*d\.stopped_because,\s*$/m.test(pendingSelect)) {
  bad("inbox_pending does not select stopped_because, so the queue cannot be grouped by it");
}
if (!/what_to_do/.test(pendingSelect)) {
  bad("inbox_pending does not say what to do about a reason");
}
// Both, because a reason without its next move is a chip that tells somebody
// they have a problem and not what to do about it.
for (const column of ["stopped_because", "what_to_do"]) {
  // The name has to end where the column ends. `what_to_dooo` contains
  // `what_to_do`, so `includes` reads a renamed column as the column itself —
  // the same prefix trap as the trigger above, and it passed the fault twice
  // before this was written as a boundary.
  if (!new RegExp(`\\bd\\.${column}(?![\\w])`).test(pendingView)) {
    bad(`the inbox screen never reads ${column}, so it is written and never shown`);
  }
}

// ── 5. leaving the queue clears the way ──────────────────────
//
// Four functions finish a document and none of them knows the column exists.
// Without this the constraint would refuse a note on a scan that had been
// typed in, which is a worse fault than the one being fixed.
//
// The name is matched to its end: `_clears_the_way_off` has
// `_clears_the_way` inside it, and a check that stops at the prefix passes a
// trigger somebody renamed out of the way.
if (!/create trigger inbox_document_clears_the_way\s/.test(sql)) {
  bad("nothing clears stopped_because when a document leaves the queue");
}
if (!/new\.stopped_because\s*:=\s*null/.test(sql)) {
  bad("the trigger that clears the way does not clear it");
}
if (!lastConstraint("inbox_documents_finished_means_nothing_in_the_way")) {
  bad("a document can still be marked Filed with something in its way");
}

// ── 6. the rules import nothing ──────────────────────────────
//
// So this check runs them rather than a copy of them. A copy is how a check
// ends up right about a rule the reader no longer has.
for (const line of rules.split(/\r?\n/)) {
  if (/^\s*import\s/.test(line)) bad(`lib/needs-a-person.ts imports something: ${line.trim()}`);
}

// ── 7. nothing stops without writing it down ─────────────────
//
// The two endings a document may have are "finished" and "waiting, because".
// `stopHere` is the only way to write the second, so any other place that
// hands back a non-finishing action is a path that stopped and said nothing.
// Its real bounds, not "anywhere after it starts". The first version of this
// asked whether the `return` came after `stopHere`'s definition, which every
// line in the rest of the file does — so it passed the fault it was written
// for, which is the thing CLAUDE.md says to suspect first.
const stopHereFrom = filing.indexOf("async function stopHere");
const stopHereTo = (() => {
  const end = filing.indexOf("\n}", stopHereFrom);
  return end === -1 ? filing.length : end + 2;
})();
if (stopHereFrom === -1) bad("lib/file-by-name.ts has no stopHere");
const stopHereBody = filing.slice(stopHereFrom, stopHereTo);
for (const m of filing.matchAll(/action:\s*"(leave|skipped)"/g)) {
  const inStopHere = m.index >= stopHereFrom && m.index < stopHereTo;
  const line = filing.slice(filing.lastIndexOf("\n", m.index) + 1, filing.indexOf("\n", m.index)).trim();
  // Two things that are not paths out of the queue. A plan's own action is a
  // value the rules returned rather than a return from here; and a document
  // that is no longer Pending has left the queue already, so there is nothing
  // to write a reason on — somebody decided it, which is the ending this is
  // trying to reach.
  const alreadyDecided = /!pending/.test(line);
  if (!inStopHere && !alreadyDecided && !/^(case|\|)/.test(line) && !/plan\.action/.test(line)) {
    bad(`lib/file-by-name.ts hands back ${m[1]} outside stopHere: ${line}`);
  }
}
if (!/stopped_because: inTheWay/.test(stopHereBody)) {
  bad("stopHere does not write the reason on the row");
}
if (!/\.eq\("state", "Pending"\)/.test(stopHereBody)) {
  bad("stopHere does not guard on Pending, so it could overwrite a decision somebody made");
}

// ── 8. no caller may drop it ─────────────────────────────────
//
// This is the fault itself. `/api/agent/file` read the result and used two of
// its three fields for a year; the one it dropped was the one that said a
// person was needed, and 42 authorizations went with it.
for (const [name, text] of [
  ["app/api/agent/file/route.ts", arrival],
  ["app/api/cron/file-the-queue/route.ts", queue],
]) {
  if (!/fileByName\(/.test(text)) {
    bad(`${name} is in the list of filing callers and does not call fileByName`);
  } else if (!/stoppedBecause/.test(text)) {
    bad(`${name} calls fileByName and never reads stoppedBecause`);
  }
}
// And the list of callers is asked rather than kept: a third caller written
// next month gets the same question without anybody remembering to add it.
const callers = [];
for (const dir of ["app/api/agent", "app/api/cron"]) {
  for (const entry of await readdir(new URL(dir, root), { withFileTypes: true, recursive: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".ts")) continue;
    const path = `${entry.parentPath ?? entry.path}`.replace(/\\/g, "/");
    const rel = path.slice(path.indexOf(dir));
    const text = await read(`${rel}/${entry.name}`);
    if (/fileByName\(/.test(text)) callers.push([`${rel}/${entry.name}`, text]);
  }
}
for (const [name, text] of callers) {
  if (!/stoppedBecause/.test(text)) bad(`${name} calls fileByName and never reads stoppedBecause`);
}
if (callers.length < 2) bad(`only ${callers.length} caller(s) of fileByName found; the sweep is not reading the routes`);

// ── 9. the mail reader looks before it judges ────────────────
//
// The order is the rule. "not utah.gov" used to be answered without ever
// asking whether a PDF had arrived — 365 times in ninety days — so nobody
// could say whether one of them carried an authorization.
const sweep = intakeMail.slice(intakeMail.indexOf("export async function readIntakeMailbox"));
// The ordinary path's own listing, not the end-of-day branch above it, which
// lists attachments before the gate for a different reason and would make
// this pass whatever the ordinary path does.
const listedAt = sweep.indexOf("const attachments =");
const judgedAt = sweep.indexOf("if (!isFromUtahGov(message.from))");
if (listedAt === -1 || judgedAt === -1) {
  bad("cannot find the attachment read and the sender gate in readIntakeMailbox");
} else if (listedAt > judgedAt) {
  bad("the sender is judged before the attachments are listed, so a stranger's PDF is never noticed");
}
if (!/not utah\.gov, with a pdf/.test(intakeMail)) bad("a stranger who attached a PDF is recorded as though they attached nothing");
if (!/pdf inside a forward/.test(intakeMail)) bad("a PDF inside a forward is still counted as no pdf");

// ── 10. a forward is recognised, and not opened ──────────────
if (!/kind:\s*"file"\s*\|\s*"item"/.test(mail)) bad("lib/mail.ts does not say what sort of attachment it found");
if (/\$select:[^}]*@odata\.type/.test(mail)) bad("@odata.type is named in $select, which Graph refuses");
if (!/itemAttachment/.test(mail)) bad("nothing in lib/mail.ts recognises an itemAttachment");
// Opening one would be the referral reader inventing a client all over again.
if (/\$expand=microsoft\.graph\.itemAttachment/.test(intakeMail + mail)) {
  bad("the reader opens a forwarded message; what is inside one is a person's judgement");
}

// ── 11. the other reader says what is in the way too ─────────
//
// Asked where it matters rather than of the file: the name appears three
// times — the definition and two call sites — so grepping for it passes a
// route that has stopped calling it on arrival. Rule 3 of the intake brief
// ends "left in the queue if not, and nobody is told either way", and this is
// the line that stops that being true.
for (const [branch, after] of [
  ["a PDF that has just arrived", "async function onePdf"],
  ["a scan that can be read at last", "intake_scans_now_readable"],
]) {
  const from = intakeRoute.indexOf(after);
  const asked = intakeRoute.indexOf("await stillWaiting(", from);
  const nextBranch = intakeRoute.indexOf("\nasync function", from + 1);
  if (from === -1) {
    bad(`cannot find ${branch} in the intake route`);
  } else if (asked === -1 || (nextBranch !== -1 && asked > nextBranch)) {
    bad(`the intake route leaves ${branch} in the queue without saying what it is waiting for`);
  }
}

// ── 12. the agent lists a file it cannot send ────────────────
//
// The walk that builds the manifest used to drop a zero-byte PDF out of the
// list and write a line in the log on the machine. The CRM never heard the
// file existed. The region asked about is that walk and nothing else: the
// send loop further down also skips an empty file, and must, because by then
// the CRM has already recorded it — so a check that grepped the whole script
// would read that guard as the fault and pass whatever the walk does.
{
  const from = agent.indexOf("$entries = @()");
  const to = agent.indexOf("/api/agent/manifest");
  if (from === -1 || to === -1 || to < from) {
    bad("cannot find the agent's folder walk, so cannot tell what it leaves out");
  } else {
    const walk = agent.slice(from, to);
    const dropped = /\.Length\s*-eq\s*0[^}]{0,200}?\bcontinue\b/s.exec(walk);
    if (dropped) {
      bad("the agent drops an empty PDF out of the manifest, so nobody is told it is there");
    }
    if (!/size\s*=\s*\$f\.Length/.test(walk)) {
      bad("the agent does not send each file's size, so the CRM cannot tell an empty one");
    }
  }
}

// ── 13. and the CRM writes it down instead of asking for it ──
//
// Two things, and both matter. Asking for bytes that are not there would fail
// on every pass forever; recording it without a reason would put it in the
// queue as an ordinary document somebody could not open.
{
  const empty = /const nothingToSend = [^;]+;/.exec(manifest)?.[0] ?? "";
  if (!/\bsize\b/.test(empty) || !/===?\s*0/.test(empty)) {
    bad("the manifest route has no rule for a file with nothing in it");
  }

  const hashes = manifest.slice(manifest.indexOf("const hashes = ["), manifest.indexOf("const supabase"));
  if (!/nothingToSend/.test(hashes)) {
    bad("the manifest route would ask the agent to send a file that has nothing in it");
  }

  const written = manifest.slice(manifest.indexOf("const cannotBeSent"));
  if (!written.includes("inbox_documents")) {
    bad("the manifest route never records a file it cannot ask for");
  } else {
    const reason = /stopped_because:\s*"([^"]+)"/.exec(manifest)?.[1];
    if (!reason || !isStoppedBecause(reason)) {
      bad(`the manifest route records a reason that is not one of the six: ${reason ?? "none"}`);
    }
    if (!/storage_path:\s*null/.test(manifest)) {
      bad("the manifest route records a file with no bytes as though it had been stored");
    }
    if (!/ignoreDuplicates:\s*true/.test(manifest)) {
      bad("the manifest route would overwrite a decision somebody has already made on that row");
    }
    if (/state:\s*"(Filed|Ignored)"/.test(written)) {
      bad("the manifest route records a file nobody has seen as already dealt with");
    }
  }
}

// ── 14. and lets go of it when the file turns up ─────────────
//
// Otherwise the queue keeps a row for a file that is now on the record, and
// the oldest thing waiting on the board is something already done.
{
  const clears = arrival.slice(arrival.indexOf("const { data: replaced }"));
  if (!clears || clears.length < 40) {
    bad("nothing finishes the waiting row when the real file arrives at that path");
  } else {
    for (const [what, pattern] of [
      ["the path it arrived at", /\.eq\("relative_path", relPath\)/],
      ["only a row with no file of its own", /\.is\("storage_path", null\)/],
      ["only one still waiting", /\.eq\("state", "Pending"\)/],
      ["never the document it has just made", /\.neq\("id", row\.id\)/],
    ]) {
      if (!pattern.test(clears.slice(0, 900))) {
        bad(`the arrival route finishes the waiting row without matching ${what}`);
      }
    }
  }
}

if (problems.length) {
  console.error("check-no-silent-path:\n" + problems.map((p) => `  - ${p}`).join("\n"));
  process.exit(1);
}
console.log(
  `check-no-silent-path: ok (${STOPPED_BECAUSE.length} reasons, ${Object.keys(MAIL_NEEDS_A_PERSON).length} mail decisions, ${callers.length} filing callers)`,
);
