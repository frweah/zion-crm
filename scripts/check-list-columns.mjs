/**
 * Columns default per role and are saved per person, asked of the code.
 *
 *   node --experimental-strip-types scripts/check-list-columns.mjs
 *
 * C2 (docs/design/client-record/05-clients-board.png). There is no database
 * half: the store is `staff_prefs`, whose policy has been enforced and
 * verified since 0012, and no column of it is new. What is new is a set of
 * decisions that used to be nothing at all - which columns a role starts
 * with, what a saved set means when it disagrees with the columns that
 * exist, and when a choice is stored rather than removed - and every one of
 * them is a pure function here, run over made-up input.
 *
 * The decisions are asked rather than read. A save that stores a copy of the
 * role's default looks identical in the source to one that removes the row;
 * the difference only shows a month later, when the default changes and one
 * of the two people stops seeing it.
 */
import { readFileSync } from "node:fs";

import {
  ALWAYS,
  COLUMNS_KEY,
  DECLARED_COLUMNS,
  DEFAULT_COLUMNS,
  columnsFor,
  columnsToStore,
  hiddenFrom,
  differenceSaid,
  isColumn,
  isDefault,
  savedColumns,
} from "../lib/list-columns.ts";
import { CLIENT_SORTS, CLIENT_SORT_LABELS } from "../lib/list-filters.ts";
import { ROLE_NAMES } from "../lib/roles.ts";

const problems = [];
const ok = (m) => console.log(`  ok  ${m}`);
const fail = (m) => problems.push(m);
const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// ── every role starts somewhere, and somewhere real ──────────

{
  const missing = ROLE_NAMES.filter((r) => !DEFAULT_COLUMNS[r]?.length);
  if (missing.length) {
    fail(`${missing.join(", ")} has no default set of columns, so that role opens an empty table`);
  } else {
    ok(`all ${ROLE_NAMES.length} roles start with columns`);
  }

  /*
   * Asked of the lists as they are written, not as they come out.
   *
   * The defaults are put through the table's declared order on the way in,
   * and that filter quietly drops anything it does not recognise - so a typo
   * in a default does not produce a broken column, it produces a role
   * missing one, with nothing anywhere to say so. The first version of this
   * check read the finished defaults and could not fail.
   */
  const unknown = [];
  const repeated = [];
  const nameless = [];
  for (const [role, cols] of Object.entries(DECLARED_COLUMNS)) {
    for (const c of cols) if (!isColumn(c)) unknown.push(`${role}: ${String(c)}`);
    if (new Set(cols).size !== cols.length) repeated.push(role);
    if (!cols.includes(ALWAYS)) nameless.push(role);
  }
  if (unknown.length) fail(`a default names a column that does not exist — ${unknown.join("; ")}`);
  else ok("every default is made of columns that exist");
  if (repeated.length) fail(`${repeated.join(", ")} lists a column twice, which draws it twice`);
  else ok("no default repeats a column");
  if (nameless.length) {
    fail(`${nameless.join(", ")} does not show the client's name, so no row can be opened`);
  } else {
    ok(`every default shows ${CLIENT_SORT_LABELS[ALWAYS]}, which is the link to the record`);
  }
}

/**
 * "Per role" has to mean something.
 *
 * Four roles do different work - the owner, Billing, intake and reports, and
 * the job search - and if their columns came out the same, this screen would
 * have gained a panel and changed nothing. The two remaining roles are the
 * same work under a truer name (lib/roles.ts), so they are asserted to match
 * their twin rather than to differ.
 */
{
  const WORK = Object.keys(DECLARED_COLUMNS);
  const shapes = new Map();
  for (const role of WORK) shapes.set(role, (DEFAULT_COLUMNS[role] ?? []).join(","));
  const seen = new Map();
  const twinned = [];
  for (const [role, shape] of shapes) {
    if (seen.has(shape)) twinned.push(`${seen.get(shape)} and ${role}`);
    else seen.set(shape, role);
  }
  if (twinned.length) {
    fail(`${twinned.join(", ")} see the same columns, so declaring both was pointless`);
  } else {
    ok(`the ${WORK.length} declared sets are all different`);
  }

  /*
   * Only Job Coach is derived now.
   *
   * Case Manager was derived from Reports until 1 December, when the owner
   * split them: the person writing the reports needs every activity column,
   * and the person carrying the caseload needs the seven that say who is
   * where. They still land in the same place — the pairing holds everywhere
   * except here — so the divergence is declared rather than derived, and
   * asserted, because a role that quietly stopped differing would be this
   * ruling undone without a line of code changing.
   */
  if (!same(DEFAULT_COLUMNS["Job Coach"] ?? [], DEFAULT_COLUMNS["Job Search"] ?? [])) {
    fail("Job Coach does not see what Job Search sees, though they do the same work");
  } else {
    ok("Job Coach sees what Job Search sees");
  }

  if (same(DEFAULT_COLUMNS["Case Manager"] ?? [], DEFAULT_COLUMNS["Reports"] ?? [])) {
    fail("Case Manager sees exactly what Reports sees, and the owner split them on 1 December");
  } else {
    ok("Case Manager sees its own set, not Reports'");
  }

  const reports = DEFAULT_COLUMNS["Reports"] ?? [];
  if (reports.length !== CLIENT_SORTS.length) {
    fail(`Reports starts with ${reports.length} of the ${CLIENT_SORTS.length} columns, and writes the reports from all of them`);
  } else {
    ok(`Reports starts with every one of the ${CLIENT_SORTS.length} columns`);
  }
}

// ── what a saved set means ───────────────────────────────────

/**
 * Everything that is not a list of known columns is not a choice. A save
 * from a build that had other columns, a value somebody typed into the
 * table, a null left by an older version: each of them has to come out as
 * the role's default rather than as an empty table or a crash.
 */
{
  const ROLE = "Reports";
  const mine = DEFAULT_COLUMNS[ROLE];

  for (const [what, value] of [
    ["no row at all", undefined],
    ["a null", null],
    ["a string", "name,stage"],
    ["an object", { name: true }],
    ["an empty list", []],
    ["a list of columns this build has never had", ["phrenology", "inseam"]],
  ]) {
    const got = columnsFor(ROLE, value);
    if (!same(got, mine)) {
      fail(`${what} does not fall back to the ${ROLE} default — it gives ${got.join(", ") || "nothing"}`);
    } else {
      ok(`${what} falls back to the ${ROLE} default`);
    }
  }

  // A set is a set: the table's order is the product's, not the save's.
  const backwards = [...mine].reverse();
  if (!same(columnsFor(ROLE, backwards), mine)) {
    fail("a save made in another order changes the order of the table");
  } else {
    ok("a saved set is drawn in the order the columns are declared, whatever order it was saved in");
  }

  /*
   * The same columns draw the same way whether they arrived as a role's
   * default or as somebody's save. The first version of this file failed
   * here: the defaults were written in the order that read best and the
   * saves came back in the order the table declares, so pressing Save
   * without changing a tick would have silently reordered the table.
   */
  for (const role of ROLE_NAMES) {
    const asDefault = columnsFor(role, undefined);
    const asSave = columnsFor(role, [...DEFAULT_COLUMNS[role]].reverse());
    if (!same(asDefault, asSave)) {
      fail(
        `${role} sees ${asDefault.join(", ")} on the default and ${asSave.join(", ")} once it is saved — the same set, drawn two ways`,
      );
    }
  }

  // Half a save is still a save: the known half is kept, the rest dropped.
  const mixed = ["stage", "not-a-column", "clientNo"];
  const got = columnsFor(ROLE, mixed);
  if (got.includes("not-a-column")) {
    fail("a column that does not exist survives into the table");
  } else if (!got.includes("stage") || !got.includes("clientNo")) {
    fail("one unknown column throws away the columns that were known");
  } else {
    ok("an unknown column is dropped and the known ones are kept");
  }

  // The name goes back even when the save dropped it.
  const nameless = savedColumns(["stage", "clientNo"]);
  if (nameless?.includes(ALWAYS)) {
    fail("savedColumns is quietly adding the name, so columnsFor cannot be the place that guarantees it");
  }
  if (!columnsFor(ROLE, ["stage", "clientNo"]).includes(ALWAYS)) {
    fail("a save without the client's name draws a table whose rows cannot be opened");
  } else {
    ok("a save that dropped the client's name gets it back");
  }
}

// ── when a choice is kept, and when it is removed ────────────

/**
 * The expensive case. Choosing exactly the role's default must remove the
 * row, not store a copy of it: a copy is right today and wrong the day the
 * default changes, and the person it is wrong for has nothing on screen to
 * tell them why they are the only one still seeing Last activity.
 */
{
  for (const role of ROLE_NAMES) {
    const mine = DEFAULT_COLUMNS[role];
    if (columnsToStore(role, mine) !== null) {
      fail(`${role} choosing their own default stores a copy of it, which goes stale the day the default moves`);
    }
    if (columnsToStore(role, [...mine].reverse()) !== null) {
      fail(`${role} choosing their own default in another order stores a copy of it`);
    }
  }
  if (!problems.length) ok("choosing the role's own default removes the row rather than copying it");

  const ROLE = "Billing";
  const narrow = columnsToStore(ROLE, ["clientNo", "stage"]);
  if (narrow === null) {
    fail("a set that is not the default is not kept at all");
  } else if (!narrow.includes(ALWAYS)) {
    fail("a kept set can leave out the client's name");
  } else if (!same(narrow, CLIENT_SORTS.filter((c) => narrow.includes(c)))) {
    fail("a kept set is stored in the order it was ticked rather than the order it is drawn");
  } else {
    ok("a set that is not the default is kept, with the client's name in it");
  }

  if (columnsToStore(ROLE, ["clientNo", "made-up"])?.includes("made-up")) {
    fail("a column that does not exist is written to the database");
  } else {
    ok("nothing unknown is ever written");
  }

  if (columnsToStore(ROLE, ["clientNo", "stage"], true) !== null) {
    fail("Back to the default keeps a set instead of removing the row");
  } else {
    ok("Back to the default removes the row, whatever is ticked");
  }
}

// ── what the line above the table says ───────────────────────

{
  const ROLE = "Reports";
  const mine = DEFAULT_COLUMNS[ROLE];
  if (!isDefault(ROLE, mine) || !isDefault(ROLE, [...mine].reverse())) {
    fail("a role's own default is not recognised as the default, so the line names the wrong set");
  } else if (isDefault(ROLE, mine.slice(1))) {
    fail("a set missing a column is still called the default");
  } else {
    ok("the line can tell a role's default from a person's own set");
  }

  /*
   * Measured against the role's default, not against every column there is.
   *
   * The first version compared with CLIENT_SORTS, so a Reports seat who had
   * changed nothing was told "5 columns hidden" - true, and about the
   * product rather than about them. The mock-up names two columns, which is
   * only possible from the role's own default.
   */
  if (differenceSaid(mine, mine) !== null) {
    fail(`somebody on their role's default is told something is hidden: ${differenceSaid(mine, mine)}`);
  } else {
    ok("the default says nothing about hidden columns, because nothing is hidden");
  }

  const hers = mine.filter((c) => c !== "office" && c !== "counselor");
  if (differenceSaid(mine, hers) !== "Counselor and Office hidden") {
    fail(`two columns put away are not named as the mock-up draws them: ${differenceSaid(mine, hers)}`);
  } else {
    ok("two columns put away are named, as the mock-up draws them");
  }

  /*
   * Asked of a role whose default is not everything. Reports starts with all
   * twelve since 1 December, so nothing can be added beyond it and these two
   * cases had quietly become unaskable there - the first version of this
   * reported "null" rather than a sentence.
   */
  const narrow = DEFAULT_COLUMNS["Billing"];
  if (differenceSaid(narrow, [...narrow, "availability"]) !== "Availability added") {
    fail(`a column shown beyond the role's default is not mentioned: ${differenceSaid(narrow, [...narrow, "availability"])}`);
  } else {
    ok("a column added beyond the role's default is named too");
  }

  const both = [...narrow.filter((c) => c !== "counselor"), "applied"];
  if (differenceSaid(narrow, both) !== "Counselor hidden, Applied (7d) added") {
    fail(`hiding and adding at once is not said plainly: ${differenceSaid(narrow, both)}`);
  }

  const many = differenceSaid(mine, [ALWAYS]);
  if (!/^\d+ columns hidden$/.test(many)) {
    fail(`six columns put away are listed rather than counted: ${many}`);
  } else {
    ok("the line names what differs up to three, and counts beyond that");
  }

  if (/\.$/.test(differenceSaid(mine, hers))) fail("the line ends in a full stop");

  const shownAndHidden = hiddenFrom(mine, hers);
  if (shownAndHidden.some((c) => hers.includes(c))) fail("a column is counted as both shown and hidden");
}

// ── the screen asks the rule ─────────────────────────────────

/**
 * The fault this whole file exists to prevent is the screen going back to
 * drawing every column it can think of. The list built its columns straight
 * from CLIENT_SORTS for a year, which is why nobody noticed a Job Coach was
 * reading twelve of them.
 */
{
  const page = read("app/(app)/clients/page.tsx");
  if (!page.includes("columnsFor(")) {
    fail("the Clients list does not ask columnsFor, so its columns are its own opinion again");
  } else {
    ok("the Clients list asks columnsFor for its columns");
  }
  if (/\.\.\.CLIENT_SORTS\.map\(\s*\(?col\)?\s*=>\s*\(\{\s*key: col/.test(page)) {
    fail("the Clients list still maps every CLIENT_SORT into its columns");
  } else {
    ok("the Clients list no longer draws every column there is");
  }

  const action = read("app/(app)/clients/column-actions.ts");
  if (!action.includes("columnsToStore(")) {
    fail("the save does not ask columnsToStore, so what is written is decided where it cannot be tested");
  } else {
    ok("the save asks columnsToStore for what to keep");
  }
  if (!action.includes(COLUMNS_KEY) && !action.includes("COLUMNS_KEY")) {
    fail(`the save does not use ${COLUMNS_KEY}, so the screen and the save disagree about where the choice lives`);
  } else {
    ok(`the choice is kept under one key, ${COLUMNS_KEY}`);
  }
}

if (problems.length) {
  for (const p of problems) console.error(`  - ${p}`);
  console.error(`\n  FAILED  ${problems.length} problem(s) with the Clients list's columns`);
  process.exit(1);
}
console.log("\n  ok  columns default per role, are saved per person, and the default is never copied");
