#!/usr/bin/env node
/**
 * The weekly schema dump.
 *
 * Until 21 December 2026 the schema of this database existed in exactly one
 * place. 445 of its 470 migrations were recorded nowhere, Supabase's own
 * migration history held 25 entries, and no dump had ever been taken - so there
 * was no file anywhere that could rebuild it, and the replay that evening
 * proved the migration files cannot either: thirteen of them assert the
 * practice's own reference data is on file, so no ordering of them reconstructs
 * an empty database. The dump is the rebuild path. The files are the history.
 *
 * The owner's ruling the same evening: **one dump on one evening is a snapshot;
 * make it a practice.** So this is the job, run weekly, writing a dated file
 * beside the others.
 *
 * Three things it does that a bare `pg_dump >file` does not:
 *
 *   * **Privileges and every schema.** The first dump that evening was taken
 *     with `--no-owner --no-privileges --schema=public` and thrown away, because
 *     in this database the grants are half the security model and a schema
 *     without them restores to something that is not this practice.
 *   * **It does not leave a truncated file in place.** The dump is written to
 *     `.part` and only renamed once it has been read back and found to contain
 *     tables, policies and grants. A half-written dump that looks like a dump
 *     is worse than no dump, because nothing would ever ask.
 *   * **It writes down that it ran**, into `job_runs`, which is the register
 *     0093 built for exactly this question. `verify_the_schema_is_dumped.sql`
 *     reads it and fails when the newest run is over eight days old, so the
 *     evening suite is what notices the job stopping. The dated files live
 *     outside the repository and the builder cannot see them; `job_runs` is in
 *     the database, which every instrument here can reach.
 *
 * The folder syncs to OneDrive and that is deliberate (owner, 21 December): an
 * offsite copy of a restorable schema is worth more than the exposure of a file
 * that holds no client row. It does carry every function body verbatim, so it
 * is confidential in the way the repository is. The folder's README says so.
 *
 *   node --env-file=.env.local scripts/dump-schema.mjs [--dry]
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { practiceDay } from "./practice-day.mjs";

const DRY = process.argv.includes("--dry");
// fileURLToPath, never url.pathname: a path with a space in it comes back
// percent-encoded from pathname, and every path here has one.
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const OUT_DIR = process.env.ZION_SNAPSHOT_DIR
  ? resolve(process.env.ZION_SNAPSHOT_DIR)
  : resolve(REPO, "..", "zion-schema-snapshots");

// pg_dump has to match the server's major version or it refuses, so the one
// the replay cluster brought with it is the one to use rather than whatever is
// on PATH. ZION_PG_DUMP overrides it on a machine that keeps it elsewhere.
const CANDIDATES = [
  process.env.ZION_PG_DUMP,
  "C:/Users/FrancisWeah/zion-replay/pg17/pgsql/bin/pg_dump.exe",
  "pg_dump",
].filter(Boolean);

const fail = (msg, code = 1) => {
  console.error(msg);
  process.exit(code);
};

const pgDump = CANDIDATES.find((c) => {
  const r = spawnSync(c, ["--version"], { encoding: "utf8" });
  return r.status === 0 && /PostgreSQL\)?\s*1[7-9]/.test(r.stdout ?? "");
});

if (!pgDump) {
  fail(
    [
      "no pg_dump 17 found. Looked at:",
      ...CANDIDATES.map((c) => `   ${c}`),
      "",
      "The binaries-only zip from EDB needs no installer and no elevation:",
      "extract it and set ZION_PG_DUMP to its pg_dump.exe.",
    ].join("\n"),
    3,
  );
}

const host = process.env.SUPABASE_DB_HOST;
const port = process.env.SUPABASE_DB_PORT ?? "5432";
const user = process.env.SUPABASE_DB_USER ?? "postgres";
const password = process.env.SUPABASE_DB_PASSWORD;
const database = process.env.SUPABASE_DB_NAME ?? "postgres";
if (!host || !password) {
  fail("SUPABASE_DB_HOST and SUPABASE_DB_PASSWORD must be set in .env.local", 1);
}

const day = practiceDay();
const name = `${day}-zion-pg_dump-schema.sql`;
const target = join(OUT_DIR, name);
const partial = `${target}.part`;

console.log(`pg_dump      ${pgDump}`);
console.log(`from         ${host}:${port}`);
console.log(`to           ${target}`);
if (existsSync(target)) console.log(`             (a dump for ${day} is already there; it will be replaced)`);

if (DRY) {
  console.log("\n--dry: nothing was dumped.");
  process.exit(0);
}

mkdirSync(OUT_DIR, { recursive: true });
if (existsSync(partial)) rmSync(partial);

const started = Date.now();
const run = spawnSync(
  pgDump,
  ["-h", host, "-p", String(port), "-U", user, "-d", database, "--schema-only", "-f", partial],
  { encoding: "utf8", env: { ...process.env, PGPASSWORD: password }, maxBuffer: 1 << 28 },
);

if (run.status !== 0) {
  // stderr can name the host and the role; it never carries the password,
  // because the password goes in through the environment.
  if (existsSync(partial)) rmSync(partial);
  fail(`pg_dump failed (exit ${run.status})\n${(run.stderr ?? "").trim()}`, 4);
}

// Read it back. A dump is only a dump if it holds the three things this
// database would be unrecognisable without.
const body = readFileSync(partial, "utf8");
const count = (re) => (body.match(re) ?? []).length;
const tables = count(/^CREATE TABLE /gm);
const policies = count(/^CREATE POLICY /gm);
const grants = count(/^GRANT /gm);
const functions = count(/^CREATE FUNCTION |^CREATE OR REPLACE FUNCTION /gm);
const lines = body.split("\n").length;

if (tables < 100 || policies < 500 || grants < 1000) {
  rmSync(partial);
  fail(
    `the dump came out short and was discarded: ${tables} tables, ${policies} policies, ${grants} grants.\n` +
      "A dump missing its policies or its grants restores to something that is not this practice.",
    5,
  );
}

renameSync(partial, target);
const bytes = statSync(target).size;
const ms = Date.now() - started;

console.log("");
console.log(`wrote        ${bytes.toLocaleString()} bytes, ${lines.toLocaleString()} lines, in ${(ms / 1000).toFixed(1)}s`);
console.log(`             ${tables} tables, ${functions} functions, ${policies} policies, ${grants} grants`);

// Only now does it say it ran. A job that records itself before it finishes is
// a job that tells you it is healthy on the week it broke.
const client = new pg.Client({
  host,
  port: Number(port),
  user,
  password,
  database,
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 20000,
});
try {
  await client.connect();
  await client.query(
    `insert into public.job_runs (job, last_run_at, last_ms)
     values ('schema dump', now(), $1)
     on conflict (job) do update set last_run_at = excluded.last_run_at, last_ms = excluded.last_ms`,
    [ms],
  );
  console.log(`recorded     job_runs 'schema dump'`);
} catch (err) {
  console.error(`the dump is written, but job_runs was not updated — ${err.message}`);
  console.error("The suite will read this as a missed week. Run the script again.");
  process.exitCode = 6;
} finally {
  await client.end().catch(() => {});
}
