/**
 * The client's identity rail, asked of the code.
 *
 *   node scripts/check-client-rail.mjs
 *
 * B2 of the client record brief, and the rule the whole brief turns on: **a
 * fact is edited in exactly one section, and everywhere else it is read-only
 * with a link to where it is edited.** The rail is the first screen that has
 * to obey it, and it is the one most likely to stop: it carries a phone
 * number, an email address, a counselor and a list of contacts, and every
 * one of those is a field somebody will eventually want to type into here.
 *
 * So this asks four things no SQL can see:
 *
 *   The rail edits nothing. No form, no field, no server action.
 *   Every fact on it that is edited somewhere links to that somewhere.
 *   It is drawn on every section, not on the one it was written for.
 *   Nothing else on the record says the same facts beside it.
 *
 * The fourth matters as much as the first three. The point of the rail was
 * never to add a column - it was to stop the name, the stage, the two seats,
 * the counselor, the office and the texting state being a four-line sentence
 * across the top of all seven sections. If both survive, the record is longer
 * than it was and nothing has been decided.
 */
import { readFileSync } from "node:fs";

const problems = [];
const ok = (m) => console.log(`  ok  ${m}`);
const fail = (m) => problems.push(m);
const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

const RAIL = "app/(app)/clients/[id]/rail.tsx";
const PAGE = "app/(app)/clients/[id]/page.tsx";
const NEXT = "app/(app)/clients/[id]/whats-next.tsx";

const rail = read(RAIL);
const page = read(PAGE);

/** Comments are never judged as code: the house style explains itself at length. */
const code = (src) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\*)/.test(line))
    .join("\n");

const railCode = code(rail);

// ── 1. the rail edits nothing ────────────────────────────────

const controls = ["<form", "<input", "<select", "<textarea", "<button", "useActionState", "action={"];
const found = controls.filter((c) => railCode.includes(c));
if (found.length > 0) {
  fail(
    `the rail carries ${found.join(", ")} — a fact edited on the rail is a fact edited in two places, which is the rule this brief exists for`,
  );
} else {
  ok("the rail edits nothing: no form, no field, no action");
}

if (/from "\.\/[a-z-]*actions?"/.test(railCode) || /"use client"/.test(railCode)) {
  fail("the rail imports an action or runs in the browser, so it is a control rather than a reading");
} else {
  ok("— and it is a server component with no action behind it");
}

// ── 2. every fact it carries links to where it is edited ─────

/**
 * Asked of the rail's own markup rather than of a list of field names.
 *
 * Each fact is a `<dt>` with its `<dd>`, so the question is whether each
 * `<dd>` offers a way to get at the thing: a link to the section that edits
 * it, or a `tel:`/`mailto:` which is the fact being used rather than read.
 * A `<dd>` with neither is a dead end - the reader can see the fact and has
 * nowhere to go to change it, which is how a read-only copy becomes a copy
 * nobody can correct.
 */
const facts = [...rail.matchAll(/<dt>([^<]+)<\/dt>\s*<dd>([\s\S]*?)<\/dd>/g)];
if (facts.length < 4) {
  fail(`only ${facts.length} facts were found on the rail, so this check read it wrongly rather than the rail being empty`);
} else {
  const dead = facts
    .filter(([, , dd]) => !/<Link|href=/.test(dd))
    .map(([, dt]) => dt.trim())
    // A fact with nowhere to go is only a dead end if it is editable at all.
    // "On file since" and the identifiers are stamped by the record itself.
    .filter((label) => !["On file since", "Identifiers"].includes(label));
  if (dead.length > 0) {
    fail(`${dead.join(", ")} on the rail with no link to where it is edited`);
  } else {
    ok(`${facts.length} facts on the rail, each with somewhere to go`);
  }
}

// The address is the one fact the rail deliberately does not read, because
// reading a restricted detail is written to the access log on purpose.
if (/read_client_private|client_private/.test(railCode)) {
  fail("the rail reads the restricted details, which writes the access log on every section somebody opens");
} else {
  ok("— and it does not read the restricted details, which are logged where they are asked for");
}

// ── 3. it is drawn on every section ──────────────────────────

/**
 * Counted rather than listed, and counted in two halves since B3: five
 * sections are branches of the record and draw the shell, and Reports is a
 * page of its own, which draws the rail itself. A section in neither half is
 * a section the rail is not on.
 */
const tabs = read("lib/client-tabs.ts");
const sections = [...tabs.matchAll(/\{ key: "([a-z]+)", label: "([^"]+)"(?:, path: "([a-z-]+)")?(?:, adminOnly: (true))? \}/g)].map(
  (m) => ({ key: m[1], label: m[2], path: m[3] }),
);
const here = sections.filter((s) => !s.path);
const shells = [...page.matchAll(/return shell\(/g)].length;
if (sections.length === 0) {
  fail("no client sections were found, so this check read lib/client-tabs.ts wrongly");
} else if (shells !== here.length) {
  fail(
    `the record draws ${here.length} sections and ${shells} of them are inside the shell — a section outside it has no rail`,
  );
} else {
  ok(`all ${here.length} sections on the record are drawn inside the shell that carries the rail`);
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
  // The rail reads its own facts there, because that page holds none of them.
  if (!/className="record-shell"/.test(src) || !/<ClientRailFor/.test(src)) {
    fail(`${s.label} is a section and ${own} draws no rail, so the record loses its identity column on it`);
  } else if (/identity=\{\[/.test(code(src))) {
    fail(`${own} lists the client's identifiers in its header, which the rail beside it carries`);
  } else {
    ok(`${s.label} has a page of its own, and draws the rail on it`);
  }
}

if (!/{rail}/.test(code(page))) {
  fail("the shell does not render the rail");
} else if (!/<div className="record-main">\s*\n\s*{header}/.test(page)) {
  fail("the shell does not render the record's header, so every section lost its title and actions");
} else {
  ok("— and the shell draws the rail beside the header, not instead of it");
}

// ── 4. nothing says the same facts twice ─────────────────────

/**
 * The line this replaced said nine things. If it still says any of them the
 * record now says them twice, which is longer than before and settles
 * nothing. Asked of the component rather than of the page, because the page
 * only passes it props.
 */
const statusLine = code(read(NEXT)).split("export function StatusLine")[1] ?? "";
if (!statusLine) {
  fail("StatusLine was not found, so this check cannot tell whether the old line survived");
} else {
  const repeated = ["stage", "counselor", "Counselor", "canText", "consentState", "assignedName", "billingOffice"].filter(
    (word) => statusLine.includes(word),
  );
  if (repeated.length > 0) {
    fail(
      `the header line still carries ${repeated.join(", ")} — the rail says those, so the record says them twice`,
    );
  } else {
    ok("the header line no longer repeats what the rail says");
  }
}

/**
 * And Overview says none of it.
 *
 * Its own strip said four of the same things - the counselor, the numbers,
 * the family contact and when somebody last made contact. The counselor and
 * the contacts went to the rail in B2; the numbers went with the owner's
 * ruling of 29 November, which is that a client's number is **one control**:
 * the softphone on a desktop, where the call is logged, and the telephone in
 * the hand on a phone. That control is on the rail, on every section, so a
 * second one on Overview is the same number with two different behaviours.
 *
 * What is left of the strip is one fact - when somebody last got hold of them
 * - and it is a tile among the others, linking to Communication.
 *
 * Found by looking at the rendered record rather than by reading the code:
 * the check passed and the screen said the counselor twice, a hand's width
 * apart.
 */
const overview = code(read("app/(app)/clients/[id]/dashboard.tsx"));
const alsoOnTheRail = ["counselorName", "may_speak_for", "Family contact", "<Dial", "tel:"].filter((w) =>
  overview.includes(w),
);
if (alsoOnTheRail.length > 0) {
  fail(`Overview carries ${alsoOnTheRail.join(", ")}, which the rail says on every section`);
} else if (!/ContactStrip/.test(overview)) {
  ok("Overview repeats nothing the rail says, and rings no number of its own");
} else {
  fail("Overview still draws its own contact strip");
}

if (/identity=\{\[/.test(code(page))) {
  fail("the record header still lists the client's identifiers, which the rail carries");
} else {
  ok("— and the header no longer lists the identifiers either");
}

if (problems.length) {
  console.error("\ncheck-client-rail failed:");
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log("  ok  the rail reads, the sections edit, and nothing is said twice");
