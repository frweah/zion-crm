/**
 * Home as the owner's view, asked of the code (C6).
 *
 *   node --experimental-strip-types scripts/check-owner-view.mjs
 *
 * This screen is Admin's, and no automated account may be Admin (0295), so
 * the deploy check cannot open it and never will. That is the reason this
 * file is longer than the screen deserves: everything that can be asked
 * without a browser has to be asked here, because the only other reader is
 * the owner on the morning he happens to look.
 *
 * The mock-up's own rule is the one that matters — *nothing here is typed
 * in*. Every number comes from the function the board it links to already
 * uses, so Home and that board cannot give different answers. The test for
 * that is below and it is the only kind that works: move one count, and
 * exactly one tile has to move with it.
 */
import { readFile } from "node:fs/promises";

import { everyLanding, ownerTiles, whereEveryoneLands } from "../lib/owner-view.ts";
import { ROLE_LABEL, ROLE_NAMES, canReach, landingFor } from "../lib/roles.ts";

const problems = [];
const ok = (m) => console.log(`  ok  ${m}`);
const fail = (m) => problems.push(m);
const root = new URL("../", import.meta.url);

/** A set of counts with nothing interesting in it. */
const QUIET = {
  toBill: 0,
  overdue: 0,
  reportsNotSent: 0,
  reportsPeriod: "October",
  quiet: 0,
  stageRequests: 0,
};

// ── the tiles are made of the numbers, not of themselves ─────

/**
 * The expensive rule. A figure written into the markup looks exactly like a
 * figure read from a board until the day the board moves and Home does not —
 * and on a screen only the owner can open, that day is whenever he next
 * happens to look.
 *
 * So each count is moved on its own, and exactly one tile has to move with
 * it. A count that changes nothing is a tile that is lying; a count that
 * changes two is a number doing two jobs.
 */
{
  const base = ownerTiles(QUIET);
  const numeric = ["toBill", "reportsNotSent", "quiet", "stageRequests"];

  for (const field of numeric) {
    const moved = ownerTiles({ ...QUIET, [field]: 7 });
    const changed = moved.filter((t, i) => t.value !== base[i].value);
    if (changed.length === 0) {
      fail(`${field} changes no tile at all, so whatever that tile shows is not ${field}`);
    } else if (changed.length > 1) {
      fail(`${field} changes ${changed.length} tiles — ${changed.map((t) => t.key).join(", ")}`);
    }
  }
  if (!problems.length) ok(`each of the ${numeric.length} counts moves exactly one tile`);

  const named = ownerTiles({ ...QUIET, reportsPeriod: "Marchtember" });
  if (!named.some((t) => t.label.includes("Marchtember"))) {
    fail("the reports tile does not say which month it is counting");
  } else {
    ok("the reports tile names the month it counts");
  }
}

// ── a tile draws the eye only when it has something to say ───

{
  const quiet = ownerTiles(QUIET).filter((t) => t.bad);
  if (quiet.length) {
    fail(`${quiet.map((t) => t.key).join(", ")} draws the eye with nothing to report`);
  } else {
    ok("with nothing waiting, no tile draws the eye");
  }

  const busy = ownerTiles({
    toBill: 585,
    overdue: 2,
    reportsNotSent: 19,
    reportsPeriod: "October",
    quiet: 9,
    stageRequests: 2,
  });
  const calm = busy.filter((t) => !t.bad);
  if (calm.length) {
    fail(`${calm.map((t) => t.key).join(", ")} stays quiet with something waiting on it`);
  } else {
    ok("with everything waiting, every tile says so");
  }

  const money = busy.find((t) => t.key === "to-bill");
  if (!/^\$[\d,]+$/.test(money.value)) {
    fail(`the money tile reads "${money.value}", which is not an amount`);
  } else {
    ok("the money tile reads as money");
  }
}

// ── every tile opens something the owner can open ────────────

{
  const bad = ownerTiles(QUIET).filter((t) => !t.href.startsWith("/"));
  if (bad.length) fail(`${bad.map((t) => t.key).join(", ")} goes nowhere in this application`);

  const unreachable = ownerTiles(QUIET).filter((t) => !canReach("Admin", t.href.split("?")[0]));
  if (unreachable.length) {
    fail(`${unreachable.map((t) => `${t.key} → ${t.href}`).join(", ")} is a tile Admin cannot open`);
  } else {
    ok("every tile opens a screen Admin can reach");
  }

  const home = ownerTiles(QUIET).filter((t) => t.href === "/dashboard" || t.href === "/");
  if (home.length) {
    fail(`${home.map((t) => t.key).join(", ")} sends the owner back to Home`);
  } else {
    ok("no tile sends the owner back to Home");
  }

  const keys = ownerTiles(QUIET).map((t) => t.key);
  if (new Set(keys).size !== keys.length) fail("two tiles share a key, so one will not draw");
}

// ── where everyone lands agrees with the front door ──────────

/**
 * The panel's only job is to let the owner see that each person starts on
 * their own work. If it worked out the answer for itself it could say so
 * while the door did something else — which is exactly what had happened to
 * Job Coach and Case Manager before C5.
 */
{
  const staff = ROLE_NAMES.map((role) => ({ name: `ZZ ${role}`, role }));
  const lands = whereEveryoneLands(staff, "Admin");

  const wrong = lands.filter((l) => l.where !== landingFor(l.role));
  if (wrong.length) {
    fail(`${wrong.map((l) => l.role).join(", ")} is shown landing somewhere the front door does not send them`);
  } else {
    ok("the panel says what the front door does, for every role");
  }

  const mine = lands.filter((l) => l.isMine);
  if (mine.length !== 1 || mine[0].role !== "Admin") {
    fail("the owner's own row is not the one marked as this screen");
  } else {
    ok("the owner's own row is marked as this screen");
  }

  const labelless = ROLE_NAMES.filter((r) => !ROLE_LABEL[r]);
  if (labelless.length) fail(`${labelless.join(", ")} has no label to show in the panel`);

  const bounced = everyLanding().filter((l) => !l.reachable);
  if (bounced.length) {
    fail(`${bounced.map((l) => `${l.role} → ${l.where}`).join(", ")} would bounce`);
  } else {
    ok("nobody in the panel is shown a screen they cannot open");
  }
}

// ── the screen is the owner's, and asks the rules ────────────

{
  const page = await readFile(new URL("app/(app)/dashboard/page.tsx", root), "utf8");
  /*
   * Asked of the gate itself. "role === Admin" appears several times in a
   * nine-hundred-line screen, so matching it anywhere passed with the gate
   * replaced by `true` — the check found somebody else's Admin test and was
   * satisfied.
   */
  if (!/const isOwner = me\.role === "Admin"/.test(page)) {
    fail("Home does not decide who gets the owner's view by role, so everybody gets it or nobody does");
  } else {
    ok("the owner's view is the owner's");
  }
  if (!/<OwnerView/.test(page)) fail("Home never draws the owner's view");

  const view = await readFile(new URL("app/(app)/dashboard/owner-view.tsx", root), "utf8");
  if (!/ownerTiles\(/.test(view)) {
    fail("the owner's view builds its own tiles, so the rules above hold nothing");
  } else {
    ok("the owner's view asks ownerTiles");
  }
  if (!/whereEveryoneLands\(/.test(view)) {
    fail("the landing panel works the answer out for itself");
  } else {
    ok("the landing panel asks whereEveryoneLands");
  }

  /*
   * No figure may be written into the markup. Anything that looks like an
   * amount or a bare count in the component is either a number nobody read
   * from a board, or a placeholder somebody forgot.
   */
  /*
   * Warrants reach this screen as a link and never as a number (owner, 1
   * December 2026). A count is a read, and a warrant read outside
   * app/(app)/admin/warrants/ is what check-warrants-stay exists to refuse;
   * the mock-up's fifth tile would have been exactly that. Asserted here as
   * well, because the mock-up still draws the tile and the obvious edit is
   * to put it back.
   */
  if (!/href="\/admin\/warrants"/.test(view)) {
    fail("the owner's view does not link to Admin → Warrants, which is where warrants are matched");
  } else {
    ok("warrants reach the owner's view as a link");
  }
  if (/warrantLines|warrants_not_accounted_for|voucher/.test(view)) {
    fail("the owner's view counts warrants, and a count is a read the path rule refuses");
  } else {
    ok("and never as a count");
  }

  const literals = view
    .split("\n")
    .filter((l) => !l.trim().startsWith("*") && !l.trim().startsWith("//"))
    .filter((l) => /\$\d|>\s*\d{2,}\s*</.test(l));
  if (literals.length) {
    fail(`the owner's view has a figure written into it: ${literals[0].trim().slice(0, 60)}`);
  } else {
    ok("no figure is written into the owner's view");
  }
}

console.log("");
if (problems.length) {
  for (const p of problems) console.error(`  FAILED  ${p}`);
  process.exit(1);
}
console.log("--- OWNER VIEW VERIFIED ---");
