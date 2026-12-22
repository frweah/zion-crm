/**
 * Writes down what this database's schema actually is, today.
 *
 *   node --env-file=.env.local scripts/snapshot-schema.mjs
 *   node --env-file=.env.local scripts/snapshot-schema.mjs --out "C:/somewhere/else"
 *
 * Owner, 21 December 2026: "THE SCHEMA DUMP... Not for a branch - so the schema
 * exists in two places. Keep it as a dated artifact outside the repository.
 * Cheap, immediate, valuable whatever else happens."
 *
 * WHAT THIS IS NOT. It is not `pg_dump --schema-only`, and it is not promised to
 * restore. `pg_dump`, `psql` and the Supabase CLI are none of them installed on
 * the machine the migrations are applied from, so the dump the ruling asks for
 * cannot be taken until they are. This asks the catalog instead, which needs
 * nothing installed and can be run right now - and until there is a real dump,
 * one description of the schema is worth considerably more than none.
 *
 * WHY IT IS WORTH HAVING ANYWAY, once there is a dump as well: it is ordered,
 * so two snapshots diff cleanly. `pg_dump` output carries ordering that moves
 * between runs, which makes it poor at answering the question behind item 3 -
 * whether replaying the four hundred and seventy migrations into an empty
 * database rebuilds this one. Every list here is sorted by name, so a diff of
 * two snapshots is a list of real differences.
 *
 * WHAT IT HOLDS: extensions, types, tables and their columns, constraints,
 * indexes, sequences, views with their security_invoker setting, every function
 * body, triggers, row-level security state with each policy's USING and WITH
 * CHECK, and the table and function grants - which is the half of this database
 * that migrations are least reliable about, because a grant is made by a line
 * that is easy to leave out and the catalog is the only honest record of it.
 *
 * WHAT IT DOES NOT HOLD: any row of any table. It describes shape, not content.
 *
 * WHICH IS NOT THE SAME AS HOLDING NO PERSONAL DATA, and the first run proved
 * it. Function bodies are reproduced verbatim, and one of them -
 * `directory_name_key` - has three USOR counselors' work addresses written
 * into it. They are in fifteen tracked files and throughout the git history
 * already, so the snapshot is not where that started; but a file whose header
 * claimed it carried no personal data would be the quiet kind of wrong this
 * practice keeps finding, so the header says what is true instead.
 *
 * The header also says where the file has been, on the owner's instruction of
 * 21 December: the output folder is inside OneDrive and syncs. That is
 * deliberate rather than an oversight - a second copy of the schema living on
 * the same disk as the first is not a second place - but a person who finds
 * this file in a year should not have to work that out, nor guess whether a
 * copy of it sits in somebody's cloud. It does.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";

const outFlag = process.argv.indexOf("--out");
const outDir =
  outFlag > -1 && process.argv[outFlag + 1]
    ? process.argv[outFlag + 1]
    : new URL("../../zion-schema-snapshots/", import.meta.url);

const client = new pg.Client({
  host: process.env.SUPABASE_DB_HOST,
  port: Number(process.env.SUPABASE_DB_PORT ?? 5432),
  user: process.env.SUPABASE_DB_USER ?? "postgres",
  password: process.env.SUPABASE_DB_PASSWORD,
  database: process.env.SUPABASE_DB_NAME ?? "postgres",
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 20000,
  statement_timeout: 300000,
});

await client.connect();
const rows = async (sql) => (await client.query(sql)).rows;

const out = [];
const say = (line = "") => out.push(line);
const section = (title) => {
  say("");
  say(`-- ${"=".repeat(74)}`);
  say(`-- ${title}`);
  say(`-- ${"=".repeat(74)}`);
  say("");
};

const [{ version }] = await rows("select version() as version");
const [{ now }] = await rows(
  "select to_char(now() at time zone 'America/Denver', 'YYYY-MM-DD HH24:MI') as now",
);

say("-- Zion Vocational Rehab CRM — schema snapshot");
say("--");
say(`-- Taken ${now} Mountain, from the live database.`);
say(`-- ${version}`);
say("--");
say("-- Read scripts/snapshot-schema.mjs before trusting this to restore anything:");
say("-- it is a catalog snapshot, not pg_dump output.");
say("--");
say("-- WHAT THIS FILE IS, for whoever finds it in a year:");
say("--");
say("-- It holds no row of any table - no client, no note, no payment. It DOES");
say("-- reproduce every function body as it stands, and one of them,");
say("-- directory_name_key, has three USOR counselors' utah.gov work addresses");
say("-- written into it. Those are in fifteen tracked files and throughout the git");
say("-- history as well, so this file is not where that started, and removing them");
say("-- is a decision the owner has not taken yet.");
say("--");
say("-- WHERE IT HAS BEEN: this folder is inside OneDrive and syncs to the cloud.");
say("-- That is deliberate - it is half the point, since a second copy of the");
say("-- schema living on the same disk as the first is not a second place - and the");
say("-- owner decided on 21 December 2026 to leave the working clone in OneDrive");
say("-- too. So treat a snapshot as confidential in the way the repository is, and");
say("-- assume a copy of it exists in Microsoft's cloud.");

section("extensions");
for (const r of await rows(`
  select e.extname, e.extversion, n.nspname
    from pg_extension e join pg_namespace n on n.oid = e.extnamespace
   order by e.extname`)) {
  say(`-- ${r.extname} ${r.extversion} in ${r.nspname}`);
}

section("types (enums and domains in public)");
for (const r of await rows(`
  select t.typname,
         case t.typtype when 'e' then 'enum' when 'd' then 'domain' else t.typtype::text end as kind,
         coalesce((select string_agg(quote_literal(l.enumlabel), ', ' order by l.enumsortorder)
                     from pg_enum l where l.enumtypid = t.oid), '') as labels
    from pg_type t join pg_namespace n on n.oid = t.typnamespace
   where n.nspname = 'public' and t.typtype in ('e', 'd')
   order by t.typname`)) {
  say(`-- ${r.kind} ${r.typname}${r.labels ? `: ${r.labels}` : ""}`);
}

section("tables and columns");
for (const r of await rows(`
  select c.relname as table_name,
         string_agg(
           format('%s %s%s%s',
             a.attname,
             format_type(a.atttypid, a.atttypmod),
             case when a.attnotnull then ' not null' else '' end,
             case when d.adbin is not null
                  then ' default ' || pg_get_expr(d.adbin, d.adrelid) else '' end),
           E'\n--   ' order by a.attnum) as cols
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum
   where n.nspname = 'public' and c.relkind = 'r'
   group by c.relname order by c.relname`)) {
  say(`-- ${r.table_name}`);
  say(`--   ${r.cols}`);
  say("");
}

section("constraints");
for (const r of await rows(`
  select c.relname as table_name, con.conname, pg_get_constraintdef(con.oid) as def
    from pg_constraint con
    join pg_class c on c.oid = con.conrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
   order by c.relname, con.conname`)) {
  say(`alter table public.${r.table_name} add constraint ${r.conname} ${r.def};`);
}

section("indexes");
for (const r of await rows(`
  select indexdef from pg_indexes where schemaname = 'public' order by tablename, indexname`)) {
  say(`${r.indexdef};`);
}

section("sequences");
for (const r of await rows(`
  select c.relname, s.seqstart, s.seqincrement, s.seqmax
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_sequence s on s.seqrelid = c.oid
   where n.nspname = 'public' order by c.relname`)) {
  say(`-- ${r.relname} start ${r.seqstart} increment ${r.seqincrement} max ${r.seqmax}`);
}

section("views");
for (const r of await rows(`
  select c.relname,
         coalesce((select option_value from pg_options_to_table(c.reloptions)
                    where option_name = 'security_invoker'), 'not set') as security_invoker,
         pg_get_viewdef(c.oid, true) as def
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('v', 'm')
   order by c.relname`)) {
  say(`-- security_invoker: ${r.security_invoker}`);
  say(`create or replace view public.${r.relname} as`);
  say(`${r.def}`);
  say("");
}

section("functions");
for (const r of await rows(`
  select pg_get_functiondef(p.oid) as def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prokind in ('f', 'p')
   order by p.proname, pg_get_function_identity_arguments(p.oid)`)) {
  say(`${r.def};`);
  say("");
}

section("triggers");
for (const r of await rows(`
  select pg_get_triggerdef(t.oid) as def
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and not t.tgisinternal
   order by c.relname, t.tgname`)) {
  say(`${r.def};`);
}

section("row-level security");
for (const r of await rows(`
  select c.relname, c.relrowsecurity, c.relforcerowsecurity
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r'
   order by c.relname`)) {
  say(
    `-- ${r.relname}: rls ${r.relrowsecurity ? "enabled" : "DISABLED"}${
      r.relforcerowsecurity ? ", forced" : ""
    }`,
  );
}
say("");
for (const r of await rows(`
  select tablename, policyname, permissive, roles::text as roles, cmd,
         coalesce(qual, '-') as qual, coalesce(with_check, '-') as with_check
    from pg_policies where schemaname = 'public'
   order by tablename, policyname`)) {
  say(`-- ${r.tablename}.${r.policyname}  ${r.permissive} ${r.cmd} to ${r.roles}`);
  say(`--   using      ${r.qual}`);
  say(`--   with check ${r.with_check}`);
}

/*
 * The grants, which is the part migrations are least reliable about. Supabase
 * hands every new object in `public` to `anon` and `authenticated` by default,
 * and a migration that forgot to revoke reads as though it closed something it
 * left open - so the catalog is the only honest record. Column grants are
 * listed separately because closing one column means naming the rest, and a
 * table that looks fully granted may not be.
 */
section("table grants");
for (const r of await rows(`
  select table_name, grantee, string_agg(privilege_type, ', ' order by privilege_type) as privs
    from information_schema.role_table_grants
   where table_schema = 'public' and grantee in ('anon', 'authenticated', 'service_role')
   group by table_name, grantee
   order by table_name, grantee`)) {
  say(`-- ${r.table_name} → ${r.grantee}: ${r.privs}`);
}

section("column grants");
for (const r of await rows(`
  select table_name, column_name, grantee,
         string_agg(privilege_type, ', ' order by privilege_type) as privs
    from information_schema.column_privileges
   where table_schema = 'public' and grantee in ('anon', 'authenticated', 'service_role')
   group by table_name, column_name, grantee
   order by table_name, column_name, grantee`)) {
  say(`-- ${r.table_name}.${r.column_name} → ${r.grantee}: ${r.privs}`);
}

section("function grants");
for (const r of await rows(`
  select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as fn,
         r.rolname as grantee
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    cross join (select rolname from pg_roles where rolname in ('anon', 'authenticated', 'service_role')) r
   where n.nspname = 'public'
     and has_function_privilege(r.rolname, p.oid, 'EXECUTE')
   order by 1, 2`)) {
  say(`-- ${r.fn} → ${r.grantee}`);
}

section("scheduled jobs");
for (const r of await rows(`
  select jobid, schedule, jobname, active from cron.job order by jobid`)) {
  say(`-- ${r.jobid} ${r.jobname}  ${r.schedule}  ${r.active ? "active" : "INACTIVE"}`);
}

const counts = await rows(`
  select
    (select count(*) from pg_tables where schemaname = 'public') as tables,
    (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public') as functions,
    (select count(*) from pg_policies where schemaname = 'public') as policies,
    (select count(*) from public.migrations_applied) as migrations`);
say("");
say(`-- ${counts[0].tables} tables, ${counts[0].functions} functions, ${counts[0].policies} policies`);
say(`-- ${counts[0].migrations} migrations recorded as applied`);

await client.end();

// fileURLToPath, not pathname: this path has spaces in it ("Francis Weah
// Insurance Agency", "Zion crm"), and pathname percent-encodes them - which
// does not fail, it silently creates a folder called "Zion%20crm".
const dir = typeof outDir === "string" ? outDir : fileURLToPath(outDir);
await mkdir(dir, { recursive: true });
const stamp = now.slice(0, 10);
const path = `${dir.replace(/[/\\]$/, "")}/${stamp}-zion-schema.sql`;
await writeFile(path, out.join("\n") + "\n", "utf8");

console.log(`   ${counts[0].tables} tables, ${counts[0].functions} functions, ${counts[0].policies} policies`);
console.log(`   ${counts[0].migrations} migrations recorded as applied`);
console.log(`   ${out.length} lines written to`);
console.log(`   ${path}`);
