/**
 * When a check may touch production, asked of the code that would touch it.
 *
 *   node scripts/check-quiet-window.mjs
 *
 * Two rules from 30 November 2026 (scripts/quiet-window.mjs says why):
 * the verify suite and the smoke sweeps do not run against production
 * between 7am and 7pm Mountain on a weekday unless the owner says so, and a
 * check that spends over a minute of database time is reported rather than
 * just run.
 *
 * The first half of this asks the rule's own arithmetic, which is where the
 * interesting mistake lives: a rule about the practice's morning that reads
 * the machine's clock refuses the evening and permits the morning, exactly
 * backwards, and would have passed every test written at the wrong hour. So
 * the clock is frozen and the answers are asserted at both ends of the day,
 * at both edges of the window, on a Saturday, and against two instants that
 * are the same hour in different zones.
 *
 * The second half runs the entry points themselves with that frozen clock
 * and credentials that go nowhere, and asserts that each one refuses *before*
 * it opens anything. Asserting that the source mentions the rule would pass
 * a gate written after the connection, which is no gate at all.
 *
 * And the other direction, which matters as much: nothing in prebuild may
 * ask this rule. prebuild runs inside the deployment, at whatever hour the
 * owner deploys, and a build refused for the time of day would make the
 * working day unshippable.
 */
import { spawnSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";

import {
  DB_TIME_BUDGET_MS,
  NIGHTLY_HOUR,
  PRACTICE_DAY,
  SAY_SO,
  WORK_ENDS,
  WORK_STARTS,
  inTheWorkingDay,
  isNightlyHour,
  mountainParts,
  refusal,
  spentLine,
} from "./quiet-window.mjs";

/** What a refusal for the hour of the day reads like, wherever it comes from. */
const CLOCK = /7pm|5pm|the practice is working/;

const problems = [];
const ok = (m) => console.log(`  ok  ${m}`);
const fail = (m) => problems.push(m);

const ROOT = new URL("../", import.meta.url);
const SCRIPTS = new URL("scripts/", ROOT);

// ── the rule's own arithmetic ────────────────────────────────

/** Mountain time is UTC-7 in November, so 17:00Z is 10:00 in the practice. */
const TUE_10_MT = "2026-12-01T17:00:00Z";
const TUE_10_UTC = "2026-12-01T10:00:00Z"; // 03:00 in the practice
const TUE_1930_MT = "2026-12-02T02:30:00Z";
const SAT_10_MT = "2026-12-05T17:00:00Z";
const TUE_0659_MT = "2026-12-01T13:59:00Z";
const TUE_0700_MT = "2026-12-01T14:00:00Z";
const TUE_1859_MT = "2026-12-02T01:59:00Z";
const TUE_1900_MT = "2026-12-02T02:00:00Z";

const at = (iso) => new Date(iso);

for (const [iso, shouldRefuse, what] of [
  [TUE_10_MT, true, "10:00 on a Tuesday in the practice"],
  [TUE_10_UTC, false, "10:00 UTC, which is 03:00 in the practice"],
  [TUE_1930_MT, false, "19:30 on a Tuesday"],
  [SAT_10_MT, false, "10:00 on a Saturday"],
  [TUE_0659_MT, false, "06:59, a minute before the practice opens"],
  [TUE_0700_MT, true, `${WORK_STARTS}:00, when the practice opens`],
  [TUE_1859_MT, true, "18:59, a minute before it closes"],
  [TUE_1900_MT, false, `${WORK_ENDS}:00, when it closes`],
]) {
  const said = refusal("the verify suite", at(iso), {});
  if (Boolean(said) !== shouldRefuse) {
    fail(
      `${what} should be ${shouldRefuse ? "refused" : "allowed"} and is not — ` +
        `inTheWorkingDay said ${inTheWorkingDay(at(iso))}`,
    );
  }
}
if (!problems.length) ok("the window is Mountain time, open at both edges and closed on a weekend");

// The clock is read where the practice is, whatever the machine thinks.
const parts = mountainParts(at(TUE_10_MT));
if (parts.clock !== "10:00" || parts.weekday !== "Tue") {
  fail(`17:00Z reads as ${parts.weekday} ${parts.clock} rather than Tue 10:00 in the practice`);
} else {
  ok("17:00Z reads as Tue 10:00 where the practice is");
}

/**
 * And asked again from where the sweeps actually run.
 *
 * This laptop is in Mountain time, so a rule that forgot to say which zone it
 * meant gives every right answer here and the wrong ones on the GitHub
 * runner, which thinks in UTC - the fault passed this check until it was
 * asked from UTC. So it is asked in a child process with TZ=UTC, at two
 * instants where the two zones disagree about whether the practice is open:
 * 13:00 UTC is 06:00 in the practice and must be allowed, 01:00 UTC is 18:00
 * the evening before and must be refused.
 */
{
  const asked = spawnSync(
    process.execPath,
    [
      "-e",
      `import("./scripts/quiet-window.mjs").then((m) => {
         const says = (iso) => Boolean(m.refusal("the verify suite", new Date(iso), {}));
         console.log(JSON.stringify({
           morning: says("2026-12-01T13:00:00Z"),
           evening: says("2026-12-02T01:00:00Z"),
           ten: says("2026-12-01T17:00:00Z"),
         }));
       });`,
    ],
    { cwd: new URL(".", ROOT), encoding: "utf8", timeout: 30_000, env: { ...process.env, TZ: "UTC" } },
  );
  let answers = null;
  try {
    answers = JSON.parse((asked.stdout ?? "").trim());
  } catch {
    fail(`the rule could not be asked from UTC: ${`${asked.stdout ?? ""}${asked.stderr ?? ""}`.trim().slice(0, 200)}`);
  }
  if (answers) {
    if (answers.morning) fail("asked from UTC, 06:00 in the practice is refused — the rule is reading the machine's clock");
    else if (!answers.evening) fail("asked from UTC, 18:00 in the practice is allowed — the rule is reading the machine's clock");
    else if (!answers.ten) fail("asked from UTC, 10:00 in the practice is allowed");
    else ok("the same answers from a machine in UTC, where the sweeps run");
  }
}

// The owner saying so passes it, and nothing else does.
const key = SAY_SO.split("=")[0];
if (refusal("the verify suite", at(TUE_10_MT), { [key]: "1" }) !== null) {
  fail(`${SAY_SO} does not get past the rule, so the owner cannot say so`);
} else if (refusal("the verify suite", at(TUE_10_MT), { SOMETHING_ELSE: "1" }) === null) {
  fail("an unrelated environment variable gets past the rule");
} else {
  ok(`${SAY_SO} gets past it and nothing else does`);
}

// The sentence has to name the next move, or it is an error nobody can act on.
// The thing refused is read back from the argument rather than written out
// again here: the first version named "the verify suite", which went on being
// asserted after the suite stopped asking the rule at all.
const WHO = "the smoke sweep";
const said = refusal(WHO, at(TUE_10_MT), {});
if (!said?.includes("7pm") || !said.includes(SAY_SO) || !said.includes(WHO)) {
  fail(`the refusal does not name the thing, the evening and the way past it: ${said}`);
} else {
  ok("the refusal names the thing refused, the evening, and the way past it");
}

// ── a minute of the database is reported ─────────────────────

if (spentLine("verify_x.sql", DB_TIME_BUDGET_MS - 1) !== null) {
  fail("a script just under the budget is reported, so every run would report something");
} else if (spentLine("verify_x.sql", DB_TIME_BUDGET_MS) === null) {
  fail(`a script at ${DB_TIME_BUDGET_MS / 1000}s of database time is not reported`);
} else {
  const line = spentLine("verify_x.sql", 74_000);
  if (!line.includes("74.0s") || !line.includes("verify_x.sql") || !line.includes("report")) {
    fail(`the spent line does not say what was spent on what: ${line}`);
  } else {
    ok(`over ${DB_TIME_BUDGET_MS / 1000}s of database time is reported, under it is not`);
  }
}

// ── the entry points refuse before they open anything ────────

/**
 * A frozen clock, handed to the child as a module rather than a test hook in
 * the rule itself: a rule with a "pretend it is the evening" switch in it is
 * a rule with a way around it.
 */
const frozen = (iso) =>
  "data:text/javascript," +
  encodeURIComponent(
    `const F = new Date(${JSON.stringify(iso)}).getTime();\n` +
      "const R = Date;\n" +
      "globalThis.Date = class extends R {\n" +
      "  constructor(...a) { if (a.length === 0) super(F); else super(...a); }\n" +
      "  static now() { return F; }\n" +
      "};\n",
  );

/** Credentials that resolve to nothing: whatever happens, it is not a connection. */
const NOWHERE = {
  SUPABASE_DB_HOST: "127.0.0.1",
  SUPABASE_DB_PORT: "1",
  SUPABASE_DB_PASSWORD: "nothing",
  SUPABASE_DB_USER: "nobody",
  SMOKE_BASE_URL: "http://127.0.0.1:1",
  SUPABASE_URL: "http://127.0.0.1:1",
  SUPABASE_ANON_KEY: "nothing",
};

function run(args, { iso, env = {}, stdin = "" }) {
  const r = spawnSync(
    process.execPath,
    ["--import", frozen(iso), "--experimental-strip-types", ...args],
    {
      cwd: new URL(".", ROOT),
      input: stdin,
      encoding: "utf8",
      timeout: 60_000,
      env: {
        ...process.env,
        ...NOWHERE,
        ZION_DAYTIME_OK: "",
        ZION_PUSH_ANYWAY: "",
        GITHUB_EVENT_NAME: "",
        ...env,
      },
    },
  );
  return { code: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

/**
 * Refused *by this rule*, and by nothing else.
 *
 * The first version of this asked whether the output contained "REFUSED",
 * which `ECONNREFUSED` satisfies - so every entry point that failed to reach
 * the database looked like an entry point obeying the rule, and the check
 * reported that the suite would never run at any hour. The rule's own
 * sentence is the only thing that means the rule.
 */
const REFUSED = (r) => r.out.includes("does not run against production in the working day");

// What still keeps the practice's day, and what no longer does.
//
// The suite's hours went on 18 December 2026 with the push's. These three did
// not, and the difference is what they cost: the sweeps walk every screen
// against production, and the two behaviour checks need two live connections
// or a real transaction. The suite builds fixtures and rolls them back.
for (const [label, args, extra] of [
  ["the hours race check", ["scripts/check-hours-race.mjs"], {}],
  ["the end-of-day check", ["scripts/check-end-of-day.mjs"], {}],
  ["the smoke sweep", ["scripts/smoke.mjs"], {}],
]) {
  const inside = run(args, { iso: TUE_10_MT, env: extra });
  if (!REFUSED(inside)) {
    fail(
      `${label} is not refused at 10:00 on a Tuesday — it exited ${inside.code} saying: ` +
        `${inside.out.trim().split("\n").slice(-1)[0]}`,
    );
    continue;
  }
  const evening = run(args, { iso: TUE_1930_MT, env: extra });
  if (REFUSED(evening)) {
    fail(`${label} is still refused at 19:30, so it would never run at all`);
    continue;
  }
  ok(`${label} refuses at 10:00 and goes ahead at 19:30`);
}

// And the suite is not held for the hour, at either end of the day.
//
// Asserted the opposite way round from the three above, and driven through the
// real entry points rather than the module, because the module answering
// correctly is not what the four-hour hold on 18 December was: the hold came
// from a script still asking.
for (const [label, args] of [
  ["the verify suite", ["scripts/verify-all.mjs"]],
  ["the verify suite through run-sql", ["scripts/run-sql.mjs", "supabase/verify_hours.sql"]],
]) {
  const held = [TUE_10_MT, TUE_1930_MT].filter((iso) => REFUSED(run(args, { iso, env: {} })));
  if (held.length > 0) {
    fail(`${label} is still refused for the hour at ${held.join(" and ")}`);
  } else {
    ok(`${label} is not refused for the hour, morning or evening`);
  }
}

// The owner saying so reaches an entry point that still asks, not just the
// module. It used to be asserted against the verify suite, which no longer has
// an hour to be let past, so it is asked of the sweep instead - the override
// has to reach something real or it is not an override.
const toldTo = run(["scripts/smoke.mjs"], { iso: TUE_10_MT, env: { ZION_DAYTIME_OK: "1" } });
if (REFUSED(toldTo)) {
  fail(`${SAY_SO} does not reach the smoke sweep, so the owner cannot say so`);
} else {
  ok(`${SAY_SO} reaches the smoke sweep`);
}

// A migration is deliberately not a sweep.
const migration = run(["scripts/run-sql.mjs", "supabase/migrations/0414_the_consent_step_opens_preferences.sql"], {
  iso: TUE_10_MT,
});
if (REFUSED(migration)) {
  fail("a migration is refused in the working day, which is not the rule the owner gave");
} else {
  ok("a migration still goes in during the working day");
}

/**
 * The sweep a deployment starts carries the push's consent; one started any
 * other way does not.
 *
 * Which event that is has to be read from the workflow rather than named
 * here, because naming it is the mistake this assertion exists to catch. The
 * first version of the gate let through `push`, and the first version of this
 * check asserted that `push` was let through and `schedule` refused - two
 * event names the workflow cannot fire. The deploy check is started by Vercel
 * reporting the deployment, so every real run would have been refused for the
 * hour: the one case the rule was written to let through.
 */
const WORKFLOW = new URL(".github/workflows/smoke.yml", ROOT);
const workflow = await readFile(WORKFLOW, "utf8");
const triggers = [];
{
  const lines = workflow.split(/\r?\n/);
  const start = lines.findIndex((l) => /^on:\s*$/.test(l));
  if (start === -1) {
    fail("smoke.yml has no on: block, so nothing can say which events start the sweep");
  } else {
    for (const line of lines.slice(start + 1)) {
      if (/^\S/.test(line)) break;
      const m = /^ {2}([a-z_]+):/.exec(line);
      if (m) triggers.push(m[1]);
    }
  }
}

const sweepSrc = await readFile(new URL("smoke.mjs", SCRIPTS), "utf8");
const trusted = /DEPLOY_STARTED_IT\s*=\s*"([a-z_]*)"/.exec(sweepSrc)?.[1];
if (!trusted) {
  fail("the sweep does not name the event it lets through, so this rule cannot be asked of it");
} else if (!triggers.includes(trusted)) {
  fail(
    `the sweep lets through "${trusted}", which smoke.yml cannot fire (it fires ${triggers.join(", ") || "nothing"}) — every deploy check in the window would be refused`,
  );
} else {
  ok(`the sweep lets through "${trusted}", which is one of the workflow's own triggers`);
}

for (const event of triggers) {
  const r = run(["scripts/smoke.mjs"], { iso: TUE_10_MT, env: { GITHUB_EVENT_NAME: event } });
  if (event === trusted) {
    if (REFUSED(r)) {
      fail(`a ${event} sweep is refused, so an override push would leave production unchecked`);
    } else {
      ok(`a ${event} sweep runs, because the push already asked`);
    }
  } else if (!REFUSED(r)) {
    fail(`a ${event} sweep is not refused in the working day`);
  } else {
    ok(`a ${event} sweep is refused`);
  }
}

const laptop = run(["scripts/smoke.mjs"], { iso: TUE_10_MT, env: { GITHUB_EVENT_NAME: "" } });
if (!REFUSED(laptop)) {
  fail("a sweep started from a laptop is not refused in the working day");
} else {
  ok("a sweep started from a laptop is refused");
}

// ── the push waits for the evening ───────────────────────────

/**
 * One push of main, as git writes it to pre-push: local ref, the sha being
 * pushed, remote ref, the sha the remote holds. All zeros in the *local* sha
 * is a deletion, which deploys nothing - the first version of this line had
 * the zeros in that position and the guard correctly said "nothing here
 * deploys", which would have passed whatever the hour.
 */
const MAIN = "refs/heads/main 1111111111111111111111111111111111111111 refs/heads/main 0000000000000000000000000000000000000000\n";

const dayPush = run(["scripts/wait-for-deploy.mjs", "--before-push"], { iso: TUE_10_MT, stdin: MAIN });
if (CLOCK.test(dayPush.out)) {
  fail(`a push to main is still refused for the hour of the day: ${dayPush.out.trim()}`);
} else {
  ok("a push to main in the working day is not refused for the hour");
}

const brokenPush = run(["scripts/wait-for-deploy.mjs", "--before-push"], {
  iso: TUE_10_MT,
  stdin: MAIN,
  env: { ZION_PUSH_ANYWAY: "1" },
});
if (brokenPush.code !== 0) {
  fail("ZION_PUSH_ANYWAY does not get a fix out in the working day, which is what it is for");
} else {
  ok("ZION_PUSH_ANYWAY still gets a fix out in the working day");
}

// ── and a push is not held for the hour at all ──────────

/**
 * A push is not refused for the hour of the day (owner, 18 December 2026).
 *
 * There were two windows here until that ruling - the practice's whole day
 * for a push carrying a migration, nine to five for a push of code - and
 * the interesting mistake was never the hours themselves but the choice
 * between them. The ruling took the choice and the wait together: a
 * migration is applied when it is ready, and a code push on a green suite
 * was any-hour already.
 *
 * So what is asserted below is the opposite of what was asserted here
 * before, and it is asserted rather than simply deleted, because a rule
 * that no longer exists is exactly the kind a later edit restores without
 * anybody meaning to. 17:30 stays the hour worth asking about: it is the one
 * hour the two old windows disagreed about, so a half-restored gate shows up
 * there first.
 */
const TUE_1730_MT = "2026-12-02T00:30:00Z";
const TUE_0000_MT = "2026-12-01T07:00:00Z";
const TUE_0100_MT = "2026-12-01T08:00:00Z";
const TUE_2300_MT = "2026-12-02T06:00:00Z";


// ── the nightly hour is the practice's midnight ──────────────

/**
 * The screen timing runs once a night rather than on every push (owner,
 * 9 December 2026), and GitHub's cron is UTC. The practice's midnight is
 * 07:00 UTC for part of the year and 06:00 for the rest, so the workflow asks
 * at both and the job asks which of the two it is standing in. Drop either
 * cron and the timing runs at one in the morning, or not at all, for half the
 * year — so both halves are asked for here, from the dates rather than from a
 * remembered offset.
 */
if (!isNightlyHour(at(TUE_0000_MT))) {
  fail("midnight in the practice does not read as the nightly hour");
} else if (isNightlyHour(at(TUE_0100_MT)) || isNightlyHour(at(TUE_2300_MT))) {
  fail("an hour either side of midnight also reads as the nightly hour, so the other cron would run too");
} else {
  ok(`the nightly hour is ${NIGHTLY_HOUR}:00 where the practice is`);
}

{
  const utcMidnight = (month, day) => {
    for (let hour = 0; hour < 24; hour += 1) {
      if (isNightlyHour(new Date(Date.UTC(2027, month, day, hour, 0, 0)))) return hour;
    }
    return null;
  };
  // January and July, which is both offsets without naming either.
  const needed = [...new Set([utcMidnight(0, 15), utcMidnight(6, 15)])].sort();
  const scheduled = [
    ...new Set(
      [...workflow.matchAll(/-\s*cron:\s*"(\d+)\s+(\d+)\s/g)]
        .filter((m) => m[1] === "0")
        .map((m) => Number(m[2])),
    ),
  ].sort();
  if (needed.some((h) => h === null)) {
    fail("no UTC hour reads as the practice's midnight, so the nightly rule cannot be scheduled at all");
  } else if (needed.join() !== scheduled.join()) {
    fail(
      `the practice's midnight is ${needed.join(" and ")}:00 UTC across the year and smoke.yml is scheduled at ` +
        `${scheduled.join(" and ") || "nothing"} — for part of the year the timing would run at the wrong hour or not at all`,
    );
  } else {
    ok(`the nightly run is scheduled at ${scheduled.join(" and ")}:00 UTC, which covers both offsets`);
  }
}

// ── and a push is not held for the hour, whatever it carries ──

/**
 * The arithmetic above no longer has a push window to get wrong, so the thing
 * that could come back is the *question*, and the only place it would come
 * back is the hook. Three real pushes out of this repository's own history,
 * each driven at both of the hours the old rule refused: a commit that
 * touched a migration, a commit that did not, and a pair of shas git cannot
 * resolve at all.
 *
 * The third is the one to watch. Under the old rule it got the longest wait
 * by design, because a question that could not be answered had not been
 * answered no - which makes it exactly what a half-finished removal leaves
 * behind.
 *
 * GitHub is pointed at a repository that does not exist, so the only thing
 * left that could refuse these is the clock.
 */
{
  const git = (args) => {
    const r = spawnSync("git", args, { cwd: new URL(".", ROOT), encoding: "utf8", timeout: 20_000 });
    return r.status === 0 ? String(r.stdout ?? "").trim() : "";
  };
  const touched = (sha) =>
    git(["diff", "--name-only", `${sha}^..${sha}`])
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
  const isMigration = (f) =>
    f.replace(/\\/g, "/").startsWith("supabase/migrations/") && f.toLowerCase().endsWith(".sql");

  const withMigration = git(["log", "-1", "--no-merges", "--format=%H", "--", "supabase/migrations"]);
  let withoutMigration = "";
  for (const sha of git(["log", "-40", "--no-merges", "--format=%H"]).split("\n").filter(Boolean)) {
    const paths = touched(sha);
    if (paths.length && !paths.some(isMigration)) {
      withoutMigration = sha;
      break;
    }
  }

  const asPush = (local, remote) => `refs/heads/main ${local} refs/heads/main ${remote}\n`;
  const away = { ZION_REPO: "frweah/there-is-no-such-repository" };

  if (!withMigration || !withoutMigration) {
    fail("this repository has no commit of each kind, so the push could not be driven at all");
  } else {
    const held = [];
    for (const [stdin, what] of [
      [asPush(withMigration, `${withMigration}^`), "carrying a migration"],
      [asPush(withoutMigration, `${withoutMigration}^`), "of code"],
      [asPush("1".repeat(40), "0".repeat(40)), "nothing can read"],
    ]) {
      for (const [iso, hour] of [
        [TUE_10_MT, "10:00"],
        [TUE_1730_MT, "17:30"],
      ]) {
        const said = run(["scripts/wait-for-deploy.mjs", "--before-push"], { iso, stdin, env: away });
        if (CLOCK.test(said.out)) held.push(`a push ${what} is refused at ${hour} for the hour of the day`);
      }
    }
    if (held.length) fail(held.join("; "));
    else ok("a push goes out at 10:00 and at 17:30, carrying a migration or not or unreadable");
  }
}

// ── and nothing in prebuild asks the rule ────────────────────

const pkg = JSON.parse(await readFile(new URL("package.json", ROOT), "utf8"));
const prebuild = pkg.scripts?.prebuild ?? "";
const named = [...new Set((prebuild.match(/scripts\/[a-z0-9-]+\.mjs/g) ?? []).map((n) => n.replace("scripts/", "")))];

const gatedInPrebuild = [];
for (const name of named) {
  if (name === "check-quiet-window.mjs") continue;
  const src = await readFile(new URL(name, SCRIPTS), "utf8").catch(() => "");
  if (src.includes("refuseIfWorkingDay(")) gatedInPrebuild.push(name);
}
if (gatedInPrebuild.length) {
  fail(
    `prebuild runs ${gatedInPrebuild.join(", ")}, which refuse for the hour of the day — ` +
      "a build happens inside the deployment and would fail every daytime deploy",
  );
} else {
  ok(`none of prebuild's ${named.length} checks refuses for the hour of the day`);
}

/**
 * And the indirect way a build gets refused for the hour of the day.
 *
 * prebuild does not have to *ask* the rule to be broken by it: it only has to
 * run something that does. `check-push-guard` drives
 * `wait-for-deploy --before-push`, and the moment that path learned the rule,
 * three of its assertions came back about 13:56 on a Monday rather than about
 * a deploy check in flight - so every build in the working day failed. It
 * passes ZION_DAYTIME_OK to its children now, and this is the question that
 * found it: every prebuild check that starts a gated entry point has to pass
 * with the clock inside the window.
 */
const GATED = [
  "wait-for-deploy.mjs",
  "verify-all.mjs",
  "run-sql.mjs",
  "smoke.mjs",
  "check-hours-race.mjs",
  "check-end-of-day.mjs",
];
let drivers = 0;
for (const name of named) {
  if (name === "check-quiet-window.mjs") continue;
  const src = await readFile(new URL(name, SCRIPTS), "utf8").catch(() => "");
  const spawns = /\bspawnSync\b|\bspawn\(|\bexecFileSync\b|\bexecSync\b/.test(src);
  if (!spawns || !GATED.some((g) => src.includes(g))) continue;
  drivers += 1;
  const strip = src.includes("--experimental-strip-types") ? [] : [];
  const r = run([`scripts/${name}`, ...strip], { iso: TUE_10_MT });
  if (REFUSED(r) || r.code !== 0) {
    fail(
      `${name} runs in prebuild and starts a gated entry point, and at 10:00 on a Tuesday it ` +
        `exits ${r.code} — a build in the working day would fail: ${r.out.trim().split("\n").slice(-1)[0]}`,
    );
  }
}
ok(`${drivers} prebuild check${drivers === 1 ? "" : "s"} that start a gated entry point still pass at 10:00`);

// The module is where the rule lives, so a second copy of the hours is a
// second rule waiting to disagree with it.
const elsewhere = [];
for (const name of (await readdir(SCRIPTS)).filter((n) => n.endsWith(".mjs"))) {
  if (name === "quiet-window.mjs" || name === "check-quiet-window.mjs") continue;
  const src = await readFile(new URL(name, SCRIPTS), "utf8");
  if (
    /\b(7am|19\s*&&|WORK_STARTS\s*=|WORK_ENDS\s*=|NIGHTLY_HOUR\s*=)/.test(src)
  ) {
    elsewhere.push(name);
  }
}
if (elsewhere.length) {
  fail(`${elsewhere.join(", ")} names the working day itself rather than asking quiet-window.mjs`);
} else {
  ok("the hours are named in one place");
}

/**
 * The clock command says what waits, and what waits is read off the callers.
 *
 * `now.mjs` is what CLAUDE.md tells anybody to run before writing a sentence
 * about the practice's clock, so a false sentence in it is the most expensive
 * kind. It was written on 18 December, the evening the suite's own hours were
 * deleted, and it went on naming the verify suite as a thing that waits until
 * 7pm - said at 14:49 on 21 December to an agent that had run the whole suite
 * at 14:40. Nothing caught it, because every assertion above asks the entry
 * points what they DO and this was a claim about them.
 *
 * So the roster is derived rather than listed: whatever each script passes to
 * `refuseIfWorkingDay` is what genuinely waits, and `now.mjs` has to name
 * exactly those. A script that stops asking drops out of the list and the
 * sentence fails until it is rewritten, which is the opposite of what happened
 * here.
 */
const waiters = [];
for (const name of (await readdir(SCRIPTS)).filter((n) => n.endsWith(".mjs"))) {
  if (name === "quiet-window.mjs" || name === "check-quiet-window.mjs" || name === "now.mjs") continue;
  const src = await readFile(new URL(name, SCRIPTS), "utf8");
  // Code only. `verify-all.mjs` carries a comment quoting the
  // `refuseIfWorkingDay("the verify suite")` it deleted on 18 December, and a
  // scan that counts it puts the suite straight back on the roster - the note
  // recording a rule's death reviving the rule.
  for (const m of src.matchAll(/^(?!\s*(?:\/\/|\*)).*refuseIfWorkingDay\(\s*"([^"]+)"/gm)) {
    waiters.push(m[1]);
  }
}
if (!waiters.length) {
  fail("nothing asks the working-day rule any more, so the clock command has nothing true to say");
} else {
  const day = run(["scripts/now.mjs"], { iso: TUE_10_MT });
  const eve = run(["scripts/now.mjs"], { iso: TUE_1930_MT });
  const both = `${day.out}\n${eve.out}`;

  if (day.code !== 0 || eve.code !== 0) {
    fail(`the clock command does not run: ${both.trim().slice(0, 200)}`);
  } else {
    const missing = waiters.filter((w) => !day.out.includes(w));
    if (missing.length) {
      fail(`the clock command does not name ${missing.join(", ")}, which still asks the rule`);
    } else {
      ok(`the clock command names all ${waiters.length} callers that still wait`);
    }

    // The specific lie, in either order, and only within one sentence - the
    // file is allowed to say the suite does NOT wait, which is the true half.
    const lies = /verify suite[^.]*\bwaits?\b|\bwaits?\b[^.]*verify suite/i;
    if (lies.test(both)) {
      fail("the clock command still says the verify suite waits for the hour");
    } else if (!/verify suite does not ask the hour/i.test(day.out)) {
      fail("the clock command does not say that the verify suite is free of the hour");
    } else {
      ok("the clock command says the suite is free of the hour, at both ends of the day");
    }

    if (!REFUSED(day) || REFUSED(eve)) {
      fail("the clock command does not report the real refusal at 10:00 and its absence at 19:30");
    } else {
      ok("and it reports a sweep's own refusal, from the rule rather than a second copy of it");
    }
  }
}

console.log("");
for (const p of problems) console.error(`  FAILED  ${p}`);
process.exit(problems.length ? 1 : 0);
