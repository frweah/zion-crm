/**
 * Do the four hundred and seventy migration files rebuild this database?
 *
 *   set REPLAY_DB_PASSWORD, then:
 *   node --env-file=.env.local scripts/replay-migrations.mjs
 *
 * Owner, 21 December 2026: "Replay all 470 files into an empty database and diff
 * the result against today's snapshot. You dismissed this because 'every failure
 * would be about the replay' - that is exactly the point. If the files do not
 * reconstruct the database, that is the most important thing anyone could learn
 * this month. Report the diff, not a pass/fail."
 *
 * So this reports a diff. It does not stop at the first failure and it does not
 * return a verdict: each migration runs in its own transaction, a failure rolls
 * back that one file and is written down, and the replay carries on. Stopping at
 * file twelve of four hundred and seventy would say almost nothing, and the
 * shape of four hundred failures is itself the answer.
 *
 * WHAT IT CANNOT PROVE, said before the output is read. A plain Postgres is not
 * Supabase. The bootstrap below creates the roles, schemas and stubs that
 * Supabase supplies, so the files get as far as they can - but three things
 * cannot be reproduced locally and every difference they cause is about the
 * harness rather than the migrations: pg_cron and pg_net are not installed (so
 * `cron.schedule` and `net.http_post` are stubs), the vault is not there, and
 * **Supabase's default privileges are deliberately NOT replicated.**
 *
 * That last one is a choice worth stating. Supabase grants every new object in
 * `public` to `anon` and `authenticated` automatically, so a replay on a plain
 * server will show far fewer grants than the live database. That gap is not
 * noise - it is the most useful thing in the report, because it is the list of
 * grants this database has that **no file asks for**. Rebuilt from the files
 * alone, those objects would arrive closed. Which is the safer direction, and
 * also means the files are not a complete description of what is live.
 *
 * It never touches production except to read it, and it refuses to run against
 * anything but a local server, because it drops and creates a database.
 */
import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";

import { schemaFacts, diffFacts } from "./schema-facts.mjs";

const REPLAY_DB = "zion_replay";
const host = process.env.REPLAY_DB_HOST ?? "localhost";
const port = Number(process.env.REPLAY_DB_PORT ?? 5432);
const user = process.env.REPLAY_DB_USER ?? "postgres";
const password = process.env.REPLAY_DB_PASSWORD;

/*
 * The guard. This script runs `drop database`, so it asks where it is pointed
 * before it does anything at all - and asks by allow-list rather than by looking
 * for the word "supabase", because the next host that should be refused is one
 * nobody has thought of yet.
 */
if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
  console.error(`   REFUSED  this drops and creates a database, and ${host} is not a local server.`);
  console.error("   Set REPLAY_DB_HOST to localhost, or do not run this.");
  process.exit(2);
}
if (!password) {
  console.error("   REPLAY_DB_PASSWORD is not set - that is the local server's password, not the practice's.");
  process.exit(2);
}

const local = (database) =>
  new pg.Client({ host, port, user, password, database, connectionTimeoutMillis: 10000 });

const started = Date.now();
const outDir = fileURLToPath(new URL("../../zion-schema-snapshots/", import.meta.url));

// ── an empty database ──────────────────────────────────────────
const admin = local("postgres");
try {
  await admin.connect();
} catch (err) {
  console.error(`   Could not reach a local Postgres on ${host}:${port} — ${err.message}`);
  console.error("   Install it first: winget install --exact --id PostgreSQL.PostgreSQL.17");
  process.exit(2);
}
const [{ server_version: localVersion }] = (await admin.query("show server_version")).rows;
console.log(`local Postgres ${localVersion} on ${host}:${port}`);
await admin.query(`drop database if exists ${REPLAY_DB} with (force)`);
await admin.query(`create database ${REPLAY_DB}`);
await admin.end();
console.log(`   ${REPLAY_DB} created empty`);

// ── what Supabase supplies and a plain server does not ─────────
const db = local(REPLAY_DB);
await db.connect();

const bootstrapNotes = [];
const tryIt = async (label, sql) => {
  try {
    await db.query(sql);
    return true;
  } catch (err) {
    bootstrapNotes.push(`${label}: ${err.message}`);
    return false;
  }
};

for (const role of [
  "anon", "authenticated", "service_role", "authenticator",
  "supabase_admin", "supabase_auth_admin", "supabase_storage_admin",
  "dashboard_user", "pgbouncer",
]) {
  await tryIt(`role ${role}`, `do $$ begin
    if not exists (select 1 from pg_roles where rolname = '${role}') then
      create role ${role} nologin noinherit;
    end if;
  end $$;`);
}
for (const schema of [
  "auth", "extensions", "graphql_public", "storage", "realtime",
  "vault", "cron", "net", "supabase_migrations",
]) {
  await tryIt(`schema ${schema}`, `create schema if not exists ${schema}`);
}
for (const ext of ["pgcrypto", "uuid-ossp", "pg_stat_statements"]) {
  await tryIt(`extension ${ext}`, `create extension if not exists "${ext}" with schema extensions`);
}

// The auth helpers every policy in this database is written against.
await tryIt("auth helpers", `
  create or replace function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create or replace function auth.role() returns text language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;
  create or replace function auth.email() returns text language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.email', true), '') $$;
  create or replace function auth.jwt() returns jsonb language sql stable as
    $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;`);

// auth.users, because migrations carry foreign keys to it.
await tryIt("auth.users", `
  create table if not exists auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    created_at timestamptz default now()
  )`);

/*
 * Stubs for the two extensions a local server cannot have. They exist so that a
 * migration which schedules a job gets past that line rather than failing for a
 * reason that is about this harness; nothing in `public` depends on their
 * behaviour, so the diff is unaffected either way.
 */
await tryIt("cron stub", `
  create table if not exists cron.job (
    jobid bigserial primary key, schedule text, command text,
    nodename text default 'localhost', nodeport int default 5432,
    database text, username text, active boolean default true, jobname text
  );
  create or replace function cron.schedule(p_name text, p_schedule text, p_command text)
  returns bigint language sql as $$
    insert into cron.job (jobname, schedule, command) values (p_name, p_schedule, p_command)
    returning jobid $$;
  create or replace function cron.schedule(p_schedule text, p_command text)
  returns bigint language sql as $$
    insert into cron.job (schedule, command) values (p_schedule, p_command) returning jobid $$;
  create or replace function cron.unschedule(p_name text) returns boolean language sql as $$
    delete from cron.job where jobname = p_name returning true $$;
  create or replace function cron.unschedule(p_id bigint) returns boolean language sql as $$
    delete from cron.job where jobid = p_id returning true $$;`);

await tryIt("net stub", `
  create or replace function net.http_post(
    url text, body jsonb default '{}', params jsonb default '{}',
    headers jsonb default '{}', timeout_milliseconds int default 5000)
  returns bigint language sql as $$ select 1::bigint $$;
  create or replace function net.http_get(
    url text, params jsonb default '{}', headers jsonb default '{}',
    timeout_milliseconds int default 5000)
  returns bigint language sql as $$ select 1::bigint $$;`);

await tryIt("migration history table", `
  create table if not exists supabase_migrations.schema_migrations (
    version text primary key, statements text[], name text)`);

console.log(`   bootstrapped${bootstrapNotes.length ? `, with ${bootstrapNotes.length} note(s)` : ""}`);

// ── the replay ─────────────────────────────────────────────────
const dir = new URL("../supabase/migrations/", import.meta.url);
const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();

const failures = [];
let applied = 0;

for (const name of files) {
  let sql = await readFile(new URL(name, dir), "utf8");

  /*
   * The file's own begin/commit is removed and this script's transaction used
   * instead. Not cosmetic: a file that commits halfway cannot be rolled back
   * when a later statement in it fails, and the whole point here is that one
   * file failing must not leave the next four hundred running against a
   * half-applied schema.
   */
  sql = sql.replace(/^\s*begin\s*;\s*$/gim, "").replace(/^\s*commit\s*;\s*$/gim, "");

  try {
    await db.query("begin");
    await db.query(sql);
    await db.query("commit");
    applied += 1;
  } catch (err) {
    await db.query("rollback").catch(() => {});
    failures.push({ name, message: err.message, code: err.code ?? "" });
  }
  if ((applied + failures.length) % 50 === 0) {
    process.stdout.write(`   ${applied + failures.length}/${files.length}\r`);
  }
}
console.log(`   ${applied} of ${files.length} applied, ${failures.length} failed`);

// ── the diff ───────────────────────────────────────────────────
const replayFacts = await schemaFacts(db);
await db.end();

const prod = new pg.Client({
  host: process.env.SUPABASE_DB_HOST,
  port: Number(process.env.SUPABASE_DB_PORT ?? 5432),
  user: process.env.SUPABASE_DB_USER ?? "postgres",
  password: process.env.SUPABASE_DB_PASSWORD,
  database: process.env.SUPABASE_DB_NAME ?? "postgres",
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 20000,
  statement_timeout: 300000,
});
await prod.connect();
const prodFacts = await schemaFacts(prod);
await prod.end();

const report = diffFacts(prodFacts, replayFacts);

// ── what it found ──────────────────────────────────────────────
const lines = [];
const w = (s = "") => lines.push(s);

w("# Do the migration files rebuild this database?");
w("");
w(`Replayed ${files.length} files from \`supabase/migrations\` into an empty local`);
w(`Postgres ${localVersion}, then asked both databases the same questions.`);
w("");
w(`- **${applied} of ${files.length} applied**, ${failures.length} failed.`);
w(`- Took ${((Date.now() - started) / 1000).toFixed(0)} seconds.`);
w("");
w("Read `scripts/replay-migrations.mjs` first: pg_cron, pg_net and the vault are");
w("stubbed, and Supabase's default privileges are deliberately not replicated, so");
w("the grant differences below are the list of grants **no file asks for**.");
w("");

w("## What differs, by kind");
w("");
w("| | live | replay | missing | extra | changed |");
w("|---|---:|---:|---:|---:|---:|");
for (const [kind, r] of Object.entries(report)) {
  w(`| ${kind} | ${r.expectedCount} | ${r.actualCount} | ${r.missing.length} | ${r.extra.length} | ${r.changed.length} |`);
}
w("");

for (const [kind, r] of Object.entries(report)) {
  if (!r.missing.length && !r.extra.length && !r.changed.length) continue;
  w(`## ${kind}`);
  w("");
  if (r.missing.length) {
    w(`### In the live database, not rebuilt by the files (${r.missing.length})`);
    w("");
    for (const k of r.missing) w(`- \`${k}\``);
    w("");
  }
  if (r.extra.length) {
    w(`### Built by the files, not in the live database (${r.extra.length})`);
    w("");
    for (const k of r.extra) w(`- \`${k}\``);
    w("");
  }
  if (r.changed.length) {
    w(`### In both, and different (${r.changed.length})`);
    w("");
    for (const c of r.changed) {
      w(`- \`${c.key}\``);
      w(`  - live:   ${c.expected.slice(0, 300)}`);
      w(`  - replay: ${c.actual.slice(0, 300)}`);
    }
    w("");
  }
}

if (failures.length) {
  w("## The files that failed");
  w("");
  w("In order. The first is the one worth reading: after it, later files may be");
  w("failing only because what it would have created is missing.");
  w("");
  for (const f of failures) {
    w(`- **${f.name}**${f.code ? ` (${f.code})` : ""}`);
    w(`  - ${f.message}`);
  }
  w("");
}

if (bootstrapNotes.length) {
  w("## Bootstrap notes");
  w("");
  w("What this harness could not set up locally. Differences these cause are");
  w("about the harness, not the migrations.");
  w("");
  for (const n of bootstrapNotes) w(`- ${n}`);
  w("");
}

await mkdir(outDir, { recursive: true });
const stamp = new Date().toISOString().slice(0, 10);
const path = `${outDir.replace(/[/\\]$/, "")}/${stamp}-replay-diff.md`;
await writeFile(path, lines.join("\n") + "\n", "utf8");

console.log("");
for (const [kind, r] of Object.entries(report)) {
  const d = r.missing.length + r.extra.length + r.changed.length;
  console.log(
    `   ${kind.padEnd(16)} live ${String(r.expectedCount).padStart(4)}  replay ${String(r.actualCount).padStart(4)}  ` +
      `${d === 0 ? "identical" : `${d} difference(s)`}`,
  );
}
console.log("");
console.log(`   ${path}`);
