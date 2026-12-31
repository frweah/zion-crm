/**
 * One shared helper, and every check says its pass through it.
 *
 *   node scripts/check-says.mjs
 *   (also runs before every build)
 *
 * Ruling 2 of 30 December 2026: the convention is the root, so it goes first.
 * Not for tidiness - because a pass line that names what was asked, emitted
 * the same way everywhere, makes the next check loud by construction rather
 * than by whoever writes it remembering. The argument was that this
 * repository could not measure itself by reading itself: counting what its
 * checks say when they pass was attempted six times and got five different
 * wrong answers, each caught only by a file whose answer was known first.
 *
 * What it asks:
 *
 *   1. The helper's own contract, by running it with the fault put back. A
 *      group that asked nothing must fail; a false claim must fail; a group
 *      that threw must fail; a group that passed must print exactly one line
 *      and say how many things it asked. Every one of those is this check's
 *      reason to exist, so none of them is taken on trust.
 *   2. Both runners install the SQL half. `run-sql.mjs` and `verify-all.mjs`
 *      each read supabase/_says.sql into pg_temp before the first script. A
 *      helper only one of them installs is a helper that works depending on
 *      which command you typed.
 *   3. The suite carries what its scripts say. verify-all.mjs had no notice
 *      handler at all, so the whole of 206 scripts' evidence was discarded and
 *      a run that asked nothing read exactly like a run that asked 2,416
 *      questions. It counts them now, and names any script that passed
 *      without saying a word.
 *   4. No half-conversion. A check importing says.mjs must not also keep its
 *      own `ok()`: two conventions in one file is the state this was written
 *      to end, not a step towards ending it.
 *
 * What it does NOT yet ask is the whole of ruling 2 - that EVERY check reports
 * through the helper. 82 of the 108 still define their own `ok()` and 13 say
 * nothing at all when they pass, so a check asserting the destination today
 * would fail 95 files and be turned off within the hour, which is what
 * happened to the text half of check-new-object-grants. The count is printed
 * on every build instead, so the distance left is in the log rather than in
 * somebody's memory, and each conversion under ruling 4 shortens it.
 */
import { readFile, readdir } from "node:fs/promises";

import { withoutComments } from "./copy-text.mjs";
import { reporting, PASS, FAIL } from "./says.mjs";

const ROOT = new URL("../", import.meta.url);

/*
 * Read with the comments taken out, which is not fussiness.
 *
 * The first version of this check asked whether the suite's source mentioned
 * `client.on("notice"` and whether each runner's mentioned `_says.sql`. Both
 * faults were put back - the handler commented out, the install replaced with
 * `select 1` - and both passed, because the commented-out handler still
 * contains the words `client.on("notice"` and run-sql's install sits under a
 * comment that names the file it reads. A check that reads a comment as code
 * passes exactly the change it was written to catch, and this one did, twice,
 * in one run.
 *
 * `--` on its own line for SQL, because withoutComments only knows JavaScript.
 */
const read = async (p) => {
  const src = await readFile(new URL(p, ROOT), "utf8");
  return p.endsWith(".sql") ? src.replace(/^\s*--.*$/gm, "") : withoutComments(src);
};

/*
 * Read up front, because a group body is synchronous on purpose: the helper
 * counts the asks a group made, and an async body would let the group return
 * before its asks had run and report a count of zero.
 */
const sources = new Map();
for (const path of ["supabase/_says.sql", "scripts/run-sql.mjs", "scripts/verify-all.mjs", "scripts/says.mjs"]) {
  sources.set(path, await read(path));
}
const file = (path) => sources.get(path) ?? "";

/** Every check script, so the rule is asked of the roster the directory holds. */
const checks = [];
for (const name of (await readdir(new URL("scripts/", ROOT))).filter((n) => /^check-.*\.mjs$/.test(n)).sort()) {
  checks.push([name, await read(`scripts/${name}`)]);
}

const say = reporting("the pass line is said one way");

/** The same, for a body that has to be awaited. */
async function capturedAsync(body) {
  const lines = [];
  const real = console.log;
  console.log = (...args) => lines.push(args.join(" "));
  try {
    const code = await body();
    return { lines, code };
  } finally {
    console.log = real;
  }
}

/** Runs a body with console.log captured, so the helper can be asked what it printed. */
function captured(body) {
  const lines = [];
  const real = console.log;
  console.log = (...args) => lines.push(args.join(" "));
  try {
    const code = body();
    return { lines, code };
  } finally {
    console.log = real;
  }
}

say.asks("the helper refuses a group that asked nothing", (asked) => {
  /*
   * The fault this whole thing exists for. check-retry carried 86 failure
   * paths behind one pass line, and that line was equally true of a run whose
   * guard returned before asking any of them.
   */
  const { lines, code } = captured(() => {
    const probe = reporting("a probe");
    probe.asks("a group that returns early", () => {});
    return probe.done();
  });
  asked("it exits non-zero", code === 1, () => `it exited ${code}`);
  asked(
    "it says the group asked nothing",
    lines.some((l) => l.startsWith(FAIL) && l.includes("nothing was asked")),
    () => `what it printed was ${JSON.stringify(lines)}`,
  );
  asked(
    "and it prints no pass line for that group",
    !lines.some((l) => l.startsWith(PASS)),
    () => `it printed ${JSON.stringify(lines.filter((l) => l.startsWith(PASS)))}`,
  );
});

say.asks("the helper refuses a false claim", (asked) => {
  const { lines, code } = captured(() => {
    const probe = reporting("a probe");
    probe.asks("a group with one claim that does not hold", (ask) => {
      ask("the thing holds", true);
      ask("the other thing holds", false, "it did not hold");
      ask("a third thing holds", true);
    });
    return probe.done();
  });
  asked("it exits non-zero", code === 1, () => `it exited ${code}`);
  asked(
    "it names the claim and what went wrong",
    lines.some((l) => l.startsWith(FAIL) && l.includes("the other thing holds — it did not hold")),
    () => `what it printed was ${JSON.stringify(lines)}`,
  );
  asked(
    "and the group gets no pass line, though two of its three claims held",
    !lines.some((l) => l.startsWith(PASS)),
    () => `it printed ${JSON.stringify(lines.filter((l) => l.startsWith(PASS)))}`,
  );
});

say.asks("the helper refuses a claim it could not evaluate", (asked) => {
  /*
   * `not null` is null, which is not true (22 December 2026). A claim whose
   * truth came back null or undefined is a question that was not answered, and
   * a helper that reads it as yes is the same fault as a gate that does.
   */
  for (const unanswerable of [null, undefined, "yes", 1]) {
    const { code } = captured(() => {
      const probe = reporting("a probe");
      probe.asks("a group", (ask) => ask("a claim", unanswerable));
      return probe.done();
    });
    asked(`a claim answering ${JSON.stringify(unanswerable)} fails`, code === 1, () => `it exited ${code}`);
  }
});

say.asks("the helper refuses a group that threw", (asked) => {
  const { lines, code } = captured(() => {
    const probe = reporting("a probe");
    probe.asks("a group whose body breaks", () => {
      throw new Error("the file moved");
    });
    return probe.done();
  });
  asked("it exits non-zero", code === 1, () => `it exited ${code}`);
  asked(
    "it says the group itself failed, rather than throwing a stack trace",
    lines.some((l) => l.includes("the group itself failed: the file moved")),
    () => `what it printed was ${JSON.stringify(lines)}`,
  );
});

say.asks("a group that passed says what it asked and how much", (asked) => {
  const { lines, code } = captured(() => {
    const probe = reporting("a probe");
    probe.asks("every door carries the marker", (ask) => {
      ask("one", true);
      ask("two", true);
      ask("three", true);
    });
    return probe.done();
  });
  asked("it exits zero", code === 0, () => `it exited ${code}`);
  const passes = lines.filter((l) => l.startsWith(PASS));
  asked("it prints exactly one pass line for the group", passes.length === 1, () => `it printed ${passes.length}`);
  asked(
    "which names what was asked and counts it",
    passes[0] === `${PASS}every door carries the marker — 3 asked`,
    () => `the line was ${JSON.stringify(passes[0])}`,
  );
});

await say.asks("an async group is awaited, and a forgotten await fails loudly", async (asked) => {
  /*
   * check-retry drives the real retry loop, which is async. A group body that
   * returns a promise has to be awaited before its asks are counted, or a
   * correct group reads as an empty one. This group is itself async, which is
   * the same path under test - and if `asks` did not await, this check's own
   * count would come out wrong.
   */
  const shape = await capturedAsync(async () => {
    const probe = reporting("a probe");
    const returned = probe.asks("an async group", async (ask) => {
      await Promise.resolve();
      ask("the thing holds", true);
    });
    const thenable = typeof returned?.then === "function";
    await returned;
    return thenable;
  });
  asked("asks() returns a promise for an async body", shape.code === true);

  const run = await capturedAsync(async () => {
    const probe = reporting("a probe");
    await probe.asks("an async group", async (ask) => {
      await Promise.resolve();
      ask("the thing holds", true);
      ask("the other thing holds", true);
    });
    return probe.done();
  });
  asked("an awaited async group passes", run.code === 0, () => `it exited ${run.code}`);
  asked(
    "with both of its asks counted",
    run.lines.some((l) => l === `${PASS}an async group — 2 asked`),
    () => `what it printed was ${JSON.stringify(run.lines)}`,
  );

  const thrown = await capturedAsync(async () => {
    const probe = reporting("a probe");
    await probe.asks("an async group that rejects", async () => {
      await Promise.resolve();
      throw new Error("the fetch failed");
    });
    return probe.done();
  });
  asked("a rejected async group fails", thrown.code === 1, () => `it exited ${thrown.code}`);
  asked(
    "and says the group itself failed rather than rejecting unhandled",
    thrown.lines.some((l) => l.includes("the group itself failed: the fetch failed")),
    () => `what it printed was ${JSON.stringify(thrown.lines)}`,
  );

  const forgotten = await capturedAsync(async () => {
    const probe = reporting("a probe");
    // No await, on purpose. The group's own pass line would otherwise land on
    // the real console after the capture was released, which is how two probe
    // lines got into this check's own output the first time it ran.
    probe.asks("an async group nobody awaited", async (ask) => {
      await Promise.resolve();
      ask("the thing holds", true);
    });
    const code = probe.done();
    await new Promise((resolve) => setTimeout(resolve, 0));
    return code;
  });
  asked(
    "a forgotten await fails rather than passing",
    forgotten.code === 1,
    () => `it exited ${forgotten.code} after printing ${JSON.stringify(forgotten.lines)}`,
  );
  asked(
    "and says no group asked anything",
    forgotten.lines.some((l) => l.includes("no group asked anything at all")),
    () => `what it printed was ${JSON.stringify(forgotten.lines)}`,
  );
});

say.asks("both runners install the SQL half", (asked) => {
  const helper = file("supabase/_says.sql");
  asked("supabase/_says.sql defines pg_temp.asked", /create or replace function pg_temp\.asked\b/.test(helper));
  asked("and pg_temp.says", /create or replace function pg_temp\.says\b/.test(helper));
  asked(
    "pg_temp, so it leaves no object in public to get the grants wrong on",
    !/create or replace function public\./i.test(helper),
  );
  asked(
    "a claim it could not evaluate is refused there too",
    /coalesce\(truth, false\)/.test(helper),
    "pg_temp.asked reads a null claim as true, which is the gate bug written into a helper",
  );
  for (const runner of ["scripts/run-sql.mjs", "scripts/verify-all.mjs"]) {
    asked(
      `${runner} installs it`,
      /client\.query\(await readFile\(new URL\("[^"]*_says\.sql"/.test(file(runner)),
      `${runner} never reads supabase/_says.sql into the session`,
    );
  }
});

say.asks("the suite carries what its scripts say", (asked) => {
  const suite = file("scripts/verify-all.mjs");
  asked(
    "verify-all listens for notices and keeps them",
    /client\.on\("notice",\s*\(n\)\s*=>\s*said\.push/.test(suite),
    "the suite drops every word its scripts say, which is how 206 scripts came to be worth one `ok` apiece",
  );
  asked("it counts what each script said", /said\.length/.test(suite));
  asked("it prints them when a script fails", /for \(const line of f\.said\)/.test(suite));
  asked("and names a script that passed saying nothing", /said nothing when it passed/.test(suite));
  asked("--loud prints all of it", /--loud/.test(suite));
});

say.asks("no check keeps two conventions", (asked) => {
  /*
   * A file that imports the helper and keeps its own `ok()` has two ways of
   * saying the same thing, which is the state this was written to end rather
   * than a step towards ending it.
   */
  const converted = checks.filter(([, src]) => /from "\.\/says\.mjs"/.test(src));
  asked("at least one check reports through the helper", converted.length > 0);
  for (const [name, src] of converted) {
    /*
     * The question is whether the file emits a pass line of its own, not
     * whether it has a binding called `ok`. The first version asked the
     * latter and failed `check-retry` for `const ok = { ok: true, body: … }`,
     * which is a fixture standing for a screen that opened — the file was
     * correct and the check was wrong, which is this repository's most
     * frequent mistake asked of itself.
     */
    asked(
      `${name} prints no pass line of its own`,
      !new RegExp(String.raw`console\.(log|error)\(\s*[\`"']\s{0,2}ok[\s:]`).test(src),
      `${name} imports says.mjs and still writes its own pass line`,
    );
    asked(
      `${name} exits through say.done()`,
      /process\.exit\(say\.done\(\)\)/.test(src),
      `${name} imports says.mjs and decides its own exit code, so a failure it found may not fail the build`,
    );
  }
  /*
   * The conversion count, printed rather than asserted - and nothing else.
   *
   * Converting every check is explicitly not the work (owner, 30 December
   * 2026, ruling 5): the defect is silence and many-assertions-behind-one-line,
   * not non-uniformity, and a check that prints a line per assertion group is
   * not broken for defining its own `ok()`.
   *
   * Two numbers were tried here and both were wrong, which is why only this one
   * is left. The first said "13 say nothing at all when they pass" - false,
   * from looking for one prefix, `  ok  `, when thirteen checks print their
   * pass in another shape, `check-the-sorting: ok (17 shapes, ...)`. Run, all
   * 109 speak. The second named the file with the most failure paths behind one
   * reporter, and named `check-nav`: 74 paths, and 33 pass lines, a ratio of
   * 2.2 and the best-behaved large check in the repository. The number that
   * would be worth printing is the ratio, and the ratio needs the pass lines
   * counted by RUNNING each check, which prebuild cannot do. A static count of
   * them disagrees with the real one on five of the 109.
   *
   * So the threshold is measured by hand, when it is asked for, and recorded
   * where a measurement belongs. A number printed on every build is worse than
   * no number when it is wrong, because it gets quoted - and both of these
   * were, to the owner, as the size of the work.
   */
  console.log(`        ${converted.length} of ${checks.length} checks report through the helper`);
});

process.exit(say.done());
