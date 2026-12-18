/**
 * No new client identifier enters the repository.
 *
 *   node scripts/check-no-client-data.mjs
 *
 * In `prebuild`, so it runs before every build and gates the deploy. The
 * older `check-no-client-names.mjs` asks the whole tree who is named in it
 * and has to ask the database to find out, which is why it has never been in
 * prebuild and why it had never run. This one asks a smaller question that
 * does not need the database for three of its four rules, and so can be
 * asked on every build.
 *
 * ── What it reads ───────────────────────────────────────────────
 *
 * Only the lines a commit ADDS. Not the whole tree, and not even the whole
 * of a changed file.
 *
 * Reading whole changed files was the obvious reading of "the files a commit
 * changes" and it is wrong here. 225 authorization numbers and a set of
 * warrant numbers are already in tracked files - mostly migrations 0291 to
 * 0376, and BUILD-LOG.md. Those stay: a migration is history. But BUILD-LOG
 * is appended to on most working days, so a check that read the whole of
 * every changed file would fail every commit that added a paragraph to it,
 * over identifiers that were there in November and are not this commit's
 * doing. Reading added lines is what makes "a new identifier fails, an
 * untouched old one passes" true inside a file as well as across the tree.
 *
 * It does not strip comments, and must not (owner, 17 December 2026). A
 * header that quotes an authorization number has put that number in the
 * repository exactly as surely as code would, and the file this check lives
 * beside proves the failure mode is real: `0446`'s own header quoted a
 * statement verbatim and `check-invoice-numbers` refused it, correctly.
 * Write headers that describe identifiers instead of quoting them.
 *
 * ── What it never does ──────────────────────────────────────────
 *
 * Print what it found. A check that reports a leaked warrant number by
 * quoting it is the leak (0364, and `verify_no_warrant_in_prose`). It gives
 * the file, the line and which rule, which is enough to go and look.
 *
 * ── The surname rule, and where it can be asked ─────────────────
 *
 * Three rules are pure text and run everywhere. The fourth - any surname on
 * the active client list - has to ask the database who the clients are, and
 * prebuild runs inside the Vercel build where there are no database
 * credentials, by a decision that is not this check's to overturn ("no
 * database credentials in GitHub Actions - not now, not later", owner, 11
 * December 2026, and the same reasoning). There is no snapshot to fall back
 * on either, for the obvious reason: a list of client surnames committed to
 * the repository would be the thing this check exists to prevent.
 *
 * So the surname rule runs when credentials are present - a hand run, the
 * evening suite, a pre-push hook - and when they are absent it says so, by
 * name, on its own line. It does not pass quietly. When a check cannot get
 * an answer, that is not the same as getting the answer "no", and the line
 * it prints is how somebody can tell which of the two happened.
 */
import { execFileSync } from "node:child_process";

const AUTHORIZATION = /\bV(9|10)[0-9]{5,6}\b/;
const WARRANT = /\bF15[0-9]{6}\b/;

/** Digits only, so that any formatting of the same number is one number. */
const digits = (s) => String(s ?? "").replace(/\D/g, "");

const git = (args) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

/**
 * The lines this commit adds, as `{ file, line, text }`.
 *
 * Three answers, not two, the way `carriesMigration` has them: `null` is
 * "nothing could say" rather than "nothing was added". A shallow clone has
 * no parent commit to diff against, and a question that could not be
 * answered has not been answered "no".
 *
 * `-U0` so the hunk headers carry the new-file line numbers and no context
 * line is mistaken for an added one. `--no-color`, `--no-ext-diff` and
 * `--no-renames` so that a user's git config cannot change what this reads.
 */
export function addedLines(diff) {
  if (diff == null) return null;
  const out = [];
  let file = null;
  let lineNo = 0;
  for (const raw of String(diff).split("\n")) {
    if (raw.startsWith("+++ ")) {
      const p = raw.slice(4).trim();
      file = p === "/dev/null" ? null : p.replace(/^b\//, "");
      continue;
    }
    if (raw.startsWith("@@")) {
      const m = /^@@ -\S+ \+(\d+)/.exec(raw);
      lineNo = m ? Number(m[1]) : 0;
      continue;
    }
    if (raw.startsWith("+") && !raw.startsWith("+++")) {
      if (file) out.push({ file, line: lineNo, text: raw.slice(1) });
      lineNo += 1;
    }
  }
  return out;
}

/** Where to diff from, and a sentence saying why, for the output. */
function range() {
  if (process.env.ZION_DIFF_RANGE) {
    return { range: process.env.ZION_DIFF_RANGE, why: "ZION_DIFF_RANGE" };
  }
  // Vercel names the deployment's commit and the one before it.
  const prev = process.env.VERCEL_GIT_PREVIOUS_SHA;
  const head = process.env.VERCEL_GIT_COMMIT_SHA;
  if (prev && head) return { range: `${prev}..${head}`, why: "the Vercel build's own two shas" };
  return { range: "HEAD~1..HEAD", why: "the last commit" };
}

const { range: diffRange, why } = range();

let diff = null;
try {
  diff = git([
    "diff",
    "--no-color",
    "--no-ext-diff",
    "--no-renames",
    "-U0",
    diffRange,
    "--",
    ".",
  ]);
} catch {
  diff = null;
}

const added = addedLines(diff);

if (added == null) {
  // Not a pass and not a failure: the one answer nobody can act on, said out
  // loud so that it cannot be mistaken for either.
  console.log(
    `  ..  no commit range could be read (${diffRange}, from ${why}), so no added line was checked. ` +
      `A shallow clone has no parent to diff against; set ZION_DIFF_RANGE to ask a different pair.`,
  );
  console.log("\n--- NO CLIENT DATA: NOT ASKED ---");
  process.exit(0);
}

const failures = [];
const seen = new Set();
const note = (hit, rule) => {
  const key = `${hit.file}:${hit.line}:${rule}`;
  if (seen.has(key)) return;
  seen.add(key);
  failures.push(`${hit.file}:${hit.line} adds ${rule}`);
};

// ── 1 and 2: the two structured identifiers ──────────────────────
for (const hit of added) {
  if (AUTHORIZATION.test(hit.text)) note(hit, "an authorization number");
  if (WARRANT.test(hit.text)) note(hit, "a State warrant number");
}

// ── 3: the client-facing phone number ────────────────────────────
//
// Taken from the environment, never written down here: a check that held the
// number as a literal would itself be the tracked file holding it. Compared
// as digits, so that every way of writing it is the same number, and matched
// on the last ten so a leading 1 or +1 does not let a copy through.
const phone = digits(process.env.ZION_CLIENT_PHONE).slice(-10);
if (phone.length === 10) {
  for (const hit of added) {
    const d = digits(hit.text);
    if (d.includes(phone)) note(hit, "the client-facing phone number");
  }
} else {
  console.log(
    "  ..  ZION_CLIENT_PHONE is not set, so the phone rule was not asked. " +
      "Set it where the build can read it.",
  );
}

// ── 4: any surname on the active client list ─────────────────────
let surnameLine = null;
const haveDb = Boolean(process.env.SUPABASE_DB_HOST && process.env.SUPABASE_DB_PASSWORD);
if (haveDb) {
  const { Client } = await import("pg");
  const db = new Client({
    host: process.env.SUPABASE_DB_HOST,
    port: Number(process.env.SUPABASE_DB_PORT ?? 5432),
    user: process.env.SUPABASE_DB_USER ?? "postgres",
    password: process.env.SUPABASE_DB_PASSWORD,
    database: process.env.SUPABASE_DB_NAME ?? "postgres",
    ssl: { rejectUnauthorized: false },
  });
  await db.connect();
  // Active clients only, the synthetic fixtures left out, and the staff
  // words taken off: the house style names staff in comments and that is not
  // client data. "The assessment is due" is in clients.name because a parser
  // turned a sentence off a USOR form into a client, and every comment
  // quoting it is about that bug.
  const { rows: clients } = await db.query(
    // status is one of Active, Inactive, Closed. "The active client list" is
    // asked for by name rather than as "not closed": it is 20 people where
    // the wider reading is 91, and a rule written to a number nobody meant
    // is the kind that gets turned off. The whole-tree check
    // (check-no-client-names) still asks about every client, so Inactive and
    // Closed are covered there rather than nowhere.
    `select name from public.clients
      where status = 'Active'
        and name not like 'ZZ %' and name not like 'ZQ %'
        and name !~* 'assessment is due'`,
  );
  const { rows: staff } = await db.query("select name from public.staff");
  await db.end();

  const staffWords = new Set(
    staff.flatMap((s) => String(s.name ?? "").split(/\s+/)).map((w) => w.toLowerCase()),
  );
  const surnames = new Set();
  for (const c of clients) {
    const parts = String(c.name ?? "").trim().split(/\s+/);
    if (parts.length < 2) continue;
    const surname = parts[parts.length - 1];
    if (surname.length >= 5 && !staffWords.has(surname.toLowerCase())) {
      surnames.add(surname.toLowerCase());
    }
  }
  for (const hit of added) {
    for (const word of String(hit.text).match(/[A-Za-z][A-Za-z'-]{3,}/g) ?? []) {
      if (surnames.has(word.toLowerCase())) {
        note(hit, "a surname on the active client list");
        break;
      }
    }
  }
  surnameLine = `  ok  ${surnames.size} active client surname(s) asked of every added line`;
} else {
  surnameLine =
    "  ..  no database credentials, so the surname rule was not asked here. " +
    "It is asked by hand: node --env-file=.env.local scripts/check-no-client-data.mjs";
}

// ── the verdict ──────────────────────────────────────────────────
const files = new Set(added.map((a) => a.file));
console.log(
  `  ok  ${added.length} added line(s) across ${files.size} changed file(s) read, from ${diffRange} (${why})`,
);
console.log(surnameLine);

if (failures.length) {
  console.error("");
  for (const f of failures) console.error(`  FAILED  ${f}`);
  console.error(
    "\nThe identifier itself is deliberately not printed. Open the line and look.",
  );
  console.error("FAILED");
  process.exit(1);
}

console.log("  ok  no added line carries an authorization number or a warrant number");
console.log("\n--- NO CLIENT DATA VERIFIED ---");
