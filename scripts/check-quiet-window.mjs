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
  PUSH_DAY,
  PUSH_ENDS,
  PUSH_STARTS,
  SAY_SO,
  WORK_ENDS,
  WORK_STARTS,
  inTheWorkingDay,
  isNightlyHour,
  mountainParts,
  refusal,
  spentLine,
  windowFor,
  windowForPush,
} from "./quiet-window.mjs";
import { MIGRATIONS, carriesMigration } from "./push-guard.mjs";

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
const said = refusal("the verify suite", at(TUE_10_MT), {});
if (!said?.includes("7pm") || !said.includes(SAY_SO) || !said.includes("the verify suite")) {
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

for (const [label, args, extra] of [
  ["the verify suite", ["scripts/verify-all.mjs"], {}],
  ["the verify suite through run-sql", ["scripts/run-sql.mjs", "supabase/verify_hours.sql"], {}],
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

// The owner saying so reaches the entry point, not just the module.
const toldTo = run(["scripts/verify-all.mjs"], { iso: TUE_10_MT, env: { ZION_DAYTIME_OK: "1" } });
if (REFUSED(toldTo)) {
  fail(`${SAY_SO} does not reach the verify suite, so the owner cannot say so`);
} else {
  ok(`${SAY_SO} reaches the verify suite`);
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
if (dayPush.code === 0) {
  fail("a push to main in the working day is allowed, so it would start a sweep on the practice");
} else if (!dayPush.out.includes("7pm")) {
  fail(`a daytime push is refused but not for the hour: ${dayPush.out.trim()}`);
} else {
  ok("a push to main in the working day waits for the evening");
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

// ── the narrow window, and what decides which one ────────────

/**
 * A push that carries no migration waits until five rather than seven (owner,
 * 9 December 2026), and one that carries a migration still waits for seven.
 *
 * Two windows is a new way to be wrong: the hours can both be right and the
 * *choice* between them wrong, and nothing above this would notice. So after
 * the narrow window's own edges, each window is asked about the one hour that
 * tells them apart - 17:30, which the practice's day refuses and the push's
 * day allows. Collapse the two into one, in either direction, and one of
 * those two assertions fails.
 */
const TUE_0859_MT = "2026-12-01T15:59:00Z";
const TUE_0900_MT = "2026-12-01T16:00:00Z";
const TUE_1659_MT = "2026-12-01T23:59:00Z";
const TUE_1700_MT = "2026-12-02T00:00:00Z";
const TUE_1730_MT = "2026-12-02T00:30:00Z";
const TUE_0000_MT = "2026-12-01T07:00:00Z";
const TUE_0100_MT = "2026-12-01T08:00:00Z";
const TUE_2300_MT = "2026-12-02T06:00:00Z";

{
  const edges = [];
  for (const [iso, shouldRefuse, what] of [
    [TUE_0859_MT, false, "08:59, a minute before the narrow window opens"],
    [TUE_0900_MT, true, `${PUSH_STARTS}:00, when it opens`],
    [TUE_1659_MT, true, "16:59, a minute before it closes"],
    [TUE_1700_MT, false, `${PUSH_ENDS}:00, when it closes`],
    [SAT_10_MT, false, "10:00 on a Saturday"],
  ]) {
    const said = refusal("this push", at(iso), {}, PUSH_DAY);
    if (Boolean(said) !== shouldRefuse) {
      edges.push(`${what} should be ${shouldRefuse ? "refused" : "allowed"} and is not`);
    }
  }
  if (edges.length) fail(`for a push carrying no migration: ${edges.join("; ")}`);
  else ok("the narrow window is open at both edges and closed on a weekend");
}

if (!refusal("this push", at(TUE_1730_MT), {}, PRACTICE_DAY)) {
  fail("17:30 is allowed for a push carrying a migration, so the two windows are one window");
} else if (refusal("this push", at(TUE_1730_MT), {}, PUSH_DAY)) {
  fail("17:30 is refused for a push carrying no migration, so the narrowing does nothing");
} else {
  ok("17:30 waits for the evening with a migration and goes without one");
}

// Each refusal names the hour it actually lifts at. "After 7pm" from a rule
// that lifts at five sends somebody away for two hours they did not owe.
{
  const withMigration = refusal("this push", at(TUE_1730_MT), {}, PRACTICE_DAY);
  const without = refusal("this push", at(TUE_10_MT), {}, PUSH_DAY);
  if (!withMigration?.includes("7pm")) {
    fail(`a push carrying a migration is not told to come back after 7pm: ${withMigration}`);
  } else if (!without?.includes("5pm") || without.includes("7pm")) {
    fail(`a push carrying no migration is not told to come back after 5pm: ${without}`);
  } else {
    ok("each window tells somebody to come back at the hour it lifts");
  }
}

// Which window, given the three answers the migration test can give.
if (windowFor() !== PRACTICE_DAY) {
  fail("the default window is the narrow one, so a caller that says nothing gets the shorter wait");
} else if (windowForPush(true) !== PRACTICE_DAY) {
  fail("a push that carries a migration does not get the practice's whole day");
} else if (windowForPush(null) !== PRACTICE_DAY) {
  fail(
    "a push nothing could ask about gets the narrow window — a question that could not be " +
      "answered is not the answer no",
  );
} else if (windowForPush(false) !== PUSH_DAY) {
  fail("a push known to carry no migration still waits for the practice's whole day");
} else {
  ok("only a push known to carry no migration gets the narrow window");
}

// And what counts as carrying one.
{
  const wrong = [];
  for (const [paths, expected, what] of [
    [[`${MIGRATIONS}0415_a_thing.sql`, "app/page.tsx"], true, "a push with a migration in it"],
    [["app/globals.css", "docs/briefs/x.md"], false, "a push of code"],
    [["supabase\\migrations\\0415_a_thing.sql"], true, "a path written with backslashes"],
    [["supabase/verify_hours.sql"], false, "a verify script, which is not a migration"],
    [[`${MIGRATIONS}README.md`], false, "a file in the migrations folder that is not one"],
    [null, null, "a push nothing could ask git about"],
    [[], null, "a push whose diff came back empty"],
    [["", "   "], null, "a diff of nothing but blank lines"],
  ]) {
    const said = carriesMigration(paths);
    if (said !== expected) wrong.push(`${what} reads as ${said} rather than ${expected}`);
  }
  if (wrong.length) fail(`the migration test: ${wrong.join("; ")}`);
  else ok("a migration is recognised by where it lives, and not knowing is its own answer");
}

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

// ── and the push asks git what it carries ────────────────────

/**
 * The window arithmetic above is pure, so the remaining way to get this wrong
 * is for the push itself not to ask. Asked at 17:30, the one hour the two
 * windows disagree about, against three real ranges out of this repository's
 * own history: a commit that touched a migration, a commit that did not, and
 * a pair of shas git cannot resolve at all.
 *
 * The third is the one that matters most, and it is not hypothetical: the
 * hook is handed the sha the remote holds, and the first push of a branch
 * hands it zeros. Not being able to tell has to mean the longer wait.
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

  const withMigration = git(["log", "-1", "--no-merges", "--format=%H", "--", "supabase/migrations"]);
  let withoutMigration = "";
  for (const sha of git(["log", "-40", "--no-merges", "--format=%H"]).split("\n").filter(Boolean)) {
    const paths = touched(sha);
    if (paths.length && carriesMigration(paths) === false) {
      withoutMigration = sha;
      break;
    }
  }

  const asPush = (local, remote) => `refs/heads/main ${local} refs/heads/main ${remote}\n`;
  const away = { ZION_REPO: "frweah/there-is-no-such-repository" };

  if (!withMigration || !withoutMigration) {
    fail("this repository's history has no commit of each kind, so the push could not be asked what it carries");
  } else {
    const migration = run(["scripts/wait-for-deploy.mjs", "--before-push"], {
      iso: TUE_1730_MT,
      stdin: asPush(withMigration, `${withMigration}^`),
      env: away,
    });
    const code = run(["scripts/wait-for-deploy.mjs", "--before-push"], {
      iso: TUE_1730_MT,
      stdin: asPush(withoutMigration, `${withoutMigration}^`),
      env: away,
    });
    if (!REFUSED(migration) || !migration.out.includes("7pm")) {
      fail(
        "a push carrying a migration is not held at 17:30, so the push is not asking what it carries: " +
          `${migration.out.trim().split("\n").slice(-1)[0]}`,
      );
    } else if (REFUSED(code)) {
      fail("a push carrying no migration is still held at 17:30, so the narrowing never reaches a real push");
    } else {
      ok("at 17:30 a push carrying a migration waits and a push of code goes out");
    }
  }

  const cannotTell = run(["scripts/wait-for-deploy.mjs", "--before-push"], {
    iso: TUE_1730_MT,
    stdin: asPush("1".repeat(40), "0".repeat(40)),
    env: away,
  });
  if (!REFUSED(cannotTell) || !cannotTell.out.includes("7pm")) {
    fail(
      "a push whose contents git cannot work out is let through at 17:30 — not being able to tell " +
        "has become the answer no",
    );
  } else {
    ok("a push nothing can read waits for the practice's whole day");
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
    /\b(7am|19\s*&&|WORK_STARTS\s*=|WORK_ENDS\s*=|PUSH_STARTS\s*=|PUSH_ENDS\s*=|NIGHTLY_HOUR\s*=)/.test(src)
  ) {
    elsewhere.push(name);
  }
}
if (elsewhere.length) {
  fail(`${elsewhere.join(", ")} names the working day itself rather than asking quiet-window.mjs`);
} else {
  ok("the hours are named in one place");
}

console.log("");
for (const p of problems) console.error(`  FAILED  ${p}`);
process.exit(problems.length ? 1 : 0);
