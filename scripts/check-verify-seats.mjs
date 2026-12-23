#!/usr/bin/env node
/*
 * A verify script does not call a caller-gated function without a seat, unless
 * it says why.
 *
 * ## Why this exists
 *
 * On 22 December 2026 three gates were found answering null for a caller with
 * no active row in `staff`, so `if not <gate>() then raise` did not fire and the
 * caller was waved through. Two verify scripts were passing *because of* that:
 * `verify_one_door` called `add_authorization` as postgres and called the
 * result "the door works", and `verify_billing_unlocked` called `bulk_close` as
 * `service_role`. A suite that can certify a hole is a suite whose green is not
 * evidence, so the instrument is held by a check rather than by a sweep nobody
 * will run again.
 *
 * ## What counts as a seat
 *
 * A seat a role-based gate can actually be satisfied by. Two callers have none:
 * postgres with no `request.jwt.claims`, and `service_role`, which never has an
 * `auth.uid()` - so `current_staff_role()` is null for it exactly as it is for
 * nobody at all. Writing the rule as "connected as postgres" is what let
 * `verify_billing_unlocked` through a first version of the sweep: one of the two
 * known examples, missed, which would have turned an undercount into a report.
 *
 * ## The declaration
 *
 * `-- unseated: <why>` on the call's line or the line above it. Not an
 * exemption on the file, and not a list kept here: the reason sits beside the
 * call, where whoever changes the call reads it. There are legitimate reasons -
 * a function that admits a caller with no `auth.uid()` on purpose, a block
 * asserting that the refusal happens - and each one is worth a sentence.
 *
 * ## Reading the bodies without a database
 *
 * prebuild runs inside the deployment and has no credentials, so which
 * functions gate on the caller is worked out from the migrations' own text:
 * the LAST migration to define each function wins, because almost everything
 * here is `create or replace` and the oldest file reads most like the rule.
 */
import { readdir, readFile } from "node:fs/promises";

const problems = [];
const bad = (m) => problems.push(m);

// ── which functions gate on the caller ────────────────────────────
const GATE =
  /(is_active_staff|billing_hands|warrant_hands|current_staff_role|is_admin|staff_hands|can_see_client|current_staff_is_system|keeps_client_records)\s*\(/;

const migDir = new URL("../supabase/migrations/", import.meta.url);
const migFiles = (await readdir(migDir)).filter((f) => f.endsWith(".sql")).sort();
const latest = new Map();
for (const file of migFiles) {
  const sql = (await readFile(new URL(file, migDir), "utf8")).replace(/\r\n/g, "\n");
  const re = /\bcreate\s+(?:or\s+replace\s+)?function\s+(?:public\.)?([a-z_][a-z0-9_$]*)\s*\(/gi;
  for (let m; (m = re.exec(sql)); ) {
    // The body is whatever sits between this function's dollar quotes.
    const open = sql.slice(m.index).match(/\$([A-Za-z_]*)\$/);
    if (!open) continue;
    const from = m.index + open.index + open[0].length;
    const close = sql.indexOf(open[0], from);
    if (close < 0) continue;
    latest.set(m[1].toLowerCase(), sql.slice(from, close));
  }
}

const gatedOnCaller = new Set();
const admitsServiceRole = new Set();
for (const [name, body] of latest) {
  if (!GATE.test(body) || !/insufficient_privilege/.test(body)) continue;
  gatedOnCaller.add(name);
  if (/auth\.role\s*\(|filing_caller_role\s*\(|service_role/.test(body)) admitsServiceRole.add(name);
}

if (gatedOnCaller.size < 40) {
  bad(
    `only ${gatedOnCaller.size} caller-gated function(s) found in the migrations - ` +
      "the bodies are not being read, so a clean result means nothing",
  );
}

// ── walk each verify script, carrying the seat along ──────────────
/**
 * Statements, each remembering the line it began on.
 *
 * Block comments are skipped whole. The house style is long `/*` comments
 * written in English, so they contain apostrophes - "the practice's baseline" -
 * and a scanner that does not know that meets one, decides a string literal has
 * begun, and swallows every line to the next apostrophe. Line numbers and the
 * seat state carried past such a comment are then both wrong.
 */
function statements(text) {
  const out = [];
  let buf = "", line = 1, startLine = 1;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\n") line++;
    if (ch === "-" && text[i + 1] === "-") {
      while (i < text.length && text[i] !== "\n") i++;
      line++; buf += "\n"; continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) {
        if (text[i] === "\n") line++;
        i++;
      }
      i++; buf += " "; continue;
    }
    if (ch === "'") {
      buf += ch; i++;
      while (i < text.length && !(text[i] === "'" && text[i + 1] !== "'")) {
        if (text[i] === "'" && text[i + 1] === "'") { buf += "''"; i += 2; continue; }
        if (text[i] === "\n") line++;
        buf += text[i]; i++;
      }
      buf += "'"; continue;
    }
    if (ch === ";") { out.push({ sql: buf.trim(), line: startLine }); buf = ""; startLine = line; continue; }
    buf += ch;
    if (buf.trim() === "") startLine = line;
  }
  if (buf.trim()) out.push({ sql: buf.trim(), line: startLine });
  return out;
}

const dir = new URL("../supabase/", import.meta.url);
const files = (await readdir(dir)).filter((f) => /^verify_.*\.sql$/.test(f)).sort();
let sites = 0, declared = 0;

for (const file of files) {
  const text = (await readFile(new URL(file, dir), "utf8")).replace(/\r\n/g, "\n");
  const lines = text.split("\n");
  let role = "postgres", claims = false;

  for (const st of statements(text)) {
    const s = st.sql.replace(/\s+/g, " ");

    const roleSet = s.match(/set_config\(\s*'role'\s*,\s*'([a-z_]*)'/i)
      ?? s.match(/\bset\s+(?:local\s+)?role\s+(?:to\s+)?'?([a-z_]+)'?/i);
    if (roleSet) role = (roleSet[1] || "postgres").toLowerCase();
    if (/\breset\s+role\b/i.test(s)) role = "postgres";
    if (/set_config\(\s*'request\.jwt\.claims'/i.test(s)) {
      claims = !/set_config\(\s*'request\.jwt\.claims'\s*,\s*''\s*(,|\))/i.test(s);
    }

    const unseated = (role === "postgres" && !claims) || role === "service_role";
    if (!unseated) continue;

    // String literals blanked: `has_function_privilege('authenticated',
    // 'public.add_authorization(uuid, ...)', 'execute')` names a function and
    // calls nothing.
    const code = s.replace(/'(?:[^']|'')*'/g, "''");
    for (const m of code.matchAll(/\bpublic\.([a-z_][a-z0-9_]*)\s*\(/gi)) {
      const fn = m[1].toLowerCase();
      if (!gatedOnCaller.has(fn)) continue;
      if (role === "service_role" && admitsServiceRole.has(fn)) continue;
      sites++;
      const near = [lines[st.line - 1] ?? "", lines[st.line - 2] ?? "", lines[st.line - 3] ?? ""];
      if (near.some((l) => /--\s*unseated:\s*\S/.test(l))) { declared++; continue; }
      bad(
        `${file}:${st.line} calls ${fn} as ${role === "service_role" ? "service_role" : "postgres with no seat"} ` +
          "and does not say why - add `-- unseated: <why>` on that line or just above it",
      );
    }
  }
}

console.log("--- VERIFY SEATS ---");
if (problems.length) {
  for (const p of problems) console.error("  " + p);
  console.error(`\n${problems.length} undeclared unseated call(s)`);
  process.exit(1);
}
console.log(
  `  ok  ${files.length} verify scripts, ${gatedOnCaller.size} caller-gated functions; ` +
    `${sites} unseated call site(s), all ${declared} declared`,
);
console.log("\n--- VERIFY SEATS VERIFIED ---");
