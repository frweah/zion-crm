/**
 * The job search board, asked of the code (C7).
 *
 *   node --experimental-strip-types scripts/check-job-board.mjs
 *
 * What each cell says is a rule, and every one of them is a rule that can be
 * wrong quietly: a preference nobody has filled in, an employer's answer with
 * no employer behind it, a week that starts on the wrong day. The counting
 * happens in the page, against tables that already hold the answers; the
 * saying happens in lib/job-board.ts, and this runs it over made-up clients.
 */
import { readFile } from "node:fs/promises";

import {
  JOB_STAGES,
  JOB_TAB,
  arrivingFirst,
  isArriving,
  onJobBoard,
  appliedSaid,
  boardWeek,
  inJobSearch,
  jobTiles,
  lookingFor,
  preferencesMissing,
  ratingSaid,
  toApplyCount,
} from "../lib/job-board.ts";
import { STAGES } from "../lib/constants.ts";
import { canReach, landingFor } from "../lib/roles.ts";

const problems = [];
const ok = (m) => console.log(`  ok  ${m}`);
const fail = (m) => problems.push(m);
const root = new URL("../", import.meta.url);

// ── whose board it is ────────────────────────────────────────

{
  const unknown = JOB_STAGES.filter((s) => !STAGES.includes(s));
  if (unknown.length) {
    fail(`${unknown.join(", ")} is not a stage this practice has, so the board filters on nothing`);
  } else {
    ok(`all ${JOB_STAGES.length} job-search stages are stages the practice has`);
  }

  /*
   * Those arriving are on the board and out of the counting (owner, 1
   * December 2026). The job search needs to see who is coming in; nobody is
   * applying for them yet, so a "to apply this week" tile that counted them
   * would be large, true and no use.
   */
  if (JOB_STAGES.includes("Intake") || JOB_STAGES.includes("Assessment")) {
    fail("Intake or Assessment is counted as being in the job search, so 'to apply this week' counts people nobody is applying for");
  } else {
    ok("those arriving are not counted as being in the search");
  }

  for (const stage of ["Intake", "Assessment"]) {
    if (!onJobBoard({ stage })) fail(`a client at ${stage} is not on the board, and the job search needs to see who is coming in`);
    if (!isArriving({ stage })) fail(`${stage} is not treated as arriving`);
    if (inJobSearch({ stage })) fail(`${stage} counts as being in the search`);
  }
  for (const stage of JOB_STAGES) {
    if (isArriving({ stage })) fail(`${stage} is treated as arriving`);
    if (!onJobBoard({ stage })) fail(`${stage} is not on the board`);
  }
  if (!problems.length) ok("those arriving are on the board, and only those in the search are in the search");

  /* First, and each group in the order it came. */
  {
    const rows = [
      { id: "a", stage: "Job Search" },
      { id: "b", stage: "Intake" },
      { id: "c", stage: "Job Coaching" },
      { id: "d", stage: "Assessment" },
    ];
    const order = arrivingFirst(rows).map((r) => r.id).join("");
    if (order !== "bdac") {
      fail(`the board does not put those arriving first, in the order they came: ${order}`);
    } else {
      ok("those arriving come first, and each group keeps the order it arrived in");
    }
  }

  {
    const rows = [
      { arriving: true, appliedThisWeek: 0 },
      { arriving: true, appliedThisWeek: 0 },
      { arriving: false, appliedThisWeek: 0 },
      { arriving: false, appliedThisWeek: 2 },
    ];
    if (toApplyCount(rows) !== 1) {
      fail(`the first tile counts ${toApplyCount(rows)} of those four, and only one is in the search with nothing out`);
    } else {
      ok("the first tile counts nobody who has not started");
    }
    const page = await readFile(new URL("app/(app)/clients/page.tsx", root), "utf8");
    if (!/toApplyCount\(/.test(page)) {
      fail("the screen counts them its own way, where no check can run it");
    } else {
      ok("the screen asks toApplyCount");
    }
  }

  if (appliedSaid(0, true) !== "—") {
    fail(`a client at intake is shown ${appliedSaid(0, true)} rather than a dash, which reads as a failure to apply`);
  } else {
    ok("a client still arriving shows a dash rather than a nought");
  }

  if (!inJobSearch({ stage: "Job Search" }) || inJobSearch({ stage: "Intake" })) {
    fail("inJobSearch does not agree with the stages it is built from");
  }
  if (inJobSearch({ stage: null }) || inJobSearch({})) {
    fail("a client with no stage at all is counted as being in the job search");
  } else {
    ok("a client with no stage is not on the board");
  }
}

// ── what each cell says ──────────────────────────────────────

{
  if (lookingFor({ schedule: "Kitchen", preferred_locations: "evenings" }) !== "Kitchen · evenings") {
    fail(`two preferences are not joined as the mock-up draws them: ${lookingFor({ schedule: "Kitchen", preferred_locations: "evenings" })}`);
  } else {
    ok("both preferences are said on one line");
  }

  if (lookingFor({ schedule: "Kitchen", preferred_locations: "" }) !== "Kitchen") {
    fail("an empty preference leaves a dangling separator");
  } else {
    ok("an empty preference is left out rather than drawn empty");
  }

  if (lookingFor({ schedule: "  ", preferred_locations: null }) !== "Not set") {
    fail("a client with no preferences shows a blank cell rather than something to act on");
  } else {
    ok("a client with no preferences says so");
  }

  if (!preferencesMissing({}) || preferencesMissing({ schedule: "Warehouse" })) {
    fail("the board cannot tell which clients still need asking at intake");
  } else {
    ok("the board can tell who still needs asking");
  }

  if (ratingSaid(null) !== "—" || ratingSaid({ employer: "ZZ Freight", answer: null }) !== "—") {
    fail("a client with no answer yet shows something other than a dash");
  } else {
    ok("no answer yet reads as a dash");
  }

  if (ratingSaid({ employer: "ZZ Freight", answer: "Yes" }) !== "ZZ Freight — yes") {
    fail(`an answer is not said as the mock-up draws it: ${ratingSaid({ employer: "ZZ Freight", answer: "Yes" })}`);
  } else {
    ok("an answer reads as the employer and the word");
  }

  if (ratingSaid({ employer: "", answer: "No" }) !== "no") {
    fail("an answer with no employer behind it drops the answer too");
  } else {
    ok("an answer survives an employer nobody could resolve");
  }

  if (appliedSaid(0) !== "0 applied" || appliedSaid(3) !== "3 applied") {
    fail("the week's applications are not said plainly");
  } else {
    ok("the week's applications are said plainly, including none");
  }
}

// ── the week the board counts ────────────────────────────────

{
  // 2026-12-03 is a Thursday; its Monday is the 30th of November.
  if (boardWeek("2026-12-03") !== "2026-11-30") {
    fail(`the board's week does not start on Monday: ${boardWeek("2026-12-03")}`);
  } else {
    ok("the board counts from Monday");
  }
  if (boardWeek("2026-11-30") !== "2026-11-30") {
    fail("a Monday is not the start of its own week");
  }
  if (boardWeek("2026-12-06") !== "2026-11-30") {
    fail("Sunday falls into the next week, so Sunday's applications are not counted");
  } else {
    ok("the week runs Monday to Sunday, as the weekly update's does");
  }
}

// ── the tiles ────────────────────────────────────────────────

{
  const QUIET = { toApply: 0, interviews: 0, drafted: 0, missing: 0 };
  const base = jobTiles(QUIET, "2026-11-30");

  for (const field of ["toApply", "interviews", "drafted"]) {
    const moved = jobTiles({ ...QUIET, [field]: 5 }, "2026-11-30");
    const changed = moved.filter((t, i) => t.value !== base[i].value);
    if (changed.length !== 1) {
      fail(`${field} moves ${changed.length} tiles rather than one`);
    }
  }
  if (!problems.length) ok("each count moves exactly one tile");

  if (base.some((t) => t.bad)) {
    fail("a tile draws the eye with nothing waiting");
  } else {
    ok("with nothing waiting, no tile draws the eye");
  }

  const busy = jobTiles({ toApply: 12, interviews: 3, drafted: 11, missing: 1 }, "2026-11-30");
  if (!busy.find((t) => t.key === "to-apply").bad) {
    fail("clients with nothing applied for this week does not draw the eye");
  }
  if (!busy.find((t) => t.key === "updates").bad) {
    fail("a Friday update nobody has drafted does not draw the eye");
  }
  /*
   * Interviews are good news. A count of them is not work that has not
   * happened, and a tile that shouts about every number teaches somebody to
   * stop reading all of them.
   */
  if (busy.find((t) => t.key === "interviews").bad) {
    fail("interviews booked are marked as a problem");
  } else {
    ok("only the two tiles that are work not done draw the eye");
  }

  const unreachable = busy.filter((t) => !canReach("Job Search", t.href.split("?")[0]));
  if (unreachable.length) {
    fail(`${unreachable.map((t) => t.href).join(", ")} is a tile the job search cannot open`);
  } else {
    ok("every tile opens a screen the job search can reach");
  }
}

// ── the board is where the job search lands ──────────────────

{
  if (landingFor("Job Search") !== `/clients?tab=${JOB_TAB}`) {
    fail(`the job search lands on ${landingFor("Job Search")} rather than its own board`);
  } else {
    ok("the job search lands on its own board");
  }
  if (landingFor("Job Coach") !== landingFor("Job Search")) {
    fail("a Job Coach does not land where the job search lands");
  } else {
    ok("a Job Coach lands there too");
  }

  const page = await readFile(new URL("app/(app)/clients/page.tsx", root), "utf8");
  if (!page.includes("JOB_TAB")) {
    fail("the Clients screen does not know the job tab's name, so the address and the tab can drift apart");
  } else {
    ok("the tab's name is written once");
  }
  if (!/<JobBoard/.test(page)) fail("the Clients screen never draws the board");

  const board = await readFile(new URL("app/(app)/clients/job-board.tsx", root), "utf8");
  for (const fn of ["lookingFor", "ratingSaid", "appliedSaid", "jobTiles"]) {
    if (!new RegExp(`${fn}\\(`).test(board)) {
      fail(`the board does not ask ${fn}, so what it says is not what this check ran`);
    }
  }
  // The drawn pill, not the import line, which carries the name just as well.
  if (!/<ActionPill\b/.test(board)) {
    fail("the board draws its own next step instead of the one pill the other screens draw");
  } else {
    ok("the board asks the lib for every cell, and draws the one pill");
  }
}

console.log("");
if (problems.length) {
  for (const p of problems) console.error(`  FAILED  ${p}`);
  process.exit(1);
}
console.log("--- JOB BOARD VERIFIED ---");
