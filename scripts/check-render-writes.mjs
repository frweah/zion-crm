/**
 * A page does not write while it renders.
 *
 * The onboarding screen awaited `finishIfDone` in the middle of its render:
 * every load by a seat that had finished and not been marked ran
 * `refresh_onboarding` and then sent an email to every active Admin, with the
 * response held open on both. A render is not promised to happen once - React
 * may run a server component again - and a screen that was rendering four and
 * a half times a second for sixty-five minutes on 17 December is the case this
 * costs something in.
 *
 * So a write in a `page.tsx` or a `layout.tsx` has to sit inside `after(...)`,
 * which Next runs once the response has gone, or be named here with the reason
 * it belongs where it is. Nothing is refused for being a write; what is refused
 * is a write the response waits on.
 *
 * It reads calls rather than words: `.insert(`, `.update(`, `.delete(` and
 * `.upsert(` on a Supabase builder, plus the write helpers named below, which
 * are the ones that look like reads at the call site. `.rpc(` is deliberately
 * not in the list - most of the practice's reads go through a function, and a
 * check that failed every one of them would be turned off in a week.
 */
import { readFileSync, statSync } from "node:fs";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const failures = [];

/** Helpers that write and do not look like it at the call site. */
const WRITE_HELPERS = ["finishIfDone"];

/**
 * A write that belongs in the render, with the reason.
 *
 * Each entry is asked of the file: a path that is gone, or a file that no
 * longer writes, is reported rather than left as an allowance covering
 * whatever is written there next.
 */
const MAY_WRITE = [
  {
    file: "app/(app)/admin/documents/records-request/[id]/page.tsx",
    why: "the stamp is the disclosure that happened - opening the bundle is what produced it, and the row says who produced it first",
    note: "it would sit as well in after(); it is left alone because this is an Admin screen the owner checks by hand",
  },
];

function stripped(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

/** The span of each `after(` call's arguments, so a write inside one is seen. */
function afterSpans(code) {
  const spans = [];
  const re = /\bafter\s*\(/g;
  let m;
  while ((m = re.exec(code)) !== null) {
    let depth = 0;
    for (let i = m.index + m[0].length - 1; i < code.length; i += 1) {
      if (code[i] === "(") depth += 1;
      else if (code[i] === ")") {
        depth -= 1;
        if (depth === 0) {
          spans.push([m.index, i]);
          break;
        }
      }
    }
  }
  return spans;
}

function walk(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(full));
    else if (e.name === "page.tsx" || e.name === "layout.tsx") out.push(full);
  }
  return out;
}

let asked = 0;
const WRITES = new RegExp(
  `\\.(insert|update|delete|upsert)\\s*\\(|\\b(${WRITE_HELPERS.join("|")})\\s*\\(`,
  "g",
);

for (const file of walk(path.join(root, "app"))) {
  const where = path.relative(root, file).replaceAll("\\", "/");
  const code = stripped(readFileSync(file, "utf8"));
  const spans = afterSpans(code);
  const allowed = MAY_WRITE.find((m) => m.file === where);

  let m;
  WRITES.lastIndex = 0;
  let found = 0;
  while ((m = WRITES.exec(code)) !== null) {
    found += 1;
    if (spans.some(([a, b]) => m.index > a && m.index < b)) {
      asked += 1;
      continue;
    }
    if (allowed) {
      asked += 1;
      continue;
    }
    failures.push(
      `${where} writes while it renders (${m[0].replace(/\s*\($/, "")}). Put it in after(...) from next/server, ` +
        "which runs once the response has gone, or name the file in scripts/check-render-writes.mjs with the reason.",
    );
  }
  if (allowed && found === 0) {
    failures.push(
      `${where} is allowed to write while it renders - ${allowed.why} - and no longer writes. Take the allowance out.`,
    );
  }
}

for (const m of MAY_WRITE) {
  try {
    statSync(path.join(root, m.file));
  } catch {
    failures.push(`${m.file} is allowed to write while it renders and does not exist.`);
  }
}

if (failures.length > 0) {
  console.log("check-render-writes FAILED\n");
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}

console.log(`  ok  ${asked} write(s) in a page or layout, each after the response or named with its reason`);
console.log("\n--- NO PAGE WRITES WHILE IT RENDERS ---\n");
