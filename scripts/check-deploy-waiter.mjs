/*
 * The deploy watcher tells its three kinds of silence apart.
 *
 * `wait-for-deploy.mjs` used to answer "no check run for it appeared in time"
 * to three different questions - nothing started, the run is still going, and
 * GitHub has never heard of this sha - and exited 3 for all of them. Twice on
 * 30 December 2026 it printed that line directly after printing "checks
 * in_progress/running" about the same commit. The owner's ruling: a check
 * reporting its blindness as the answer "no" is the dangerous shape, because we
 * were using this answer to decide whether to push, and a green misread as a
 * red rolls production back for nothing.
 *
 * Every state below is driven through the REAL script with GitHub and the site
 * both stubbed, so what is asserted is what the script prints and the code it
 * exits with - never the presence of a word in its source. The faults were put
 * back one at a time, including the original single message, and each one fails
 * here.
 */
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { reporting } from "./says.mjs";

const say = reporting("the watcher's three silences");
const root = fileURLToPath(new URL("../", import.meta.url));
const SHA = "f2252f5dfe59b50b44fb09d3cdeffcb5661d1055";

/*
 * The stub answers three endpoints differently, because the script asks three
 * questions and the whole point is that it tells their answers apart:
 *   /api/version     - what the site is serving
 *   /actions/runs    - the workflow runs
 *   /commits/<sha>   - whether GitHub has the commit at all
 */
const stub = path.join(tmpdir(), `zion-waiter-stub-${process.pid}.mjs`);
writeFileSync(
  stub,
  [
    "const world = JSON.parse(process.env.ZION_STUB_WORLD);",
    "globalThis.fetch = async (url) => {",
    "  const u = String(url);",
    "  if (u.includes('/api/version')) {",
    "    return new Response(JSON.stringify({ commit: world.serving }), { status: 200 });",
    "  }",
    "  if (u.includes('/actions/runs')) {",
    "    if (world.runsStatus) return new Response('{}', { status: world.runsStatus });",
    "    return new Response(JSON.stringify({ workflow_runs: world.runs }), { status: 200 });",
    "  }",
    "  if (u.includes('/commits/')) {",
    "    return new Response('{}', { status: world.commitStatus ?? 200 });",
    "  }",
    "  throw new Error(`the fixture was asked for ${u}`);",
    "};",
  ].join("\n"),
);

/** Drive the real script against one stubbed world. */
const watch = (world) => {
  const said = spawnSync(
    process.execPath,
    ["--import", pathToFileURL(stub).href, path.join("scripts", "wait-for-deploy.mjs"), SHA.slice(0, 7)],
    {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        ZION_STUB_WORLD: JSON.stringify(world),
        // A short deadline, or every fixture below waits the real
        // twenty-five minutes to tell us how it gave up.
        ZION_WATCH_SECONDS: "0.2",
      },
      timeout: 120000,
    },
  );
  /*
   * The verdict is kept apart from the progress. The watch prints a line per
   * change to stdout while it waits - "live  checks not started" - and those
   * are IDENTICAL for a commit with no run and for a sha GitHub does not have,
   * correctly, because nothing is known about either until the end. The first
   * version of the group below compared those lines and failed a working
   * script: the states it was asserting are told apart by the verdict, which
   * goes to stderr, and reading the wrong stream made two right answers look
   * like one wrong one.
   */
  return {
    code: said.status,
    out: `${said.stdout ?? ""}${said.stderr ?? ""}`,
    verdict: (said.stderr ?? "").split("\n").find((l) => l.trim())?.trim() ?? "",
  };
};

const RUNNING = [{ head_sha: SHA, status: "in_progress", conclusion: null, html_url: "https://example.invalid/run/1" }];
const PASSED = [{ head_sha: SHA, status: "completed", conclusion: "success", html_url: "https://example.invalid/run/1" }];

say.asks("a commit whose checks had not finished is not reported as unchecked", (asked) => {
  const { code, out } = watch({ serving: SHA, runs: RUNNING });
  asked("it is not called a run that never appeared", !/never|no check run|not started/i.test(out), () => out.trim());
  asked("it says the checks had not finished", /had not finished/.test(out), () => out.trim());
  asked("it says that is not a verdict", /not a verdict/i.test(out));
  asked("it names the run", out.includes("https://example.invalid/run/1"));
  asked("and exits 4, not 3", code === 4, () => `it exited ${code}`);
});

say.asks("a commit with no run at all says exactly that", (asked) => {
  const { code, out } = watch({ serving: SHA, runs: [] });
  asked("it says nothing has started checking it", /nothing has started checking/.test(out), () => out.trim());
  asked("it does not claim the checks are running", !/had not finished/.test(out));
  asked("it does not blame the hash", !/does not have/.test(out), () => out.trim());
  asked("and exits 3", code === 3, () => `it exited ${code}`);
});

say.asks("a sha GitHub does not have is named as such, not as an unchecked commit", (asked) => {
  const { code, out } = watch({ serving: SHA, runs: [], commitStatus: 404 });
  asked("it says GitHub does not have the commit", /does not have/.test(out), () => out.trim());
  asked("it says no check will ever run on it", /will ever run/.test(out));
  asked("it says to resolve the hash rather than type it", /rev-parse/.test(out));
  asked("it does not report it as merely unchecked", !/nothing has started checking/.test(out), () => out.trim());
  asked("and exits 5", code === 5, () => `it exited ${code}`);
});

say.asks("checks that could not be read are not reported as checks that do not exist", (asked) => {
  const { code, out } = watch({ serving: SHA, runs: [], runsStatus: 403 });
  asked("it says they were never read", /never read/.test(out), () => out.trim());
  asked("it says nothing is known either way", /either way/.test(out));
  asked("it does not claim no run exists", !/nothing has started checking/.test(out));
  asked("and exits 6", code === 6, () => `it exited ${code}`);
});

say.asks("the four silences are four different messages and four different codes", (asked) => {
  const worlds = [
    ["still running", { serving: SHA, runs: RUNNING }],
    ["no run", { serving: SHA, runs: [] }],
    ["unknown sha", { serving: SHA, runs: [], commitStatus: 404 }],
    ["could not read", { serving: SHA, runs: [], runsStatus: 403 }],
  ];
  const seen = worlds.map(([what, world]) => ({ what, ...watch(world) }));
  const codes = new Set(seen.map((s) => s.code));
  asked(
    "every state has its own exit code",
    codes.size === worlds.length,
    () => `${codes.size} codes for ${worlds.length} states: ${seen.map((s) => `${s.what}=${s.code}`).join(", ")}`,
  );
  // The verdict's own first line, not the whole of it: the body carries a URL
  // and a next step, and two states could share those while still differing.
  const heads = seen.map((s) => s.verdict);
  asked(
    "and its own verdict",
    new Set(heads).size === worlds.length,
    () => `${new Set(heads).size} distinct first lines: ${JSON.stringify(heads)}`,
  );
  asked(
    "none of which is the old one-size message",
    !heads.some((h) => /no check run for it appeared in time/.test(h)),
    () => JSON.stringify(heads),
  );
});

say.asks("a verdict still arrives as a verdict", (asked) => {
  const { code, out } = watch({ serving: SHA, runs: PASSED });
  asked("a passing run exits 0", code === 0, () => `it exited ${code}: ${out.trim()}`);
  asked("and says so", /IS LIVE AND ITS CHECKS PASSED/.test(out), () => out.trim());
  const failed = watch({
    serving: SHA,
    runs: [{ head_sha: SHA, status: "completed", conclusion: "failure", html_url: "https://example.invalid/run/2" }],
  });
  asked("a failing run exits 1", failed.code === 1, () => `it exited ${failed.code}`);
  asked("and is not called a silence", !/UNREAD|NOT STARTED|RUNNING/.test(failed.out), () => failed.out.trim());
});

say.asks("a commit that never went live is still its own answer", (asked) => {
  const { code, out } = watch({ serving: "0000000000000000000000000000000000000000", runs: [] });
  asked("it says the commit did not go live", /did not go live/.test(out), () => out.trim());
  asked("and exits 2", code === 2, () => `it exited ${code}`);
});

process.exit(say.done());
