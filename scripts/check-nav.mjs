/**
 * The navigation, checked against the routes that actually exist.
 *
 *   node --experimental-strip-types scripts/check-nav.mjs
 *
 * Three ways a grouped sidebar goes wrong, all of them silent:
 *
 *   A link to a screen that is not there. Nothing warns; the person clicking
 *   it gets a 404 and assumes they are not allowed.
 *
 *   A screen with no way to reach it. It keeps working, keeps being
 *   maintained, and nobody opens it — which is how three Phase 8 screens were
 *   listed for Admin and missing for everybody else.
 *
 *   A moved path with no redirect. Every bookmark, every link in an old
 *   email, every note somebody wrote down.
 */
import { readdir, readFile } from "node:fs/promises";
import { sourceFiles, withoutComments } from "./copy-text.mjs";
import { NAV_GROUPS, navFor, navPath, hubBack, reachableFor, canReach, ROLE_NAMES, AREAS, AREA_LEVELS, ROLE_AREAS } from "../lib/roles.ts";
import { CLIENT_TABS, MOVED_CLIENT_TABS } from "../lib/client-tabs.ts";
import { SIDEBAR_SCREENS, BAR_GROUPS, MORE_PAGE, moreGroups, landsFor, ADD_AUTHORIZATION, BILLING_AUTHORIZATIONS } from "../lib/roles.ts";

const problems = [];
const ok = (m) => console.log(`  ok  ${m}`);
const fail = (m) => problems.push(m);

const APP = new URL("../app/(app)/", import.meta.url);

/** Every route with a page, as a URL path. */
async function routes(dir = APP, prefix = "") {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      // Route groups in parentheses do not appear in the URL.
      const segment = entry.name.startsWith("(") ? "" : `/${entry.name}`;
      out.push(...(await routes(new URL(`${entry.name}/`, dir), prefix + segment)));
    } else if (entry.name === "page.tsx") {
      out.push(prefix || "/");
    }
  }
  return out;
}

const existing = await routes();
// Detail screens are reached through their list, not from the sidebar.
const stat = new Set(existing.filter((r) => !r.includes("[")));

// ── every link goes somewhere ────────────────────────────────
const linked = [...new Set(NAV_GROUPS.flatMap((g) => g.items.map((i) => navPath(i.href))))];
for (const href of linked) {
  if (!stat.has(href)) fail(`the sidebar links to ${href}, which has no page`);
}
if (!problems.length) ok(`all ${linked.length} navigation links resolve to a real screen`);

// ── every screen is reachable ────────────────────────────────
// Detail screens under a listed one are reachable through it, so a route is
// covered when the navigation points at it or at something above it.
const covered = (route) =>
  linked.some((href) => route === href || route.startsWith(href + "/"));

const hubs = new Set(NAV_GROUPS.map((g) => g.hub).filter(Boolean));
// And the screens about a person's own account, which are reached from the
// avatar menu rather than from the sidebar. canReach lets everybody at them;
// the assertion that it does is below.
// /more is the phone bar's More page (11 Nov 2026), reached from the bar.
const PERSONAL = new Set(["/security/two-factor", "/more"]);
// And the screens in the sidebar itself rather than in a hub (lib/roles.ts).
// Being in no hub is a claim about where a screen is reached from, so it is
// checked below rather than believed here.
const SIDEBAR = new Set(SIDEBAR_SCREENS);
const orphans = [...stat].filter(
  (r) => !covered(r) && r !== "/" && !hubs.has(r) && !PERSONAL.has(r) && !SIDEBAR.has(r),
);
if (orphans.length) {
  fail(`no navigation reaches: ${orphans.join(", ")}`);
} else {
  ok(`all ${stat.size} screens are reachable from the sidebar`);
}

// ── the roles reach exactly what they reached before ─────────
// Written out as paths rather than counted, because a count is satisfied by
// losing one screen and gaining another. This is the list the regrouping was
// not supposed to change, plus the two screens that did not exist before it.
// The consolidation (Sept 2026) put these on fewer sidebar entries, so the
// paths listed here are the entries; screens under them (/dashboard/needs,
// /billing/import, a records request) are reached through
// them. Insights, Referrals included, is Admin's alone (owner, 14 Sept 2026),
// and so is the whole Admin group (19 Sept 2026): the document inbox, the
// agent's status, the monthly export and the rate schedule are under Billing.
// "My clients today" (20 Sept 2026) is for the two roles that carry a
// caseload, and Admin, who sees everybody's of everything.
// "/messages/weekly-updates" since 9 November 2026: the Friday drafts, read
// and sent one at a time. The three roles that keep client records have it,
// because approving a text to a client is a decision; Billing does not.
// "/assistant" since 15 December 2026: the Assistant panel, and everybody's,
// because looking a client up and drafting a note are things every seat does.
// It is the second thing in the sidebar to carry that name — the external
// Microsoft 365 Copilot Chat link wore it until the same day, and went, so
// the name belongs to one screen again (owner, 15 December 2026).
const EXPECTED = {
  Admin: [
    "/assistant",
    // "/client-reports" since 20 November 2026: the reports board, which is
    // everybody's because every active staff member may open, edit, assemble
    // and mark Reviewed on any monthly report. Signing and sending stay
    // narrower, in report_hands (0377), not in the navigation.
    "/client-reports",
    // "/team-files" since 2 December 2026: the drawer the team leaves
    // reports in, the second item in the Reports group. Everybody, because
    // a report written for a counselor is no use in the writer's inbox.
    // Taking one down is Admin's, and that is a control on the screen
    // rather than a screen, so it is not a line here.
    "/team-files",
    // "/admin/hours" since 5 November 2026: everybody's clocked time, which
    // is what payroll is paid from, so it is Admin's rather than Insights'.
    // "/admin/consent" since 9 November 2026: every number the practice holds
    // and whether it may be texted, one at a time. Admin's because it is the
    // whole practice at once; one client's numbers are on their own record,
    // which the record-keeping roles reach.
    "/admin/consent",
    // "/admin/warrants" since 14 November 2026: the warrants folder was under
    // Billing and is a sidebar entry of its own here now, because the owner's
    // ruling is that everything warrant-related lives in Admin and nowhere
    // else. Billing lost it, which is what WITHHELD below asserts.
    // "/admin/offers" since 7 December 2026: what USOR has asked the practice
    // to take on. Admin's and Reports', and nobody else's — an offer is the
    // practice deciding whether to take work, not a client's document.
    "/admin/documents", "/admin/hours", "/admin/offers", "/admin/people", "/admin/settings-hub", "/admin/system", "/admin/templates", "/admin/warrants",
    // "/billing/invoices" since 6 November 2026: Phase 3 gives the practice an
    // invoice ledger, so the screen §9 removed when there was no invoice to
    // look at comes back. Read-only - nothing on it raises one.
    "/billing", "/billing/invoices",
    "/calendar", "/clients", "/counselors", "/dashboard", "/end-of-day", "/end-of-day/team", "/hours",
    "/forms-and-checklists", "/insights/capacity", "/insights/money", "/insights/outcomes", "/insights/referrals",
    "/books", "/insights/reports", "/updates",
    "/leads", "/mail", "/communication/threads", "/team", "/messages/weekly-updates", "/my-clients", "/my-day", "/forms-and-checklists", "/paperwork", "/requests", "/sops", "/tasks",
    "/time-clock", "/updates",
  ],
  // Billing → Forms and Report & bill were theirs and are gone (Billing
  // Simplification Brief §9). The job itself is not: a signed packet is sent
  // from the client's own record, which they still reach. What they no longer
  // have is a screen of blank forms and a second way to bill.
  "Job Search": [
    "/assistant",
    "/client-reports",
    "/team-files",
    "/calendar", "/clients", "/counselors", "/dashboard",
    "/end-of-day", "/hours", "/leads", "/mail", "/communication/threads", "/team", "/messages/weekly-updates", "/my-clients", "/my-day", "/forms-and-checklists", "/paperwork", "/requests", "/sops",
    "/tasks", "/time-clock", "/updates",
  ],
  Reports: [
    "/assistant",
    "/client-reports",
    "/team-files",
    // "/admin/offers" since 7 December 2026: the only screen under Admin this
    // role reaches, and the queue of offers is the Billing seat's to work.
    // Named by the seat rather than the person (owner, 16 December 2026) - the
    // no-names rule was written for briefs, and a name in a check is a name in
    // a git history just the same.
    "/admin/offers",
    // "/counselors" since 6 November 2026: Colleagues is a tab of it, and it
    // is the only screen where somebody who is not Admin finds a colleague's
    // number. The counselors themselves are still behind the Counselors area,
    // which this role does not have - the screen gates its own tabs.
    "/calendar", "/clients", "/counselors", "/dashboard", "/end-of-day", "/hours",
    "/leads", "/mail", "/communication/threads", "/team", "/messages/weekly-updates", "/my-clients", "/my-day", "/forms-and-checklists", "/paperwork", "/requests", "/sops", "/tasks",
    "/time-clock", "/updates",
  ],
  Billing: [
    "/assistant",
    "/client-reports",
    "/team-files",
    "/admin/documents",
    "/billing", "/billing/invoices", "/calendar", "/clients", "/counselors",
    "/dashboard",
    "/books", "/end-of-day", "/hours", "/leads", "/mail", "/communication/threads", "/team", "/forms-and-checklists", "/my-day", "/paperwork", "/requests", "/sops", "/time-clock", "/updates",
    // Since 11 Nov 2026: Home's "My clients" tile bounced Billing back to
    // Home. The screen shows only the person's own clients.
    "/my-clients",
  ],
};

// Screens a role must still reach, now that they sit under a sidebar entry
// rather than on one of their own.
const STILL_REACHED = {
  Admin: ["/dashboard/needs", "/admin/warrants", "/admin/documents/records-request/x"],
  Billing: ["/dashboard/needs"],
  "Job Search": ["/dashboard/needs"],
  Reports: ["/dashboard/needs"],
};

/*
 * Screens a role must not reach, by any route.
 *
 * The owner's ruling of 14 November 2026: warrants are Admin's, and neither
 * Billing nor a reports manager with a billing grant may open them. Asserted
 * as "cannot reach" rather than read off the item's own `roles`, because the
 * fault this is written for is a screen reached through something else - the
 * billing area grant opened `/billing/warrants` without ever naming it, which
 * is how the folder came to be Billing's in the first place.
 */
const WITHHELD = {
  Billing: ["/admin/warrants"],
  Reports: ["/admin/warrants"],
  "Job Search": ["/admin/warrants"],
  "Case Manager": ["/admin/warrants"],
  "Job Coach": ["/admin/warrants"],
};

for (const [role, expected] of Object.entries(EXPECTED)) {
  const actual = [...new Set(reachableFor(role).map((i) => navPath(i.href)))].sort();
  const gained = actual.filter((p) => !expected.includes(p));
  const lost = expected.filter((p) => !actual.includes(p));
  if (gained.length) fail(`${role} has gained ${gained.join(", ")} — deliberate?`);
  if (lost.length) fail(`${role} can no longer reach ${lost.join(", ")}`);
}
for (const [role, paths] of Object.entries(STILL_REACHED)) {
  for (const p of paths) {
    const inside = reachableFor(role).some((i) => p === navPath(i.href) || p.startsWith(navPath(i.href) + "/"));
    if (!inside) fail(`${role} can no longer reach ${p}`);
  }
}
for (const [role, paths] of Object.entries(WITHHELD)) {
  for (const p of paths) {
    const inside = reachableFor(role).some((i) => p === navPath(i.href) || p.startsWith(navPath(i.href) + "/"));
    if (inside) fail(`${role} can reach ${p}, which is Admin's alone`);
  }
}
if (!problems.length) ok("each role reaches exactly the screens it should, and the screens under them");

/*
 * Part 4 of the clients board brief, and the owner's ruling 7: the two roles
 * added in 0180 see neither Admin nor HR.
 *
 * Asked of the groups rather than of a list of paths. EXPECTED above names
 * every screen four roles reach, and these two are not among them - so until
 * now the only thing asserted about a Case Manager was that they could not
 * open the warrants folder. Written this way, a screen moved into Admin next
 * month is covered on the day it moves, which a roster of paths would not be.
 *
 * The hub where the group has one, and every screen listed under it either
 * way: a group with no hub page is still a group whose screens are somebody
 * else's.
 */
const NO_HUBS = {
  "Case Manager": ["Admin", "HR"],
  "Job Coach": ["Admin", "HR"],
};
for (const [role, labels] of Object.entries(NO_HUBS)) {
  for (const label of labels) {
    const group = NAV_GROUPS.find((g) => g.label === label);
    if (!group) {
      fail(`there is no ${label} group in the sidebar for ${role} to be kept out of`);
      continue;
    }
    if (group.hub && canReach(role, group.hub)) {
      fail(`${role} can open the ${label} hub at ${group.hub}`);
    }
    const inside = group.items.map((i) => navPath(i.href));
    const reached = [...new Set(reachableFor(role).map((i) => navPath(i.href)))].filter((p) =>
      inside.includes(p),
    );
    if (reached.length) fail(`${role} reaches ${reached.join(", ")}, which is under ${label}`);
  }
}
if (!problems.length) ok("Case Manager and Job Coach reach neither Admin nor HR, nor anything under them");

// ── the hubs (Design language, §1) ───────────────────────────
// Home · Clients · Work · Communication · Billing · HR · Admin, in that
// order, and nothing else.
//
// Clients came out of Work on 15 Oct 2026 and onto the sidebar itself: it is
// the practice's central record and it was one level down behind a hub whose
// name you had to know. Work keeps the rest - the tasks, the jobs and the
// counselors - and everything that arrives is another hub again.
//
// My work came back on 18 Oct 2026, taking the person's own things out of
// HR: their clock, their hours, their day, their paperwork. HR keeps the
// practice's side - the people, the approvals, and the team's days.
//
// And later the same day Work merged into it. The line between "the client
// work" and "your own work" never held in a sidebar: a job coach looking for
// their day had to know which of two similar headings it was under, and the
// honest answer was often both.
// Reports came onto the sidebar on 20 November 2026, next to Clients and
// drawn the same way: one item, one button, straight to the board. It is
// the practice's second central record - what has been told to each
// counselor about each client, and what has not been told yet.
// Calendar joined them on 23 November 2026 (ruling 1): it was a tab inside
// Communication, between a client's texts and the practice's posts, because
// everything in that group "arrives". What day it is is not a message.
const HUBS = ["Home", "Clients", "Reports", "My work", "Communication", "Calendar", "Assistant", "Billing", "HR", "Admin"];
const labels = NAV_GROUPS.map((g) => g.label);
if (labels.join("|") !== HUBS.join("|")) fail(`the sidebar is ${labels.join(" · ")}, not ${HUBS.join(" · ")}`);

// A hub opens on its own page of cards, and that page has to exist.
for (const g of NAV_GROUPS) {
  if (g.hub && !stat.has(g.hub)) fail(`${g.label} says its hub is ${g.hub}, and there is no page there`);
}

/**
 * And somebody has to be able to open it.
 *
 * The check above asked whether the file exists. The rule is whether the hub
 * can be reached, and those are different questions: for a month every hub
 * had a page and no role could open one, because canReach was built from nav
 * items and a hub belongs to the group. The sidebar heading and the phone
 * bar both link straight at them, so Work, Communication and HR answered by
 * redirecting to Home - three of the four tabs on a phone.
 *
 * So: every role that sees a group reaches that group's hub, and every role
 * that does not see it does not. Asked of canReach, which is what the layout
 * gate actually calls.
 */
for (const g of NAV_GROUPS) {
  if (!g.hub) continue;
  for (const role of ROLE_NAMES) {
    const sees = navFor(role).some((n) => n.group.key === g.key);
    const reaches = canReach(role, g.hub);
    if (sees && !reaches) {
      fail(`${role} sees ${g.label} in the sidebar but canReach refuses its hub ${g.hub}`);
    }
    if (!sees && reaches) {
      fail(`${role} cannot see ${g.label} and should not reach its hub ${g.hub}`);
    }
  }
}
if (!problems.length) {
  const hubbed = NAV_GROUPS.filter((g) => g.hub);
  ok(`all ${hubbed.length} hubs open for every role that can see them (${hubbed.map((g) => g.hub).join(", ")})`);
}


/*
 * Every group has an icon of its own.
 *
 * `NavIcon` falls back to the dashboard's four squares for a name it does not
 * know, which is the right thing for it to do and the wrong thing to find out
 * about on screen: Reports shipped to a local render wearing Home's icon and
 * nothing said so. A fallback that cannot be seen is a fallback that is used.
 *
 * Read as text because the icons are JSX and this is a .mjs check. Bounded to
 * the PATHS object, so a group key appearing anywhere else in the file does
 * not answer for it.
 */
const icons = await readFile(new URL("../app/(app)/nav-icons.tsx", import.meta.url), "utf8");
// From the map to the component that reads it, so the two ways an icon is
// given both count: an entry in the object, and an assignment after it
// (`PATHS.inbox = PATHS.mail`, which is Communication sharing the envelope).
// Slicing to the object's closing brace alone reported Communication
// iconless, which it is not.
const block = icons.slice(icons.indexOf("const PATHS"), icons.indexOf("export function NavIcon"));
// Not a template literal: `\s` inside one is not an escape, so it collapses
// to a plain "s" and the pattern becomes `^ss{dashboard}:`, which matches
// nothing and reported every group iconless. A key with a hyphen is quoted in
// the object, so the quotes are optional here.
const iconless = NAV_GROUPS.filter(
  (g) =>
    !new RegExp('^\\s{2}"?' + g.key + '"?:', "m").test(block) &&
    !block.includes("PATHS." + g.key + " ="),
);
if (!block) {
  fail("nav-icons.tsx has no PATHS, so every sidebar group draws the same icon");
} else if (iconless.length) {
  fail(`${iconless.map((g) => g.label).join(", ")} has no icon of its own, so it wears the dashboard's`);
} else {
  ok(`all ${NAV_GROUPS.length} sidebar groups have an icon of their own`);
}

// ── a manager is not a role ──────────────────────────────────
//
// The team's end of day opens for an Admin by role and for anybody who
// manages somebody by the fact that they do. That is the only thing in the
// navigation decided by something other than a role or a grant, so it is the
// only thing that could be got wrong quietly: a manager who is sent their
// people's summaries and cannot open the screen they link to.
//
// Both directions, for every role, because "visible to managers" must not
// have leaked into "visible to everybody".
const TEAM = "/end-of-day/team";
for (const role of ROLE_NAMES) {
  const asManager = canReach({ role, manages: true }, TEAM);
  const asNot = canReach({ role, manages: false }, TEAM);

  if (!asManager) {
    fail(`${role} manages somebody and still cannot reach ${TEAM}`);
  }
  if (role !== "Admin" && asNot) {
    fail(`${role} manages nobody and can reach ${TEAM} anyway`);
  }
}
if (!canReach("Admin", TEAM)) fail(`Admin cannot reach ${TEAM} by role`);
if (!problems.length) {
  ok(`${TEAM} opens for an Admin by role and for anybody who manages somebody, and for nobody else`);
}

// And a person's own day is everybody's, manager or not.
const MINE = "/end-of-day";
const deniedOwn = ROLE_NAMES.filter((role) => !canReach({ role, manages: false }, MINE));
if (deniedOwn.length) {
  fail(`${deniedOwn.join(", ")} cannot reach their own ${MINE}`);
} else {
  ok(`every role reaches their own ${MINE}`);
}


// ── the screens that are about the person, not the work ──────
//
// /security/two-factor is reached from the avatar menu and sent to by the
// layout when the practice requires a second factor. It is in no group, so
// without an exemption canReach refuses it - and then the layout sends them
// to Home, and the gate sends them back here, for ever. A deadlock, not a
// permissions bug, and the kind that only shows up once the setting is on.
const ALWAYS = ["/security/two-factor"];
for (const path of ALWAYS) {
  const refused = ROLE_NAMES.filter((role) => !canReach(role, path));
  if (refused.length) {
    fail(`${path} is refused to ${refused.join(", ")}, and the layout sends them there`);
  }
}
if (!problems.length) ok(`${ALWAYS.join(", ")} opens for every role, so the gate cannot deadlock`);


// ── a screen belongs to one group ────────────────────────────
//
// Work and My work merged on 18 Oct 2026 because the line between them never
// held, and the way that kind of merge goes wrong is leaving a screen listed
// in both: two back arrows pointing different ways, two places to look for
// one thing, and a sidebar that disagrees with itself.
//
// Query strings are not separate screens - /hours and /hours?tab=approvals
// are the same route and may sit together - so the comparison is on the path.
const groupsOfPath = new Map();
for (const g of NAV_GROUPS) {
  for (const path of new Set(g.items.map((i) => navPath(i.href)))) {
    if (!groupsOfPath.has(path)) groupsOfPath.set(path, []);
    groupsOfPath.get(path).push(g.label);
  }
}
const inTwo = [...groupsOfPath].filter(([, where]) => where.length > 1);
if (inTwo.length) {
  for (const [path, where] of inTwo) {
    fail(`${path} is in ${where.join(" and ")}; a screen belongs to one group`);
  }
} else {
  ok(`all ${groupsOfPath.size} screens belong to exactly one group`);
}

// A screen on the sidebar list is either rendered in the sidebar or it
// redirects to one that is. Without this, adding a path to SIDEBAR_SCREENS
// would be a way to make an unreachable screen stop failing this check.
// The sidebar is the layout plus the components it renders, so the link may
// be in either. Looking only at the layout and then waving the component
// through by name would check nothing: it would pass for any path at all.
const layout = await readFile(new URL("../app/(app)/layout.tsx", import.meta.url), "utf8");
let sidebarSource = layout;
for (const imported of layout.matchAll(/from "\.\/([a-z0-9-]+)"/g)) {
  try {
    sidebarSource += await readFile(
      new URL(`../app/(app)/${imported[1]}.tsx`, import.meta.url),
      "utf8",
    );
  } catch {
    // Not every import is a file beside the layout.
  }
}

/** Every screen's source, for "something points at this path". */
const appSource = await (async () => {
  let all = "";
  const walk = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) await walk(new URL(`${entry.name}/`, dir));
      else if (entry.name.endsWith(".tsx") || entry.name.endsWith(".ts")) {
        all += await readFile(new URL(entry.name, dir), "utf8");
      }
    }
  };
  await walk(APP);
  return all;
})();

for (const path of SIDEBAR_SCREENS) {
  const page = new URL(`..${"/app/(app)"}${path}/page.tsx`, import.meta.url);
  let body = "";
  try {
    body = await readFile(page, "utf8");
  } catch {
    fail(`${path} is on the sidebar list and has no page`);
    continue;
  }
  const inSidebar = sidebarSource.includes(`href="${path}"`);
  const redirects = body.includes("redirect(");
  /**
   * Or another screen opens it.
   *
   * /messages/texts is the seven-view inbox - spam, the portal, a referral
   * from a stranger's text - and since 23 November 2026 the client threads
   * board owns the rows that matter and links to it for the rest. A screen
   * reached from a screen is still reached; what would be a loophole is a
   * path nothing at all points at, so the link has to be found somewhere.
   */
  const linkedFromAScreen = appSource.includes(`href="${path}"`) || appSource.includes(`href={\`${path}`);
  if (!inSidebar && !redirects && !linkedFromAScreen) {
    fail(`${path} is on the sidebar list and nothing opens it`);
  }
}
if (!problems.length) {
  ok(`all ${SIDEBAR_SCREENS.length} sidebar screens are opened from the sidebar, from a screen, or redirect`);
}

const groupOf = (href) => NAV_GROUPS.find((g) => g.items.some((i) => navPath(i.href) === href))?.label;
const HOMES = {
  "/tasks": "My work", "/clients": "Clients", "/leads": "My work", "/counselors": "My work",
  "/mail": "Communication", "/communication/threads": "Communication",
  "/team": "Communication",
  // Its own group since 23 November 2026, and the board took the inbox's
  // place in this one.
  "/calendar": "Calendar", "/hours": "My work", "/paperwork": "My work", "/sops": "My work",
  "/end-of-day": "My work", "/end-of-day/team": "HR", "/admin/people": "HR",
  "/insights/money": "Admin", "/insights/reports": "Admin", "/admin/documents": "Admin", "/admin/system": "Admin",
};
const misplaced = Object.entries(HOMES).filter(([href, home]) => groupOf(href) !== home);
if (misplaced.length) fail(`in the wrong group: ${misplaced.map(([h, g]) => `${h} (should be ${g}, is ${groupOf(h)})`).join(", ")}`);
const hrFor = (role) => navFor(role).find((g) => g.group.key === "hr")?.items.map((i) => i.label) ?? [];
if (!hrFor("Admin").includes("People") || !hrFor("Admin").includes("Contractors")) fail("Admin does not see People and Contractors under HR");
if (["Job Search", "Reports", "Billing"].some((r) => hrFor(r).includes("People") || hrFor(r).includes("Contractors"))) {
  fail("somebody other than Admin sees People or Contractors under HR");
}
if (!problems.length) ok("six groups, in order; every screen in its home; People and Contractors under HR for Admin only");

// Nobody sees a group with nothing in it.
for (const role of ["Admin", "Job Search", "Reports", "Billing"]) {
  for (const { group, items } of navFor(role)) {
    if (items.length === 0) fail(`${role} sees an empty "${group.label}" group`);
  }
}
ok("no role sees a group with nothing in it");

// Billing must not reach the screens that are not theirs.
const billing = reachableFor("Billing").map((i) => navPath(i.href));
for (const forbidden of ["/admin/people", "/insights/capacity", "/insights/money", "/tasks"]) {
  if (billing.includes(forbidden)) fail(`Billing can reach ${forbidden}`);
}
ok("Billing still cannot reach people, Insights or tasks");

// Insights is Admin's alone.
for (const role of ["Job Search", "Reports", "Billing"]) {
  const theirs = reachableFor(role).map((i) => navPath(i.href));
  const leak = theirs.filter((p) => p.startsWith("/insights"));
  if (leak.length) fail(`${role} can reach ${leak.join(", ")}, which is Admin's alone`);
}
ok("Insights is reachable by Admin only");

// ── access given to one person (0092) ────────────────────────
// A grant only adds. For every role, every area and every level it can be
// given at: nothing the role reached is lost, and everything gained belongs to
// that area. Then the things no grant may ever open.
const ROLES = ["Admin", "Job Search", "Reports", "Billing"];
const areaOf = new Map(NAV_GROUPS.flatMap((g) => g.items).map((i) => [navPath(i.href), i.area]));
let grantProblems = 0;
for (const role of ROLES) {
  const before = new Set(reachableFor(role).map((i) => navPath(i.href)));
  for (const area of AREAS) {
    for (const level of AREA_LEVELS[area]) {
      const after = new Set(reachableFor({ role, grants: [{ area, level }] }).map((i) => navPath(i.href)));
      const lost = [...before].filter((p) => !after.has(p));
      const strays = [...after].filter((p) => !before.has(p) && areaOf.get(p) !== area);
      if (lost.length) { grantProblems++; fail(`${role} given ${area} (${level}) loses ${lost.join(", ")} - a grant must only add`); }
      if (strays.length) { grantProblems++; fail(`${role} given ${area} (${level}) also reaches ${strays.join(", ")}, outside that area`); }
    }
  }
}
if (!grantProblems) ok("a grant only adds: no role loses a screen, and a grant opens only its own area");

// The navigation and the role defaults say the same thing: a role sees an
// area's screens exactly when ROLE_AREAS (and public.role_has_area) give it
// the area. Otherwise the menu and the database would disagree.
const mismatch = [];
for (const item of NAV_GROUPS.flatMap((g) => g.items).filter((i) => i.area)) {
  for (const role of ROLES) {
    const byNav = !item.roles || item.roles.includes(role);
    // At the level the item asks for. Documents needs the area at "edit",
    // so a role holding it only at "view" should not see it (0251).
    const held = ROLE_AREAS[role][item.area];
    const byArea = Boolean(held) && (item.level !== "edit" || held === "edit");
    if (byNav !== byArea) mismatch.push(`${role} / ${item.label}`);
  }
}
if (mismatch.length) fail(`the navigation and the role defaults disagree for: ${mismatch.join(", ")}`);
else ok("the sidebar and the role defaults agree on every area");

// No grant, of anything, opens the Admin group, Capacity or Statement
// approvals to somebody whose role does not include them.
const everything = AREAS.flatMap((area) => AREA_LEVELS[area].map((level) => ({ area, level })));
for (const role of ["Job Search", "Reports", "Billing"]) {
  const reach = reachableFor({ role, grants: everything }).map((i) => navPath(i.href));
  // Documents came off this list deliberately (owner, 23 Oct 2026): the
  // database has opened its inbox to a billing edit grant since 0103, and the
  // screen saying Admin only was the grant meaning two things at once.
  const never = ["/admin/people", "/admin/system", "/insights/capacity"];
  const leak = never.filter((p) => reach.includes(p));
  if (leak.length) fail(`${role} given every area reaches ${leak.join(", ")}, which no grant may open`);
}

/**
 * Statement approvals, which is nobody's but Admin's.
 *
 * This asked whether any role given every grant saw a navigation item called
 * "Statement approvals", and the item was called "Contractor statement
 * approvals" - so it asked a question nothing could answer yes to and passed
 * every run for a fortnight. It is the fault CLAUDE.md names: a check that
 * asks something merely near the rule passes the bug it was written for.
 *
 * Approvals is a tab inside Time & statements now and is in nobody's
 * navigation, so there are two halves to hold instead of one: that the
 * navigation does not offer it, and that the screen refuses it. A check on
 * only the first would pass a screen that handed the tab to anybody who typed
 * the address.
 */
let approvalsOk = true;
const wrong = (said) => { approvalsOk = false; fail(said); };
const APPROVALS = "/hours?tab=approvals";
const navOffers = NAV_GROUPS.flatMap((g) => g.items).filter((i) => i.href === APPROVALS);
if (navOffers.length) {
  wrong(
    `the navigation offers ${APPROVALS} as "${navOffers[0].label}"; approvals is a tab inside Time & statements, ` +
      "so either take it out of the navigation or give this check the new arrangement",
  );
}

{
  const page = await readFile(new URL("../app/(app)/hours/page.tsx", import.meta.url), "utf8");
  // The tab is offered from a list, and its entry says who may see it. What
  // this asserts is that the entry exists and that `isAdmin` is what decides
  // it - not that the file mentions Admin somewhere, which it does for other
  // reasons entirely.
  const entry = page.match(/\{\s*key:\s*"approvals",[^}]*\}/);
  if (!entry) {
    wrong("Time & statements no longer offers an approvals tab, so nothing here says who may open it");
  } else if (!/shown:\s*isAdmin\b/.test(entry[0])) {
    wrong(`the approvals tab is offered as ${entry[0].replace(/\s+/g, " ")}, and only isAdmin may decide it`);
  }
  // And asking for a tab nobody offered has to land somewhere, not throw.
  if (!/offered\.some\(\(t\) => t\.key === rawTab\)/.test(page)) {
    wrong("Time & statements no longer checks the asked-for tab against the ones it offers");
  }
}
if (approvalsOk) {
  ok("no grant opens Admin (People, Documents, System) or Capacity; Statement approvals is Admin's, inside the screen");
}

/**
 * A path relative to the project, worked out from this script's own location.
 *
 * This used to split an absolute path on "/zion-crm/" and take what followed,
 * which only works in a checkout whose directory happens to be named that. In
 * a git worktree, or in the clone a deployment builds from, the split found
 * nothing and fell back to the absolute path - so check-screens' exemptions,
 * which compare against "app/(app)/page-head.tsx", matched nothing and the
 * check reported the very components it exists to exempt. That is the
 * long-standing "the screens check fails inside a worktree" fault, and it is
 * what broke the build the moment these checks were made to gate it.
 */
const PROJECT = new URL("../", import.meta.url).pathname;
const rel = (url) => {
  const p = decodeURIComponent(url.pathname);
  const root = decodeURIComponent(PROJECT);
  return p.startsWith(root) ? p.slice(root.length) : p;
};

// ── everything that moved still answers ──────────────────────
const config = await readFile(new URL("../next.config.mjs", import.meta.url), "utf8");
const MOVED = [
  // Moved to Admin on 14 November 2026 with the rest of the warrants.
  "/billing/warrants",
  "/needs",
  "/forms",
  "/revenue",
  "/reports",
  "/outcomes",
  "/capacity",
  "/staff",
  "/contractors",
  "/exports",
  // the consolidation, September 2026
  "/referrals",
  "/billing/revenue",
  "/billing/position",
  "/admin/staff",
  "/admin/contractors",
  "/admin/inbox",
  "/admin/retention",
  "/admin/records-request",
  "/admin/settings",
  "/admin/note-templates",
  "/admin/access",
  "/admin/exports",
  // the second consolidation, 21 September 2026: the new group names
  "/inbox",
  "/chat",
  "/texts",
  "/website-chat",
  // "/hr" was a redirect to /hours and is a hub page of its own now
  // (Design language, §1), so it is no longer in this list.
  "/certifications",
  "/insights",
  "/dashboard/tasks",
  // Billing cut to two tabs (Billing Simplification Brief §9). The forms, the
  // signed authorization, the checklist and Report & bill are on the
  // authorization record; the month-end export and the rate schedule are
  // Admin's.
  "/billing/forms",
  "/billing/report",
  "/billing/export",
  "/billing/import",
  // The item's own screen, which §10 removed with the record.
  "/billing/items",
];
const missing = MOVED.filter((old) => !config.includes(`"${old}"`));
if (missing.length) {
  fail(`no redirect for: ${missing.join(", ")} — old links and bookmarks will 404`);
} else {
  ok(`all ${MOVED.length} moved paths redirect to where they went`);
}

// And none of them is still a route, which would shadow its own redirect.
const shadowed = MOVED.filter((old) => stat.has(old));
if (shadowed.length) {
  fail(`${shadowed.join(", ")} still exists as a page, so the redirect never fires`);
} else {
  ok("and none of them is still a page, so the redirects are the only answer");
}

// ── the client record: six tabs, and no old tab lost ─────────
// The twelve tabs before the consolidation. Each is either still a tab or
// mapped to the one that took it in, and no link in the code still names one
// that moved - a redirect is for bookmarks, not for our own links.
const OLD_CLIENT_TABS = [
  "activity", "overview", "intake", "notes", "forms", "files",
  "report", "placements", "tasks", "calendar", "authorizations", "payments",
];
// Six was the consolidation's limit. Messages (Messaging brief, A) makes
// seven, which the owner chose deliberately on 19 Sept 2026 over burying the
// client's texts inside Activity. Seven is the limit now, and an eighth is a
// conversation, not a commit.
if (CLIENT_TABS.length > 7) fail(`the client record has ${CLIENT_TABS.length} tabs; seven is the most a screen may have`);
const unmapped = OLD_CLIENT_TABS.filter((k) => !CLIENT_TABS.some((t) => t.key === k) && !MOVED_CLIENT_TABS[k]);
if (unmapped.length) fail(`old client tabs with nowhere to go: ${unmapped.join(", ")}`);

async function sources(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const url = new URL(entry.name + (entry.isDirectory() ? "/" : ""), dir);
    if (entry.isDirectory()) out.push(...(await sources(url)));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(url);
  }
  return out;
}
const movedKeys = Object.keys(MOVED_CLIENT_TABS).join("|");
const oldLink = new RegExp(String.raw`/clients/\$\{[^}]+\}\?tab=(${movedKeys})\b`);
const staleLinks = [];
for (const file of [
  ...(await sources(new URL("../app/", import.meta.url))),
  ...(await sources(new URL("../lib/", import.meta.url))),
]) {
  if (oldLink.test(await readFile(file, "utf8"))) staleLinks.push(rel(file));
}
if (staleLinks.length) fail(`links to a client tab that moved: ${staleLinks.join(", ")}`);
if (CLIENT_TABS.length <= 7 && !unmapped.length && !staleLinks.length) {
  ok(`the client record has ${CLIENT_TABS.length} tabs, every old tab redirects to one, and no link names an old tab`);
}

// ── there is still one door to a bill ────────────────────────
//
// §10 said there is one door to a bill and it is entering an authorization,
// and this check used to hold the screens to it by refusing to let them name
// the invoices table at all. Phase 3 (0306-0309, owner 6 Nov 2026) gives the
// practice an invoice ledger, so the first half of that is over: the screens
// read invoices now, and the Invoices screen is the point of them.
//
// The half that survives is the half §10 was actually about. An invoice is
// raised by sending the packet - submit_authorization_on_send writes it in the
// database - and not by a person pressing "New invoice". So:
//
//   nothing offers a control that makes one;
//   nothing writes the table from the app, which is also RLS's answer - there
//   is no write policy on invoices at all;
//   and nothing calls submit_invoice from a screen, because the by-hand route
//   exists for Billing against the database and a screen that called it would
//   be the second door.
const OFFERS = [
  // A control that offers to make one. A column heading that says "Invoiced"
  // is not an offer, so this looks for the verbs.
  /<(?:button|a|Link)\b[^>]*>\s*(?:New|Raise|Create|Add|Make)\s+(?:an?\s+)?invoice/i,
  /(?:New|Raise|Create|Add|Make)\s+(?:an?\s+)?invoice\s*<\/(?:button|a|Link)>/i,
  // Writing one from the app, rather than naming the table, which is now
  // allowed and necessary.
  /from\(["']invoices["']\)\s*\n?\s*\.(?:insert|update|upsert|delete)/,
  /from\(["']invoice_lines["']\)\s*\n?\s*\.(?:insert|update|upsert|delete)/,
  /rpc\(["'](?:draft_invoice_for_authorization|setInvoiceStatus|submit_invoice)["']/,
  // A quick-add entry for one. Only quick-add declares entries this way.
  /\bQUICK_ADD[\s\S]{0,400}?invoice/i,
];
const offenders = [];
for (const file of [
  ...(await sources(new URL("../app/", import.meta.url))),
  ...(await sources(new URL("../lib/", import.meta.url))),
]) {
  const text = await readFile(file, "utf8");
  if (OFFERS.some((re) => re.test(text))) {
    offenders.push(rel(file));
  }
}
if (offenders.length) {
  fail(`something offers to raise an invoice, or writes one: ${offenders.join(", ")}`);
} else {
  ok("an invoice is raised by sending the packet: nothing offers one and nothing writes one");
}

// ── and nothing writes a bill around the door ────────────────
//
// §10: entering an authorization is the only thing that creates a bill, and
// add_authorization() is where that happens. 0168 revoked direct insert from
// everybody, which means a screen that still inserts does not fail review - it
// fails in front of whoever is using it.
//
// That is exactly what happened: the PDF import route kept its own insert and
// was refused with a permission error for two deploys, on the route this brief
// makes the primary one. verify_one_door asks which *functions* write a bill;
// nothing asked about the app. This does.
// Chained to that from and nothing else: whitespace only in between, so an
// update here and an unrelated insert thirty lines later is not a finding.
const DIRECT_WRITE = /from\(["']authorizations["']\)\s*\.(insert|upsert)\(/;
const roundTheDoor = [];
for (const file of [
  ...(await sources(new URL("../app/", import.meta.url))),
  ...(await sources(new URL("../lib/", import.meta.url))),
]) {
  if (DIRECT_WRITE.test(await readFile(file, "utf8"))) {
    roundTheDoor.push(rel(file));
  }
}
if (roundTheDoor.length) {
  fail(`these create an authorization without going through add_authorization: ${roundTheDoor.join(", ")}`);
} else {
  ok("nothing creates a bill except through add_authorization");
}

// ── every link goes somewhere ─────────────────────────────────
//
// A link to a route that was removed is a 404 for whoever clicks it, and
// nothing else catches it: tsc does not read strings, the build renders pages
// rather than following links, and the smoke test opens the screens the
// navigation lists - not the links those screens emit. Clicking a client under
// Billing gave a 404 for exactly that reason.
//
// So: collect the routes that exist, collect the links the app writes, and
// report any link that matches neither a route nor a redirect.
const ROUTE_FILES = ["page.tsx", "route.ts"];
async function realRoutes(dir, prefix = "") {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      // (groups) do not appear in the URL; @slots and _private are not routes.
      if (entry.name.startsWith("@") || entry.name.startsWith("_")) continue;
      const segment = entry.name.startsWith("(") ? "" : `/${entry.name}`;
      out.push(...(await realRoutes(new URL(`${entry.name}/`, dir), prefix + segment)));
    } else if (ROUTE_FILES.includes(entry.name)) {
      out.push(prefix || "/");
    }
  }
  return out;
}
const routePaths = await realRoutes(new URL("../app/", import.meta.url));

// A route with [id] in it matches a link with anything in that position. The
// catch-all [...slug] matches the rest of the path.
const routeMatchers = routePaths.map((r) => ({
  path: r,
  re: new RegExp(
    "^" +
      r
        .replace(/\[\.\.\.[^\]]+\]/g, "@@REST@@")
        .replace(/\[[^\]]+\]/g, "@@ONE@@")
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replace(/@@REST@@/g, ".+")
        .replace(/@@ONE@@/g, "[^/]+") +
      "$",
  ),
}));

// Where a removed path is sent instead. Read from the config so the two
// cannot drift.
const redirectSources = [...config.matchAll(/^\s*"(\/[^"]*)":\s*"/gm)].map((m) => m[1]);
const redirectMatchers = redirectSources.map(
  (r) =>
    new RegExp(
      "^" +
        r
          .replace(/:[a-zA-Z]+\*/g, "@@REST@@")
          .replace(/:[a-zA-Z]+/g, "@@ONE@@")
          .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
          .replace(/@@REST@@/g, ".+")
          .replace(/@@ONE@@/g, "[^/]+") +
        "$",
    ),
);

/**
 * The links the app writes, as paths.
 *
 * Both shapes are read: href="/billing" and href={`/clients/${id}?tab=billing`}.
 * An interpolation becomes one path segment, which is what it always is in
 * practice - an id. The query and the fragment are dropped: what is being
 * checked is whether the route exists.
 */
const LINK = /href=(?:"(\/[^"]*)"|\{`(\/[^`]*)`\})/g;
const linkPaths = new Map();
for (const file of [
  ...(await sources(new URL("../app/", import.meta.url))),
  ...(await sources(new URL("../lib/", import.meta.url))),
]) {
  const name = rel(file);
  const text = await readFile(file, "utf8");
  for (const m of text.matchAll(LINK)) {
    const raw = m[1] ?? m[2];
    /**
     * An interpolation is a path segment, or it is a suffix on one.
     *
     * The text says which: `/billing/items/${id}` has it right after a slash,
     * so it is a segment and the route has to have a [param] there.
     * `/books/reports/export${query({...})}` has it stuck to the end of a
     * segment, so it is building a query string and what matters is the path in
     * front of it.
     *
     * Getting this wrong in the generous direction is how the first version of
     * this check passed a link to the removed /billing/items/<id>: it dropped
     * the last segment and found /billing/items, which had a redirect. Braces
     * are counted rather than matched to the first "}", because an
     * interpolation can contain a call with braces of its own.
     */
    let path = "";
    for (let i = 0; i < raw.length; i++) {
      if (raw[i] === "$" && raw[i + 1] === "{") {
        const isSegment = i === 0 || raw[i - 1] === "/";
        let depth = 0;
        i += 1;
        for (; i < raw.length; i++) {
          if (raw[i] === "{") depth += 1;
          else if (raw[i] === "}") {
            depth -= 1;
            if (depth === 0) break;
          }
        }
        if (!isSegment) break;  // a suffix, not a segment: the path ends here
        path += "x";
      } else {
        path += raw[i];
      }
    }
    path = path.split("?")[0].split("#")[0].replace(/\/+$/, "");
    if (!path || path === "/") continue;
    // A path whose own first segment is worked out at runtime cannot be checked
    // here: /${screen} could be any screen. The navigation checks cover those.
    if (/^\/x(\/|$)/.test(path)) continue;
    if (!linkPaths.has(path)) linkPaths.set(path, new Set());
    linkPaths.get(path).add(name);
  }
}

const lands = (path) =>
  routeMatchers.some((r) => r.re.test(path)) || redirectMatchers.some((r) => r.test(path));

const dead = [];
for (const [path, where] of linkPaths) {
  if (lands(path)) continue;
  dead.push(`${path} (from ${[...where].join(", ")})`);
}
if (dead.length) {
  for (const d of dead) fail(`a link goes nowhere: ${d}`);
} else {
  ok(`all ${linkPaths.size} linked paths reach a route or a redirect`);
}

// ── a parameter needs a ? to hang off ────────────────────────
//
// The dead-link check above reads the links it can see written out. This one
// catches the links that are built: `${base}&doc=${id}` is a parameter appended
// to something that may carry no query at all, and when it does not, "&doc=<id>"
// is part of the path. That is what Open on every row of the documents-folder
// queue emitted after §9 changed the base from "/billing?tab=authorizations" to
// "/billing" - eighty rows, each answering 404, and the link was invisible to
// every check because it came out of a callback rather than out of an href.
//
// The rule: in a URL-shaped template literal, a "&name=" must have a "?" in
// front of it. Where it cannot, the query belongs in URLSearchParams, which
// gets the separator right by construction.
const PARAM_LITERAL = /`((?:\/|\$\{)[^`]{0,200}?)`/g;
const loose = [];
for (const file of [
  ...(await sources(new URL("../app/", import.meta.url))),
  ...(await sources(new URL("../lib/", import.meta.url))),
]) {
  const text = await readFile(file, "utf8");
  for (const m of text.matchAll(PARAM_LITERAL)) {
    const lit = m[1];
    const amp = lit.search(/&[a-zA-Z_]+=/);
    if (amp < 0) continue;
    const q = lit.indexOf("?");
    if (q >= 0 && q < amp) continue;
    loose.push(`${rel(file)}: \`${lit}\``);
  }
}
if (loose.length) {
  for (const l of loose) fail(`a parameter is added with & to something that may have no query: ${l}`);
} else {
  ok("every built link puts its parameters behind a ?, or composes them");
}

// ── the way back off a hub's tab ─────────────────────────────
//
// One function decides this (hubBack), three things read it: the arrow the
// layout draws, the deploy check that asserts the arrow arrived, and these
// cases. Written as cases because the first version of the deploy check asked
// a question merely near this one and was wrong about two live screens - and a
// rule with two subtleties in it needs the subtleties written down where they
// fail the build, not discovered on production again.
const BACK_CASES = [
  // A hub with a landing page of cards: every tab goes back to it.
  // Clients is its own group now (15 Oct 2026) and /clients is its landing,
  // so there is no arrow - the same as the other six landings. The records
  // under it still carry their own way back, which is the case further down.
  ["Admin", "/clients", null, null],
  ["Job Coach", "/clients", null, null],
  ["Job Search", "/tasks", null, "/my-work"],
  ["Admin", "/mail", null, "/communication"],
  // The board is the hub's first tab since 23 November 2026; the old inbox is
  // reached from it rather than from the sidebar, so it has no hub above it
  // and no arrow - the Close on the board is the way back from there.
  ["Job Search", "/communication/threads", null, "/communication"],
  ["Job Search", "/team", null, "/communication"],
  ["Job Search", "/messages/texts", "texts", null],
  ["Admin", "/sops", null, "/my-work"],
  ["Admin", "/hours", "approvals", "/my-work"],
  // A hub with no landing page: its first screen is the landing, and the tab
  // decides, because several of these tabs are one route.
  ["Admin", "/dashboard", null, null],
  ["Admin", "/my-day", null, "/dashboard"],
  ["Billing", "/billing", null, null],
  // Authorizations was the landing until 9 November 2026, when the overview
  // became it. Both are /billing, so the tab decides: the overview is the way
  // back and the other two point at it.
  ["Billing", "/billing", "authorizations", "/billing"],
  ["Billing", "/billing", "hours", "/billing"],
  ["Billing", "/books", null, "/billing"],
  ["Admin", "/admin/documents", null, null],
  ["Admin", "/admin/system", null, "/admin/documents"],
  ["Admin", "/insights/money", null, "/admin/documents"],
  // Purchase requests is everybody's. For a role that can open the rest of
  // Billing it is a tab; for one that cannot it is that role's whole Billing
  // group, so it is the landing and an arrow would point where they cannot go.
  ["Billing", "/requests", null, "/billing"],
  ["Job Search", "/requests", null, null],
  // The pending-document view is the Authorizations tab with a document
  // picked, so it is still the landing.
  ["Billing", "/billing", null, null],
  // A record is not a hub tab at all: its own header carries the way back.
  ["Admin", "/clients/abc", null, null],
  ["Admin", "/books/reports", null, null],
];
const backWrong = [];
for (const [role, pathname, tab, expected] of BACK_CASES) {
  const got = hubBack(navFor(role), pathname, tab)?.href ?? null;
  if (got !== expected) {
    backWrong.push(
      `${role} on ${pathname}${tab ? `?tab=${tab}` : ""} goes back to ${got ?? "nowhere"}, not ${expected ?? "nowhere"}`,
    );
  }
}
if (backWrong.length) {
  for (const w of backWrong) fail(`the way back is wrong: ${w}`);
} else {
  ok(`all ${BACK_CASES.length} cases of the way back off a hub tab land where they should`);
}


// ── a group's screens, under the group ──────────────────────
//
// The sidebar was the six groups and nothing else; the owner asked for each
// group's screens to open beneath it (23 Oct 2026). Four things make that
// true rather than nearly true, and each is a way it has gone wrong before
// in some other menu:
//
//   the sub-list exists at all;
//   one group's at a time, so pressing another closes the first;
//   none of it in the rail, where a label has nowhere to go;
//   and the phone's bottom bar is not involved.
const navLinks = await readFile(new URL("../app/(app)/nav-links.tsx", import.meta.url), "utf8");
const appLayout = await readFile(new URL("../app/(app)/layout.tsx", import.meta.url), "utf8");
const phoneBar = await readFile(new URL("../app/(app)/bottom-bar.tsx", import.meta.url), "utf8");

const sidebar = [
  ["the sub-list is drawn from the group's own items", /\{open && \([\s\S]{0,200}?className="nav-sub"[\s\S]{0,400}?items\.map\(/],
  ["one group is open at a time", /const openKey = pressed \?\? here;/],
  ["and the open one is the group you are in, or the one you pressed", /\bconst open = !narrow && openKey === group\.key;/],
  ["the rail shows none of it", /\bconst open = !narrow &&/],
  ["the layout tells it which it is", /<NavLinks groups=\{nav\} narrow=\{narrow\} \/>/],
];
const sidebarMissing = sidebar.filter(
  ([, re]) => !re.test(re.source.includes("NavLinks groups") ? appLayout : navLinks),
);
if (sidebarMissing.length) {
  fail(`the sidebar's groups do not open properly: ${sidebarMissing.map(([what]) => what).join("; ")}`);
} else if (/nav-sub/.test(phoneBar)) {
  fail("the phone's bottom bar has grown a sub-list; it is five destinations and was to be left alone");
} else {
  ok(`a group opens its own screens beneath it, one group at a time, never in the rail`);
}


// ── the four navigation faults the inventory found (11 Nov 2026) ──
//
// Each is asserted as the rule it broke, for every role and for Margaret's
// Reports-with-a-billing-grant, rather than as the one screen it broke on.
const PEOPLE = [
  ...ROLE_NAMES.map((role) => ({ role, grants: [], why: role })),
  { role: "Reports", grants: [{ area: "billing", level: "edit" }], why: "Reports with a billing grant" },
];

// 1. More on a phone opens the person's own More page.
{
  const bar = await readFile(new URL("../app/(app)/bottom-bar.tsx", import.meta.url), "utf8");
  const before = problems.length;
  if (!/href=\{MORE_PAGE\}/.test(bar)) fail("the phone bar's More does not open the More page");
  if (/rest\[0\]/.test(withoutComments(bar))) fail("the phone bar's More still opens the first screen of a leftover group");
  if (!/moreGroups\(/.test(bar)) fail("the phone bar does not decide what is under More through moreGroups");
  const morePage = await readFile(new URL("../app/(app)/more/page.tsx", import.meta.url), "utf8");
  if (!/moreGroups\(navFor\(me\)\)/.test(morePage)) fail("the More page does not list moreGroups(navFor(me))");
  for (const p of PEOPLE) {
    if (!canReach(p, MORE_PAGE)) fail(`${p.why} cannot open ${MORE_PAGE}`);
  }
  if (problems.length === before) ok(`More on a phone opens ${MORE_PAGE}, which every role and grant can open`);
}

// 2. Everything a person can open on a desk is on the phone bar or on More.
{
  const before = problems.length;
  for (const p of PEOPLE) {
    const groups = navFor(p);
    const onBar = groups.filter((g) => BAR_GROUPS.includes(g.group.key));
    const onMore = moreGroups(groups);
    const reached = new Set([...onBar, ...onMore].flatMap((g) => g.items.map((i) => i.href)));
    const missing = groups.flatMap((g) => g.items).filter((i) => !reached.has(i.href));
    if (missing.length) fail(`${p.why} cannot reach ${missing.map((i) => i.label).join(", ")} from the phone bar`);
    for (const key of ["hr", "admin"]) {
      const has = groups.some((g) => g.group.key === key);
      const listed = onMore.some((g) => g.group.key === key);
      if (has && !listed) fail(`${p.why} has ${key.toUpperCase()} and it is not under More`);
    }
  }
  const adminMore = moreGroups(navFor("Admin")).map((g) => g.group.key);
  if (!adminMore.includes("hr") || !adminMore.includes("admin")) fail(`Admin's More has ${adminMore.join(", ")}, not HR and Admin`);
  if (problems.length === before) ok(`every screen each of ${PEOPLE.length} roles and grants can open is on the phone bar or under More, HR and Admin included`);
}

// 3. Billing -> Add authorization lands on the Authorizations tab, form open.
{
  const before = problems.length;
  if (!/^\/billing\?tab=authorizations(?:&|$)/.test(ADD_AUTHORIZATION)) fail(`ADD_AUTHORIZATION is ${ADD_AUTHORIZATION}`);
  if (!ADD_AUTHORIZATION.endsWith("#new-authorization")) fail(`ADD_AUTHORIZATION does not end at the form: ${ADD_AUTHORIZATION}`);
  const billing = withoutComments(await readFile(new URL("../app/(app)/billing/page.tsx", import.meta.url), "utf8"));
  /**
   * The parameter that opens the panel the form is folded into, read off
   * ADD_AUTHORIZATION rather than written here twice.
   *
   * The form is inside "From the documents folder" and that panel is served
   * collapsed when the confirm queue is empty (owner, 18 Nov 2026), so a
   * fragment alone would scroll to a form the page had folded away. What has
   * to hold is: the link carries a parameter, the page reads that parameter,
   * and the panel opens on it.
   */
  const addParams = [...new URLSearchParams(ADD_AUTHORIZATION.split("?")[1].split("#")[0])].filter(
    ([k]) => k !== "tab",
  );
  if (addParams.length !== 1) fail(`ADD_AUTHORIZATION carries ${addParams.length} parameters besides the tab`);
  else {
    const [[key, value]] = addParams;
    const panel = withoutComments(
      await readFile(new URL("../app/(app)/billing/pending-authorizations.tsx", import.meta.url), "utf8"),
    );
    // The page turns the parameter into the prop ...
    if (!new RegExp(`openAdd=\\{raw${key[0].toUpperCase()}${key.slice(1)} === "${value}"\\}`).test(billing))
      fail(`the Billing page does not read ${key}=${value} into openAdd`);
    // ... and the panel opens on the prop as well as on a queue with work in it.
    if (!/<details[^>]*\bid="from-documents"[\s\S]{0,400}?open=\{pending\.length > 0 \|\| openAdd\}/.test(panel))
      fail("the documents-folder panel does not open on openAdd");
    /*
     * ... and nothing points at the form without saying it.
     *
     * By the line rather than by the href, because the href is sometimes
     * composed - the board's + Authorization keeps the office that is being
     * looked at - and a regex for one spelling of a link would pass every
     * other spelling. Any line that names the fragment, in the app or in the
     * redirects, has to name the parameter too. The section's own id and the
     * constant in roles.ts are the two that define it.
     */
    const pointers = [
      ...(await sourceFiles(new URL("../app/", import.meta.url), [".tsx", ".ts"])),
      new URL("../next.config.mjs", import.meta.url),
    ];
    for (const file of pointers) {
      const src = withoutComments(await readFile(file, "utf8"));
      for (const line of src.split("\n")) {
        if (!line.includes("#new-authorization")) continue;
        if (/id="new-authorization"/.test(line)) continue;
        if (line.includes(`${key}=${value}`)) continue;
        fail(`${rel(file)} points at the form without ${key}=${value}: ${line.trim()}`);
      }
    }
  }
  // The form has to be on the page that tab draws: after the Overview and
  // the Service log have returned, and not folded away.
  const overviewAt = billing.indexOf('if (tab === "overview")');
  const hoursAt = billing.indexOf('if (tab === "hours")');
  const formAt = billing.indexOf('id="new-authorization"');
  if (formAt < 0) fail("the Billing page has no new-authorization section");
  else if (formAt < overviewAt || formAt < hoursAt) fail("the Add authorization form is drawn before the Overview or Service log returns");
  /*
   * There used to be a third assertion here: that the form was not inside a
   * <details> at all. The owner put it inside one on 18 Nov 2026 - the
   * documents-folder panel, below the board - so the rule is no longer "never
   * folded" but "folded, and every link to it unfolds it", which is what the
   * three assertions above ask.
   */
  // And nothing in the app spells the way to it, or to the working list's
  // sections, without the tab - which is the Overview, where none of them is.
  const BARE = /["'`]\/billing(?:#(?:new-authorization|from-documents|warrant-review)|\?show=|["'`])/g;
  for (const file of await sourceFiles(new URL("../app/", import.meta.url), [".tsx", ".ts"])) {
    const src = withoutComments(await readFile(file, "utf8"));
    for (const m of src.matchAll(BARE)) {
      // revalidatePath("/billing") is a cache, not a link.
      const lineStart = src.lastIndexOf("\n", m.index) + 1;
      const line = src.slice(lineStart, src.indexOf("\n", m.index));
      if (/revalidatePath|redirect\(\s*["']\/billing\?tab=hours/.test(line)) continue;
      fail(`${rel(file)} links to ${m[0].slice(1)} - that is the Overview; use BILLING_AUTHORIZATIONS or ADD_AUTHORIZATION`);
    }
  }
  const config = await readFile(new URL("../next.config.mjs", import.meta.url), "utf8");
  if (/:\s*"\/billing(?:#new-authorization)?"/.test(config)) fail("next.config.mjs redirects an old Billing address to the Overview");
  if (!BILLING_AUTHORIZATIONS.includes("tab=authorizations")) fail("BILLING_AUTHORIZATIONS is not the Authorizations tab");
  if (problems.length === before) ok("Add authorization, the document queue and every link into Billing's working list land on the Authorizations tab, form open");
}

// 4. No Home tile sends anybody back to Home.
{
  const before = problems.length;
  const home = withoutComments(await readFile(new URL("../app/(app)/dashboard/page.tsx", import.meta.url), "utf8"));
  if (!/tiles=\{tilesThatLand\(me,/.test(home)) fail("Home's tiles are not filtered through tilesThatLand");
  const tilesSrc = home.slice(home.indexOf("<HomeTiles"), home.indexOf("/>", home.indexOf("<HomeTiles")));
  const tileHrefs = [...tilesSrc.matchAll(/href:\s*"([^"]+)"/g)].map((m) => m[1]);
  if (tileHrefs.length < 4) fail(`only ${tileHrefs.length} tile addresses could be read from Home`);
  for (const href of tileHrefs) {
    if (href.startsWith("/dashboard#")) {
      const id = href.split("#")[1];
      if (!new RegExp(`id="${id}"`).test(home)) fail(`the ${href} tile points at a section Home does not have`);
      continue;
    }
    const roles = PEOPLE.filter((p) => !landsFor(p, href)).map((p) => p.why);
    // Allowed only because tilesThatLand hides it from exactly these people;
    // a tile everybody would be bounced from is a tile that should not exist.
    if (roles.length === PEOPLE.length) fail(`the ${href} tile lands for nobody`);
  }
  // The same function must say no where the layout's gate would.
  if (landsFor("Billing", "/tasks")) fail("landsFor says Billing lands on /tasks, which the gate refuses");
  if (!landsFor("Job Coach", "/my-clients")) fail("a job coach's My clients tile does not land");
  // And the plain links on Home that are drawn for everybody.
  for (const m of home.matchAll(/<Link[^>]*href="(\/[^"#]+)[^"]*"/g)) {
    const bounced = PEOPLE.filter((p) => !landsFor(p, m[1])).map((p) => p.why);
    if (bounced.length && !/\/billing|\/insights|\/books|\/dashboard\/needs|\/tasks/.test(m[1])) {
      fail(`Home links to ${m[1]}, which sends ${bounced.join(", ")} back to Home`);
    }
  }
  if (problems.length === before) ok(`no Home tile sends anybody back to Home (${tileHrefs.length} tiles, ${PEOPLE.length} roles and grants)`);
}

// ── a link to Team asks Team something it answers ───────────
//
// The Directory's "Message" control linked to `/messages?to=<id>`. That
// address has redirected to /team since chat moved there (30 Oct 2026), and
// the screen has never read `to` — so the control resolved, rendered, opened
// Team, and started nothing. Every assertion above asks whether a path
// exists, and this path does, which is why nothing saw it for a week.
//
// Asked as a rule rather than against a list: the allowed keys are the ones
// the screen's own searchParams names, so teaching the screen a parameter is
// what makes a link using it allowed.
const chatScreen = await readFile(new URL("../app/(app)/messages/screen.tsx", import.meta.url), "utf8");
const chatType = /searchParams:\s*Promise<\{([^}]*)\}>/.exec(chatScreen);
const chatKeys = new Set((chatType?.[1] ?? "").match(/[A-Za-z_][A-Za-z0-9_]*(?=\??\s*:)/g) ?? []);
if (chatKeys.size === 0) {
  fail("the Team screen's searchParams could not be read, so no link to it could be checked");
} else {
  const deadLinks = [];
  for (const file of await sourceFiles(new URL("../app/", import.meta.url), [".tsx", ".ts"])) {
    const src = withoutComments(await readFile(file, "utf8"));
    // Anchored at the opening quote: `${root}/messages?` is Microsoft Graph
    // and `/end-of-day/team?page=` is a different screen. Neither is a link
    // to this one.
    for (const link of src.matchAll(/["'`]\/(?:team|messages)\?([^"'`]*)/g)) {
      for (const pair of link[1].split("&")) {
        const key = pair.split("=")[0];
        // A whole query string interpolated in, as the /messages redirect
        // does: it carries whatever it was given, and what it was given is
        // checked where it was written.
        if (!key || key.startsWith("$")) continue;
        if (!chatKeys.has(key)) deadLinks.push(`${rel(file)} links to Team with ?${key}=, which Team does not read`);
      }
    }
  }
  if (deadLinks.length) {
    for (const d of deadLinks) fail(d);
  } else {
    ok(`every link to Team asks it only for ${[...chatKeys].sort().join(", ")}`);
  }
}

console.log("");
if (problems.length) {
  for (const p of problems) console.error(`  FAILED  ${p}`);
  process.exit(1);
}
console.log("--- NAVIGATION VERIFIED ---");
