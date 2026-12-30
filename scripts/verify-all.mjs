/**
 * The whole verification suite, in one command, and a record that it ran.
 *
 *   node --env-file=.env.local scripts/verify-all.mjs
 *
 * CLAUDE.md has always said to run the suite by hand, because every script in
 * it builds fixtures against production inside a rolled-back transaction and
 * so needs database credentials that Vercel does not have. What it did not
 * have was a record: the Monday email is meant to report the suite's result,
 * and nothing anywhere said whether it had ever been run.
 *
 * So this is the one command, and it writes to `practice_health` (0278) when
 * it finishes. "The suite passed on Thursday" is a claim this system can make;
 * "the suite passes" is not.
 *
 * Two things it does deliberately:
 *
 *   **It counts rather than pipes.** `| tail` on a run of the suite shows the
 *   last few lines and hides a failure forty files earlier, which has happened
 *   here. Every script's result is kept and the failures are printed together
 *   at the end.
 *
 *   **It records a failure as a failure.** A run that cannot reach the
 *   database records nothing at all rather than recording "not ok", because
 *   "the suite failed" and "nobody could run the suite" are different things
 *   and the Monday email should not confuse them - it reports the age of the
 *   last record, and an absent record ages visibly.
 */
import { readdir, readFile } from "node:fs/promises";
import { hostname, userInfo } from "node:os";
import pg from "pg";

import { spentLine, DB_TIME_BUDGET_MS } from "./quiet-window.mjs";
import { saidBy } from "./sql-error.mjs";

const DIR = new URL("../supabase/", import.meta.url);

const config = {
  host: process.env.SUPABASE_DB_HOST,
  port: Number(process.env.SUPABASE_DB_PORT ?? 5432),
  user: process.env.SUPABASE_DB_USER ?? "postgres",
  password: process.env.SUPABASE_DB_PASSWORD,
  database: process.env.SUPABASE_DB_NAME ?? "postgres",
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 20000,
  statement_timeout: 300000,
};

if (!config.host || !config.password) {
  console.error("SUPABASE_DB_HOST and SUPABASE_DB_PASSWORD must be set in .env.local");
  process.exit(2);
}

// The suite has no window (owner, 18 December 2026). There was a
// `refuseIfWorkingDay("the verify suite")` here, and on 18 December it held
// the whole queue for four hours waiting on a question the owner had never
// actually ruled on - his words were "that was mine, not a ruling". The hours
// for the suite are deleted rather than widened, for the same reason the
// push's were: a rule that outlives its reason is held by whatever script
// nobody re-read. The smoke sweeps still keep the practice's day, because
// what made THEM expensive has not changed - they walk every screen against
// production, where the suite builds fixtures and rolls them back.

/**
 * Whether to print every word the scripts say, rather than counting them.
 *
 *   node --env-file=.env.local scripts/verify-all.mjs --loud
 *
 * The suite had never printed any of it. This client carried no notice
 * handler, so every `raise notice` in all 206 scripts was dropped on the
 * floor and the whole of the suite's evidence was one `ok` a script. A run
 * that asked 2,416 questions and a run whose guards skipped them read the
 * same. Counted by default, because 2,416 lines is not a log either.
 */
const LOUD = process.argv.includes("--loud");

const names = (await readdir(DIR)).filter((n) => /^verify_.*\.sql$/.test(n)).sort();
// Named, so that 0467's record of a schema change says which tool sent it.
// The suite's fixtures include DDL, and a row that cannot say what wrote it is
// a row somebody has to guess about later.
const client = new pg.Client({ ...config, application_name: "zion verify-all" });

try {
  await client.connect();
} catch (err) {
  console.error(`could not connect to ${config.host} — ${err.message}`);
  console.error("nothing recorded: not being able to run the suite is not the suite failing");
  process.exit(2);
}

/*
 * The helper every script says its pass through (supabase/_says.sql), into
 * pg_temp so it dies with this session and is not an object in `public`. It
 * is installed before the first script and outside every script's own
 * transaction, so a rolled-back fixture cannot take it away.
 */
await client.query(await readFile(new URL("_says.sql", DIR), "utf8"));

/** What the script now running said, in order. */
let said = [];
client.on("notice", (n) => said.push((n.message ?? "").trim()));

console.log(`${names.length} verification scripts against ${config.host}\n`);

const failures = [];
/** What each script spent, so that the slow ones can be reported rather than guessed at. */
const spent = [];
let passed = 0;

for (const name of names) {
  const sql = await readFile(new URL(name, DIR), "utf8");
  process.stdout.write(`  ${name} `.padEnd(52, "."));
  const started = Date.now();
  said = [];
  try {
    await client.query(sql);
    spent.push({ name, ms: Date.now() - started, said: said.length });
    passed += 1;
    console.log(` ok  ${((Date.now() - started) / 1000).toFixed(1)}s  ${said.length} said`);
    if (LOUD) for (const line of said) console.log(`        ${line}`);
  } catch (err) {
    spent.push({ name, ms: Date.now() - started, said: said.length });
    failures.push({ name, message: saidBy(err), said });
    console.log(" FAILED");
    // A failed script may have left its transaction open.
    await client.query("rollback").catch(() => {});
  }
}

console.log("");
for (const f of failures) {
  console.error(`  FAILED  ${f.name}`);
  console.error(`          ${f.message}`);
  // What it got through before it stopped, which is where the fault is.
  for (const line of f.said) console.error(`          ${line}`);
}

/*
 * A script that passed without saying anything.
 *
 * It is not refused, because a silent pass is still a pass and killing the
 * run would throw away 205 good answers over one script's manners. It is
 * named, every run, so the next one cannot be found only by somebody counting
 * by hand - which was tried on 30 December 2026 and got five wrong answers
 * before it got a right one.
 */
const mute = spent.filter((s) => s.said === 0 && !failures.some((f) => f.name === s.name));
if (mute.length > 0) {
  console.log(`  said nothing when it passed: ${mute.map((s) => s.name).join(", ")}`);
}

/**
 * What the suite spent on the database, and which scripts to report.
 *
 * The rule, 30 November 2026: a check that takes over a minute of database
 * time is reported, not just run. Nothing is refused for being slow - a
 * script that got slower is the evidence, and killing it throws the evidence
 * away - but the number is said out loud, every run, so the next slowdown
 * names itself instead of being discovered during an outage.
 */
const totalMs = spent.reduce((t, s) => t + s.ms, 0);
const overBudget = spent.filter((s) => s.ms >= DB_TIME_BUDGET_MS).sort((a, b) => b.ms - a.ms);
const slowest = [...spent].sort((a, b) => b.ms - a.ms).slice(0, 3);

console.log(`  ${(totalMs / 1000).toFixed(1)}s of database time over ${spent.length} scripts`);
console.log(`  slowest: ${slowest.map((s) => `${s.name} ${(s.ms / 1000).toFixed(1)}s`).join(", ")}`);
for (const s of overBudget) console.log(spentLine(s.name, s.ms));
console.log("");

const ok = failures.length === 0;
const detail = [
  ok
    ? `all ${passed} scripts passed`
    : `${failures.length} of ${names.length} failed: ${failures.map((f) => f.name).join(", ")}`,
  `${(totalMs / 1000).toFixed(1)}s of database time`,
  mute.length ? `${mute.length} passed without saying anything: ${mute.map((s) => s.name).join(", ")}` : null,
  overBudget.length
    ? `over ${DB_TIME_BUDGET_MS / 1000}s each: ${overBudget.map((s) => `${s.name} ${(s.ms / 1000).toFixed(1)}s`).join(", ")}`
    : null,
]
  .filter(Boolean)
  .join("; ");

// Recorded whichever way it went, because a failing suite is exactly what the
// Monday email exists to say out loud.
let who = "";
try {
  who = `${userInfo().username}@${hostname()}`;
} catch {
  who = "a laptop";
}

// Which database this verdict is about (0474). The hash comes from the ledger
// in the same statement rather than being read first and sent back, so a
// migration applied between the two cannot be missed. A verdict on 24 December
// outlived the database it described by four days, and was read as current the
// whole time.
await client.query(
  `insert into public.practice_health (kind, at, ok, detail, recorded_by, at_migration)
   values ('verify', now(), $1, $2, $3,
           (select m.content_hash from public.migrations_applied m
             order by m.recorded_at desc, m.name desc limit 1))
   on conflict (kind) do update
     set at = excluded.at, ok = excluded.ok,
         detail = excluded.detail, recorded_by = excluded.recorded_by,
         at_migration = excluded.at_migration`,
  [ok, detail.slice(0, 500), who.slice(0, 120)],
);
await client.end();

console.log(`${passed} of ${names.length} passed — recorded as ${ok ? "passing" : "FAILING"}`);
process.exit(ok ? 0 : 1);
