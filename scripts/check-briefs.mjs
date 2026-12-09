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
      if (!SHA.test(item.text)) {
        failures.push(
          `${name}:${item.n} is marked done and names no commit — resolve the sha and put it in backticks, never typed from memory`,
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
