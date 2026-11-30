/**
 * Each figure said in the words it means, asked of the code.
 *
 *   node scripts/check-money-words.mjs
 *
 * The owner's audit of 25 September 2026 found the same money described
 * three ways on three screens - "unbilled", "outstanding", "owed" - none of
 * them saying which of the two gaps it meant. There are two, and they are
 * different jobs of work: money authorized for work that has not happened,
 * and money earned that nobody has invoiced. One is nobody's job today and
 * the other is somebody's.
 *
 * The ruling had no home for three weeks. It lived in the prose of
 * `client_next_actions`, the one-engine phase removed that function, and the
 * two verification scripts that asserted it raised a PENDING notice on every
 * run instead. The owner ruled on 29 November that it belongs in the
 * record's Billing section, and this is what keeps it there.
 *
 * What it asks:
 *
 *   1. the three phrases exist, in one file, and say what they said;
 *   2. every screen showing one of those figures takes the words from that
 *      file rather than writing its own;
 *   3. the Billing section shows all three;
 *   4. neither verify script still says the ruling has nowhere to live.
 *
 * What it deliberately does not do is forbid the word "unbilled" in code.
 * `authorization_economics.unbilled` is a column and the screens read it by
 * name; the rule is about what a person is shown, not what a query is called.
 */
import { readFileSync } from "node:fs";
import { readdir } from "node:fs/promises";

const problems = [];
const ok = (m) => console.log(`  ok  ${m}`);
const fail = (m) => problems.push(m);
const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");
const rel = (url) => url.href.slice(root.href.length);

const WORDS = "lib/money-words.ts";
const PAGE = "app/(app)/clients/[id]/page.tsx";

/** Comments are never judged as screen copy: the house style is long ones. */
const code = (src) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\*)/.test(line))
    .join("\n");

// ── 1. the words, written once ───────────────────────────────
//
// Written out here rather than read from the file: a check that asks the
// list whether it is the list it is passes every rewording.
const MEANT = {
  committed: "not yet earned",
  unbilled: "earned and not yet invoiced",
  outstanding: "invoiced and not yet paid",
};

const words = code(read(WORDS));
const said = Object.fromEntries(
  [...words.matchAll(/^\s{2}([a-z]+): "([^"]+)",/gm)].map((m) => [m[1], m[2]]),
);
const wrong = Object.entries(MEANT).filter(([k, v]) => said[k] !== v);
if (wrong.length) {
  fail(
    `the money words are ${JSON.stringify(said)}; the 25 September ruling says ${JSON.stringify(MEANT)}`,
  );
} else {
  ok("three figures, each with the words the owner's audit gave it");
}

// ── 2. and nobody writes their own ───────────────────────────
async function sources(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const url = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
    if (entry.isDirectory()) out.push(...(await sources(url)));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(url);
  }
  return out;
}

const own = [];
/*
 * The phrase inside a string, which is the shape "writing it yourself" has.
 *
 * The first version of this rule asked whether the file mentioned
 * MONEY_WORDS anywhere, and a screen that used the constant for two figures
 * and typed the third by hand passed it - which is the half-kept wording
 * this check exists to stop. It reads the strings now.
 */
const STRINGS = /"([^"]*)"|'([^']*)'|`([^`]*)`/g;
for (const file of await sources(new URL("app/", root))) {
  const src = code(readFileSync(file, "utf8"));
  for (const m of src.matchAll(STRINGS)) {
    const text = m[1] ?? m[2] ?? m[3] ?? "";
    for (const [key, phrase] of Object.entries(MEANT)) {
      if (text.includes(phrase)) own.push(`${rel(file)} writes "${text}" where MONEY_WORDS.${key} belongs`);
    }
  }
}
if (own.length) {
  fail(`${own.join("; ")} — the words are in ${WORDS} so they cannot drift`);
} else {
  ok("every screen that says one of them takes the words from the one file");
}

// ── 3. the Billing section says all three ────────────────────
const page = code(read(PAGE));
const billing = page.slice(page.indexOf('if (tab === "billing")'), page.indexOf('if (tab === "documents")'));
const missing = Object.keys(MEANT).filter((k) => !billing.includes(`MONEY_WORDS.${k}`));
if (!billing) {
  fail("the Billing section was not found, so this check read the record wrongly");
} else if (missing.length) {
  fail(`Billing does not show ${missing.join(", ")}, so the ruling is only half kept`);
} else {
  ok("Billing shows all three figures, each in its own words");
}

// ── 4. and the scripts have stopped waiting ──────────────────
const waiting = [];
for (const name of ["supabase/verify_one_meaning.sql", "supabase/verify_inside_the_dates.sql"]) {
  const sql = read(name);
  if (/PENDING: the 25 Sept wording/.test(sql)) waiting.push(name);
  else if (!/money-words|Billing section/.test(sql)) {
    fail(`${name} no longer says where the 25 September wording lives`);
  }
}
if (waiting.length) {
  fail(`${waiting.join(", ")} still says the wording has nowhere to live, and it has: ${WORDS}`);
} else {
  ok("both verification scripts name where the wording lives instead of waiting for it");
}

if (problems.length) {
  console.error("\ncheck-money-words failed:");
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log("  ok  the two gaps are two figures, and each is said in the words it means");
