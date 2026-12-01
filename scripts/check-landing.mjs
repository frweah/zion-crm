/**
 * Where each role lands, asked of the code (C5).
 *
 *   node --experimental-strip-types scripts/check-landing.mjs
 *
 * The front door named two roles and sent everybody else to the dashboard. It
 * is the kind of rule that is right when it is written and wrong the moment a
 * role is added — Job Coach and Case Manager were added as Job Search's and
 * Reports' work under truer names, and both went on landing on the
 * practice-wide view while the seat beside them opened a caseload.
 *
 * The one assertion that matters is the last: a landing somebody cannot open
 * is a sign-in that bounces. It is asked of `canReach`, which is the same
 * function the layout gates typed URLs with, so this cannot drift from what
 * the navigation actually allows.
 */
import { readFile } from "node:fs/promises";

import {
  ROLE_NAMES,
  SAME_WORK_AS,
  baseRole,
  canReach,
  landingFor,
  reachableFor,
} from "../lib/roles.ts";

const problems = [];
const ok = (m) => console.log(`  ok  ${m}`);
const fail = (m) => problems.push(m);
const root = new URL("../", import.meta.url);

// ── every role lands somewhere ───────────────────────────────

{
  const nowhere = ROLE_NAMES.filter((r) => !landingFor(r));
  if (nowhere.length) {
    fail(`${nowhere.join(", ")} lands nowhere, so signing in goes to whatever the default is`);
  } else {
    ok(`all ${ROLE_NAMES.length} roles land somewhere`);
  }

  const odd = ROLE_NAMES.filter((r) => !String(landingFor(r)).startsWith("/"));
  if (odd.length) fail(`${odd.join(", ")} lands on something that is not a path in this application`);
}

// ── the two that are somebody else's work land with them ─────

/**
 * The pairing is a ruling (Intake Automation Brief, 10 Oct 2026), so it is
 * written out here rather than read from the table being tested.
 *
 * The first version asked the table which roles were twins and then asserted
 * that each twin landed where its twin landed — which is true of any pairing
 * whatsoever, including a wrong one. Pointing Job Coach at Billing passed
 * cleanly. A roster is the wrong instrument for a list that grows; it is the
 * right one for a ruling, and a seventh role is a decision somebody has to
 * come here and make on purpose.
 */
const RULED = { "Job Coach": "Job Search", "Case Manager": "Reports" };

{
  const declared = Object.keys(SAME_WORK_AS).sort().join(",");
  const ruled = Object.keys(RULED).sort().join(",");
  if (declared !== ruled) {
    fail(`the roles said to be somebody else's work are ${declared || "none"}, and the ruling says ${ruled}`);
  } else {
    ok("the roles that are somebody else's work are the two the ruling names");
  }

  for (const [role, twin] of Object.entries(RULED)) {
    if (SAME_WORK_AS[role] !== twin) {
      fail(`${role} is declared ${twin === undefined ? "nobody" : SAME_WORK_AS[role]}'s work, and the ruling says ${twin}'s`);
    } else if (baseRole(role) !== twin) {
      fail(`baseRole says ${role} is ${baseRole(role)}'s work, which is not what the ruling says`);
    } else if (landingFor(role) !== landingFor(twin)) {
      fail(`${role} lands on ${landingFor(role)} and ${twin} on ${landingFor(twin)}, though ${role} is ${twin}'s work`);
    } else {
      ok(`${role} lands where ${twin} lands`);
    }
  }

  const ownWork = ROLE_NAMES.filter((r) => !(r in RULED));
  const wrong = ownWork.filter((r) => baseRole(r) !== r);
  if (wrong.length) {
    fail(`${wrong.join(", ")} is treated as somebody else's work, which no ruling says`);
  } else {
    ok(`the ${ownWork.length} roles that are their own work are left alone`);
  }
}

// ── nobody is landed somewhere they cannot open ──────────────

/**
 * The expensive one. A landing a role cannot reach is a sign-in that bounces
 * to Home, which sends them to the landing again — and the layout's own gate
 * is `canReach`, so asking anything else here would be asking a different
 * question from the one that will be asked at the door.
 */
{
  /*
   * On the path alone, because a landing may carry a tab: the job search
   * lands on the Clients screen's job board (C7), which is `?tab=job`, and
   * canReach has always matched on the path for the same reason — refusing
   * somebody a tab they can reach by clicking would be a gate that only
   * annoys.
   */
  const pathOf = (r) => landingFor(r).split("?")[0];
  const bounced = ROLE_NAMES.filter((r) => !canReach(r, pathOf(r)));
  if (bounced.length) {
    for (const r of bounced) {
      fail(`${r} lands on ${landingFor(r)}, which ${r} cannot open — signing in bounces`);
    }
  } else {
    ok("every role can open the screen it lands on");
  }

  // And it is a screen in the navigation rather than a corner of it that
  // happens to be allowed: a landing nobody can navigate back to is a trap.
  for (const r of ROLE_NAMES) {
    const items = reachableFor(r).map((i) => i.href);
    if (!items.includes(pathOf(r))) {
      fail(`${r} lands on ${landingFor(r)}, which is not in that role's navigation`);
    }
  }
  if (!problems.length) ok("every landing is a screen in that role's own navigation");
}

// ── the front door asks the rule ─────────────────────────────

{
  const page = await readFile(new URL("app/page.tsx", root), "utf8");
  if (!/landingFor\(/.test(page)) {
    fail("the front door decides where to send people itself, so adding a role forgets it again");
  } else {
    ok("the front door asks landingFor");
  }
  if (/role === "/.test(page)) {
    fail("the front door still names roles one at a time");
  } else {
    ok("the front door names no role");
  }
}

console.log("");
if (problems.length) {
  for (const p of problems) console.error(`  FAILED  ${p}`);
  process.exit(1);
}
console.log("--- LANDING VERIFIED ---");
