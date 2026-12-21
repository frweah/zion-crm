/**
 * Records the migrations that were applied before the ledger existed.
 *
 *   node --env-file=.env.local scripts/record-applied-migrations.mjs
 *   node --env-file=.env.local scripts/record-applied-migrations.mjs --dry-run
 *
 * 0462 put a ledger in the database: every applied migration by name and
 * content hash, and a primary key on the hash that refuses the same bytes a
 * second time. The database cannot read a file, so the four hundred and seventy
 * that went in before it have to be read from disk and recorded here.
 *
 * They are recorded as `backfilled`, not `claimed`, and a backfilled row says
 * what it does not know: `applied_at` and `sent_by` are null, enforced by a
 * check constraint. What is actually known about these files is only what they
 * hash to today - not when each went in, and not who sent it. Supabase's own
 * history knows 25 of them, which is the gap that made the ledger necessary.
 *
 * It is safe to run again. A hash already recorded is left alone, so a run
 * after a new migration records only what is missing. What it never does is
 * change or remove a row: the ledger refuses both, to the owner included.
 */
import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

import { hashOf } from "./migration-hash.mjs";

const dryRun = process.argv.includes("--dry-run");
const dir = new URL("../supabase/migrations/", import.meta.url);

const client = new pg.Client({
  host: process.env.SUPABASE_DB_HOST,
  port: Number(process.env.SUPABASE_DB_PORT ?? 5432),
  user: process.env.SUPABASE_DB_USER ?? "postgres",
  password: process.env.SUPABASE_DB_PASSWORD,
  database: process.env.SUPABASE_DB_NAME ?? "postgres",
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 20000,
  statement_timeout: 120000,
});

await client.connect();
console.log(`connected to ${process.env.SUPABASE_DB_HOST}:${process.env.SUPABASE_DB_PORT ?? 5432}`);
if (dryRun) console.log("dry run: nothing will be recorded\n");

const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();

const recorded = [];
const already = [];
const conflicts = [];

try {
  if (!dryRun) await client.query("begin");

  for (const name of files) {
    const hash = hashOf(await readFile(new URL(name, dir), "utf8"));

    const { rows: byHash } = await client.query(
      "select name, recorded from public.migrations_applied where content_hash = $1",
      [hash],
    );
    if (byHash.length > 0) {
      already.push({ name, as: byHash[0].name, recorded: byHash[0].recorded });
      continue;
    }

    /*
     * The name is recorded against different bytes. That means the file on disk
     * is not the file that was applied - it was edited afterwards, which is the
     * thing the whole rule exists to catch. It is reported rather than
     * recorded, because recording it would put two rows under one name and turn
     * the ledger into a record of the confusion rather than of the database.
     */
    const { rows: byName } = await client.query(
      "select content_hash, recorded from public.migrations_applied where name = $1",
      [name],
    );
    if (byName.length > 0) {
      conflicts.push({ name, recordedHash: byName[0].content_hash, onDisk: hash });
      continue;
    }

    if (!dryRun) {
      await client.query(
        `insert into public.migrations_applied (content_hash, name, recorded, applied_at, sent_by)
         values ($1, $2, 'backfilled', null, null)`,
        [hash, name],
      );
    }
    recorded.push(name);
  }

  if (!dryRun) await client.query("commit");
} catch (err) {
  if (!dryRun) await client.query("rollback").catch(() => {});
  console.error(`\n   FAILED  ${err.message}`);
  await client.end();
  process.exit(1);
}

console.log(`   ${files.length} migration file(s) on disk`);
console.log(`   ${recorded.length} ${dryRun ? "would be recorded" : "recorded"} as backfilled`);
console.log(`   ${already.length} already in the ledger`);

// A file recorded under a different name is worth saying out loud: it is the
// same bytes twice in the repository, which the ledger would refuse if either
// were applied again.
const renamed = already.filter((a) => a.as !== a.name);
for (const a of renamed) {
  console.log(`   note  ${a.name} is recorded under the name ${a.as} - the same bytes, two files`);
}

if (conflicts.length > 0) {
  console.log("");
  console.log(`   ${conflicts.length} file(s) EDITED AFTER BEING APPLIED - not recorded:`);
  for (const c of conflicts) {
    console.log(`     ${c.name}`);
    console.log(`       recorded: ${c.recordedHash.slice(0, 12)}…   on disk: ${c.onDisk.slice(0, 12)}…`);
  }
  console.log("");
  console.log("   What the database holds is what the recorded hash was applied from.");
  console.log("   Do not re-apply these: add a new migration for whatever the edit intended.");
}

const { rows: total } = await client.query(
  `select count(*) filter (where recorded = 'claimed')    as claimed,
          count(*) filter (where recorded = 'backfilled') as backfilled
     from public.migrations_applied`,
);
console.log("");
console.log(`   the ledger holds ${total[0].backfilled} backfilled and ${total[0].claimed} claimed`);

await client.end();
process.exit(conflicts.length > 0 ? 1 : 0);
