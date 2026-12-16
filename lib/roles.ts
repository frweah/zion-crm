/** Roles and navigation, ported from the prototype's ROLES / ROLE_LABEL. */

export const ROLE_NAMES = [
  "Admin",
  "Job Search",
  "Reports",
  "Billing",
  "Job Coach",
  "Case Manager",
] as const;
export type Role = (typeof ROLE_NAMES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  Admin: "Admin (owner)",
  "Job Search": "Job Search",
  Reports: "Intake & Client Reports",
  Billing: "Billing",
  // Both see every client and neither sees Billing's money or Admin (Intake
  // Automation Brief, 10 Oct 2026). Job Coach is Job Search plus logging
  // billable hours on a coaching authorization; Case Manager is Reports,
  // under the name that says what the person actually does.
  "Job Coach": "Job Coach",
  "Case Manager": "Case Manager",
};

import { JOB_TAB } from "./job-board.ts";

/**
 * Roles that are another role's work under a truer name.
 *
 * The comment above has said it in prose since October — Job Coach is Job
 * Search plus logging billable hours, Case Manager is Reports — and prose is
 * not something the rest of the application can ask. Every place that has to
 * treat the two pairs alike was therefore writing the pairing out again, and
 * the places that forgot are where the pairs quietly diverged: the Clients
 * list's columns had it, and this file's own landing rule did not, so a Job
 * Coach was sent to the practice-wide dashboard while the Job Search seat
 * beside them opened their caseload.
 */
export const SAME_WORK_AS: Partial<Record<Role, Role>> = {
  "Job Coach": "Job Search",
  "Case Manager": "Reports",
};

/** The role whose work this one is. Itself, for the four that are their own. */
export function baseRole(role: Role): Role {
  return SAME_WORK_AS[role] ?? role;
}

/**
 * Where a person lands when they sign in, or press Home (C5).
 *
 * Somebody with a caseload lands on their caseload: Job Search and Intake &
 * Client Reports start the day asking who they are seeing and what those
 * people need, not what is happening across the practice. Admin and Billing
 * land on the dashboard, which is the practice-wide view they do want.
 *
 * Asked of `baseRole`, so the two roles that are somebody else's work land
 * where that work lands and cannot drift apart from it again.
 */
const LANDS_ON: Record<"Admin" | "Billing" | "Reports" | "Job Search", string> = {
  Admin: "/dashboard",
  Billing: "/dashboard",
  Reports: "/my-clients",
  // The job search board, which is a tab on Clients rather than a screen of
  // its own (C7). "Rei never visits Home", as the mock-up puts it.
  "Job Search": `/clients?tab=${JOB_TAB}`,
};

export function landingFor(role: Role): string {
  return LANDS_ON[baseRole(role) as keyof typeof LANDS_ON];
}

/**
 * Areas Admin can give one person beyond their role (0092).
 *
 * Roles stay the default and a grant only adds. People and Admin → System are
 * deliberately not here: a grant must not be a way into staff pay or into
 * granting. Insights is given to view, and never includes Capacity, which
 * shows everybody's hours.
 */
export const AREAS = ["tasks", "counselors", "billing", "insights", "restricted"] as const;
export type Area = (typeof AREAS)[number];
export type Level = "view" | "edit";
export type Grant = { area: Area; level: Level };

/** A person as the navigation and the screens see them: their role, and anything given to them. */
export type Access = {
  role: Role;
  grants?: Grant[];
  /**
   * Whether anybody reports to this person.
   *
   * Not a role and not a grant: it is a fact about the staff list, and it
   * changes the moment somebody is given a manager. The one thing it opens is
   * the team's end of day, because a manager is sent each of their people's
   * summaries and a screen they could not open would make that pointless.
   */
  manages?: boolean;
};

export const AREA_LABEL: Record<Area, string> = {
  tasks: "Tasks",
  counselors: "Counselors",
  billing: "Billing",
  insights: "Insights",
  // ID, medical, financial and legal documents, signed intake, and the
  // client portal's messages and requests, for every client (0232).
  restricted: "Restricted client records",
};

export const LEVEL_LABEL: Record<Level, string> = { view: "view only", edit: "view and edit" };

/**
 * The levels each area can be given at. Tasks is each person's own list, which
 * everybody can already change, so "view only" would promise nothing; Insights
 * is read-only by nature.
 */
export const AREA_LEVELS: Record<Area, Level[]> = {
  tasks: ["edit"],
  counselors: ["view", "edit"],
  billing: ["view", "edit"],
  insights: ["view"],
  restricted: ["view"],
};

/**
 * What each role has with no grant at all. The database says the same in
 * public.role_has_area (0092): verify_access_grants.sql holds the database to
 * this table, and scripts/check-nav.mjs holds the navigation to it.
 */
export const ROLE_AREAS: Record<Role, Partial<Record<Area, Level>>> = {
  Admin: { tasks: "edit", counselors: "edit", billing: "edit", insights: "view", restricted: "view" },
  "Job Search": { tasks: "edit", counselors: "edit" },
  Reports: { tasks: "edit", restricted: "view" },
  Billing: { counselors: "edit", billing: "edit" },
  "Job Coach": { tasks: "edit", counselors: "edit" },
  "Case Manager": { tasks: "edit" },
};

const asAccess = (who: Role | Access): Access => (typeof who === "string" ? { role: who, grants: [] } : who);

/**
 * May this person do this here - by their role, or by a live grant. The
 * screens ask this to decide what to offer; the database asks the same
 * question (public.staff_has_area) before it does anything.
 */
export function can(who: Role | Access, area: Area, level: Level = "view"): boolean {
  const a = asAccess(who);
  const byRole = ROLE_AREAS[a.role]?.[area];
  if (byRole && (level === "view" || byRole === "edit")) return true;
  return (a.grants ?? []).some((g) => g.area === area && (level === "view" || g.level === "edit"));
}

export type NavItem = {
  label: string;
  href: string;
  /** Who sees it. Omitted means everybody. */
  roles?: Role[];
  /** The area a grant opens it in, for somebody whose role does not include it. */
  area?: Area;
  /**
   * How much of that area the screen needs. "view" unless said otherwise.
   *
   * Documents needs "edit": its inbox writes, and a view-only grant that put
   * the item in the sidebar would be an item that answers with a redirect -
   * which is the one thing a navigation must never do (owner, 23 Oct 2026).
   */
  level?: Level;
  /** Also seen by anybody who manages somebody, whatever their role. */
  managers?: true;
  /** One line on the hub card saying what the screen is for. */
  note?: string;
};

export type NavGroup = {
  key: string;
  label: string;
  items: NavItem[];
  /** A hub opens on a page of its own feature cards (Design language, §1). */
  hub?: string;
};

/**
 * The navigation, in six groups.
 *
 * It was a flat list of nineteen links; grouping it was the first pass, the
 * consolidation (September 2026) the second, and this the third (owner,
 * 21 Sept 2026): Dashboard, Clients, Inbox, Billing, HR, Admin.
 *
 *   Dashboard  the person's day, and every task under it.
 *   Clients    the people, the jobs, and the counselors who send them.
 *   Inbox      everything that arrives: mail, texts, staff chat, the
 *              website chat, and the calendar - one unread badge.
 *   Billing    unchanged.
 *   HR         a person's own hours, paperwork, certifications and SOPs;
 *              Admin also finds the staff and contractors here.
 *   Admin      documents, system, and the Insights reports.
 *
 * The screens kept their addresses: only the grouping moved, so every link,
 * bookmark and alert still lands where it did. The group names that are new
 * addresses of their own (/inbox, /hr...) redirect to their first screen
 * (next.config.mjs), and scripts/check-nav.mjs holds each role to the screens
 * it should reach.
 *
 * Roles are declared once, on the item. A group shows if any of its items do,
 * so nothing has to be kept in step by hand.
 */
const EVERYONE = undefined;
const ADMIN: Role[] = ["Admin"];
const BILLS: Role[] = ["Admin", "Billing"];
const CASEWORK: Role[] = ["Admin", "Job Search", "Reports"];
const OFFERS: Role[] = ["Admin", "Reports"];

export const NAV_GROUPS: NavGroup[] = [
  {
    key: "dashboard",
    label: "Home",
    items: [
      // The person's day (owner, 21 Sept 2026). The counters open their lists
      // at /dashboard/needs.
      { label: "Today", href: "/dashboard", roles: EVERYONE, note: "What is waiting for you, in tiles." },
      // What is today, as distinct from what is waiting (Design language, §3).
      { label: "My day", href: "/my-day", roles: EVERYONE, note: "Appointments, tasks and clients, in time order." },
    ],
  },
  {
    /**
     * Clients, on the sidebar itself (owner, 15 Oct 2026).
     *
     * It was a tab inside Work, which put the practice's central record one
     * level down from a hub somebody had to know the name of. Every role
     * could already reach it - this is about how far away it is, not who may
     * open it.
     *
     * One item, so the sidebar draws it as a single button straight to the
     * list rather than a hub of cards. It is not duplicated in Work: two tab
     * strips offering the same screen is the thing §11 says to stop doing,
     * and the one that stays is the one a person can see without opening
     * anything.
     *
     * What a team member sees on it is unchanged. The role limits live on the
     * screens and in the database - the Billing tab, the money figures, the
     * Admin screens and restricted documents all follow the rules they
     * already followed, and nothing on this tab shows a dollar amount.
     */
    key: "clients",
    label: "Clients",
    items: [
      { label: "Clients", href: "/clients", roles: EVERYONE, note: "Every client the practice works with." },
    ],
  },
  {
    /**
     * Reports, on the sidebar itself (owner, 20 November 2026).
     *
     * One item, so the sidebar draws it as a single button straight to the
     * board, the way Clients is drawn. There was no Reports screen at all
     * until this: nineteen October reports in Draft, all of them past their
     * date, and the only thing in the practice that said so was a Friday
     * email to each person about their own
     * (docs/timing/reports.md).
     *
     * Everybody's, which is ruling 1 of the same day: every active staff
     * member may open, edit, assemble and mark Reviewed on any monthly
     * report, and the policy on `client_reports` says so rather than this
     * screen. What stays narrower is signing, sending and who the writer is -
     * `report_hands` in 0377 - and none of that is decided here.
     */
    key: "reports",
    label: "Reports",
    items: [
      { label: "Reports", href: "/client-reports", roles: EVERYONE, note: "Every client's month, and what has gone into it." },
      /**
       * Team files — the drawer the team leaves reports in (owner, 2
       * December 2026). Here rather than in a group of its own because it is
       * where somebody looks for a report they did not write: a monthly for a
       * counselor, an intake pack, the billing summary a month was invoiced
       * from. Everybody, with Admin alone taking one down.
       *
       * The group now has two items and still no hub page, which is a shape
       * the sidebar already draws - check-nav says a group with no hub page
       * is still a group whose screens are somebody's.
       */
      { label: "Team files", href: "/team-files", roles: EVERYONE, note: "Reports the team leaves for each other." },
    ],
  },
  {
    /**
     * My work — the client work and the person's own, in one group
     * (owner, 18 Oct 2026).
     *
     * These were two groups for a month and the line between them never held.
     * "Work" meant the caseload and "My work" meant your hours and your
     * paperwork, which reads clearly in a design note and not at all in a
     * sidebar: a job coach looking for their day had to know which of two
     * similar headings it was under, and the honest answer was often both.
     *
     * So one group, in the order somebody actually works: what is owed to
     * clients first, then what is owed about yourself.
     *
     * Jobs and Counselors were in the old Work group and are not named in the
     * owner's list. They are kept, with the client work, because dropping
     * them would take two screens out of the navigation altogether and that
     * cannot be what merging two groups was for.
     */
    key: "my-work",
    label: "My work",
    hub: "/my-work",
    items: [
      // ── the client work ──
      { label: "Tasks", href: "/tasks", roles: CASEWORK, area: "tasks", note: "Everybody's, not only your own." },
      // Where somebody with a caseload starts the day: their own clients and
      // what is due against each (Workflow brief, 20 Sept 2026).
      // Everybody's since 11 Nov 2026: the screen lists only the person's own
      // clients, and Home's "My clients" tile sent a job coach, a case manager
      // and Billing to a screen that bounced them back to Home.
      { label: "My clients — what is next", href: "/my-clients", roles: EVERYONE, note: "Your caseload, and what is due on each." },
      { label: "Jobs", href: "/leads", roles: EVERYONE, note: "Openings, applications and the employers behind them." },
      // The counselors who refer them; the directory, the contact log and
      // hours requests are tabs on the Counselors screen itself.
      /**
       * Everybody's, since 6 November 2026, because Colleagues is a tab of it
       * and that is the one screen where somebody who is not Admin can look up
       * a colleague's number. What is behind the other three tabs did not
       * widen with it: the screen itself asks for the Counselors area before
       * it shows a counselor, a contact or an hours request, and for Billing
       * before it shows a billing office.
       */
      // No `area`: a Counselors grant is no longer what opens this screen,
      // because everybody can open it. The grant still decides what is on it -
      // the page asks can(me, "counselors") before it shows a counselor, a
      // contact or an hours request, and a grant answers that.
      { label: "Counselors", href: "/counselors", roles: EVERYONE },
      // One entry, three tabs inside it: Your time, Statements, Statement
      // approvals. It was "Contractor statements" until everybody started
      // clocking - an employee's hours live here too, and the name sent them
      // to a screen that said it was for somebody else (owner, 5 Nov 2026).
      //
      // Approvals had its own sidebar entry for a fortnight and has gone back
      // inside, because a strip of tabs under a sidebar that already lists
      // them is how a screen stops being findable. Nothing in the navigation
      // points at ?tab=approvals now; the screen itself refuses it to anybody
      // who is not Admin, and check-nav holds both halves of that.
      { label: "Time & statements", href: "/hours", roles: EVERYONE, note: "Your time, and your statements." },

      // ── and the person's own ──
      { label: "Time clock", href: "/time-clock", roles: EVERYONE, note: "Clock in and out; today and this period." },
      { label: "My end of day", href: "/end-of-day", roles: EVERYONE, note: "Today's tasks, and what got in the way." },
      { label: "Paperwork", href: "/paperwork", roles: EVERYONE, note: "Your tax form, policies and signature." },
      { label: "Certifications", href: "/paperwork?tab=certifications", roles: EVERYONE },
      { label: "Knowledge base", href: "/sops", roles: EVERYONE, note: "How the practice does things, by shelf." },
      { label: "Forms and checklists", href: "/forms-and-checklists", roles: EVERYONE, note: "A visit, a worksite check, an incident." },
      // Moved out of Communication on 23 November 2026 (ruling 1). What the
      // practice tells everybody is not a conversation with anybody, and it
      // belongs with the rest of what a person is expected to have read.
      { label: "Updates", href: "/updates", roles: EVERYONE, note: "Posts from the practice, and what you have read." },
    ],
  },
  {
    /**
     * Four tabs, one subject (owner, 23 November 2026, ruling 1).
     *
     * This group held six items and three questions: what a client said, what
     * a colleague said, and what day it is. The calendar has its own button
     * now and the practice's own posts moved in with the rest of a person's
     * paperwork, which leaves the four things that are somebody talking to
     * somebody.
     *
     * Client threads is first because it is the one with people waiting on
     * it. Texts, website chats and the numbers nobody has placed are all rows
     * on it - the old seven-view inbox is still at /messages/texts for spam
     * and the portal, reached from the board rather than from here.
     *
     * Team chat is a tab, and the bubble bottom-left still opens the same
     * screen. That replaces the ruling of 30 October, which gave it a sidebar
     * entry of its own: its unread count is part of this group's badge now,
     * which it always was arithmetically - `waitingConversations` has counted
     * both since September.
     */
    key: "inbox",
    label: "Communication",
    hub: "/communication",
    items: [
      {
        label: "Client threads",
        href: "/communication/threads",
        roles: EVERYONE,
        note: "Who is waiting, what did not go, and who has gone quiet.",
      },
      { label: "Mail", href: "/mail", roles: EVERYONE, note: "Your own Outlook, read here." },
      { label: "Team chat", href: "/team", roles: EVERYONE, note: "Colleagues, live, and the files they share." },
      // The Friday drafts, read and sent one at a time (owner, 9 Nov 2026).
      // Not everybody's: approving a text to a client is a decision, and the
      // three roles that keep client records are the ones who make it.
      {
        label: "Friday updates",
        href: "/messages/weekly-updates",
        roles: ["Admin", "Job Search", "Reports"],
        note: "A text each, drafted Friday, sent one at a time.",
      },
    ],
  },
  {
    /**
     * The calendar, on the sidebar itself (owner, 23 November 2026).
     *
     * It was a tab inside Communication, where it sat between a client's
     * texts and the practice's posts because everything in that group
     * "arrives". What day it is is not a message, and the screen people open
     * most often in the morning was two clicks behind a heading.
     *
     * One item, so the sidebar draws it as a single button straight to the
     * screen, the way Clients and Reports are drawn.
     */
    key: "calendar",
    label: "Calendar",
    items: [
      { label: "Calendar", href: "/calendar", roles: EVERYONE, note: "Appointments, yours and the practice's." },
    ],
  },
  {
    key: "assistant",
    label: "Assistant",
    items: [
      { label: "Assistant", href: "/assistant", roles: EVERYONE, note: "Look up clients, check tasks and threads, draft notes." },
    ],
  },
  {
    key: "billing",
    label: "Billing",
    items: [
      // Two tabs, and the authorization is the record (Billing
      // Simplification Brief §9). Overview, Items, Invoices, Report & bill,
      // Forms and Export were six ways of looking at the same authorizations;
      // the forms, the signed authorization, the submission checklist and
      // Report & bill are on the record itself now, and the money roll-ups
      // are Admin's (§9, §13.16).
      // The landing page since 9 November 2026: the month in four figures and
      // the four lists they come from. The figures come from the same
      // function the Home tile reads, so the dashboard and the screen it
      // opens cannot disagree.
      {
        label: "Overview",
        href: "/billing",
        roles: BILLS,
        area: "billing",
        note: "The month, and the four lists it comes from.",
      },
      {
        label: "Authorizations",
        href: "/billing?tab=authorizations",
        roles: BILLS,
        area: "billing",
        note: "Everything waiting to be billed, chased or paid.",
      },
      { label: "Service log", href: "/billing?tab=hours", roles: BILLS, area: "billing" },
      // Invoices (Phase 3, owner 6 Nov 2026). §9 took Invoices off this group
      // when the authorization was the bill and there was no invoice to look
      // at. There is one now - one record per invoice sent to USOR - so the
      // screen comes back, read-only: nothing on it raises an invoice,
      // because sending the packet does that.
      {
        label: "Invoices",
        href: "/billing/invoices",
        roles: BILLS,
        area: "billing",
        note: "Every invoice sent to USOR, what came back, and what is owed.",
      },
      // The books (ERP brief, E1). Not under /insights: that is Admin's
      // alone and the people who read the books are the two already in this
      // group all day. The area is Billing's, which is also how a CPA is let
      // in - a billing grant, read-only by role and logged like everything
      // else. Posting and closing are Admin's wherever somebody comes from.
      {
        label: "Books",
        href: "/books",
        roles: BILLS,
        area: "billing",
        note: "The ledger, the bank, and the reports the year is closed with.",
      },
      // Everybody's, unlike the rest of this group: asking to buy a laptop
      // is not a billing job, and a screen only Billing can open is one the
      // person who needs it cannot reach (ERP brief, E3). Off until the
      // owner sets an amount, and the screen says so.
      { label: "Purchase requests", href: "/requests", roles: EVERYONE },
    ],
  },
  {
    // The practice's side of the same subject: the people, their paperwork
    // and their days, for whoever is accountable for them.
    key: "hr",
    label: "HR",
    hub: "/hr",
    items: [
      /**
       * Everybody's days, by person.
       *
       * Admin by role, and anybody who manages somebody by the fact that
       * they do - which is not a role and could not be written as one. A
       * manager is sent each of their people's summaries, so a screen they
       * could not open would make the notification pointless.
       */
      { label: "Team end-of-day roll-up", href: "/end-of-day/team", roles: ADMIN, managers: true, note: "Everybody's days, by person." },
      { label: "People", href: "/admin/people", roles: ADMIN },
      { label: "Contractors", href: "/admin/people?tab=contractors", roles: ADMIN },
    ],
  },
  {
    key: "admin",
    label: "Admin",
    // Admin's alone (owner, 19 Sept 2026), the document inbox included, and
    // the Insights reports with it (21 Sept 2026). Billing confirms the
    // authorizations from the inbox on Billing → Authorizations.
    items: [
      // The inbox half of it is a billing edit grant's too, because the
      // database has said so since 0103 (owner, 23 Oct 2026).
      { label: "Document inbox & retention", href: "/admin/documents", roles: BILLS, area: "billing", level: "edit" },
      // USOR asking whether the practice will take somebody on is not a
      // client document and never had a folder to match (0427). Reports runs
      // the answering, so Reports sees the list.
      {
        label: "Offers from USOR",
        href: "/admin/offers",
        roles: OFFERS,
        note: "What USOR has asked the practice to take on",
      },
      // Each feature's settings on its own page (Design language, §3); what
      // stays on System is the record the system keeps about itself.
      { label: "Settings", href: "/admin/settings-hub", roles: ADMIN, note: "One page per feature." },
      // The letters the practice keeps writing, with the signature and the
      // standing recipient beside them (owner, 23 Oct 2026).
      { label: "Templates", href: "/admin/templates", roles: ADMIN, note: "Authorization requests, report covers, renewal chases." },
      { label: "System", href: "/admin/system", roles: ADMIN, note: "The access log, and what the system records about itself." },
      // Everybody's clocked time, a period at a time (0293). Admin's, not
      // Insights': it is what payroll is paid from and it names what each
      // person worked.
      { label: "Hours", href: "/admin/hours", roles: ADMIN, note: "Everybody's clocked time, and corrections waiting." },
      // Every number the practice holds, and whether it may be texted (0330).
      // One number at a time with how consent was given: the owner's rule of
      // 9 November 2026, and there is no control on it that touches two.
      { label: "Texting consent", href: "/admin/consent", roles: ADMIN, note: "Numbers that cannot be texted yet, one at a time." },
      /*
       * Warrants (owner, 14 November 2026). Everything a warrant is, on one
       * screen: the stubs the reader has taken in, the lines it could not
       * prove, the payments with no stub on file, and the warrants whose
       * dollars do not add up.
       *
       * `roles: ADMIN` and no `area`, which is the whole ruling. A billing
       * grant is how a CPA and a reports manager are let into the money, and
       * it used to carry warrants with it - the screens were gated on
       * `can(me, "billing")` and the tables on `staff_has_area('billing')`.
       * An area here would put it straight back.
       */
      { label: "Warrants", href: "/admin/warrants", roles: ADMIN, note: "What USOR paid, read from the stubs." },
      { label: "Money insights", href: "/insights/money", roles: ADMIN, area: "insights" },
      { label: "Referrals", href: "/insights/referrals", roles: ADMIN, area: "insights" },
      { label: "Outcomes", href: "/insights/outcomes", roles: ADMIN, area: "insights" },
      // No area: Capacity shows everybody's hours, so it stays Admin's even
      // for somebody given Insights.
      { label: "Capacity", href: "/insights/capacity", roles: ADMIN },
      { label: "KPIs", href: "/insights/reports", roles: ADMIN, area: "insights" },
    ],
  },
];

/**
 * Billing's working list, and the form that adds to it (inventory, 11 Nov
 * 2026). /billing on its own is the Overview, which draws neither - so every
 * link that said "/billing#new-authorization" opened the month's figures and
 * scrolled to nothing. Named once here, and check-nav asserts nothing in the
 * app spells the old way again.
 */
export const BILLING_AUTHORIZATIONS = "/billing?tab=authorizations";
/**
 * `add=1` because the form lives in the documents-folder panel and that panel
 * is served collapsed when the confirm queue is empty (18 Nov 2026). A
 * fragment is not sent to the server, so a link that carried only
 * "#new-authorization" would scroll to a form the page had folded away. The
 * parameter says what the fragment cannot.
 */
export const ADD_AUTHORIZATION = "/billing?tab=authorizations&add=1#new-authorization";

/**
 * The phone bar (inventory, 11 Nov 2026).
 *
 * Four groups on the bar, in this order, and More for the rest. More used to
 * open the first screen of the first group left over, which for most roles
 * was Purchase requests and for Admin was Billing - so HR and Admin could not
 * be reached from a phone at all. More is a page of its own now (/more),
 * listing every group this person has that is not on the bar, and both the
 * bar and that page read this one function.
 */
export const BAR_GROUPS = ["dashboard", "clients", "my-work", "inbox"];
export const MORE_PAGE = "/more";

export function moreGroups<T extends { group: NavGroup; items: NavItem[] }>(groups: T[]): T[] {
  return groups.filter((g) => !BAR_GROUPS.includes(g.group.key) && g.items.length > 0);
}

/** The path part of an href, with any ?tab= or #section dropped. */
export function navPath(href: string): string {
  return href.split(/[?#]/)[0];
}

/**
 * Which item of a group is the screen being looked at - one answer, used by
 * both the sidebar and the tab strip so the two cannot disagree.
 *
 * Several screens are one path told apart by ?tab= (Billing's Authorizations,
 * Service log, Invoices...). Matching the path alone marked every one of them
 * current at once. So: the most specific path wins (/billing/forms over
 * /billing); among items on the same path, the one whose tab matches; with no
 * tab, or one nobody lists, the page's own default - its first tab.
 */
export function currentItemHref(
  items: NavItem[],
  pathname: string,
  tab: string | null,
): string | null {
  const onPath = items.filter((item) => {
    const path = navPath(item.href);
    return pathname === path || pathname.startsWith(path + "/");
  });
  if (onPath.length === 0) return null;

  const longest = Math.max(...onPath.map((i) => navPath(i.href).length));
  const best = onPath.filter((i) => navPath(i.href).length === longest);
  if (best.length === 1) return best[0].href;

  const tabbed = best.filter((i) => i.href.includes("?tab="));
  if (tab) {
    const match = tabbed.find((i) => i.href.split("?tab=")[1] === tab);
    if (match) return match.href;
  }
  // No tab asked for: the screen that has none (Hours rather than Statement
  // approvals, Paperwork rather than Certifications), else the first tab.
  const plain = best.find((i) => !i.href.includes("?tab="));
  return (plain ?? tabbed[0] ?? best[0]).href;
}

/** What a person sees: what their role sees, and what a grant opens. Never less. */
export function visibleItems(group: NavGroup, who: Role | Access): NavItem[] {
  const a = asAccess(who);
  return group.items.filter((i) => {
    // No audience named at all means everybody, as it always has.
    if (!i.roles && !i.managers) return true;
    if (i.roles?.includes(a.role)) return true;
    if (i.area !== undefined && can(a, i.area, i.level ?? "view")) return true;
    if (i.managers && a.manages) return true;
    return false;
  });
}

/** The groups this person sees, each carrying only the items they see. */
export function navFor(who: Role | Access): { group: NavGroup; items: NavItem[] }[] {
  return NAV_GROUPS.map((group) => ({ group, items: visibleItems(group, who) })).filter(
    (g) => g.items.length > 0,
  );
}

/**
 * The way back off a hub's tab: where that hub opens, or null if this screen
 * is the landing and so has nowhere above it.
 *
 * One definition, because three things need the same answer and they were
 * drifting: the arrow the layout draws, the deploy check that asserts the
 * arrow arrived, and check-nav's cases below. The first version of the deploy
 * check asked two questions that were merely near this one, and was wrong
 * about two screens on production.
 *
 * Two subtleties, both learned from those two screens. Which items a hub has
 * depends on the role, so Purchase requests - the only Billing screen a Job
 * Search person can open - is that role's Billing landing and gets no arrow,
 * since the arrow would point at a screen they cannot open. And several tabs
 * are query strings on one route, so the current tab decides and not the path:
 * /billing?tab=hours has a way back, /billing and /billing?doc=<id> do not.
 */
export function hubBack(
  groups: { group: NavGroup; items: NavItem[] }[],
  pathname: string,
  tab: string | null,
): { href: string; label: string } | null {
  // Only on a hub's own screens. A record under one of them carries its own.
  const current = groups.find(({ items }) => items.some((i) => pathname === navPath(i.href)));
  if (!current) return null;

  const landing = current.group.hub ?? current.items[0]?.href;
  if (!landing) return null;

  // A hub with a landing page of cards is never one of its own tabs. Without
  // one, the hub's first screen is the landing.
  if (!current.group.hub && currentItemHref(current.items, pathname, tab) === landing) return null;

  return { href: landing, label: current.group.label };
}

/** Every item a person may open, flattened — what canReach reads. */
export function reachableFor(who: Role | Access): NavItem[] {
  return navFor(who).flatMap((g) => g.items);
}

/**
 * The practice as clients and USOR know it.
 *
 * This is the dba, and it belongs on everything client-facing and everything
 * that goes to USOR: forms, progress reports, invoices, email. It is not the
 * legal entity. Tax filings — the W-4 employer block, the 1099 payer — carry
 * Zion Healing Academy LLC, which lives in org_settings because it is data the
 * owner maintains rather than a constant. Do not reconcile the two.
 */
export const ORG = {
  name: "Zion Vocational Rehabilitation Center",
  address: "2880 S Main Street Ste 105, Salt Lake City, Utah 84115",
  phone: "801-657-6671", // counselor line
  clientPhone: "385-406-3432", // client line
  email: "service@zionvocrehab.com",
  web: "zionvocrehab.com",
  vendor: "VC0000277370",
} as const;

/**
 * Whether typing a URL should get somebody further than the navigation does.
 *
 * Matched on the path alone: a tab is a query string, and refusing somebody a
 * tab they can reach by clicking would be a gate that only annoys.
 */
/**
 * Screens about a person's own account rather than the practice's work.
 *
 * Reachable by everybody, always, and not in the navigation: they are
 * arrived at from the avatar menu or sent to by the layout, not browsed to.
 *
 * The two-factor screen has to be on this list or it deadlocks: the layout
 * sends somebody here when the practice requires a second factor, canReach
 * refuses a path that is in no group, the layout sends them back to Home,
 * and the gate sends them here again.
 */
const ALWAYS_REACHABLE = ["/security/two-factor", "/more"];

/**
 * Screens in the sidebar itself rather than inside one of the hubs.
 *
 * Team is here because a colleague asking something is not an errand to go
 * and find: it was three clicks down Communication and had eight messages in
 * it in five weeks. The owner moved it to the sidebar on 30 October 2026.
 *
 * Being in no hub is not the same as being unreachable, which is why this list
 * exists rather than the path simply being left out - `canReach` gates typed
 * URLs against the navigation, and a screen in no group is refused. And
 * `check-nav` reads this list and asserts each path is actually rendered in
 * the sidebar, so "it is not in a hub" cannot become the place unreachable
 * screens go to be forgotten.
 *
 * `/messages` is the old address, redirecting to `/team`. The layout's gate
 * runs before the page does, so a path that redirects still has to be
 * reachable or the redirect never happens.
 */
/**
 * Screens that are reached from something other than a sidebar item.
 *
 * `/messages` redirects to the team chat, which is a tab under Communication
 * since 23 November 2026. `/messages/texts` is the seven-view inbox - spam,
 * the portal, a referral from a stranger's text - and the board links to it
 * rather than the sidebar: the rows that matter are on the board, and the
 * rest is housekeeping somebody does once a week.
 */
export const SIDEBAR_SCREENS = ["/messages", "/messages/texts"];

export function canReach(who: Role | Access, pathname: string): boolean {
  if (ALWAYS_REACHABLE.some((p) => pathname === p || pathname.startsWith(p + "/"))) return true;
  if (SIDEBAR_SCREENS.some((p) => pathname === p || pathname.startsWith(p + "/"))) return true;

  const groups = navFor(who);

  /**
   * A hub's landing page of cards belongs to whoever can see what is on it.
   *
   * It is not an item, so reachableFor never carried it, and the layout gate
   * refused every hub to every role: /work, /communication and /hr all
   * redirected to Home, which is where three of the four tabs on the phone
   * bar and three sidebar headings pointed (stress test, 16 Oct 2026).
   *
   * Exactly, not by prefix: a hub is a landing page and owns no screens below
   * it. Its items carry their own paths and are matched below.
   */
  if (groups.some((g) => g.group.hub === pathname)) return true;

  const mine = groups.flatMap((g) => g.items).map((i) => navPath(i.href));
  if (mine.some((p) => p === pathname)) return true;

  /**
   * A screen that is itself in the navigation is reached on its own terms.
   *
   * The prefix below exists so a record opens through the list it is on -
   * /clients/<id> through /clients. It was never meant to hand over another
   * listed screen, and it did: /end-of-day/team is Admin's and a manager's,
   * and everybody could reach it because everybody has their own
   * /end-of-day and it sits one level above. Found by the check below
   * (18 Oct 2026).
   */
  if (NAV_GROUPS.some((g) => g.items.some((i) => navPath(i.href) === pathname))) return false;

  return mine.some((p) => pathname.startsWith(p + "/"));
}

/**
 * Whether a link on Home lands where it says for this person (inventory,
 * 11 Nov 2026). A link to a section of Home itself lands; anything else
 * lands if the layout's gate would let them in, which is the same question
 * canReach answers for a typed address.
 */
export function landsFor(who: Role | Access, href: string): boolean {
  if (href.startsWith("/dashboard#")) return true;
  return canReach(who, navPath(href));
}

/** Home's tiles, less any that would send this person back to Home. */
export function tilesThatLand<T extends { href: string }>(who: Role | Access, tiles: T[]): T[] {
  return tiles.filter((t) => landsFor(who, t.href));
}
