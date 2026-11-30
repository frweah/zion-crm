/**
 * The client record's sections, asked of the code.
 *
 *   node scripts/check-record-sections.mjs
 *
 * B3 of the client record brief renamed and regrouped the record: seven tabs
 * became six sections plus Profile, which is temporary and goes when the last
 * of its fields has moved. The names are the brief's, drawn in
 * `docs/design/client-record/01-client-record-overview.png`.
 *
 * A rename is the cheapest change to get wrong quietly. The strip can say
 * "Notes & documents" while a sentence three screens away still sends
 * somebody to "the Documents tab"; a section can be in the strip and open
 * nothing, because the branch that drew it was keyed to the old word. Both
 * have happened to the sidebar - `check-nav` and `check-copy` exist because
 * of them - and the record is now the same shape of problem.
 *
 * So this asks four things:
 *
 *   The strip says the brief's names, in the brief's order.
 *   Every section opens something: a branch on the record, or a page.
 *   The strip is drawn once, from one component, on every one of them.
 *   No copy names a section by a name it no longer has.
 */
import { readFileSync } from "node:fs";
import { readdir } from "node:fs/promises";

const problems = [];
const ok = (m) => console.log(`  ok  ${m}`);
const fail = (m) => problems.push(m);
const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");
const rel = (url) => url.href.slice(root.href.length);

/** Comments are never judged as screen copy: the house style is long ones. */
const code = (src) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\*)/.test(line))
    .join("\n");

const PAGE = "app/(app)/clients/[id]/page.tsx";
const page = read(PAGE);
const tabs = read("lib/client-tabs.ts");

// ── 1. the brief's names, in the brief's order ───────────────
//
// Written out rather than read from the file the check is about: a check that
// asks the list whether it is the list it is passes every rename.
const BRIEF = [
  ["dashboard", "Overview"],
  ["messages", "Communication"],
  ["jobs", "Job search"],
  ["reports", "Reports"],
  ["billing", "Billing"],
  ["documents", "Notes & documents"],
  // Seventh and Admin's alone (owner, 30 November 2026): the import's note
  // and Delete this client. Profile stood here while its fields moved out.
  ["admin", "Admin"],
];

const sections = [...tabs.matchAll(/\{ key: "([a-z]+)", label: "([^"]+)"(?:, path: "([a-z-]+)")?(?:, adminOnly: (true))? \}/g)].map(
  (m) => ({ key: m[1], label: m[2], path: m[3], adminOnly: Boolean(m[4]) }),
);

if (sections.length === 0) {
  fail("no sections were found in lib/client-tabs.ts, so this check read it wrongly");
} else {
  const said = sections.map((s) => `${s.key}=${s.label}`).join(", ");
  const want = BRIEF.map(([k, l]) => `${k}=${l}`).join(", ");
  if (said !== want) {
    fail(`the record's sections are ${said}; the brief draws ${want}`);
  } else {
    ok(`${sections.length} sections, in the brief's names and the brief's order`);
  }
}

// ── 2. every section opens something ─────────────────────────
//
// A section drawn in the strip that no branch answers falls through to
// whichever branch is last, so the record silently opens the wrong screen.
// The last section is the one the record ends on and says so with a guard
// rather than a branch - `if (tab !== "profile")` - which is why both shapes
// count. `check-client-rail` counts the branches against the sections, so a
// section with neither is caught twice.
const drawnHere = sections.filter((s) => !s.path);
const missing = drawnHere.filter(
  (s) => !page.includes(`if (tab === "${s.key}")`) && !page.includes(`if (tab !== "${s.key}")`),
);
if (missing.length) {
  fail(`${missing.map((s) => s.label).join(", ")} is in the strip and the record has no branch for it`);
} else {
  ok(`all ${drawnHere.length} sections on the record are opened by a branch of their own`);
}

for (const s of sections.filter((x) => x.path)) {
  const own = `app/(app)/clients/[id]/${s.path}/page.tsx`;
  let src = "";
  try {
    src = read(own);
  } catch {
    fail(`${s.label} is a section with a page of its own and ${own} is not there`);
    continue;
  }
  /*
   * Asked of what the record does with the answer, not of whether the word
   * `sectionWithPath` is in the file. The first version of this rule asked
   * for the word, and a fault that replaced the call with `null` and left
   * the import behind passed it - which is the fault this whole file is
   * written against.
   */
  const sent = new RegExp(
    String.raw`const (\w+) = sectionWithPath\(sp\.tab\);[\s\S]{0,400}?if \(\1\) redirect\(` +
      String.raw`\x60/clients/\$\{id\}/\$\{\1\.path\}\x60\)`,
  );
  if (page.includes(`if (tab === "${s.key}")`)) {
    fail(`${s.label} is both a page of its own and a branch of the record, so there are two of it`);
  } else if (!sent.test(code(page))) {
    fail(`a ?tab=${s.key} link lands on the record's front rather than on ${s.label}`);
  } else {
    ok(`${s.label} is a page of its own, and ?tab=${s.key} is sent to it`);
  }
  if (!/className="record-shell"/.test(src) || !/<ClientRailFor/.test(src)) {
    fail(`${own} does not draw the rail, so ${s.label} is the one section without it`);
  } else {
    ok(`— and it draws the rail beside it like every other section`);
  }
  if (!new RegExp(`<RecordSections[^>]*current="${s.key}"`, "s").test(src)) {
    fail(`${own} does not draw the section strip, so there is no way back from ${s.label}`);
  } else {
    ok(`— and the strip, with ${s.label} as the one it is on`);
  }
}

/*
 * ── 2b. every section can open a sheet ──────────────────────
 *
 * The sheets - who they are, preferences, send report - are drawn over
 * whichever section is open, as one `{overlay}` each section renders. A
 * section that forgets it does not fail: the link works, the address changes,
 * and nothing happens. Communication had forgotten it since the report dialog
 * was written, so "Send report" from that section opened nothing, and the
 * gear would have been the second thing to do nothing there.
 */
{
  const shells = [...page.matchAll(/return shell\(/g)].length;
  const overlays = [...page.matchAll(/\{overlay\}/g)].length;
  if (shells === 0) {
    fail("no sections were found in the record's page, so this check read it wrongly");
  } else if (overlays !== shells) {
    fail(
      `${shells} sections and ${overlays} of them draw {overlay} — a sheet opened on the others does nothing`,
    );
  } else {
    ok(`all ${shells} sections draw the sheets that open over them`);
  }
}

/*
 * ── 2c. a section only one role may open ────────────────────
 *
 * Admin's section holds the note the import left and the control that
 * destroys the record. Two things have to be true of it and the second is
 * the one that matters: it is **not in the strip** for anybody else, and the
 * record **refuses the address** to anybody else. A section hidden from the
 * strip and served to whoever types its address is not hidden at all.
 */
for (const s of sections.filter((x) => x.adminOnly)) {
  const strip = code(read("app/(app)/clients/[id]/record-sections.tsx"));
  if (!/sectionsFor\(/.test(strip)) {
    fail(`${s.label} is Admin's and the strip offers every section to everybody`);
  } else {
    ok(`${s.label} is left out of the strip for everybody else`);
  }

  const refuses = new RegExp(
    String.raw`if \(!isAdmin\) redirect\(`,
  );
  if (!refuses.test(code(page))) {
    fail(`${s.label} is Admin's in the strip and served to anybody who types the address`);
  } else {
    ok(`— and the record refuses the address to anybody else`);
  }
}

// ── 3. the strip is drawn once ───────────────────────────────
//
// The record is a ?tab= for five of its sections and a page of its own for
// one, so a strip written out twice is a strip that lists six places on one
// screen and five on the other.
const hand = [];
for (const file of await sources(new URL("app/", root))) {
  const src = code(readFileSync(file, "utf8"));
  if (/CLIENT_TABS\.map/.test(src) && !rel(file).endsWith("record-sections.tsx")) hand.push(rel(file));
}
if (hand.length) {
  fail(`${hand.join(", ")} draws its own section strip rather than RecordSections`);
} else if (!/<RecordSections/.test(code(page))) {
  fail("the record does not draw RecordSections, so its strip is written out by hand");
} else {
  ok("the strip is one component, and every section draws that one");
}

// ── 4. no copy names a section by a name it no longer has ────
//
// The names B3 retired. A sentence may still *explain* one - the house style
// says why things changed - so comments are stripped first, which is the rule
// check-next-steps had to learn: a check that forbids writing down what
// happened is a check that gets the comments deleted.
const RETIRED = ["Documents tab", "Notes tab", "Messages tab", "Dashboard tab", "Activity tab"];
const live = new Set(sections.map((s) => s.label));
const confused = RETIRED.filter((name) => live.has(name.replace(" tab", "")));
if (confused.length) {
  fail(`${confused.join(", ")} is listed as retired and is still a section's name`);
}
const stale = [];
for (const file of [...(await sources(new URL("app/", root))), ...(await sources(new URL("lib/", root)))]) {
  const src = code(readFileSync(file, "utf8"));
  for (const name of RETIRED) if (src.includes(name)) stale.push(`${rel(file)} says "${name}"`);
}
if (stale.length) {
  fail(`copy naming a section that no longer has that name: ${stale.join("; ")}`);
} else if (!confused.length) {
  ok("no screen sends somebody to a section by a name it no longer has");
}

async function sources(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const url = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
    if (entry.isDirectory()) out.push(...(await sources(url)));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(url);
  }
  return out;
}

if (problems.length) {
  console.error("\ncheck-record-sections failed:");
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log("  ok  the record's sections are the brief's, and each one opens itself");
