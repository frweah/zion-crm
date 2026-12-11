/**
 * Every note type has an answer to every question asked of a note type.
 *
 *   node --experimental-strip-types scripts/check-note-types.mjs
 *   (also runs before every build)
 *
 * `notes.type` has no check constraint — asked of `pg_constraint` on 11
 * December 2026, not read off a migration — so `NOTE_TYPES` is the whole of
 * the vocabulary, and three more lists are derived from it:
 *
 *   CONTACT_NOTE_TYPES         which types have to say how it happened
 *   CLIENT_/COUNSELOR_NOTE_TYPES   whose business the note is
 *   NEEDS_READING_NOTE_TYPES   which reach a counselor only by somebody's hand
 *
 * Adding a type is four answers, not one, and the classifier makes three of
 * them easy to skip: an unlisted type already lands on counselor and
 * needs-reading, so a type nobody classified behaves correctly while nothing
 * says it should. Step 6 added two types that genuinely belong there, which is
 * exactly when that silence becomes dangerous — the first person to move one
 * into COUNSELOR_NOTE_TYPES thinking it had been forgotten would start a
 * month's barriers rendering themselves into what a counselor reads.
 *
 * So every type is classified out loud, exactly once.
 *
 * What it asks, each with the fault put back and watched to fail:
 *
 *   1. Every NOTE_TYPES entry is in exactly one of the three audience lists.
 *   2. No audience list names a type the vocabulary does not have.
 *   3. CONTACT_NOTE_TYPES is a subset of the vocabulary. (Whether it matches
 *      the database's own `note_is_contact` is check-threads' question, since
 *      that one needs credentials.)
 *   4. The three screens that offer types offer all of them, from the list.
 */
import { readFile } from "node:fs/promises";
import { sourceFiles, withoutComments } from "./copy-text.mjs";
import { NOTE_TYPES } from "../lib/constants.ts";
import { CONTACT_NOTE_TYPES } from "../lib/contact-methods.ts";
import {
  CLIENT_NOTE_TYPES,
  COUNSELOR_NOTE_TYPES,
  NEEDS_READING_NOTE_TYPES,
} from "../lib/period-shape.ts";

const problems = [];
const ok = (m) => console.log(`  ok  ${m}`);
const fail = (m) => problems.push(m);

const ROOT = new URL("../", import.meta.url);
const rel = (url) => decodeURIComponent(url.href.slice(ROOT.href.length));

const AUDIENCES = [
  ["the client's own", CLIENT_NOTE_TYPES],
  ["the counselor's", COUNSELOR_NOTE_TYPES],
  ["needs reading", NEEDS_READING_NOTE_TYPES],
];

console.log("\n── every type is classified, once ─────────────────────");
{
  for (const type of NOTE_TYPES) {
    const named = AUDIENCES.filter(([, list]) => list.includes(type)).map(([what]) => what);
    if (named.length === 0) {
      fail(
        `"${type}" is in no audience list, so the classifier falls back to ` +
          "counselor and needs-reading without anything saying it should",
      );
    } else if (named.length > 1) {
      fail(`"${type}" is both ${named.join(" and ")}`);
    }
  }
  if (problems.length === 0) {
    ok(`all ${NOTE_TYPES.length} note types say whose business they are`);
  }
}

console.log("\n── no list names a type that is not one ───────────────");
{
  const before = problems.length;
  for (const [what, list] of AUDIENCES) {
    for (const type of list) {
      if (!NOTE_TYPES.includes(type)) {
        fail(`${what} names "${type}", which is not a note type`);
      }
    }
  }
  for (const type of CONTACT_NOTE_TYPES) {
    if (!NOTE_TYPES.includes(type)) {
      fail(`CONTACT_NOTE_TYPES names "${type}", which is not a note type`);
    }
  }
  if (problems.length === before) ok("every list names note types and nothing else");
}

console.log("\n── the screens offer the list ─────────────────────────");
{
  const OFFERS = [
    "app/(app)/clients/[id]/notes-tab.tsx",
    "app/(app)/quick-add.tsx",
    "app/(app)/admin/note-templates/section.tsx",
  ];
  const before = problems.length;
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

  for (const path of OFFERS) {
    const src = source.get(path);
    if (src === undefined) fail(`${path} is not there`);
    else if (!/NOTE_TYPES\.map\(/.test(src)) {
      fail(`${path} does not offer the types from NOTE_TYPES`);
    }
  }

  /*
   * And nothing writes a type out by hand. A screen comparing against
   * "Worksite visit" spelled into it is a second vocabulary, and the day the
   * wording changes it compares against nothing. The two step-6 types are the
   * ones that carry behaviour, so they are the ones asked about.
   */
  const OWNS = new Set(["lib/constants.ts", "lib/period-shape.ts", "lib/worksite-visits.ts"]);
  for (const type of ["Worksite visit", "Barrier"]) {
    for (const [path, src] of source) {
      if (OWNS.has(path)) continue;
      if (src.includes(`"${type}"`)) {
        fail(`${path} spells "${type}" instead of reading it from lib/worksite-visits.ts`);
      }
    }
  }
  if (problems.length === before) {
    ok("the three screens offer the list, and nothing spells a type by hand");
  }
}

if (problems.length > 0) {
  console.error(`\n${problems.length} PROBLEM(S):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

console.log("\n--- NOTE TYPES VERIFIED ---");
