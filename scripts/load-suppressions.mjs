/**
 * Loads SMS suppressions from a carrier export into
 * `public.sms_number_suppressions`.
 *
 *   node --env-file=.env.local scripts/load-suppressions.mjs "<path to the export>.csv"
 *
 * The export lives in the cutover working folder, outside the repository,
 * because it holds client phone numbers and names. This script is tracked and
 * the data is not: the path comes in as an argument, nothing identifying is
 * printed, and no number or name is ever written to stdout - the report is
 * counts and reasons only. That is the same rule a one-time SQL script
 * follows when it names its rows by the rule that finds them.
 *
 * What it writes, and the distinction that matters:
 *
 *   STOP_KEYWORD          somebody sent STOP. That is a refusal they gave, and
 *                         the reason says so.
 *   TWILIO_ERROR_CODE 3xxxx  the carrier cannot deliver to the number at all -
 *                         30003 unreachable handset, 30005 unknown number,
 *                         30006 landline or unreachable carrier. Nobody
 *                         refused anything. The reason records the carrier
 *                         state as at the export's date and asserts no
 *                         refusal, which is what the owner ruled.
 *
 * It never writes a consent event. A suppression is what the carrier is
 * doing; consent is what the person said. 0449 exists to keep those apart.
 *
 * Re-running it changes nothing: a number already on file is left alone and
 * counted as such, so this is safe to run twice.
 */
import { readFile } from "node:fs/promises";
import pg from "pg";

const path = process.argv[2];
if (!path) {
  console.error('Usage: node --env-file=.env.local scripts/load-suppressions.mjs "<export>.csv"');
  process.exit(1);
}

const text = await readFile(path, "utf8");
const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
const head = lines[0].split(",").map((h) => h.trim());
const col = (name) => {
  const i = head.indexOf(name);
  if (i < 0) {
    console.error(`the export has no "${name}" column; it has: ${head.join(", ")}`);
    process.exit(1);
  }
  return i;
};
const iPhone = col("phone");
const iStatus = col("sms_dnd_status");
const iMessage = col("sms_dnd_message");

// The date the carrier state was read, taken from the export rather than from
// today's clock: the rows describe what was true when it was pulled.
const asAt = process.env.ZION_EXPORT_AS_AT ?? "18 December 2026";

const rows = lines.slice(1).map((line) => {
  // These exports have no quoted commas in the fields this script reads.
  const f = line.split(",");
  const phone = (f[iPhone] ?? "").trim();
  const status = (f[iStatus] ?? "").trim();
  const message = (f[iMessage] ?? "").trim();
  const stop = message.toUpperCase().includes("STOP_KEYWORD");
  const code = (message.match(/TWILIO_ERROR_CODE:\s*(\d+)/i) ?? [])[1] ?? null;

  const reason = stop
    ? `STOP keyword at the carrier, as at ${asAt}. The person sent STOP, so this is a refusal they gave; the carrier has held the number shut since. Carrier DND status "${status}".`
    : code
      ? `Carrier DND as at ${asAt}: Twilio error ${code}, so the carrier cannot deliver a text to this number. No consent event is on file for it and no refusal is asserted - nobody said they did not want texts. Carrier DND status "${status}".`
      : `Carrier DND as at ${asAt}, with no code given in the export. No consent event is on file and no refusal is asserted. Carrier DND status "${status}".`;

  return { phone, kind: stop ? "STOP" : code ? `carrier ${code}` : "carrier, no code", reason };
});

if (rows.length === 0) {
  console.error("the export has no rows");
  process.exit(1);
}

const c = new pg.Client({
  host: process.env.SUPABASE_DB_HOST,
  port: Number(process.env.SUPABASE_DB_PORT ?? 5432),
  user: process.env.SUPABASE_DB_USER ?? "postgres",
  password: process.env.SUPABASE_DB_PASSWORD,
  database: process.env.SUPABASE_DB_NAME ?? "postgres",
  ssl: { rejectUnauthorized: false },
});
await c.connect();

const source = `Carrier export, ${asAt}`;
let added = 0;
let already = 0;
const byKind = new Map();

try {
  await c.query("begin");
  for (const r of rows) {
    const res = await c.query(
      `insert into public.sms_number_suppressions (phone, reason, source)
       values (public.normalize_phone($1), $2, $3)
       on conflict (phone) do nothing
       returning phone`,
      [r.phone, r.reason, source],
    );
    if (res.rowCount === 1) added += 1;
    else already += 1;
    byKind.set(r.kind, (byKind.get(r.kind) ?? 0) + 1);
  }
  await c.query("commit");
} catch (e) {
  await c.query("rollback");
  console.error(`nothing was written: ${e.message}`);
  process.exit(1);
} finally {
  const standing = await c.query(
    "select count(*)::int as n from public.sms_number_suppressions where lifted_at is null",
  );
  console.log(`${rows.length} row(s) read from the export`);
  console.log(`  ${added} added, ${already} already on file`);
  for (const [kind, n] of [...byKind].sort()) console.log(`  ${n} × ${kind}`);
  console.log(`${standing.rows[0].n} suppression(s) now standing`);
  await c.end();
}
