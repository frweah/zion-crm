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
import { reporting } from "./says.mjs";
import { DELIVERY_CASES } from "../lib/delivery-not-recorded.ts";
import { DRAWN_BY, mustDraw } from "../lib/must-draw.ts";

/*
 * Said through the one helper (scripts/says.mjs), which is the first thing
 * converted to it. Five of this check's pass lines used to be printed when a
 * phrase was absent from the problems array - `if (!problems.some((p) =>
 * p.includes("writes null over")))`. That is a string comparison standing in
 * for a question: reword the failure and the pass fires anyway. Here a group
 * passes because of its own asks, and a group that asked nothing fails.
 */
const say = reporting("the absence list is read");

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

say.asks(`one caller reads ${THE_VIEW}`, (asked) => {
  asked(`a migration defines ${THE_VIEW}`, defines !== "", `no migration defines ${THE_VIEW}`);

  const callers = [...source]
    .filter(([, src]) => src.includes(`"${THE_VIEW}"`))
    .map(([path]) => path);
  const strangers = callers.filter((p) => p !== THE_RULE);
  asked(
    `nothing but ${THE_RULE} reads the view`,
    strangers.length === 0,
    () => `${strangers.join(", ")} read it without going through ${THE_RULE}`,
  );
  asked(`${THE_RULE} reads it`, callers.includes(THE_RULE), `${THE_RULE} does not read ${THE_VIEW}`);
});

say.asks("somebody reads it", (asked) => {
  /*
   * The question is not whether the module exists. It is whether a screen
   * draws what the module returns, which is the half ruling 3 is about: the
   * view had been live and green for a day with nothing opening it.
   */
  const readers = [...source]
    .filter(([path, src]) => path !== THE_RULE && /readDeliveryGaps\s*\(/.test(src))
    .map(([path]) => path);
  const screens = readers.filter((p) => p.startsWith("app/"));
  if (
    !asked(
      "a screen under app/ calls readDeliveryGaps",
      screens.length > 0,
      `nothing under app/ calls it, so ${THE_VIEW} answers with nobody reading it`,
    )
  ) {
    return;
  }
  for (const screen of screens) {
    const src = source.get(screen);
    // A read whose rows are never rendered is a read, not a list.
    asked(
      `${screen} draws the rows`,
      /deliveryGaps\.rows/.test(src),
      `${screen} calls readDeliveryGaps and never draws its rows`,
    );
    // And a failed read must not read as all clear.
    asked(
      `${screen} says when the read failed`,
      /deliveryGaps\.error/.test(src),
      `${screen} draws the list without saying when the read failed`,
    );
  }
});

say.asks("one vocabulary", (asked) => {
  for (const kase of DELIVERY_CASES) {
    const spelling = [...source]
      .filter(([path, src]) => path !== THE_RULE && src.includes(`"${kase}"`))
      .map(([path]) => path);
    asked(
      `"${kase}" is spelled once, in ${THE_RULE}`,
      spelling.length === 0,
      () => `${spelling.join(", ")} spell "${kase}" instead of reading it from ${THE_RULE}`,
    );
    asked(`${defines} answers "${kase}"`, definition.includes(`'${kase}'`), `${defines} never answers ${kase}`);
  }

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
  if (!asked(`${defines} has the_case arms this check can read`, arms.length > 0)) return;
  const unknown = arms.filter((a) => !DELIVERY_CASES.includes(a));
  asked(
    `all ${arms.length} arms of the view's own case are in ${THE_RULE}`,
    unknown.length === 0,
    () => `${defines} answers ${unknown.join(", ")}, which ${THE_RULE} does not know`,
  );
});

say.asks("the row records delivery", (asked) => {
  const doors = source.get(THE_DOORS);
  if (!asked(`${THE_DOORS} is there`, Boolean(doors), `${THE_DOORS} is gone, so no row can record anything`)) {
    return;
  }
  /*
   * The doors are the actions the rest of Billing uses. A control writing to
   * `service_entries` or `completions` itself would miss the three rules in
   * `lib/hours-door.ts` and the guard on who may log.
   */
  for (const action of ["logServiceEntry", "updateCompletion"]) {
    asked(`${THE_DOORS} posts to ${action}`, doors.includes(action));
  }
  asked(
    `${THE_DOORS} goes through the action rather than the table`,
    !/from\(["'](service_entries|completions)["']\)/.test(doors),
    `${THE_DOORS} writes the table itself instead of going through the action`,
  );

  const screens = [...source]
    .filter(([path, src]) => path.startsWith("app/") && /readDeliveryGaps\s*\(/.test(src))
    .map(([path]) => path);
  const exported = [...doors.matchAll(/export function (\w+)/g)].map((m) => m[1]);
  for (const screen of screens) {
    const src = source.get(screen);
    const absent = exported.filter((name) => !new RegExp(`<${name}\\b`).test(src));
    asked(
      `${screen} draws every door: ${exported.join(", ")}`,
      absent.length === 0,
      () => `${screen} draws the list without ${absent.join(", ")}, so those rows have no door`,
    );
  }
});

say.asks("the deploy check can see it", (asked) => {
  /*
   * The sweep asserts what this screen drew by reading the marker off the
   * controls, so a refactor that drops `data-record` has to fail here rather
   * than on the next deploy. The sweep's own half — that the marker, the
   * heading and the empty sentence can be read, and that the question goes to
   * the opener — is `check-deploy-check`'s.
   */
  const screen = [...source].find(([path, src]) => path.startsWith("app/") && /readDeliveryGaps\s*\(/.test(src));
  if (
    !asked(
      "a screen draws the list",
      Boolean(screen),
      "no screen draws the list, so there is nothing for the deploy check to read",
    )
  ) {
    return;
  }
  const [path, src] = screen;
  const route = Object.keys(DRAWN_BY).find((p) => DRAWN_BY[p] === path);
  if (
    !asked(
      `the deploy check's registry points at ${path}`,
      Boolean(route),
      `${path} draws the list and no screen in the registry points at it`,
    )
  ) {
    return;
  }
  const wants = mustDraw(route, src);
  if (!asked(`the deploy check can read what ${path} must draw`, !("why" in wants), () => wants.why)) return;
  asked(`the heading it reads is "${wants.heading}"`, Boolean(wants.heading));
  asked(`the empty sentence it reads is "${wants.empty}"`, Boolean(wants.empty));

  const doors = source.get(THE_DOORS) ?? "";
  const marked = [...doors.matchAll(/data-record="(\w+)"/g)].map((m) => m[1]);
  const exported = [...doors.matchAll(/export function (\w+)/g)].map((m) => m[1]);
  asked(
    `every door carries ${wants.control}, which is what the sweep reads`,
    marked.length >= exported.length,
    `${THE_DOORS} exports ${exported.length} door(s) and marks ${marked.length} with ` +
      `${wants.control}, so the deploy check cannot tell that every row has one`,
  );
});

say.asks("a completion keeps its start date", (asked) => {
  /*
   * `updateCompletion` writes both dates in one update. Asked of every form
   * that posts to it, not of the one this brief added: the next control
   * written against that action has the same fault available to it.
   */
  const posters = [...source].filter(([, src]) => /useActionState\(\s*updateCompletion/.test(src));
  if (
    !asked(
      "something posts to updateCompletion",
      posters.length > 0,
      "nothing posts to updateCompletion, so this group would ask nothing",
    )
  ) {
    return;
  }
  for (const [path, src] of posters) {
    for (const form of src.split("<form").slice(1)) {
      if (!form.includes('name="completion_id"')) continue;
      asked(
        `a form in ${path} sends start_date with the completion`,
        form.includes('name="start_date"'),
        `${path} saves a completion without sending start_date, which writes null over the one on the row`,
      );
    }
  }
});

process.exit(say.done());
