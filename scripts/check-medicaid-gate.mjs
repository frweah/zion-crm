/**
 * One gate on Medicaid work, asked of the repository.
 *
 *   node scripts/check-medicaid-gate.mjs
 *
 * The database half is `verify_payers`, which switches the setting on and off
 * inside a rolled-back transaction and asks whether the refusal follows it.
 * This is the half no SQL can see: that the rule is written once, that every
 * table holding the word is wired to it, that no later migration quietly puts
 * a second gate back, and that the screen the refusal names exists and reads
 * the setting rather than showing a default as if it were one.
 *
 * It exists because the rule it guards is not a tidiness rule. 0226 kept this
 * CRM outside the practice's covered component by refusing an HCBS Medicaid
 * funding source in three check constraints, and 0410 then added a payer type
 * called Medicaid that none of them could see - two gates that disagreed, in
 * the one place where disagreeing is a HIPAA question. The owner's ruling of
 * 28 November 2026 made the payer the truth and the setting the only gate, so
 * what has to stay true is that there is exactly one of them.
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";

const problems = [];
const ok = (m) => console.log(`  ok  ${m}`);
const fail = (m) => problems.push(m);
const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

const migrationNames = readdirSync(new URL("supabase/migrations/", root))
  .filter((f) => f.endsWith(".sql"))
  .sort();
const migrations = migrationNames.map((f) => ({
  name: f,
  body: read(`supabase/migrations/${f}`),
}));

// Comments are never judged here. The house style is long comments
// explaining why, and half of them discuss the rule this script is about.
const code = (sql) =>
  sql
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !/^\s*--/.test(line))
    .join("\n");

// ── the rule is written once ─────────────────────────────────

for (const fn of ["medicaid_payers_allowed", "medicaid_stays_out"]) {
  const wrote = migrations.filter((m) =>
    new RegExp(`create\\s+or\\s+replace\\s+function\\s+public\\.${fn}\\b`, "i").test(code(m.body)),
  );
  if (wrote.length === 0) {
    fail(`nothing defines public.${fn}, so there is no gate to read`);
  } else if (wrote.length > 1) {
    fail(
      `public.${fn} is defined in ${wrote.length} migrations (${wrote
        .map((m) => m.name)
        .join(", ")}) — a rule written twice is a rule that can disagree with itself`,
    );
  } else {
    ok(`public.${fn} is written once, in ${wrote[0].name}`);
  }
}

/**
 * And the refusal reads the gate rather than deciding for itself.
 *
 * Asked of that function's own body, because the migration that defines the
 * refusal also defines the gate: reading the whole file for the gate's name
 * found it in its own `create` line and passed a refusal that had stopped
 * calling it altogether. The fault was put back and this is what caught it.
 */
const refusal = migrations.find((m) =>
  /create\s+or\s+replace\s+function\s+public\.medicaid_stays_out\b/i.test(code(m.body)),
);
if (refusal) {
  const sql = code(refusal.body);
  const from = sql.search(/create\s+or\s+replace\s+function\s+public\.medicaid_stays_out\b/i);
  const opens = sql.indexOf("$$", from);
  const closes = sql.indexOf("$$", opens + 2);
  const inside = opens > 0 && closes > opens ? sql.slice(opens, closes) : "";
  if (!inside) {
    fail("medicaid_stays_out has no body this check can read, which is a fault in the check");
  } else if (!/public\.medicaid_payers_allowed\(\)/.test(inside)) {
    fail("medicaid_stays_out does not ask medicaid_payers_allowed, so the switch governs nothing");
  } else {
    ok("— and it refuses by asking the gate, not by making up its mind");
  }
}

// ── every table holding the word is wired to it ──────────────

/**
 * Asked of the generated types rather than of a list of four table names.
 *
 * A roster is the thing that goes stale: `check-quick-add` named six kinds
 * and the number each role got, three kinds were added over the following
 * month, and every assertion went stale at once. `lib/database.types.ts` is
 * regenerated from the database itself, so a fifth table with a
 * `funding_source` column arrives here on its own.
 */
const generated = read("lib/database.types.ts");

/**
 * Tables only. A view carrying the word is not a way round the gate: an
 * insert through an updatable view fires the base table's triggers, and the
 * three views that hold a funding source are read-only anyway. Reading the
 * whole file named them as holes, which is the check crying wolf about the
 * thing it was written to find.
 */
const tablesSection = (() => {
  const from = generated.indexOf("\n    Tables: {");
  const to = generated.indexOf("\n    Views: {");
  if (from < 0 || to < 0 || to < from) {
    fail("the generated types no longer have a Tables section this check can read");
    return "";
  }
  return generated.slice(from, to);
})();

/** Every table in the generated types whose Row carries a given column. */
const tablesWithColumn = (column) => {
  const found = [];
  const re = /^ {6}([a-z_][a-z0-9_]*): \{\n {8}Row: \{\n([\s\S]*?)\n {8}\};/gm;
  let m;
  while ((m = re.exec(tablesSection)) !== null) {
    if (new RegExp(`^ {10}${column}:`, "m").test(m[2])) found.push(m[1]);
  }
  return found;
};

const holdsTheWord = [...new Set([...tablesWithColumn("funding_source"), "payers"])].sort();
if (holdsTheWord.length < 2) {
  fail(
    "no table was found holding a funding source, which means this check read the types wrongly rather than that the schema changed",
  );
} else {
  ok(`${holdsTheWord.length} tables hold the word: ${holdsTheWord.join(", ")}`);
}

const allSql = migrations.map((m) => code(m.body)).join("\n");

for (const table of holdsTheWord) {
  const wired = new RegExp(
    `create\\s+trigger\\s+medicaid_stays_out\\s+before[\\s\\S]{0,120}?on\\s+public\\.${table}\\b`,
    "i",
  ).test(allSql);
  if (!wired) {
    fail(`public.${table} holds the word and has no medicaid_stays_out trigger, so it is a way round the gate`);
  }
}
if (!problems.length) ok("— and every one of them is wired to the one refusal");

// Each trigger passes the column, the word and the sentence a person reads.
const triggers = [...allSql.matchAll(/execute\s+function\s+public\.medicaid_stays_out\(([^)]*)\)/gi)];
if (triggers.length === 0) {
  fail("no trigger calls medicaid_stays_out");
} else {
  for (const t of triggers) {
    const args = t[1].split(",").map((a) => a.trim()).filter(Boolean);
    if (args.length !== 3) {
      fail(
        `a medicaid_stays_out trigger passes ${args.length} arguments where it needs the column, the word and the sentence`,
      );
    } else if (!/Admin → System/.test(args[2])) {
      fail(
        "a medicaid_stays_out trigger refuses without naming the screen that switches it, so the refusal tells nobody what to do",
      );
    }
  }
  ok(`${triggers.length} refusals each name the column, the word and the screen that switches it`);
}

// ── no second gate put back later ───────────────────────────

/**
 * The vocabulary constraints stay closed and no longer carry the refusal:
 * 'HCBS Medicaid' is one of the words the column may hold, and the trigger is
 * what refuses it. A later migration restating the old list would retire the
 * switch without retiring anything else, which is the failure that started
 * all of this - so the last word on each constraint is the one asked.
 */
const constraintNames = [
  ...new Set([...allSql.matchAll(/constraint\s+([a-z_]+_funding_source_check)\b/gi)].map((m) => m[1])),
];
for (const name of constraintNames) {
  let last = null;
  for (const m of migrations) {
    const defs = [
      ...code(m.body).matchAll(
        new RegExp(`add\\s+constraint\\s+${name}\\s+check\\s*\\(([^;]*?)\\)\\s*;`, "gi"),
      ),
    ];
    if (defs.length) last = { name: m.name, body: defs[defs.length - 1][1] };
  }
  if (!last) continue;
  if (!/HCBS Medicaid/.test(last.body)) {
    fail(
      `${name} was last written in ${last.name} without 'HCBS Medicaid' in its list, which refuses the word outside the gate and the switch cannot retire it`,
    );
  }
}
if (constraintNames.length === 0) {
  fail("no funding-source constraint was found, so the vocabulary is open to any word at all");
} else if (!problems.length) {
  ok(`${constraintNames.length} funding-source constraints hold the vocabulary and leave the rule to the gate`);
}

// ── and the screen the refusal names does the job ───────────

const page = "app/(app)/admin/system/page.tsx";
if (!existsSync(new URL(page, root))) {
  fail(`${page} does not exist, so the refusal names a screen nobody can open`);
} else {
  const body = read(page);

  /**
   * Rendered, and read from the row.
   *
   * Both halves used to be asked of the whole file, and both passed a broken
   * screen: an unused `import { MedicaidForm }` answered the first, and the
   * cast `{ medicaid_payers?: boolean }` answered the second while the column
   * had been taken out of the query. So the question is now the JSX tag and
   * the select list themselves.
   */
  const selects = [...body.matchAll(/\.select\(\s*"([^"]*)"\s*\)/g)].map((m) => m[1]);
  if (!/<MedicaidForm[\s/>]/.test(body)) {
    fail("Admin → System does not render the Medicaid switch, so the refusal names a screen without it");
  } else if (!selects.some((list) => /\bmedicaid_payers\b/.test(list))) {
    fail(
      "Admin → System renders the switch without selecting medicaid_payers, so it would show a default as if it were the practice's setting",
    );
  } else {
    ok("Admin → System reads the setting from the row and renders the switch");
  }

  const form = read("app/(app)/admin/system/medicaid.tsx");
  if (!/defaultChecked=\{allowed/.test(form)) {
    fail("the switch does not show which way it is set");
  } else {
    ok("— showing which way it is set");
  }
}

// The action writes the setting and nothing else decides the rule.
const action = read("app/(app)/admin/system/medicaid-actions.ts");
if (!/medicaid_payers:/.test(action)) {
  fail("the Medicaid action does not write medicaid_payers");
} else if (/HCBS Medicaid/.test(action.replace(/\/\*[\s\S]*?\*\//g, ""))) {
  fail("the Medicaid action decides about a funding source itself rather than leaving it to the gate");
} else {
  ok("the switch writes the setting and leaves every refusal to the database");
}

if (problems.length) {
  console.error("\ncheck-medicaid-gate failed:");
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log("  ok  one gate on Medicaid work, and the switch is the only thing that moves it");
