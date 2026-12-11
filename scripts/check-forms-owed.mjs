/**
 * Who owes a form is one rule, asked for one month.
 *
 *   node --experimental-strip-types scripts/check-forms-owed.mjs
 *   (also runs before every build)
 *
 * Ruling 1 of 9 December 2026: a month owes a form when the authorization is
 * live *and* something was delivered under that service in the month. The rule
 * is `forms_owed_board` (0440) and `lib/forms-owed.ts` is the only thing that
 * calls it.
 *
 * What makes it worth a check is that every wrong answer here is a plausible
 * number rather than an error. Not-closed authorizations are 190, of which 150
 * are already paid. Live by status are 40. The ones that can owe a form in a
 * month are 34, because six of the forty are coaching parents whose monthly
 * children are what get billed. Asked of December today the board is 34 rows
 * that all say "no service this month", and 30 of them have a required form
 * outstanding - so a second query written on a screen would produce a list of
 * 30 things to chase, and nothing would look broken.
 *
 * What it asks, each with the fault put back and watched to fail:
 *
 *   1. One caller. Nothing but `lib/forms-owed.ts` names the function.
 *   2. One vocabulary. The three states are spelled in that module and
 *      nowhere else, and they are the arms of the migration's own `case`.
 *   3. One list of live statuses, shared by `lib/billing.ts` and the rule.
 *   4. The month comes from the month being read, never from today.
 *   5. A form is produced by the one maker, and told which month it is for.
 */
import { readFile, readdir } from "node:fs/promises";
import { sourceFiles, withoutComments } from "./copy-text.mjs";
import { OWED_STATES } from "../lib/forms-owed.ts";
import { LIVE_STATUSES } from "../lib/billing.ts";

const problems = [];
const ok = (m) => console.log(`  ok  ${m}`);
const fail = (m) => problems.push(m);

const ROOT = new URL("../", import.meta.url);
const rel = (url) => decodeURIComponent(url.href.slice(ROOT.href.length));

const THE_RULE = "lib/forms-owed.ts";
const THE_MONTH_SCREEN = "app/(app)/clients/[id]/reports/[month]/page.tsx";
const THE_PANEL = "app/(app)/clients/[id]/reports/[month]/forms-for-the-month.tsx";
const THE_MAKER = "app/(app)/billing/authorizations/actions.ts";

const files = [
  ...(await sourceFiles(new URL("app/", ROOT), [".ts", ".tsx"])),
  ...(await sourceFiles(new URL("lib/", ROOT), [".ts", ".tsx"])),
];

const source = new Map();
for (const url of files) {
  const path = rel(url);
  if (path.endsWith("database.types.ts")) continue;
  source.set(path, withoutComments(await readFile(url, "utf8")));
}

/*
 * The migration that defines the rule today, which is the newest one naming
 * it rather than 0440 by number. A later `create or replace` is how the
 * database stops matching the file somebody reads, and the verify script is
 * what asks the live database - this only holds the code to the newest file
 * that claims to define it.
 */
/*
 * Only `.sql`, and that is not fussiness. The fault injector keeps a `.bak`
 * beside each file it edits, `0440_...sql.bak` sorts after `0440_...sql`, and
 * this loop took the last match - so the check read the untouched copy and
 * waved four faults through in a row. A directory of migrations holds
 * migrations.
 */
const migrations = (await readdir(new URL("supabase/migrations/", ROOT)))
  .filter((f) => f.endsWith(".sql"))
  .sort();
let defines = "";
let definition = "";
for (const name of migrations) {
  const sql = await readFile(new URL(`supabase/migrations/${name}`, ROOT), "utf8");
  if (/create or replace function public\.forms_owed_board/i.test(sql)) {
    defines = name;
    definition = sql;
  }
}

console.log("\n── one caller ─────────────────────────────────────────");
{
  if (defines === "") fail("no migration defines forms_owed_board");
  else ok(`${defines} defines the rule`);

  const callers = [...source]
    .filter(([, src]) => src.includes("forms_owed_board"))
    .map(([path]) => path);
  const strangers = callers.filter((p) => p !== THE_RULE);
  if (strangers.length > 0) {
    fail(`${strangers.join(", ")} call the board without going through ${THE_RULE}`);
  } else if (!callers.includes(THE_RULE)) {
    fail(`${THE_RULE} does not call forms_owed_board`);
  } else ok(`${THE_RULE} is the only caller`);
}

console.log("\n── one vocabulary ─────────────────────────────────────");
{
  /*
   * The states, asked of the files rather than of the strings in this check:
   * a screen comparing against "Owes a form" spelled by hand is a second
   * vocabulary, and the day somebody rewords the SQL it compares against
   * nothing.
   */
  for (const state of OWED_STATES) {
    const spelling = [...source]
      .filter(([path, src]) => path !== THE_RULE && src.includes(`"${state}"`))
      .map(([path]) => path);
    if (spelling.length > 0) {
      fail(`${spelling.join(", ")} spell "${state}" instead of reading it from ${THE_RULE}`);
    }
  }
  if (!problems.some((p) => p.includes("instead of reading it from"))) {
    ok(`all ${OWED_STATES.length} states are spelled once, in ${THE_RULE}`);
  }

  // And they are the migration's own answers.
  const arms = [...definition.matchAll(/then '([^']+)'\n|else '([^']+)'\n/g)]
    .map((m) => m[1] ?? m[2])
    .filter((a) => a && !/^\d/.test(a));
  const missing = OWED_STATES.filter((s) => !definition.includes(`'${s}'`));
  if (missing.length > 0) {
    fail(`${defines} never answers ${missing.join(", ")}`);
  } else if (arms.length === 0) {
    fail(`${defines} has no case arms this check can read`);
  } else {
    const strange = arms.filter((a) => !OWED_STATES.includes(a));
    if (strange.length > 0) {
      fail(`${defines} answers ${strange.join(", ")}, which ${THE_RULE} does not know`);
    } else ok(`${defines} answers nothing ${THE_RULE} does not carry`);
  }
}

console.log("\n── one list of live statuses ──────────────────────────");
{
  const named = LIVE_STATUSES.filter((s) => definition.includes(`'${s}'`));
  if (named.length !== LIVE_STATUSES.length) {
    fail(
      `${defines} does not ask for ${LIVE_STATUSES.filter((s) => !named.includes(s)).join(", ")}, ` +
        "which lib/billing.ts calls live",
    );
  } else ok(`the rule asks for the same ${LIVE_STATUSES.length} statuses lib/billing.ts calls live`);

  // The half that goes wrong the other way: a settled status creeping in.
  for (const settled of ["Paid", "Closed"]) {
    if (new RegExp(`status[\\s\\S]{0,80}'${settled}'`).test(definition)) {
      fail(`${defines} asks for ${settled} authorizations, which are settled`);
    }
  }
}

console.log("\n── the month being read ───────────────────────────────");
{
  const screen = source.get(THE_MONTH_SCREEN) ?? "";
  if (screen === "") fail(`${THE_MONTH_SCREEN} is not there`);
  else if (!/readFormsOwed\(supabase, month\)/.test(screen)) {
    fail(`${THE_MONTH_SCREEN} does not ask the rule for the month in the address`);
  } else if (/readFormsOwed\([^)]*today\(\)/.test(screen)) {
    fail(`${THE_MONTH_SCREEN} asks the rule about today rather than the month it is showing`);
  } else ok("the month screen asks about the month it is showing");

  const panel = source.get(THE_PANEL) ?? "";
  if (panel === "") fail(`${THE_PANEL} is not there`);
  else if (!/name="asked_month"/.test(panel)) {
    fail(`${THE_PANEL} produces a form without saying which month it is for`);
  } else ok("the panel tells the maker which month");
}

console.log("\n── one maker ──────────────────────────────────────────");
{
  const maker = source.get(THE_MAKER) ?? "";
  if (maker === "") fail(`${THE_MAKER} is not there`);
  else {
    // The authorization's own period wins. A monthly child answers for its
    // month and nothing a caller says may move it.
    // Anchored on the assignment rather than on `rec.period` anywhere: the
    // same file writes `const period = rec.period ?` two hundred lines up for
    // a screen label, and the loose test passed a maker that had stopped
    // asking the child at all.
    if (!/const month = rec\.period\s*\n?\s*\?/.test(maker)) {
      fail(`${THE_MAKER} does not take a monthly child's month from the child`);
    } else ok("a monthly child's month comes from the child, not from the caller");

    if (!/\^\\d\{4\}-\\d\{2\}\$/.test(maker)) {
      fail(`${THE_MAKER} accepts an asked_month without checking it is a month`);
    } else ok("an asked month that is not a month is ignored");
  }

  // Nothing else may insert a form row: createForm is the one insert.
  const inserters = [...source]
    .filter(([, src]) => /from\("forms"\)[\s\S]{0,40}\.insert\(/.test(src))
    .map(([path]) => path);
  const allowed = "app/(app)/clients/[id]/forms/actions.ts";
  const strangers = inserters.filter((p) => p !== allowed);
  if (strangers.length > 0) fail(`${strangers.join(", ")} make a form outside ${allowed}`);
  else if (!inserters.includes(allowed)) fail(`${allowed} does not make a form`);
  else ok(`${allowed} is the only thing that makes a form`);
}

if (problems.length > 0) {
  console.error(`\n${problems.length} PROBLEM(S):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

console.log("\n--- FORMS OWED VERIFIED ---");
