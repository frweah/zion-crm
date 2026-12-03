/**
 * Two shas are the same commit when one is the start of the other.
 *
 *   node scripts/check-same-commit.mjs
 *
 * `wait-for-deploy.mjs` asks two sources what commit is live: `git`, which
 * gives forty characters or seven depending on how it was asked, and
 * `/api/version`, which gives seven. It compared them with `===`, so a full
 * sha could never match and the watch reported a commit as never having gone
 * live - the one answer in that script that reads as "roll this back" when
 * nothing is wrong. It happened on 2 December 2026 on a commit that was live
 * with a green sweep.
 *
 * This asks the rule in both directions, and asks the script whether it still
 * uses it: a comparison that went back to `===` would pass every test of
 * `sameCommit` ever written.
 */
import { readFile } from "node:fs/promises";

import { sameCommit, SHORTEST } from "./same-commit.mjs";

const problems = [];
const ok = (m) => console.log(`  ok  ${m}`);
const fail = (m) => problems.push(m);

const FULL = "964884cc0d3b89af2e51f9c3e4bb1a937e7e0232";
const SHORT = FULL.slice(0, 7);
const OTHER = "42ecbd0a1f2e3d4c5b6a79889706152433221100";

// ── the same commit, said two ways ───────────────────────────
const same = [
  [FULL, SHORT, "a full sha against the seven /api/version answers with"],
  [SHORT, FULL, "the same two the other way round"],
  [FULL, FULL, "two full shas"],
  [SHORT, SHORT, "two short ones"],
  [FULL, FULL.slice(0, 7), "seven characters, which is what git and /api/version both give"],
  [FULL.toUpperCase(), SHORT, "a sha somebody has upper-cased"],
  [` ${SHORT}\n`, FULL, "an answer that came back with a newline on it"],
];
for (const [a, b, what] of same) {
  if (!sameCommit(a, b)) fail(`${what} is not recognised as one commit`);
}

// ── and two commits that are not ─────────────────────────────
const apart = [
  [FULL, OTHER, "two different commits"],
  [SHORT, OTHER.slice(0, 7), "their short forms"],
  // Asked as six and seven rather than as SHORTEST - 1, which is the same
  // mistake as asking a check for the roster: lowering the floor to four
  // passed a test written that way, because the test moved with it. Seven is
  // git's own default short sha and is the number the rule is about.
  [FULL, FULL.slice(0, 6), "six characters, which is fewer than git's own short sha"],
  [FULL, FULL.slice(0, 4), "four characters, which collides sooner or later"],
  [FULL, "", "nothing at all"],
  [FULL, "zzzzzzz", "something that is not hex"],
  [FULL, "main", "a branch name where a sha was meant"],
  // Two things that are not shas and start the same way. Without the hex
  // test the length floor alone lets this through, and nothing else here
  // would have shown it.
  ["refs/heads/main", "refs/heads", "two paths that share a start"],
];
for (const [a, b, what] of apart) {
  if (sameCommit(a, b)) fail(`${what} is being treated as the same commit`);
}

if (!problems.length) {
  ok(`a short sha and a full one are one commit, in either order, from ${SHORTEST} characters up`);
  ok("and two commits, a truncation, a branch name and an empty answer are not");
}

// ── the script that had the bug uses the rule ────────────────
const watcher = await readFile(new URL("./wait-for-deploy.mjs", import.meta.url), "utf8");
if (!/from "\.\/same-commit\.mjs"/.test(watcher)) {
  fail("wait-for-deploy.mjs does not use same-commit.mjs, so nothing above says anything about what it does");
} else if (/serving\s*===\s*sha|sha\s*===\s*serving/.test(watcher)) {
  fail("wait-for-deploy.mjs compares the live sha with === again, which is the fault this file exists for");
} else if (!/sameCommit\(r\.head_sha, sha\)/.test(watcher)) {
  fail("wait-for-deploy.mjs no longer matches the workflow run by prefix, so a full sha finds no run");
} else {
  const uses = (watcher.match(/sameCommit\(/g) ?? []).length;
  ok(`wait-for-deploy.mjs asks it in all ${uses} places it compares a sha`);
}

if (problems.length) {
  console.error("");
  for (const p of problems) console.error(`  FAILED  ${p}`);
  process.exit(1);
}
console.log("");
console.log("--- SHA COMPARISON VERIFIED ---");
