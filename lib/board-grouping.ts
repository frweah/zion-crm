/**
 * Whether the clients board is grouped by stage, a default per role and saved
 * per person (brief, item 5).
 *
 * The board has been seven stage bands since it was built, which is the shape
 * the owner wanted for the question "who is where". It is the wrong shape for
 * the two seats whose question is "what do I do next": a Job Coach reads
 * fourteen clients spread over four bands, with the one that wants doing today
 * in the band they scroll to last. So the grouping is a choice, it sits in the
 * Columns menu beside the other thing somebody decides about the table, and it
 * is kept the way columns are kept - one row of `staff_prefs`, their own eyes
 * (0012).
 *
 * The rule is here rather than in the screen for the reason the columns rule
 * is: a screen is a place where a rule can only be read, never run, and
 * `check-clients-board` runs this one over made-up input.
 */

import { baseRole, type Role } from "./roles.ts";

/** The two shapes the board has. */
export const GROUPINGS = ["stage", "none"] as const;
export type Grouping = (typeof GROUPINGS)[number];

/** Where a person's choice is kept. Their own row, beside their columns. */
export const GROUPING_KEY = "group:clients";

/** What each choice is called where somebody picks it. */
export const GROUPING_LABELS: Record<Grouping, string> = {
  stage: "Stage",
  none: "Nothing",
};

/**
 * The default per role (owner, 8 December 2026).
 *
 * Reports and Admin read the practice, so they get the bands: where everybody
 * is, is the question. Job Search and Job Coach work a list, so they get one
 * table sorted by what wants doing - which is what `SORT_WITHOUT_GROUPS`
 * below says, so the two halves of one ruling cannot drift apart.
 *
 * Declared for the four roles the ruling names, and derived for the rest by
 * the same pairing the columns use: Job Coach is Job Search's work, Case
 * Manager is Reports'. Billing is named by neither and keeps the bands, which
 * is what every seat had the day before this - a role nobody has ruled on is
 * not a role to guess about.
 */
const DECLARED: Partial<Record<Role, Grouping>> = {
  Admin: "stage",
  Reports: "stage",
  "Job Search": "none",
};

export function defaultGrouping(role: Role): Grouping {
  return DECLARED[role] ?? DECLARED[baseRole(role) as Role] ?? "stage";
}

/**
 * How a board with no bands is sorted, which is the other half of the ruling:
 * "default to none, sorted by Next step". A list of fourteen clients in no
 * order is worse than four bands, not better.
 */
export const SORT_WITHOUT_GROUPS = "next";

/** A choice this build knows about. Anything else came from an older save. */
export function isGrouping(value: unknown): value is Grouping {
  return typeof value === "string" && (GROUPINGS as readonly string[]).includes(value);
}

/** The shape this person gets: their own choice, or their role's. */
export function groupingFor(role: Role, value: unknown): Grouping {
  return isGrouping(value) ? value : defaultGrouping(role);
}

/**
 * What to keep when somebody picks one, and when to keep nothing.
 *
 * `null` means remove the row rather than store it, for the reason the
 * columns rule removes it: a stored copy of a role's default is right on the
 * day it is made and wrong the day the default changes, with nothing on
 * screen to say why one Job Coach sees bands and the next does not.
 */
export function groupingToStore(role: Role, picked: unknown): Grouping | null {
  if (!isGrouping(picked)) return null;
  return picked === defaultGrouping(role) ? null : picked;
}
