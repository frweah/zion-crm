/**
 * The client record's sections, and where the old ones went.
 *
 * Twelve tabs became six in the consolidation (September 2026), and six tabs
 * became six **sections** in the client record brief (B3, 29 November 2026).
 * The names on screen are the names the brief draws in
 * `docs/design/client-record/01-client-record-overview.png`:
 *
 *   Overview · Communication · Job search · Reports · Billing ·
 *   Notes & documents
 *
 * Profile was a seventh entry while its fields moved out, and it is gone
 * (B5, 30 November 2026). What is seventh now is **Admin**, and only Admin is
 * shown it: the note the import left on a record, and the one control that
 * destroys the record.
 *
 * A section is usually a `?tab=` on the record page. Reports is the one that
 * is a page of its own, because it was already one - a table of months and a
 * card list of weeks, reached until now from a button on Documents. It is in
 * the strip rather than behind a button, and it draws the same rail beside
 * the same strip, so it is a section like the rest and nothing in it moved.
 *
 * scripts/check-nav.mjs asserts the limit and that every old key is mapped;
 * scripts/check-record-sections.mjs asserts the names, the order, and that
 * every section is drawn with the rail beside it.
 */
export const CLIENT_TABS = [
  // Activity became Dashboard when it stopped being a timeline, and Dashboard
  // became Overview here. The key is the route's word and no screen says it,
  // so it stays: every link and every bookmark written since September lands.
  { key: "dashboard", label: "Overview" },
  // The client's texts, both ways (Messaging brief, A). "Communication" is the
  // sidebar's word for the same thing, and this is the client's end of it.
  { key: "messages", label: "Communication" },
  { key: "jobs", label: "Job search" },
  // A page of its own, under the record (0260), and now in the strip.
  { key: "reports", label: "Reports", path: "reports" },
  { key: "billing", label: "Billing" },
  // Notes and Documents, one section. What somebody wrote about a client and
  // what was filed on them were two places to look for the same afternoon.
  { key: "documents", label: "Notes & documents" },
  // Admin's, and only Admin's: the note the import left on a record and the
  // one control that destroys it. Everybody else is shown six sections.
  { key: "admin", label: "Admin", adminOnly: true },
] as const;

/** Every section in the strip, including the one that is a page of its own. */
export type ClientSection = (typeof CLIENT_TABS)[number]["key"];

/**
 * The sections the record page draws itself, as `?tab=` values.
 *
 * Reports is excluded by name because a type cannot read the `path` above.
 * `isClientTab` asks the data rather than this list, so the two cannot
 * disagree about which sections are tabs - only about how they are typed.
 */
export type ClientTab = Exclude<ClientSection, "reports">;

/** Who is shown a section. Admin's is Admin's; the rest are everybody's. */
export function sectionsFor(isAdmin: boolean) {
  return CLIENT_TABS.filter((t) => !("adminOnly" in t) || isAdmin);
}

/** Where a section is: its own page, or a tab of the record. */
export function sectionHref(clientId: string, section: { key: string; path?: string }): string {
  return section.path ? `/clients/${clientId}/${section.path}` : `/clients/${clientId}?tab=${section.key}`;
}

/** The section with a page of its own that this `?tab=` names, if any. */
export function sectionWithPath(key: string | null | undefined) {
  return CLIENT_TABS.find((t) => "path" in t && t.key === key) as
    | { key: ClientSection; label: string; path: string }
    | undefined;
}

/** The tabs merged in the consolidation and in B3, and where each one went. */
export const MOVED_CLIENT_TABS: Record<
  string,
  { tab: ClientTab; hash?: string; report?: boolean; edit?: string }
> = {
  /*
   * Profile is gone (B5). A link written to it wanted the client's details,
   * so it lands on the record with the sheet that holds them open - which is
   * where those fields are edited now.
   */
  profile: { tab: "dashboard", edit: "identity" },
  overview: { tab: "dashboard", edit: "identity" },
  intake: { tab: "documents", hash: "intake" },
  activity: { tab: "dashboard" },
  tasks: { tab: "dashboard" },
  calendar: { tab: "dashboard" },
  placements: { tab: "jobs" },
  authorizations: { tab: "billing" },
  payments: { tab: "billing" },
  files: { tab: "documents" },
  forms: { tab: "documents" },
  // Notes joined Documents in B3. The anchor lands on the notes themselves
  // rather than at the top of the section, because a link written to "notes"
  // was written to reach a note.
  notes: { tab: "documents", hash: "notes" },
  /*
   * The progress report became the "Send report" dialog, opened over the
   * section it was opened from. It is not the Reports section: that is the
   * weekly and monthly reports the scheduler drafts, and sending an old
   * bookmark there would change what the bookmark does.
   */
  report: { tab: "documents", report: true },
};

export function isClientTab(key: string | null | undefined): key is ClientTab {
  return Boolean(key) && CLIENT_TABS.some((t) => t.key === key && !("path" in t));
}

/** Where a tab key lands today - its own tab, the tab it moved into, or Overview. */
export function clientTabFor(key: string | null | undefined): ClientTab {
  if (isClientTab(key)) return key;
  if (key && MOVED_CLIENT_TABS[key]) return MOVED_CLIENT_TABS[key].tab;
  return "dashboard";
}
