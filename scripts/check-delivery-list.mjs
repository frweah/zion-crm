/**
 * The absence list is read by somebody, and the row it shows carries the door.
 *
 *   node --experimental-strip-types scripts/check-delivery-list.mjs
 *   (also runs before every build)
 *
 * `delivery_not_recorded` (0472) answers what has been authorized with no
 * delivery recorded against it. Ruling 3 of 29 December 2026: a view answering
 * with no screen reading it is the same failure as a screen answering 200 and
 * drawing nothing, and recording delivery has to be reachable from the row
 * rather than from a screen somebody remembers to open.
 *
 * What it asks, each with the fault put back and watched to fail:
 *
 *   1. One caller. Nothing but `lib/delivery-not-recorded.ts` reads the view.
 *   2. Somebody reads it. A screen draws what that module returns, so the
 *      list cannot go back to being a view nobody opens.
 *   3. One vocabulary. The two cases are spelled in that module and nowhere
 *      else, and they are the migration's own `case` arms.
 *   4. The row records delivery. The screen draws both doors — hours and a
 *      completion date — and each posts to the action the rest of Billing
 *      uses rather than a second one written here.
 *   5. A form posting to `updateCompletion` sends both dates. That action
 *      writes `start_date` and `completion` in one update, so a form sending
 *      the completion alone writes null over a start date somebody entered.
 *      This one is in the list because it was written wrong first: the row's
 *      control sent `completion` and nothing else, and nothing anywhere would
 *      have said so — the save succeeds and a date disappears.
 */
import { readFile, readdir } from "node:fs/promises";
import { sourceFiles, withoutComments } from "./copy-text.mjs";
import { DELIVERY_CASES } from "../lib/delivery-not-recorded.ts";
import { DRAWN_BY, mustDraw } from "../lib/must-draw.ts";

const problems = [];
const ok = (m) => console.log(`  ok  ${m}`);
const fail = (m) => problems.push(m);

const ROOT = new URL("../", import.meta.url);
const rel = (url) => decodeURIComponent(url.href.slice(ROOT.href.length));

const THE_RULE = "lib/delivery-not-recorded.ts";
const THE_DOORS = "app/(app)/billing/record-delivery.tsx";
const THE_VIEW = "delivery_not_recorded";

const files = [
  ...(await sourceFiles(new URL("app/", ROOT), [".ts", ".tsx"])),
  ...(await sourceFiles(new URL("lib/", ROOT), [".ts", ".tsx"])),
];

const source = new Map();
for (const url of files) {
  const path = rel(url);
  if (path.endsWith("database.types.ts")) continue;
  source.set(path, withoutComments(await readFile(url, "utf8")));
}

/*
 * The migration that defines the view today, which is the newest one creating
 * it rather than 0472 by number. A later `create or replace` is how the
 * database stops matching the file somebody reads. `.sql` only: the fault
 * injector leaves a `.bak` beside the file it edits and `…sql.bak` sorts
 * after `…sql`, so a loop taking the last match would read the untouched copy
 * and wave the fault through.
 */
const migrations = (await readdir(new URL("supabase/migrations/", ROOT)))
  .filter((f) => f.endsWith(".sql"))
  .sort();
let defines = "";
let definition = "";
for (const name of migrations) {
  const sql = await readFile(new URL(`supabase/migrations/${name}`, ROOT), "utf8");
  if (new RegExp(`create (or replace )?view public\\.${THE_VIEW}\\b`, "i").test(sql)) {
    defines = name;
    definition = sql;
  }
}

console.log("\n── one caller ─────────────────────────────────────────");
{
  if (defines === "") fail(`no migration defines ${THE_VIEW}`);
  else ok(`${defines} defines the view`);

  const callers = [...source]
    .filter(([, src]) => src.includes(`"${THE_VIEW}"`))
    .map(([path]) => path);
  const strangers = callers.filter((p) => p !== THE_RULE);
  if (strangers.length > 0) {
    fail(`${strangers.join(", ")} read the view without going through ${THE_RULE}`);
  } else if (!callers.includes(THE_RULE)) {
    fail(`${THE_RULE} does not read ${THE_VIEW}`);
  } else ok(`${THE_RULE} is the only caller`);
}

console.log("\n── somebody reads it ──────────────────────────────────");
{
  /*
   * The question is not whether the module exists. It is whether a screen
   * draws what the module returns, which is the half ruling 3 is about: the
   * view had been live and green for a day with nothing opening it.
   */
  const readers = [...source]
    .filter(([path, src]) => path !== THE_RULE && /readDeliveryGaps\s*\(/.test(src))
    .map(([path]) => path);
  const screens = readers.filter((p) => p.startsWith("app/"));
  if (screens.length === 0) {
    fail(`nothing under app/ calls readDeliveryGaps, so ${THE_VIEW} answers with nobody reading it`);
  } else {
    ok(`${screens.join(", ")} draws the list`);
    for (const screen of screens) {
      const src = source.get(screen);
      // A read whose rows are never rendered is a read, not a list.
      if (!/deliveryGaps\.rows/.test(src)) {
        fail(`${screen} calls readDeliveryGaps and never draws its rows`);
      }
      // And a failed read must not read as all clear.
      if (!/deliveryGaps\.error/.test(src)) {
        fail(`${screen} draws the list without saying when the read failed`);
      }
    }
    if (!problems.some((p) => p.includes("never draws its rows") || p.includes("read failed"))) {
      ok("the rows are drawn, and a failed read says so rather than reading as empty");
    }
  }
}

console.log("\n── one vocabulary ─────────────────────────────────────");
{
  for (const kase of DELIVERY_CASES) {
    const spelling = [...source]
      .filter(([path, src]) => path !== THE_RULE && src.includes(`"${kase}"`))
      .map(([path]) => path);
    if (spelling.length > 0) {
      fail(`${spelling.join(", ")} spell "${kase}" instead of reading it from ${THE_RULE}`);
    }
  }
  if (!problems.some((p) => p.includes("instead of reading it from"))) {
    ok(`both cases are spelled once, in ${THE_RULE}`);
  }

  const missing = DELIVERY_CASES.filter((c) => !definition.includes(`'${c}'`));
  if (missing.length > 0) fail(`${defines} never answers ${missing.join(", ")}`);
  else ok(`${defines} answers both of them and nothing else`);

  /*
   * The other direction: an arm the migration answers that the module does not
   * know. A third case added to the view would otherwise land on the screen as
   * a row with no door and no chip.
   */
  /*
   * The arms of *that* case, found by walking back from `end as the_case` to
   * the `case` it closes. A non-greedy `case[\s\S]*?end as the_case` reads
   * from the first `case` in the file, and 0472 has the economics basis case
   * above this one: the check reported five arms it had no business seeing and
   * failed on a migration that was correct. Which is the shape of mistake this
   * repository keeps making — a question asked merely near the rule.
   */
  const ends = definition.search(/end as the_case/i);
  const opens = ends < 0 ? -1 : definition.slice(0, ends).toLowerCase().lastIndexOf("case");
  const theCase = ends < 0 || opens < 0 ? "" : definition.slice(opens, ends);
  const arms = [...theCase.matchAll(/then '([^']+)'|else '([^']+)'/g)].map((m) => m[1] ?? m[2]);
  if (arms.length === 0) fail(`${defines} has no the_case arms this check can read`);
  else {
    const unknown = arms.filter((a) => !DELIVERY_CASES.includes(a));
    if (unknown.length > 0) fail(`${defines} answers ${unknown.join(", ")}, which ${THE_RULE} does not know`);
    else ok(`all ${arms.length} arms of the view's own case are in ${THE_RULE}`);
  }
}

console.log("\n── the row records delivery ───────────────────────────");
{
  const doors = source.get(THE_DOORS);
  if (!doors) {
    fail(`${THE_DOORS} is gone, so no row can record anything`);
  } else {
    /*
     * The doors are the actions the rest of Billing uses. A control writing to
     * `service_entries` or `completions` itself would miss the three rules in
     * `lib/hours-door.ts` and the guard on who may log.
     */
    for (const action of ["logServiceEntry", "updateCompletion"]) {
      if (!doors.includes(action)) fail(`${THE_DOORS} does not post to ${action}`);
    }
    if (/from\(["'](service_entries|completions)["']\)/.test(doors)) {
      fail(`${THE_DOORS} writes the table itself instead of going through the action`);
    }
    if (!problems.some((p) => p.startsWith(THE_DOORS))) {
      ok("both doors post to the actions the rest of Billing uses");
    }

    const screens = [...source]
      .filter(([path, src]) => path.startsWith("app/") && /readDeliveryGaps\s*\(/.test(src))
      .map(([path]) => path);
    const exported = [...doors.matchAll(/export function (\w+)/g)].map((m) => m[1]);
    for (const screen of screens) {
      const src = source.get(screen);
      const drawn = exported.filter((name) => new RegExp(`<${name}\\b`).test(src));
      if (drawn.length < exported.length) {
        const absent = exported.filter((n) => !drawn.includes(n));
        fail(`${screen} draws the list without ${absent.join(", ")}, so those rows have no door`);
      }
    }
    if (!problems.some((p) => p.includes("so those rows have no door"))) {
      ok(`every row's door is drawn on the list: ${exported.join(", ")}`);
    }
  }
}

console.log("\n── the deploy check can see it ────────────────────────");
{
  /*
   * The sweep asserts what this screen drew by reading the marker off the
   * controls, so a refactor that drops `data-record` has to fail here rather
   * than on the next deploy. The sweep's own half — that the marker, the
   * heading and the empty sentence can be read, and that the question goes to
   * the opener — is `check-deploy-check`'s.
   */
  const screen = [...source].find(([path, src]) => path.startsWith("app/") && /readDeliveryGaps\s*\(/.test(src));
  if (!screen) {
    fail("no screen draws the list, so there is nothing for the deploy check to read");
  } else {
    const [path, src] = screen;
    const registered = DRAWN_BY[Object.keys(DRAWN_BY).find((p) => DRAWN_BY[p] === path) ?? ""];
    if (!registered) {
      fail(`${path} draws the list and no screen in the deploy check's registry points at it`);
    } else {
      const wants = mustDraw(
        Object.keys(DRAWN_BY).find((p) => DRAWN_BY[p] === path),
        src,
      );
      if ("why" in wants) fail(`the deploy check cannot read what ${path} must draw: ${wants.why}`);
      else {
        ok(`the deploy check reads "${wants.heading}" and its empty sentence off ${path}`);
        const doors = source.get(THE_DOORS) ?? "";
        const marked = [...doors.matchAll(/data-record="(\w+)"/g)].map((m) => m[1]);
        const exported = [...doors.matchAll(/export function (\w+)/g)].map((m) => m[1]);
        if (marked.length < exported.length) {
          fail(
            `${THE_DOORS} exports ${exported.length} door(s) and marks ${marked.length} with ` +
              `${wants.control}, so the deploy check cannot tell that every row has one`,
          );
        } else ok(`both doors carry ${wants.control}, which is what the sweep reads`);
      }
    }
  }
}

console.log("\n── a completion keeps its start date ──────────────────");
{
  /*
   * `updateCompletion` writes both dates in one update. Asked of every form
   * that posts to it, not of the one this brief added: the next control
   * written against that action has the same fault available to it.
   */
  const posters = [...source].filter(([, src]) => /useActionState\(\s*updateCompletion/.test(src));
  if (posters.length === 0) fail("nothing posts to updateCompletion, so this check asks nothing");
  for (const [path, src] of posters) {
    for (const form of src.split("<form").slice(1)) {
      if (!form.includes('name="completion_id"')) continue;
      if (!form.includes('name="start_date"')) {
        fail(`${path} saves a completion without sending start_date, which writes null over the one on the row`);
      }
    }
  }
  if (!problems.some((p) => p.includes("writes null over"))) {
    ok(`all ${posters.length} forms that save a completion send both of its dates`);
  }
}

if (problems.length > 0) {
  console.log("");
  for (const p of problems) console.log(`  FAILED  ${p}`);
  console.log(`\n${problems.length} problem(s).`);
  process.exit(1);
}
console.log("\n--- THE ABSENCE LIST IS READ ---\n");
