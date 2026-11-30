/**
 * A field on the client is edited in one place, asked of the code.
 *
 *   node scripts/check-one-place.mjs
 *
 * This is the rule the client record brief turns on: **a fact is edited in
 * exactly one section, and everywhere else it is read-only with a link to
 * where it is edited.** B2 held the rail to it by hand. From B3 the record is
 * six sections and a sheet, the one form that carried every field is being
 * taken apart one push at a time, and the rule needs something that cannot be
 * forgotten in the middle of it.
 *
 * It is also a correctness rule, not only a tidiness one. `updateClient`
 * wrote every column it knew about from whatever the form sent, which was
 * harmless while there was one form with every field on it and is a data-loss
 * bug the moment there are two: a sheet that sends nine fields through a
 * writer that writes twenty blanks the other eleven on every save. So the
 * form declares what it carries and the action writes that and no more.
 *
 * What it asks:
 *
 *   1. every form bound to updateClient declares the fields it carries;
 *   2. no two forms declare the same field - the one-place rule itself;
 *   3. every declared field is one the action knows how to read;
 *   4. every declared field is actually on that form, and every field on that
 *      form is declared - a box the form shows and does not declare is a box
 *      whose edits are dropped in silence, which is worse than an error;
 *   5. the action builds its patch from what was declared rather than from a
 *      list of its own;
 *   6. the sheet those fields moved to is reachable from the rail.
 */
import { readFileSync } from "node:fs";
import { readdir } from "node:fs/promises";

const problems = [];
const ok = (m) => console.log(`  ok  ${m}`);
const fail = (m) => problems.push(m);
const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");
const rel = (url) => url.href.slice(root.href.length);

const ACTIONS = "app/(app)/clients/[id]/actions.ts";
const RAIL = "app/(app)/clients/[id]/rail.tsx";
const PAGE = "app/(app)/clients/[id]/page.tsx";
const COMMS = "app/(app)/clients/[id]/communication.tsx";
const actions = read(ACTIONS);

/** Comments are never judged as code: the house style explains itself at length. */
const code = (src) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\*)/.test(line))
    .join("\n");

// ── what the action knows how to write ───────────────────────
const map = code(actions).split("CLIENT_FIELD_READERS")[1] ?? "";
const known = new Set([...map.matchAll(/^\s{4}([a-z_]+): \(f\)/gm)].map((m) => m[1]));
if (known.size < 10) {
  fail(`only ${known.size} writable fields were found in ${ACTIONS}, so this check read it wrongly`);
} else {
  ok(`${known.size} fields the action knows how to read off a form`);
}

// ── 5. it writes what was declared, not a list of its own ────
const body = code(actions).split("export async function updateClient")[1] ?? "";
const upToNext = body.slice(0, body.indexOf("export async function"));
if (!/for \(const field of claimed\)/.test(upToNext) || !/patch\[field\] = CLIENT_FIELD_READERS\[field\]/.test(upToNext)) {
  fail("updateClient does not build its patch from the fields the form declared");
} else if (/\.update\(\s*\{/.test(upToNext)) {
  fail("updateClient still writes a literal object of columns, so a form that omits one blanks it");
} else {
  ok("the action writes the fields that were declared and no others");
}

// ── 1-4. the forms ───────────────────────────────────────────
async function sources(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const url = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
    if (entry.isDirectory()) out.push(...(await sources(url)));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(url);
  }
  return out;
}

/** The boxes a form shows: name="x" on an input, select or textarea. */
const boxesIn = (src) =>
  new Set(
    [...src.matchAll(/<(?:input|select|textarea)\b[^>]*?\bname="([a-z_]+)"/gs)]
      .map((m) => m[1])
      // The row id and the declaration itself are not fields of the client.
      .filter((n) => n !== "id" && n !== "fields"),
  );

const claims = new Map(); // field -> [file, ...]
let forms = 0;

for (const file of await sources(new URL("app/", root))) {
  const src = code(readFileSync(file, "utf8"));
  // `updateClientJob` starts with the same eleven letters and writes a job,
  // not a client. The boundary is the check reading what it meant to read.
  if (!/useActionState\(updateClient[,\s)]/.test(src)) continue;
  forms += 1;
  const path = rel(file);

  const declared = src.match(/name="fields" value=\{([A-Z_]+)\}/);
  if (!declared) {
    fail(`${path} binds a form to updateClient and does not say which fields it carries`);
    continue;
  }
  const list = src.match(new RegExp(String.raw`const ${declared[1]} = \[([\s\S]*?)\]\.join\(" "\)`));
  if (!list) {
    fail(`${path} declares ${declared[1]} and this check cannot find the list behind it`);
    continue;
  }
  const fields = [...list[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
  if (fields.length === 0) {
    fail(`${path} declares an empty list of fields`);
    continue;
  }

  for (const f of fields) claims.set(f, [...(claims.get(f) ?? []), path]);

  const unknown = fields.filter((f) => !known.has(f));
  if (unknown.length) fail(`${path} claims ${unknown.join(", ")}, which the action cannot write`);

  // The boxes on the form, against what it says it carries. A checkbox is
  // why both directions matter: an unchecked box sends nothing, so a form
  // that shows one and does not declare it saves "false" every time nobody
  // ticks it, and a form that declares one it does not show saves "false"
  // every time anybody saves anything.
  // Only the boxes inside this form. A file holds several - the stage
  // control, the delete confirmation - and a name="name" in the one that
  // deletes a client is not a field this form carries.
  const at = src.indexOf('name="fields"');
  const opened = src.lastIndexOf("<form", at);
  const closed = src.indexOf("</form>", at);
  const boxes = boxesIn(src.slice(opened === -1 ? 0 : opened, closed === -1 ? undefined : closed));
  const undeclared = [...boxes].filter((b) => !fields.includes(b) && known.has(b));
  if (undeclared.length) {
    fail(`${path} shows ${undeclared.join(", ")} and does not declare it, so those edits are dropped in silence`);
  }
  const missing = fields.filter((f) => !boxes.has(f));
  if (missing.length) {
    fail(`${path} declares ${missing.join(", ")} and has no box for it, so saving blanks it`);
  }

  /*
   * And the box has to be on the page, not merely in the file.
   *
   * The Details card kept its less-used fields behind "Show more details" and
   * unmounted them until somebody pressed it. A form sends the boxes that are
   * mounted, so saving the card collapsed wrote an empty caseload, an empty
   * schedule, an empty target job and a null WSA tier over whatever was
   * there. It had done that since the card was written, and no check could
   * see it, because the inputs are right there in the file.
   *
   * So: a declared field's box may not sit inside a JSX conditional. Hide it
   * with `hidden={...}` - which keeps it in the form and keeps it sent.
   */
  const form = src.slice(opened === -1 ? 0 : opened, closed === -1 ? undefined : closed);
  const unmounted = new Set();
  for (const m of form.matchAll(/(\?|&&) \(/g)) {
    let depth = 1;
    let i = m.index + m[0].length;
    for (; i < form.length && depth > 0; i++) {
      if (form[i] === "(") depth += 1;
      else if (form[i] === ")") depth -= 1;
    }
    const inside = form.slice(m.index, i);
    for (const f of fields) if (new RegExp(`name="${f}"`).test(inside)) unmounted.add(f);
  }
  if (unmounted.size) {
    fail(
      `${path} hides ${[...unmounted].join(", ")} behind a condition, so a save made with it closed blanks the field`,
    );
  }
}

if (forms === 0) {
  fail("no form bound to updateClient was found, so this check read the app wrongly");
} else if (!problems.length) {
  ok(`${forms} forms write the client's fields, each saying which ones`);
}

// ── 2. the rule itself ───────────────────────────────────────
const twice = [...claims.entries()].filter(([, where]) => where.length > 1);
if (twice.length) {
  for (const [field, where] of twice) {
    fail(`${field} is edited in ${where.length} places: ${where.join(" and ")}`);
  }
} else if (claims.size > 0) {
  ok(`${claims.size} fields, each edited in exactly one place`);
}

/*
 * ── 7. a setting with a record behind it is edited behind the gear ──
 *
 * Texting consent is not a message. It is a setting with a legal record under
 * it - the number, the date, the staff member and how it was given - and the
 * owner's correction of 28 November 2026 put it in Preferences, with
 * Communication showing the state read-only and the way to change it.
 *
 * It is not a column of `clients`, so the rules above cannot see it: the
 * panel that edits it is the thing to count. One of it, behind the gear.
 */
{
  const panels = [];
  for (const file of await sources(new URL("app/", root))) {
    const src = code(readFileSync(file, "utf8"));
    if (/<TextingPanel\b/.test(src)) panels.push(rel(file));
  }
  const inPage = code(read(PAGE)).split('sp.edit === "preferences"')[1] ?? "";
  const drawnOnce = panels.length === 1 && panels[0] === PAGE;
  const behindTheGear = /<TextingPanel\b/.test(inPage.split("sp.report ===")[0] ?? "");

  if (!drawnOnce) {
    fail(`texting consent is edited in ${panels.length} places: ${panels.join(", ") || "none"}`);
  } else if (!behindTheGear) {
    fail("texting consent is edited somewhere other than the Preferences sheet");
  } else {
    ok("texting consent is edited once, behind the gear");
  }

  const rail2 = code(read(RAIL));
  if (!/edit=preferences/.test(rail2)) {
    fail("the rail has no gear, so Preferences cannot be opened from the record");
  } else {
    ok("— and the gear on the rail is the way to it");
  }

  const comms = code(read(COMMS));
  if (/<TextingPanel\b|recordConsent|setTextingNumber/.test(comms)) {
    fail("Communication edits the consent it is only meant to show");
  } else if (!/change in Preferences/.test(comms)) {
    fail("Communication shows the consent and does not say where it is changed");
  } else {
    ok("— and Communication shows it read-only, saying where it is changed");
  }
}

// ── 6. and the sheet is reachable ────────────────────────────
const rail = code(read(RAIL));
if (!/edit=identity/.test(rail)) {
  fail("the rail does not link to the sheet where its own facts are edited");
} else {
  ok("the rail links to the sheet that edits what it shows");
}

if (problems.length) {
  console.error("\ncheck-one-place failed:");
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log("  ok  every field of a client is edited in one place, and saved on its own");
