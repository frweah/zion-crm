/**
 * The forward plan lives in the repo, and says where each step got to.
 *
 * A multi-push brief is written to `docs/briefs/<date>-<name>.md` before its
 * first push, and each step marks itself done there. This holds the shape of
 * that file so the rule cannot rot into a convention: the name, a step list,
 * and a step that claims to be done naming the commit that did it.
 *
 * It deliberately does **not** try to detect a client's or a colleague's name.
 * A check that guessed at a name list would pass the week somebody new is
 * referred, and would read as enforcement of a rule that only a person can
 * keep. The brief's own header says no person is named in it; that part is
 * read by whoever reviews the push.
 *
 * Put the fault back and watch it fail: rename a brief, drop a `[ ]`, or mark
 * a step done without a sha.
 */

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const DIR = path.join(import.meta.dirname, "..", "docs", "briefs");

const NAME = /^\d{4}-\d{2}-\d{2}-[a-z0-9]+(-[a-z0-9]+)*\.md$/;
const SHA = /`[0-9a-f]{7,40}`/;

/*
 * A step done outside the repository (owner, 15 December 2026).
 *
 * "A step claiming to be done names the commit that did it" was written for
 * steps that are pushes, and not every step is one. Step 1 of the assistant
 * brief was adding a key in the Vercel dashboard. Step 4 of the forms brief
 * was the owner opening a screen as Admin, which no automated account may do
 * (0295), so it could never have been anything else. Both were genuinely done
 * and neither has a sha, and this check called both of them a lie.
 *
 * So a done step may stand without a commit when it says plainly where it was
 * done instead. The form is fixed rather than free prose, because a check that
 * accepted any sentence mentioning Vercel would accept a step that merely
 * talked about it, and what is wanted is a declaration. Something has to
 * follow the colon: "Done outside the repository:" on its own is the empty
 * claim this rule exists to refuse.
 *
 * What it deliberately does not do is ask whether the thing was really done.
 * Nothing in a repository can know that a key reached a dashboard. The sha was
 * never proof of the work either - only of a push - and the honest version of
 * this rule is that a done step is accountable, by a commit where one exists
 * and by a named place where one cannot.
 */
const OUTSIDE = /^\s*Done outside the repository:\s*\S/m;

let names;
try {
  names = (await readdir(DIR)).filter((n) => n.endsWith(".md")).sort();
} catch {
  console.log("  ok  no forward briefs are being carried, so there is no shape to hold");
  console.log("\n--- BRIEFS VERIFIED ---\n");
  process.exit(0);
}

const failures = [];
let steps = 0;
let done = 0;

for (const name of names) {
  if (!NAME.test(name)) {
    failures.push(
      `${name} is not named <date>-<name>.md — a brief sorts by the day it was briefed, so the name carries the date`,
    );
  }

  const text = await readFile(path.join(DIR, name), "utf8");
  const lines = text.split(/\r?\n/);

  const start = lines.findIndex((l) => /^##\s+Steps\s*$/.test(l));
  if (start < 0) {
    failures.push(`${name} has no "## Steps" section, so no step in it can say whether it is done`);
    continue;
  }

  // The steps run to the next heading of the same level.
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^##\s+/.test(lines[i])) {
      end = i;
      break;
    }
  }

  // A step is a block, not a line: the marker opens it and the prose under it
  // belongs to it, which is where a done step usually names its commit. Only a
  // top-level "- " opens one; an indented dash is a list inside a step.
  const items = [];
  for (let i = start + 1; i < end; i += 1) {
    if (!/^- /.test(lines[i])) continue;
    let stop = end;
    for (let j = i + 1; j < end; j += 1) {
      if (/^- /.test(lines[j])) {
        stop = j;
        break;
      }
    }
    items.push({ n: i + 1, head: lines[i], text: lines.slice(i, stop).join("\n") });
  }

  if (items.length === 0) {
    failures.push(`${name} lists no steps under "## Steps"`);
    continue;
  }

  for (const item of items) {
    steps += 1;
    const marked = /^- \[([ x])\] /.exec(item.head);
    if (!marked) {
      failures.push(
        `${name}:${item.n} is a step that does not say whether it is done — every step is "- [ ]" or "- [x]"`,
      );
      continue;
    }
    if (marked[1] === "x") {
      done += 1;
      if (!SHA.test(item.text) && !OUTSIDE.test(item.text)) {
        failures.push(
          `${name}:${item.n} is marked done and names no commit — resolve the sha and put it in backticks, never typed from memory, or write "Done outside the repository: <where>" for a step no push could do`,
        );
      }
    }
  }
}

if (failures.length > 0) {
  for (const f of failures) console.error(`  FAILED  ${f}`);
  process.exit(1);
}

console.log(
  `  ok  ${names.length} brief(s) name their date, list ${steps} step(s), and each of the ${done} done name the commit that did it`,
);
console.log("\n--- BRIEFS VERIFIED ---\n");
