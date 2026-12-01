/**
 * Which columns the Clients list draws: a default per role, saved per person.
 *
 * The list has shown every sortable column to everybody since it was built,
 * which is twelve columns wide for a Job Coach who needs five of them and a
 * Billing seat who needs a different five. The owner's mock-up (C2,
 * docs/design/client-record/05-clients-board.png) says it in four words -
 * "columns default per role, saved per person" - and puts the standing of the
 * current set on one line above the table.
 *
 * Two things live here rather than in the screen, because the screen is not
 * where a rule can be asked a question: the defaults themselves, and what a
 * saved set means when it disagrees with the columns that exist.
 */

import { CLIENT_SORTS, CLIENT_SORT_LABELS, type ClientSort } from "./list-filters.ts";
import { ROLE_NAMES, baseRole, type Role } from "./roles.ts";

/**
 * The one column nobody may put away.
 *
 * A row without the client's name names nobody, and the name is the link to
 * the record - a list whose rows cannot be opened is a list that does nothing.
 * So it is in every default, and `columnsFor` puts it back when a saved set
 * has dropped it.
 */
export const ALWAYS: ClientSort = "name";

/** Where a person's choice is kept. One key, their own row, their own eyes (0012). */
export const COLUMNS_KEY = "columns:clients";

/**
 * The four roles that do different work, and the two that do the same work
 * under a truer name.
 *
 * `lib/roles.ts` says it: Job Coach is Job Search plus logging billable hours,
 * and Case Manager is Reports under the name that says what the person
 * actually does. Writing their columns out a second time would be two more
 * lists to forget - so the twin is declared and the default is derived, and
 * `check-list-columns` asserts the two pairs still match.
 */
export const DECLARED_COLUMNS: Record<
  "Admin" | "Billing" | "Reports" | "Case Manager" | "Job Search",
  ClientSort[]
> = {
  // The owner sees the shape of the practice: who is where, with whom, and
  // who has gone quiet.
  Admin: ["name", "clientNo", "stage", "assigned", "counselor", "createdAt", "lastActivity"],
  // Billing works across open authorizations, so the payer's office matters
  // and the job search does not.
  Billing: ["name", "clientNo", "counselor", "billingOffice", "stage", "lastActivity"],
  /*
   * Reports writes the reports, and needs every activity column to write
   * them (owner, 1 December 2026). So this role is the one default that is
   * the whole list — and the panel is how it gets shorter, which is the way
   * round the owner asked for: start with everything and hide what you do
   * not want, rather than start with a guess and hunt for what is missing.
   */
  Reports: [...CLIENT_SORTS],
  /*
   * Case Manager is the exception to the pairing, by the same ruling.
   *
   * Everywhere else Case Manager is Reports' work under a truer name, and
   * still lands where Reports lands. Columns are where the two part: the
   * person writing the reports needs every activity column, and the person
   * carrying the caseload needs the seven that say who is where. Declared
   * rather than derived, because a divergence that is derived from a
   * sameness rule is a divergence nobody can see.
   */
  "Case Manager": ["name", "clientNo", "createdAt", "counselor", "office", "stage", "lastActivity"],
  // The job search is the work: when they can work, what has gone out, and
  // what is booked.
  "Job Search": ["name", "stage", "assigned", "availability", "applied", "nextInterview"],
};

/*
 * The pairing itself is `baseRole` in lib/roles.ts now, beside the roles. It
 * was written out here and not in the landing rule, so the columns treated a
 * Job Coach as a Job Search seat and the front door did not.
 */

/**
 * A default is a *set*, and the order is the product's.
 *
 * The lists above are written in the order that reads best to a person
 * deciding what a role needs, which is not the order the table draws. If the
 * two were allowed to differ, the same seven columns would come out in one
 * order for somebody on their role's default and another for somebody who had
 * opened the panel and pressed Save - a difference nobody could see the cause
 * of. So every default is put through the one declared order on the way in,
 * exactly as a saved set is.
 */
const inTableOrder = (cols: readonly ClientSort[]): ClientSort[] =>
  CLIENT_SORTS.filter((c) => cols.includes(c));

/*
 * A role's own set if it has one, otherwise the set of the role whose work
 * it is. Only Job Coach is derived now: Case Manager has its own since 1
 * December, and a role that declares a set is saying it differs on purpose.
 */
export const DEFAULT_COLUMNS: Record<Role, ClientSort[]> = Object.fromEntries(
  ROLE_NAMES.map((role) => [
    role,
    inTableOrder(
      DECLARED_COLUMNS[role as keyof typeof DECLARED_COLUMNS] ??
        DECLARED_COLUMNS[baseRole(role) as keyof typeof DECLARED_COLUMNS],
    ),
  ]),
) as Record<Role, ClientSort[]>;

/** A column key this build knows about. Anything else came from an older save. */
export function isColumn(key: unknown): key is ClientSort {
  return typeof key === "string" && (CLIENT_SORTS as readonly string[]).includes(key);
}

/**
 * What a saved value means.
 *
 * A saved set is a *set*, not an order: the table always draws the columns in
 * the order `CLIENT_SORTS` declares them, so a column added to the product
 * lands in the same place for everybody and a save made last month cannot
 * shuffle it somewhere else. Anything that is not an array of known keys is
 * not a choice - it is a save from a build that had other columns, or a value
 * somebody wrote by hand - and the role's default answers instead.
 */
export function savedColumns(value: unknown): ClientSort[] | null {
  if (!Array.isArray(value)) return null;
  const known = value.filter(isColumn);
  if (!known.length) return null;
  return CLIENT_SORTS.filter((c) => known.includes(c));
}

/** The columns this person sees, in table order. */
export function columnsFor(role: Role, value: unknown): ClientSort[] {
  const saved = savedColumns(value);
  if (!saved) return DEFAULT_COLUMNS[role];
  return saved.includes(ALWAYS) ? saved : [ALWAYS, ...saved];
}

/**
 * What this person has put away, and what they have added, measured against
 * their own role's default rather than against every column that exists.
 *
 * The difference matters more than it looks. Against all twelve columns the
 * line reads "5 columns hidden" for a Reports seat who has changed nothing,
 * which is both true and useless - it describes the product, not a decision
 * anybody made. Against the role's default it reads "Office and Counselor
 * hidden", which is the mock-up's own wording and names the two things this
 * person did.
 */
export function hiddenFrom(baseline: readonly ClientSort[], shown: readonly ClientSort[]): ClientSort[] {
  return baseline.filter((c) => !shown.includes(c));
}

/** Columns they show that their role does not give them. */
export function addedTo(baseline: readonly ClientSort[], shown: readonly ClientSort[]): ClientSort[] {
  return shown.filter((c) => !baseline.includes(c));
}

/** Whether this set is the role's own default, which is what the line calls it. */
export function isDefault(role: Role, shown: readonly ClientSort[]): boolean {
  const mine = DEFAULT_COLUMNS[role];
  return mine.length === shown.length && mine.every((c) => shown.includes(c));
}

/**
 * What to keep when somebody presses Save, and when to keep nothing.
 *
 * `null` means remove the row rather than store it. Choosing the role's own
 * default must not store a copy of it: a copy is right on the day it is made
 * and wrong every day after, so change what a Job Coach sees next month and
 * every Job Coach who had opened this panel would keep last month's columns
 * with nothing on screen to say why. No row means "whatever my role sees".
 *
 * The decision lives here rather than in the server action so that it can be
 * asked questions without a database: an action is a place where a rule can
 * only be read, not run.
 */
export function columnsToStore(
  role: Role,
  picked: readonly unknown[],
  backToDefault = false,
): ClientSort[] | null {
  if (backToDefault) return null;
  // One guard, not two. Walking the columns that exist and keeping the ones
  // that were ticked is what drops an unknown key, so a `filter(isColumn)`
  // before it would be a second guard that can never fire - and a rule that
  // cannot fail is a rule nothing is holding. The name is added rather than
  // refused: a panel that rejects the form over a tick box it drew itself is
  // a panel arguing with the person using it.
  const chosen = CLIENT_SORTS.filter((c) => c === ALWAYS || picked.includes(c));
  return isDefault(role, chosen) ? null : chosen;
}

/**
 * The line above the table, as the mock-up draws it: whose set this is, what
 * is put away, and the way to change it.
 *
 * Said in the person's own words rather than a count - "Office and Counselor
 * hidden" is a sentence somebody can act on, where "7 of 12 columns" is a
 * number they have to decode. Past three, it is a count after all, because a
 * line that names nine columns is no longer a line.
 */
function named(cols: readonly ClientSort[]): string {
  const names = cols.map((c) => CLIENT_SORT_LABELS[c]);
  // Past three it is a count, because a line that names nine columns has
  // stopped being a line.
  if (names.length > 3) return `${names.length} columns`;
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * What the line says after the name of the set, or nothing when this person
 * is on their role's default and there is nothing to report.
 */
export function differenceSaid(
  baseline: readonly ClientSort[],
  shown: readonly ClientSort[],
): string | null {
  const hidden = hiddenFrom(baseline, shown);
  const added = addedTo(baseline, shown);
  const parts = [];
  if (hidden.length) parts.push(`${named(hidden)} hidden`);
  if (added.length) parts.push(`${named(added)} added`);
  return parts.length ? parts.join(", ") : null;
}
