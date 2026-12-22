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
import { practiceDay } from "./practice-day.mjs";

const REPLAY_DB = "zion_replay";

/*
 * --history: record every definition each file leaves behind, not just the
 * schema the whole run arrives at.
 *
 * The replay is the only instrument that can answer what a function USED to be.
 * Production holds one version of each; the files hold the whole sequence, and
 * `create or replace` is why re-running an old one silently reverts the newer -
 * which is what happened on 17 December 2026. The definition-regression guard
 * needs that sequence to refuse a body it has already moved on from, and this
 * is where the sequence comes from.
 *
 * It is keyed on `pg_get_functiondef`, the catalogue's own rendering rather than
 * the file's text, so a body re-sent with different whitespace still hashes the
 * same. That it can be compared across servers at all was checked rather than
 * assumed: three functions unchanged since they were written hash identically
 * on this 17.12 and on production's 17.6.
 */
const HISTORY = process.argv.includes("--history");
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

/*
 * Supabase ships a search_path that reaches the extensions schema, so a migration
 * calls gen_random_bytes() unqualified and it resolves. Without this the call
 * fails and the file reads as broken, when what is missing is the setting.
 */
await tryIt("search_path", `alter database ${REPLAY_DB} set search_path to public, extensions`);
await tryIt("search_path, this session", "set search_path to public, extensions");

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
    instance_id uuid,
    aud text default 'authenticated',
    role text default 'authenticated',
    email_confirmed_at timestamptz,
    last_sign_in_at timestamptz,
    raw_user_meta_data jsonb default '{}'::jsonb,
    raw_app_meta_data jsonb default '{}'::jsonb,
    banned_until timestamptz,
    deleted_at timestamptz,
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

/*
 * The rest of what Supabase puts in a project before the first migration runs.
 * These were added after the first replay, where their absence stopped 13 files
 * and everything downstream of them - 361 failures from 15 roots, of which 14
 * were this bootstrap rather than anything in supabase/migrations. A harness
 * that fails for its own reasons answers its own question, not the one asked.
 *
 * Each is the narrowest thing the migrations actually touch, read off them
 * rather than copied from Supabase: the columns of storage.buckets come from the
 * inserts, storage.objects from the policies, vault.decrypted_secrets from the
 * fourteen reads of it. None of them is in `public`, so none reaches the diff.
 */
await tryIt("auth.mfa_factors", `
  create table if not exists auth.mfa_factors (
    id uuid primary key default gen_random_uuid(),
    user_id uuid references auth.users(id) on delete cascade,
    factor_type text, status text, friendly_name text,
    created_at timestamptz default now(), updated_at timestamptz default now()
  )`);

await tryIt("storage", `
  create table if not exists storage.buckets (
    id text primary key, name text not null, owner uuid,
    public boolean default false, avif_autodetection boolean default false,
    file_size_limit bigint, allowed_mime_types text[],
    created_at timestamptz default now(), updated_at timestamptz default now()
  );
  create table if not exists storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets(id), name text, owner uuid, owner_id text,
    created_at timestamptz default now(), updated_at timestamptz default now(),
    last_accessed_at timestamptz default now(), metadata jsonb, version text,
    path_tokens text[] generated always as (string_to_array(name, '/')) stored
  );
  alter table storage.objects enable row level security;
  create or replace function storage.foldername(name text) returns text[]
  language sql immutable as $$
    select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  create or replace function storage.filename(name text) returns text
  language sql immutable as $$ select (string_to_array(name, '/'))[array_length(string_to_array(name, '/'), 1)] $$;
  create or replace function storage.extension(name text) returns text
  language sql immutable as $$ select substring(name from '\.([^.]+)$') $$;`);

await tryIt("vault", `
  create table if not exists vault.secrets (
    id uuid primary key default gen_random_uuid(),
    name text unique, description text default '', secret text not null,
    key_id uuid, nonce bytea,
    created_at timestamptz default now(), updated_at timestamptz default now()
  );
  create or replace view vault.decrypted_secrets as
    select id, name, description, secret, secret as decrypted_secret,
           key_id, nonce, created_at, updated_at from vault.secrets;
  create or replace function vault.create_secret(
    new_secret text, new_name text default null, new_description text default '',
    new_key_id uuid default null)
  returns uuid language sql as $$
    insert into vault.secrets (secret, name, description)
    values (new_secret, new_name, new_description)
    on conflict (name) do update set secret = excluded.secret
    returning id $$;
  create or replace function vault.update_secret(
    secret_id uuid, new_secret text default null, new_name text default null,
    new_description text default null, new_key_id uuid default null)
  returns void language sql as $$
    update vault.secrets set secret = coalesce(new_secret, secret),
      name = coalesce(new_name, name), updated_at = now() where id = secret_id $$;`);

await tryIt("cron history", `
  create table if not exists cron.job_run_details (
    jobid bigint, runid bigserial primary key, job_pid int, database text,
    username text, command text, status text, return_message text,
    start_time timestamptz, end_time timestamptz
  );
  create or replace function cron.alter_job(
    job_id bigint, schedule text default null, command text default null,
    database text default null, username text default null, active boolean default null)
  returns void language sql as $$
    update cron.job set schedule = coalesce(alter_job.schedule, job.schedule),
      command = coalesce(alter_job.command, job.command),
      active = coalesce(alter_job.active, job.active)
    where jobid = job_id $$;`);

// Realtime publishes tables by adding them to this publication.
await tryIt("supabase_realtime publication", `
  do $$ begin
    if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
      create publication supabase_realtime;
    end if;
  end $$;`);

await tryIt("migration history table", `
  create table if not exists supabase_migrations.schema_migrations (
    version text primary key, statements text[], name text)`);

console.log(`   bootstrapped${bootstrapNotes.length ? `, with ${bootstrapNotes.length} note(s)` : ""}`);

// ── the replay ─────────────────────────────────────────────────
const dir = new URL("../supabase/migrations/", import.meta.url);
const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();

const failures = [];
let applied = 0;

/*
 * One row per (function, body) the run has ever seen, in the order it first saw
 * it. The name is `pg_identify_object`'s, not `regprocedure`'s, because that is
 * what an event trigger reports: regprocedure leaves the schema off when it is
 * on the search path, so a guard seeded with its answer compares
 * `invoice_number_from_the_ledger()` against the trigger's
 * `public.invoice_number_from_the_ledger()` and matches nothing. The first dry
 * run of 0464 caught exactly that, by sending the real 17 December statement. prokind 'f' and a non-internal language, because pg_get_functiondef has
 * nothing to say about an aggregate or a C function and raises rather than
 * returning null.
 */
const history = [];
const seen = new Set();
const recordDefinitions = async (file) => {
  const { rows } = await db.query(`
    select (pg_identify_object('pg_proc'::regclass, p.oid, 0)).identity as identity,
           encode(sha256(convert_to(pg_get_functiondef(p.oid), 'utf8')), 'hex') as hash
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      join pg_language l on l.oid = p.prolang
     where n.nspname = 'public' and p.prokind = 'f' and l.lanname <> 'internal'`);
  for (const r of rows) {
    const key = `${r.identity}|${r.hash}`;
    if (seen.has(key)) continue;
    seen.add(key);
    history.push({ identity: r.identity, hash: r.hash, file });
  }
};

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
  /*
   * pg_cron and pg_net are not installable on a stock local server, and the
   * bootstrap put stubs in their place. Left in, the create-extension line fails
   * and takes the whole file with it - which is a fact about this machine, not
   * about the migration. Commented out rather than deleted, so a reader of the
   * replay sees that the file asked for it.
   */
  sql = sql.replace(/^([^\S\r\n]*create\s+extension[^;]*\b(pg_cron|pg_net)\b[^;]*;)/gim,
    (line) => `-- replay: stubbed, not installable locally -- ${line.trim()}`);

  try {
    await db.query("begin");
    await db.query(sql);
    await db.query("commit");
    applied += 1;
    if (HISTORY) await recordDefinitions(name);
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
w("<!--");
w("WHAT THIS FILE IS, for whoever finds it in a year:");
w("");
w("It holds no row of any table. It does quote the error each failed migration");
w("raised, and some of those sentences were written by the practice about its own");
w("records - a migration that checks a counselor is on file says so by name when");
w("the check fails. So this file carries names, and it is confidential in the way");
w("the repository is, even though it is not in it.");
w("");
w("WHERE IT HAS BEEN: this folder is inside OneDrive and syncs to the cloud. That");
w("is deliberate - a second copy of the schema on the same disk as the first is");
w("not a second place - and the owner decided on 21 December 2026 to leave the");
w("working clone in OneDrive too. Assume a copy of this exists in Microsoft cloud.");
w("-->");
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
if (HISTORY) {
  const byObject = new Map();
  for (const h of history) {
    if (!byObject.has(h.identity)) byObject.set(h.identity, []);
    byObject.get(h.identity).push(h);
  }
  // The newest body of each function is the one the files arrive at; every
  // earlier one is a body this repository has moved on from.
  const rows = [];
  for (const [identity, versions] of byObject) {
    versions.forEach((v, i) =>
      rows.push({ ...v, seq: i + 1, superseded: i < versions.length - 1 }));
  }
  const file = fileURLToPath(new URL("../definition-history.json", import.meta.url));
  await writeFile(file, JSON.stringify({ takenAt: new Date().toISOString(), rows }, null, 1));
  const moved = rows.filter((r) => r.superseded).length;
  console.log(`   history: ${byObject.size} functions, ${rows.length} bodies, ${moved} of them superseded`);
  console.log(`   wrote ${file}`);
}

const stamp = practiceDay();   // the practice reads Mountain; toISOString() is UTC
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
