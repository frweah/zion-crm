/**
 * Runs .sql files against the Supabase Postgres database, in the order given.
 *
 *   node --env-file=.env.local scripts/run-sql.mjs supabase/migrations/*.sql
 *
 * Credentials come from .env.local (git-ignored) — never from arguments, so
 * they stay out of shell history. NOTICE output is printed, which is how the
 * verification script reports what it checked.
 */
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import pg from "pg";

import { spentLine } from "./quiet-window.mjs";
import { raisedIn } from "./sql-error.mjs";

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error("Usage: node --env-file=.env.local scripts/run-sql.mjs <file.sql> ...");
  process.exit(1);
}

/*
 * There was a window here too, asked of the file names rather than of the
 * caller, because the suite is run through this script as often as through
 * verify-all.mjs. It went with the suite's window on 18 December 2026. A
 * migration was already never refused - a migration is a thing the owner is
 * doing on purpose and watching - so with the suite's hours gone this script
 * asks the clock nothing at all.
 */

const config = {
  host: process.env.SUPABASE_DB_HOST,
  port: Number(process.env.SUPABASE_DB_PORT ?? 5432),
  user: process.env.SUPABASE_DB_USER ?? "postgres",
  password: process.env.SUPABASE_DB_PASSWORD,
  database: process.env.SUPABASE_DB_NAME ?? "postgres",
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 20000,
  statement_timeout: 120000,
  /*
   * The record of a schema change says which tool sent it (0467).
   *
   * `log_statement` is `ddl` here, so the Postgres log has always had the user
   * and the client address, and never the application - there is no `%a` in
   * `log_line_prefix` and that prefix is Supabase's to set. 0467's record has a
   * column for it, and on 22 December 2026 the column came out null, because
   * nothing in this repository had ever set one. A column that is always null
   * answers nothing.
   *
   * It is capped at 63 characters by NAMEDATALEN, so the file name is trimmed
   * rather than the prefix: which tool it was matters more than which file,
   * and the file is in the statement text anyway.
   */
  application_name: `zion run-sql ${(files[0] ? basename(files[0]) : "")}`.slice(0, 63),
};

if (!config.host || !config.password) {
  console.error("SUPABASE_DB_HOST and SUPABASE_DB_PASSWORD must be set in .env.local");
  process.exit(1);
}

const client = new pg.Client(config);
client.on("notice", (n) => console.log("   " + (n.message ?? "").trim()));

try {
  await client.connect();
  console.log(`connected to ${config.host}:${config.port}\n`);
} catch (err) {
  console.error(`could not connect to ${config.host}:${config.port} — ${err.message}`);
  process.exit(2);
}

/*
 * The helper every verification script says its pass through
 * (supabase/_says.sql), installed into pg_temp before the first file and
 * outside its transaction, so a rolled-back fixture cannot take it away and
 * nothing is left in `public`. Installed here as well as in verify-all because
 * the suite is run through this script as often as through that one, and a
 * helper only one runner installs is a helper that breaks depending on how you
 * ran it. Outside the connect block on purpose: a helper that failed to
 * install is not a database that could not be reached, and reporting it as one
 * sends somebody to check the network.
 */
try {
  await client.query(await readFile(new URL("../supabase/_says.sql", import.meta.url), "utf8"));
} catch (err) {
  console.error(`could not install supabase/_says.sql — ${err.message}`);
  process.exit(2);
}

let failed = false;

for (const file of files) {
  const label = basename(file);
  process.stdout.write(`${label} ... `);
  const started = Date.now();
  try {
    const sql = await readFile(file, "utf8");
    console.log("");
    await client.query(sql);
    console.log(`   OK  ${label}  ${((Date.now() - started) / 1000).toFixed(1)}s`);
    // Over a minute of the database is reported rather than just spent.
    const said = spentLine(label, Date.now() - started);
    if (said) console.log(said);
    console.log("");
  } catch (err) {
    failed = true;
    console.error(`   FAILED  ${label}`);
    console.error(`   ${err.message}`);
    // What raised it. A cardinality error says nothing about which function
    // asked for one row and got two, and finding that out by hand cost four
    // days in December 2026.
    const who = raisedIn(err);
    if (who) console.error(`   raised in ${who}`);
    if (err.position) console.error(`   at character ${err.position}`);
    if (err.hint) console.error(`   hint: ${err.hint}`);
    break;
  }
}

await client.end();
process.exit(failed ? 1 : 0);
