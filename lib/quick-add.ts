import { CAN_EDIT_CLIENTS, CAN_LOG_HOURS } from "./constants.ts";

/**
 * What the "+" in the header offers.
 *
 * Kept out of the actions file so the modal can read the labels — a "use
 * server" module may only export async functions.
 */
export const QUICK_KINDS = [
  { key: "note", label: "Note", hint: "A call, a visit, something said" },
  { key: "task", label: "Task", hint: "Something to do, with a date" },
  { key: "job", label: "Job", hint: "A position this client has gone for" },
  { key: "interview", label: "Interview", hint: "A date on a job already added" },
  { key: "placement", label: "Placement", hint: "They started work" },
  { key: "session", label: "Work session", hint: "Hours you worked" },
  /**
   * The two billing actions, and only these two (§13.14).
   *
   * "Log hours" is billable time against an authorization, which is a
   * different thing from the work session above: a session is what somebody
   * did with their day, and these are the hours the practice bills for. Both
   * are offered because both get logged, and conflating them is how a month of
   * coaching ends up as nobody's billable time.
   *
   * There is no invoice here, and there never will be: §10 leaves one way to
   * create a bill, which is entering an authorization.
   */
  { key: "hours", label: "Log hours", hint: "Billable hours against an authorization" },
  { key: "authorization", label: "Add authorization", hint: "The number, service, dates and amount" },
  /**
   * A file, from wherever somebody is (owner, 15 Oct 2026).
   *
   * The same control as the one in a client's Notes & documents, with the client
   * chosen first instead of already known. It does not go through
   * quickAdd() - the bytes go straight from the browser to storage, so the
   * modal hands over to AddFileForm once a client is picked.
   */
  { key: "file", label: "File", hint: "A scan or a document, onto a client's record" },
] as const;

export type QuickKind = (typeof QUICK_KINDS)[number]["key"];

/** How many matches the picker offers at once. */
export const PICKER_LIMIT = 8;

/**
 * Finding the client by typing their name (C3).
 *
 * The "+" asked for the client with a list of every client there is, which
 * works at sixty-three and is a scroll at two hundred - and a list is the
 * wrong shape for the thing quick add is for, which is catching something on
 * the way between the car and the desk. The mock-up types three letters.
 *
 * Matching is a plain case-insensitive substring over the name, and the
 * untyped state offers the first few rather than nothing: an empty box with
 * no list under it looks broken, and somebody who opens the picker already
 * knowing the name can still see it is working.
 */
export function matchClients<T extends { name: string }>(
  clients: readonly T[],
  query: string,
  limit: number = PICKER_LIMIT,
): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return clients.slice(0, limit);
  return clients.filter((c) => c.name.toLowerCase().includes(q)).slice(0, limit);
}

/** Which kinds this person may use, in the order above. */
export function kindsForRole(role: string): QuickKind[] {
  const canEdit = CAN_EDIT_CLIENTS.includes(role);
  // Billing's own: entering an authorization is Admin's and Billing's, and
  // logging billable hours is theirs plus whoever does the work.
  const canBill = role === "Admin" || role === "Billing";
  const canLogHours = canBill || CAN_LOG_HOURS.includes(role);
  return QUICK_KINDS.filter((k) => {
    if (k.key === "session") return true;
    // Anybody may put a document on a client's record; what they may not do
    // is mark it restricted, which the form itself decides.
    if (k.key === "file") return true;
    if (k.key === "hours") return canLogHours;
    if (k.key === "authorization") return canBill;
    return canEdit;
  }).map((k) => k.key);
}
