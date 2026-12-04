/**
 * A route nothing schedules is a route that does not run.
 *
 *   node scripts/check-scheduler.mjs
 *
 * The same rule as `check-checks`, about a different roster. Every route under
 * `app/api/cron/` is either scheduled - by a migration, or by an
 * `enable_*.sql` somebody runs once against the database - or named below with
 * the reason it is not. There is no third option, and adding a cron route
 * without scheduling it fails here.
 *
 * It cannot ask the database whether the job is really in `cron.job`: prebuild
 * runs on Vercel with no credentials. What it can hold is the half that rots
 * in a pull request - that the practice has written down how each route gets
 * called. `verify_scheduler.sql` asks the live scheduler.
 *
 * This was asked for by name (owner, 29 Oct 2026: "put it on the existing
 * scheduler and in check-scheduler"), and it did not exist.
 */
import { readFile, readdir } from "node:fs/promises";

const problems = [];
const ok = (m) => console.log(`  ok  ${m}`);
const fail = (m) => problems.push(m);

/**
 * The cron routes nothing schedules, each with why.
 *
 * Being on this list is not permission to be forgotten. It is a note that the
 * route is called some other way, and which way.
 */
const NOT_SCHEDULED = {
  "file-the-queue":
    "a one-off the owner runs by hand when the document queue has built up; it files the backlog by the same rules the agent runs on arrival, and running it on a timer would be a decision nobody asked for",
};

const CRON = new URL("../app/api/cron/", import.meta.url);
const routes = (await readdir(CRON, { withFileTypes: true }))
  .filter((e) => e.isDirectory())
  .map((e) => e.name)
  .sort();

// Everywhere a schedule can be written down: the migrations that schedule a
// job outright, and the enable_*.sql files that are run once by hand.
const SUPA = new URL("../supabase/", import.meta.url);
const sqlNames = (await readdir(SUPA)).filter((n) => n.endsWith(".sql"));
const MIG = new URL("../supabase/migrations/", import.meta.url);
const migNames = (await readdir(MIG)).filter((n) => n.endsWith(".sql"));

let scheduling = "";
for (const n of sqlNames) scheduling += await readFile(new URL(n, SUPA), "utf8");
for (const n of migNames) scheduling += await readFile(new URL(n, MIG), "utf8");

for (const route of routes) {
  const named = scheduling.includes(`/api/cron/${route}`);
  if (named && NOT_SCHEDULED[route]) {
    fail(`${route} is scheduled and is also listed as not scheduled, so one of the two is wrong`);
  } else if (!named && !NOT_SCHEDULED[route]) {
    fail(
      `nothing schedules /api/cron/${route}, so it never runs — schedule it in a migration or an enable_*.sql, or say here why it is called another way`,
    );
  }
}

// The other direction: a reason left behind for a route that has gone is a
// reason somebody will believe next time.
for (const route of Object.keys(NOT_SCHEDULED)) {
  if (!routes.includes(route)) {
    fail(`${route} is listed as not scheduled and there is no such route`);
  }
}

if (!problems.length) {
  const scheduled = routes.filter((r) => !NOT_SCHEDULED[r]).length;
  ok(`all ${scheduled} of ${routes.length} cron routes are scheduled somewhere`);
  ok(`${routes.length - scheduled} is called another way, with the reason`);
}

// ── every schedule points at a route that exists ─────────────
// A typo in a URL is a job that posts into nothing, every quarter hour, for
// ever. The database would show it succeeding: a 404 is a response.
const urls = [...scheduling.matchAll(/\/api\/cron\/([a-z-]+)/g)].map((m) => m[1]);
const ghosts = [...new Set(urls)].filter((u) => !routes.includes(u));
if (ghosts.length) {
  fail(`a schedule posts to /api/cron/${ghosts.join(", /api/cron/")}, which is not there`);
} else {
  ok(`all ${new Set(urls).size} scheduled URLs reach a route that exists`);
}

// ── the live-scheduler roster names every job a file does ──
//
// `verify_scheduler.sql` holds the names of the jobs the practice expects, by
// hand, because a SQL script cannot read the repository. That array has now
// gone stale twice: zion-friday-week and zion-to-file on 6 Nov 2026, and
// zion-prune-cron-history on 30 Nov, which failed the suite from the next
// morning until 3 Dec. Both times the job was written down in a file and
// nobody added it to the list that is compared against the database.
//
// So the two sides are compared here instead, where the repository can be
// read: every name `cron.schedule` is called with, against every name that
// array holds. A job scheduled by a migration now fails the build until the
// script that checks the live scheduler knows about it.
const roster = await readFile(new URL("../supabase/verify_scheduler.sql", import.meta.url), "utf8").catch(() => "");
const expected = roster.match(/v_expected\s+text\[\]\s*:=\s*array\[([\s\S]*?)\];/);
if (!expected) {
  fail("verify_scheduler.sql no longer declares v_expected, so nothing holds the live scheduler to a roster");
} else {
  const named = new Set([...expected[1].matchAll(/'([^']+)'/g)].map((m) => m[1]));
  const declared = new Set([...scheduling.matchAll(/cron\.schedule\s*\(\s*(?:job_name\s*:=\s*)?'([^']+)'/g)].map((m) => m[1]));

  const unlisted = [...declared].filter((n) => !named.has(n)).sort();
  const phantom = [...named].filter((n) => !declared.has(n)).sort();

  if (unlisted.length) {
    fail(
      `verify_scheduler.sql does not expect ${unlisted.join(", ")}, which a migration or an enable script schedules — add it to v_expected, or the suite fails on a job that is doing what it was told`,
    );
  }
  if (phantom.length) {
    fail(
      `verify_scheduler.sql expects ${phantom.join(", ")} and no file schedules it — either the enable script went missing or the name is wrong`,
    );
  }
  if (!unlisted.length && !phantom.length) {
    ok(`the live-scheduler roster and the ${declared.size} jobs the files schedule are the same list`);
  }
}

// ── the two jobs that fire in UTC for an hour in Utah ────────
//
// pg_cron thinks in UTC. Utah is UTC-6 from March to November and UTC-7 the
// rest of the year, so a route that acts at one hour there needs two UTC
// firings and acts on whichever of them is that hour; a route that acts at
// two needs three. These are the only two schedules in the system that are
// not obvious from their own cron line.
//
// The hours are worked out from the route rather than written down beside it,
// because the written-down kind is what went wrong. The Friday job grew a
// second Utah hour on 9 November 2026 - the weekly updates are drafted at
// 14:00 and the email goes at 15:00 - and the live job was widened to
// `0 20,21,22 * * 5` by hand that week. `enable_friday_week.sql` was left at
// two firings and this check went on asserting the two it had been written
// for, so for three weeks the file and the database disagreed and every build
// passed. A check that asks for the hours somebody told it about cannot see a
// third one arrive: it has to ask the route which hours it acts at.
//
// So the Utah hours and the day come out of the route, the UTC firings are
// worked out from them, and both the enable file and `verify_scheduler.sql`
// are held to the answer. Adding a 16:00 Utah action to one of these routes
// now fails the build until the job is widened to fire at it.
const utahHours = (src) =>
  [...new Set([...src.matchAll(/hour === (\d+)/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);

const utcFiringsFor = (hours) =>
  [...new Set(hours.flatMap((h) => [(h + 6) % 24, (h + 7) % 24]))].sort((a, b) => a - b);

// `const isFriday = new Date(...).getUTCDay() === 5`, and not the other
// getUTCDay in the week route, which works out which Monday the week began on.
const weekdayOf = (src) =>
  Number(src.match(/const is[A-Z]\w* = new Date\([^)]*\)\.getUTCDay\(\) === (\d)/)?.[1] ?? NaN);

const scheduleFor = (file, job) =>
  file.match(new RegExp(`cron\\.schedule\\(\\s*'${job}'\\s*,\\s*'([^']+)'`))?.[1] ?? null;

// A comment quotes the fault it was written for, so the count below is asked
// of the code. Whole-line `--` only: stripping to the end of every line would
// cut the inside of a string that happens to hold two dashes.
const sqlCode = (src) =>
  src
    .split("\n")
    .filter((l) => !/^\s*--/.test(l))
    .join("\n");

for (const [what, job, enable, route] of [
  ["Monday health run", "zion-monday-health", "enable_monday_health.sql", "health"],
  ["Friday week email", "zion-friday-week", "enable_friday_week.sql", "week"],
]) {
  const file = await readFile(new URL(enable, SUPA), "utf8").catch(() => "");
  const src = await readFile(new URL(`../app/api/cron/${route}/route.ts`, import.meta.url), "utf8").catch(() => "");
  const utah = utahHours(src);
  const day = weekdayOf(src);
  const want = `0 ${utcFiringsFor(utah).join(",")} * * ${day}`;
  const got = scheduleFor(file, job);

  if (!file) {
    fail(`nothing enables the ${what}`);
  } else if (!src) {
    fail(`the ${what} posts to app/api/cron/${route}, which is not there, so the hours it fires at answer to nothing`);
  } else if (!/America\/Denver/.test(src)) {
    fail(`the ${route} route does not read the hour in Utah, so every firing acts rather than one of them`);
  } else if (!utah.length) {
    fail(`the ${route} route holds nothing to an hour in Utah, so one firing cannot be told from another`);
  } else if (!Number.isInteger(day)) {
    fail(`the ${route} route does not hold itself to a day, so it acts on every firing of every day`);
  } else if (got === null) {
    fail(`${enable} no longer schedules ${job}, so the hours it fires at are written down nowhere`);
  } else if (got !== want) {
    fail(
      `the ${what} acts at ${utah.join(" and ")} o'clock in Utah, which needs "${want}", and ${enable} says "${got}" — an hour it acts at is unreachable half the year, or it fires at an hour it does nothing with`,
    );
  } else if (!sqlCode(roster).includes(`'${want}'`)) {
    fail(
      `verify_scheduler.sql does not hold the live ${job} to "${want}", so the database can drift from this file the way it did in November and nothing would say so`,
    );
  } else if (sqlCode(roster).split(want).length - 1 > 1) {
    // The hours themselves, not `'the hours'`. The second copy this is written
    // for sat inside the failure message - `and not "0 20,21,22 * * 5"` -
    // where the hours are text in a string and not a SQL literal at all, so a
    // count of the quoted form passed it. That is how this check read the
    // fault put back at it on 3 Dec 2026, half an hour after it was written.
    //
    // The defect: the comparison and the message each held their own copy, the
    // fault went into one, and the failure came out as scheduled
    // "0 20,21,22 * * 5" and not "0 20,21,22 * * 5". One variable, and this
    // holds it to one.
    fail(
      `verify_scheduler.sql writes "${want}" more than once, so a fault in one copy leaves the other saying the opposite — hold it in one variable that the comparison and the message both read`,
    );
  } else {
    ok(
      `the ${what} fires at ${utcFiringsFor(utah).join(", ")} UTC, which is ${utah.join(" and ")} o'clock in Utah either half of the year`,
    );
  }
}

console.log("");
if (problems.length) {
  for (const p of problems) console.error(`  FAILED  ${p}`);
  process.exit(1);
}
console.log("--- SCHEDULER VERIFIED ---");
