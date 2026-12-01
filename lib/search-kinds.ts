/**
 * What the one search box can find, and where each answer goes (C4).
 *
 * The box has found clients since 0109 — by name, client number, USOR id,
 * email and phone — and nothing else, so anybody looking for an authorization
 * number went to Billing and read a list. The mock-up types a number and gets
 * the authorization itself, with the client under it: "search lands on the
 * thing, not a list".
 *
 * The kinds, who may ask for them, where each one goes and the order they
 * come back in all live here, because every one of those is a decision that
 * can be wrong quietly. `check-search` runs them over made-up rows.
 */

export const SEARCH_KINDS = ["client", "authorization", "counselor", "document", "warrant"] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

/** The word on the right of a result, saying what opening it gets you. */
export const KIND_BADGE: Record<SearchKind, string> = {
  client: "Record",
  authorization: "Billing",
  counselor: "Counselor",
  document: "Document",
  warrant: "Admin",
};

/**
 * Warrants are searchable, and only the owner will ever find one.
 *
 * They were left out at first, for a reason that was wrong: that the RLS
 * policy on `warrant_lines` admitted Billing and so disagreed with the ruling
 * of 14 November. That policy is the one in 0092, superseded. The live policy
 * is `warrant_hands()` — `current_staff_role() = 'Admin'` — and
 * `authenticated` holds SELECT on every column, so the whole of the gate is
 * RLS. A Billing seat searching for a voucher gets no rows rather than an
 * error, and nothing in the application repeats the rule for it to drift
 * from. The owner upheld the ruling on 1 December and asked for the search
 * back, Admin only, which is what the policy already delivers.
 *
 * Two things hold the shape of it. The read lives in
 * `app/(app)/admin/warrants/search.ts`, because a warrant column may be
 * named there and nowhere else under `app/`; and the result opens the warrant
 * queue rather than a warrant, because there is no screen for one and,
 * more to the point, **a voucher number must not travel in a URL** — an
 * address is written to history, to logs and to whatever the browser syncs.
 */

/**
 * One letter is not a search.
 *
 * A single character matches most of the practice, so asking four tables for
 * it costs four queries to produce a list nobody can use. Two is the point at
 * which a query means something — and the client box is unaffected, because
 * its own matcher has always answered an empty query with the records this
 * person had open lately.
 */
export const MIN_QUERY = 2;

export function worthAsking(query: string): boolean {
  return query.trim().length >= MIN_QUERY;
}

export type Hit = {
  kind: SearchKind;
  id: string;
  /** What the row is called: a person's name, a number, a filename. */
  title: string;
  /** The line under it — what it is, whose it is. Never an identifier on its own. */
  detail: string;
  /** The identifier somebody would type to find it, when it has one. */
  ident?: string;
  /** A word the row has to carry beside its name — a client who is not active. */
  note?: string;
  href: string;
};

/**
 * Where a result goes.
 *
 * A warrant opens the warrant queue and not a warrant: there is no screen for
 * one, and more to the point a warrant number must not travel in a URL — an
 * address is written to history, to logs and to whatever the browser syncs,
 * and §"A warrant number is not prose" is about every route out, not only
 * about notes.
 */
export function hrefFor(kind: SearchKind, id: string, clientId?: string): string {
  switch (kind) {
    case "client":
      return `/clients/${id}`;
    case "authorization":
      return `/billing/authorizations/${id}`;
    case "counselor":
      return `/counselors/${id}`;
    case "document":
      return clientId ? `/clients/${clientId}?tab=documents` : "/admin/documents";
    case "warrant":
      return "/admin/warrants";
  }
}

const KIND_ORDER: Record<SearchKind, number> = {
  client: 0,
  authorization: 1,
  counselor: 2,
  document: 3,
  warrant: 4,
};

/**
 * How close a hit is to what was typed.
 *
 * The number somebody types is nearly always an identifier they are holding —
 * an authorization number off a letter, a client number off a form — so an
 * identifier that matches exactly comes first, then one that starts with what
 * was typed, then a name that does. Everything else is a substring match and
 * sorts under them. Without this the first result is whichever table answered
 * first, and "Enter opens the first result" becomes a coin toss.
 */
export function score(hit: Hit, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 3;
  const ident = (hit.ident ?? "").toLowerCase();
  const title = hit.title.toLowerCase();
  if (ident && ident === q) return 0;
  if (ident && ident.startsWith(q)) return 1;
  if (title.startsWith(q)) return 2;
  return 3;
}

export function rankHits(hits: readonly Hit[], query: string): Hit[] {
  return [...hits].sort((a, b) => {
    const d = score(a, query) - score(b, query);
    if (d) return d;
    const k = KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
    if (k) return k;
    return a.title.localeCompare(b.title);
  });
}
