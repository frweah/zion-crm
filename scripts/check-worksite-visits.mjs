/**
 * A worksite visit's six ratings are one list, read in four places.
 *
 *   node --experimental-strip-types scripts/check-worksite-visits.mjs
 *   (also runs before every build)
 *
 * `WORKSITE_ROWS` in `lib/form-templates.ts` says what a worksite visit rates.
 * Step 6 gave it three more readers: the columns of
 * `worksite_observations` (0441), the ratings box on the notes tab, and USOR
 * 93's own `o1_*` and `o2_*` fields, which the autofill writes to.
 *
 * The way this comes apart is not a bug anybody would see. A seventh row added
 * to the form would be asked of a coach, typed in, and dropped on the way to
 * the table, which has no column for it — and USOR 93 would print six rows
 * where the screen showed seven, with nothing on any screen looking broken.
 * So the list and its readers are held to each other here.
 *
 * What it asks, each with the fault put back and watched to fail:
 *
 *   1. The migration's `r_*` columns are exactly `WORKSITE_ROWS`, by
 *      `columnFor`, with a 1-to-10 check on every one.
 *   2. USOR 93 has an `o1_` and an `o2_` field for every row.
 *   3. Only `lib/worksite-visits.ts` names the table.
 *   4. The screen draws its rows from the list rather than its own copy.
 *   5. The autofill fills USOR 93 through the one function.
 */
import { readFile, readdir } from "node:fs/promises";
import { sourceFiles, withoutComments } from "./copy-text.mjs";
import { FORM_TEMPLATES, WORKSITE_ROWS } from "../lib/form-templates.ts";
import { columnFor, VISIT_COLUMNS, LOWEST, HIGHEST } from "../lib/worksite-visits.ts";

const problems = [];
const ok = (m) => console.log(`  ok  ${m}`);
const fail = (m) => problems.push(m);

const ROOT = new URL("../", import.meta.url);
const rel = (url) => decodeURIComponent(url.href.slice(ROOT.href.length));

const THE_RULE = "lib/worksite-visits.ts";
const THE_TABLE = "worksite_observations";
const THE_SCREEN = "app/(app)/clients/[id]/notes-tab.tsx";
const THE_AUTOFILL = "lib/form-autofill.ts";

console.log("\n── the table is the list ──────────────────────────────");
{
  /*
   * The newest migration that creates the table, not 0441 by number: a later
   * one adding a column is how the file somebody reads stops being the rule.
   * The live database is the authority, and `verify_a_worksite_visit` is what
   * asks it — this holds the code to the newest file that claims to define it.
   */
  const names = (await readdir(new URL("supabase/migrations/", ROOT)))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  let defines = "";
  let sql = "";
  for (const name of names) {
    const text = await readFile(new URL(`supabase/migrations/${name}`, ROOT), "utf8");
    if (new RegExp(`create table[^;]*${THE_TABLE}`, "i").test(text)) {
      defines = name;
      sql = text;
    }
  }

  if (defines === "") fail(`no migration creates ${THE_TABLE}`);
  else {
    ok(`${defines} creates the table`);

    const body = sql.slice(sql.search(new RegExp(`create table[^;]*${THE_TABLE}`, "i")));
    const declared = [...body.matchAll(/^\s{2}(r_[a-z_]+)\s/gm)].map((m) => m[1]);
    const wanted = WORKSITE_ROWS.map(([k]) => columnFor(k));

    const missing = wanted.filter((c) => !declared.includes(c));
    const extra = declared.filter((c) => !wanted.includes(c));
    if (missing.length > 0) fail(`${defines} has no column for ${missing.join(", ")}`);
    if (extra.length > 0) fail(`${defines} has ${extra.join(", ")}, which the form does not ask`);
    if (missing.length === 0 && extra.length === 0) {
      ok(`all ${wanted.length} columns are the form's own rows, by columnFor`);
    }

    // And a rating is a number in range, said by the table and not only by
    // the screen, which is the half a person can bypass.
    const unchecked = wanted.filter(
      (c) => !new RegExp(`${c}\\s+between\\s+${LOWEST}\\s+and\\s+${HIGHEST}`, "i").test(body),
    );
    if (unchecked.length > 0) {
      fail(`${defines} lets ${unchecked.join(", ")} hold anything`);
    } else ok(`every rating is refused outside ${LOWEST} to ${HIGHEST}`);

    // A row with nothing in it is a note, not a visit.
    if (!/coalesce\(\s*r_/i.test(body)) {
      fail(`${defines} accepts an observation with no rating at all`);
    } else ok("an observation with no rating at all is refused");
  }
}

console.log("\n── the form has somewhere to print them ───────────────");
{
  const usor93 = FORM_TEMPLATES.find((t) => t.id === "usor93");
  if (!usor93) fail("there is no usor93 template");
  else {
    const keys = new Set(usor93.fields.filter((f) => f.k).map((f) => f.k));
    const want = [];
    for (const [row] of WORKSITE_ROWS) {
      want.push(`o1_${row}`, `o2_${row}`);
    }
    const absent = want.filter((k) => !keys.has(k));
    if (absent.length > 0) {
      fail(`USOR 93 has no field for ${absent.join(", ")}, so the fill goes nowhere`);
    } else ok(`USOR 93 prints both observations of all ${WORKSITE_ROWS.length} rows`);

    for (const n of [1, 2]) {
      if (!keys.has(`obs${n}`)) fail(`USOR 93 has no obs${n} to date observation ${n}`);
    }
  }
}

console.log("\n── one rule, read not copied ──────────────────────────");
{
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

  const namers = [...source]
    .filter(([, src]) => src.includes(THE_TABLE))
    .map(([path]) => path);
  const strangers = namers.filter((p) => p !== THE_RULE);
  if (strangers.length > 0) {
    fail(`${strangers.join(", ")} name ${THE_TABLE} without going through ${THE_RULE}`);
  } else if (!namers.includes(THE_RULE)) {
    fail(`${THE_RULE} does not read ${THE_TABLE}`);
  } else ok(`${THE_RULE} is the only thing that names the table`);

  const screen = source.get(THE_SCREEN) ?? "";
  if (screen === "") fail(`${THE_SCREEN} is not there`);
  else if (!/VISIT_ROWS\.map\(/.test(screen)) {
    fail(`${THE_SCREEN} does not draw its rows from the one list`);
  } else ok("the screen draws its rows from the list");

  // Nothing but the rule may spell a rating column, which is what a second
  // copy of the six looks like however it is written.
  for (const column of VISIT_COLUMNS) {
    for (const [path, src] of source) {
      if (path === THE_RULE) continue;
      if (new RegExp(`["'\`]${column}["'\`]`).test(src)) {
        fail(`${path} spells ${column} instead of reading it from ${THE_RULE}`);
      }
    }
  }

  const autofill = source.get(THE_AUTOFILL) ?? "";
  if (autofill === "") fail(`${THE_AUTOFILL} is not there`);
  else if (!/usor93Fields\(/.test(autofill)) {
    fail(`${THE_AUTOFILL} does not fill USOR 93 through usor93Fields`);
  } else if (!/visited\.error|\.error\)\s*\{[\s\S]{0,200}could not be read/.test(autofill)) {
    fail(`${THE_AUTOFILL} reads the visits without asking whether the read failed`);
  } else ok("the autofill goes through the one function, and a failed read is not no visits");
}

if (problems.length > 0) {
  console.error(`\n${problems.length} PROBLEM(S):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

console.log("\n--- WORKSITE VISITS VERIFIED ---");
