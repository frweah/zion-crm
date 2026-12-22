/**
 * A new object in `public` is closed with `revoke all`, not with a list of
 * privilege names (owner, 22 December 2026).
 *
 * The rule before this one asked for "an explicit revoke naming the privileges
 * it must not have", and that is the half that failed. 0451's
 * `read_rate_samples` arrived granting SELECT and holding INSERT, UPDATE and
 * DELETE as well; those three were revoked, the migration read as closed, and
 * the catalogue three days later still had `authenticated` holding TRUNCATE,
 * TRIGGER, REFERENCES and MAINTAIN on it. A revoke naming three privileges out
 * of seven satisfied the rule as it was written. **A list of privilege names is
 * a list that goes stale; `revoke all` plus the grants the object needs is
 * not.**
 *
 * So, for every object a migration creates in `public`:
 *
 *   revoke all on <object> from anon, authenticated;
 *   grant <exactly what it needs> to <exactly who needs it>;
 *
 * Two things this reads that the earlier rule did not, both of them faults
 * found in the same week in migrations written to enforce the rule itself:
 *
 * 1. **A table's identity sequence is its own object.** 0464 revoked all on
 *    `definition_history` and left `definition_history_id_seq` holding USAGE,
 *    SELECT and UPDATE for `anon` and `authenticated`, because `revoke … on
 *    table` does not reach the sequence behind an identity column. Seventeen
 *    other sequences in this schema are open for exactly that reason.
 * 2. **Every function the migration defines, trigger functions included.**
 *    0464 closed `definition_hash` and the event-trigger function and left
 *    `definition_history_is_forward_only` executable by every seat, and its own
 *    verify script was green because it asked about the two functions whoever
 *    wrote it had in mind rather than about every function the file creates.
 *
 * What this check is NOT. It reads the migration's text, which says what was
 * asked for; the catalogue says what happened, and only a verify script can ask
 * the catalogue. Both halves are the rule - the same division as
 * `check-migrations` and the ledger. A migration that writes the revoke and
 * does not apply cleanly is still a migration that changed nothing, and a
 * migration whose revoke is there in text can still come out with the grant
 * held if a later statement hands it back. This catches the file that never
 * asked.
 */
import { readdir, readFile } from "node:fs/promises";

/**
 * The rule starts at the migration after the ruling.
 *
 * 0465 and everything before it are not judged by it: the rule is new, and a
 * check that failed four hundred and sixty-five historical migrations would be
 * turned off within the hour. The 675 grants those files left behind are a
 * separate question, under review and deliberately not touched here. Written as
 * a number with the date beside it so that moving it is a decision somebody
 * takes on purpose.
 */
const FROM = 466;

const problems = [];
const bad = (line) => problems.push(line);

/**
 * Comments and function bodies are not statements.
 *
 * Block comments are stripped because of 0394: the first grants survey read
 * `--` only, found a `grant select (direction) on public.contact_log` sitting
 * under a `/** *\/` header, and reported a grant nobody had asked for. Dollar
 * quoted bodies are stripped so that a `create table` written inside a
 * function, or the word `revoke` inside one, is not read as this migration's
 * own statement - the revoke has to be in the file where a person reviewing it
 * will see it.
 */
function statementsOnly(sql) {
  let s = sql.replace(/\/\*[\s\S]*?\*\//g, " ");
  s = s.replace(/--[^\n]*/g, " ");
  s = s.replace(/\$([A-Za-z_]*)\$[\s\S]*?\$\1\$/g, " $BODY$ ");
  return s;
}

const unquote = (n) => n.replace(/"/g, "").replace(/^public\./i, "").toLowerCase();

/** The parenthesised body of `create table … (` , read by counting brackets. */
function bracketedFrom(sql, index) {
  const open = sql.indexOf("(", index);
  if (open < 0) return "";
  let depth = 0;
  for (let i = open; i < sql.length; i++) {
    if (sql[i] === "(") depth++;
    else if (sql[i] === ")" && --depth === 0) return sql.slice(open + 1, i);
  }
  return sql.slice(open + 1);
}

/**
 * Every object the file creates, and for a table every sequence that comes with
 * it. An identity or serial column's sequence is named by Postgres as
 * `<table>_<column>_seq`, which is deterministic, so it is computed rather than
 * guessed at.
 */
function created(sql) {
  const objects = [];
  const re =
    /\bcreate\s+(?:or\s+replace\s+)?(table|view|materialized\s+view|sequence|function)\s+(?:if\s+not\s+exists\s+)?((?:public\.)?(?:"[^"]+"|[a-z_][a-z0-9_$]*))/gi;
  for (let m; (m = re.exec(sql)); ) {
    const kind = m[1].replace(/\s+/g, " ").toLowerCase();
    const name = unquote(m[2]);
    objects.push({ kind: kind === "materialized view" ? "view" : kind, name });
    if (kind !== "table") continue;
    const body = bracketedFrom(sql, re.lastIndex);
    const col =
      /(?:^|,)\s*(?:"([^"]+)"|([a-z_][a-z0-9_$]*))\s+[^,()]*?(?:\bgenerated\s+(?:always|by\s+default)\s+as\s+identity\b|\b(?:big|small)?serial\b)/gi;
    for (let c; (c = col.exec(body)); ) {
      const column = (c[1] ?? c[2]).toLowerCase();
      objects.push({ kind: "sequence", name: `${name}_${column}_seq`, behind: name });
    }
  }
  return objects;
}

/** Does the file revoke everything on this object from both seats? */
function revokeFor(sql, name) {
  const re = new RegExp(
    String.raw`\brevoke\s+([a-z_, ()]*?)\s+on\s+(?:table\s+|function\s+|sequence\s+|view\s+)?` +
      String.raw`(?:public\.)?"?${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"?` +
      String.raw`(?:\s*\([^)]*\))?\s+from\s+([a-z_,\s"]+)`,
    "gi",
  );
  let sawRoles = false;
  const listed = [];
  for (let m; (m = re.exec(sql)); ) {
    const roles = m[2].toLowerCase();
    if (!(roles.includes("anon") && roles.includes("authenticated"))) continue;
    sawRoles = true;
    const privs = m[1].trim().toLowerCase();
    if (/^all(\s+privileges)?$/.test(privs)) return { closed: true, listed: [] };
    listed.push(privs);
  }
  return { closed: false, listed, sawRoles };
}

const dir = new URL("../supabase/migrations/", import.meta.url);
const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
let judged = 0;

for (const file of files) {
  const seq = Number(file.slice(0, 4));
  if (!Number.isFinite(seq) || seq < FROM) continue;
  judged++;
  const sql = statementsOnly(await readFile(new URL(file, dir), "utf8"));
  const seen = new Set();
  for (const obj of created(sql)) {
    const key = `${obj.kind} ${obj.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const { closed, listed } = revokeFor(sql, obj.name);
    if (closed) continue;
    const what = obj.behind
      ? `the sequence behind ${obj.behind}'s identity column, ${obj.name}`
      : `the ${obj.kind} ${obj.name}`;
    if (listed.length) {
      bad(
        `${file} revokes ${listed.join("; ")} on ${what} rather than all - ` +
          `a list of privilege names is a list that goes stale`,
      );
    } else {
      bad(
        `${file} creates ${what} and never says ` +
          `revoke all on it from anon, authenticated`,
      );
    }
  }
}

if (problems.length) {
  console.error("--- NEW OBJECT GRANTS ---");
  for (const p of problems) console.error("  " + p);
  console.error(`${problems.length} object${problems.length === 1 ? "" : "s"} left open in the file`);
  process.exit(1);
}
console.log(
  `--- NEW OBJECT GRANTS VERIFIED --- ${judged} migration${judged === 1 ? "" : "s"} from ${FROM} on, ` +
    `every object they create closed with revoke all`,
);
