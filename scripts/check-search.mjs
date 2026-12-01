/**
 * The one search box, asked of the code (C4).
 *
 *   node --experimental-strip-types scripts/check-search.mjs
 *
 * "Search lands on the thing, not a list." The box has found clients since
 * 0109 and nothing else, so somebody holding an authorization number went to
 * Billing and read a list to reach the thing already in their hand. It now
 * answers with the thing — which makes the order of the answers load-bearing,
 * because Enter opens the first one.
 *
 * Who may see what is not asserted here and must not be: every query runs as
 * the person, and the database answers. What is asserted is everything the
 * database cannot see — the ranking, where a result goes, and that nothing
 * asks for a warrant.
 */
import { readFile } from "node:fs/promises";

import {
  KIND_BADGE,
  MIN_QUERY,
  SEARCH_KINDS,
  hrefFor,
  rankHits,
  score,
  worthAsking,
} from "../lib/search-kinds.ts";

const problems = [];
const ok = (m) => console.log(`  ok  ${m}`);
const fail = (m) => problems.push(m);
const root = new URL("../", import.meta.url);
const read = (p) => readFile(new URL(p, root), "utf8");

// ── every kind is answerable and goes somewhere ──────────────

{
  const noBadge = SEARCH_KINDS.filter((k) => !KIND_BADGE[k]);
  if (noBadge.length) {
    fail(`${noBadge.join(", ")} has no word saying what opening it gets you`);
  } else {
    ok(`all ${SEARCH_KINDS.length} kinds say what opening them gets you`);
  }

  const bad = SEARCH_KINDS.filter((k) => !hrefFor(k, "the-id", "the-client").startsWith("/"));
  if (bad.length) {
    fail(`${bad.join(", ")} does not go anywhere in this application`);
  } else {
    ok("every kind opens a screen in this application");
  }
}

// ── nothing asks for a warrant ───────────────────────────────

/**
 * Left out on purpose, and the reason is in lib/search-kinds.ts: the RLS
 * policy on warrant_lines and the ruling of 14 November do not agree about
 * who may read one, and a search box is not the place to decide. The rule is
 * asserted rather than remembered because the mock-up lists warrants, so the
 * obvious next edit is to add them.
 */
{
  if (!SEARCH_KINDS.includes("warrant")) {
    fail("warrants are not searchable, and the owner asked for them back on 1 December");
  } else {
    ok("a warrant can be found by its number");
  }

  /*
   * And the number never travels in the address. There is no screen for one
   * warrant, but the reason that matters is the second one: a URL is written
   * to history, to server logs and to whatever the browser syncs, and a
   * voucher number does not belong in any of them.
   */
  const where = hrefFor("warrant", "V1045812", "V1045812");
  if (where !== "/admin/warrants") {
    fail(`a warrant result opens ${where}, which is not the queue`);
  } else {
    ok("a warrant result opens the queue");
  }
  if (/\d/.test(where)) {
    fail(`a warrant's address carries a number: ${where}`);
  } else {
    ok("and carries no number in the address");
  }

  /*
   * Asked of what the code reads, not of the word. The first version matched
   * "warrant" anywhere and failed on the comment explaining why warrants are
   * left out — which would have taught the next person to delete the
   * explanation rather than keep the rule.
   */
  /*
   * The read itself stays where warrants are read. A warrant column may be
   * named in app/(app)/admin/warrants/ and nowhere else under app/
   * (check-warrants-stay holds that), so the search box calls into that
   * folder rather than querying the table where it stands - and the field it
   * gets back is deliberately not called what the column is called, so the
   * caller handles a number it cannot name.
   */
  for (const file of ["app/(app)/search-actions.ts", "app/(app)/client-search.tsx"]) {
    const src = await read(file);
    if (/\b(from|rpc)\(\s*["'`][a-z_]*warrant/i.test(src)) {
      fail(`${file} queries a warrant table where it stands, and that read belongs under Admin → Warrants`);
    }
    // Comments stripped both ways, as check-warrants-stay does: the house
    // style explains at length, and a rule that fails the explanation of
    // itself is a rule somebody deletes the explanation to pass.
    const code = src
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split("\n")
      .filter((l) => !l.trim().startsWith("//"))
      .join("\n");
    if (/\bvoucher\b/.test(code)) {
      fail(`${file} names the voucher column, which may only be named under Admin → Warrants`);
    }
  }
  const action = await read("app/(app)/search-actions.ts");
  if (!/findWarrants\(/.test(action)) {
    fail("the search does not ask the warrants folder for warrants, so there is nowhere the rule is kept");
  } else {
    ok("the search asks Admin → Warrants for them, and names no warrant column itself");
  }

  /*
   * Only the owner is asked for. The gate is the database's - the policy on
   * warrant_lines is warrant_hands() - and this is the saved query, not the
   * rule; but a search that asked for warrants as anybody would be one
   * missing read policy away from answering with one.
   */
  if (!/role === "Admin"/.test(action)) {
    fail("the search asks for warrants whoever is signed in");
  } else {
    ok("only the owner is asked for warrants at all");
  }
}

// ── what Enter opens ─────────────────────────────────────────

/**
 * The ordering is the whole of "lands on the thing". Somebody typing a number
 * is holding it — off a letter, off a form — so the row whose identifier is
 * that number comes first, ahead of a client whose name happens to contain
 * the digits.
 */
{
  const hit = (kind, title, ident) => ({ kind, id: title, title, ident, detail: "", href: "/x" });

  const auth = hit("authorization", "V1045812", "V1045812");
  const client = hit("client", "ZZ V1045812 Fairweather", undefined);
  const first = rankHits([client, auth], "V1045812")[0];
  if (first !== auth) {
    fail(`typing a whole authorization number opens ${first.title}, not the authorization`);
  } else {
    ok("typing a whole number opens the thing with that number");
  }

  const prefix = rankHits([client, auth], "V10458")[0];
  if (prefix !== auth) {
    fail("typing the start of a number does not reach the thing with that number");
  } else {
    ok("typing the start of a number reaches it too");
  }

  /*
   * The longer one is a client, so that if the exact match ever stops
   * outranking it the tie-break sends the client up and this fails. Both as
   * authorizations, the alphabet quietly put the exact one first anyway and
   * the assertion could not fail.
   */
  const exact = hit("authorization", "ZZ-2", "ZZ-2");
  const starts = hit("client", "ZZ-20", "ZZ-20");
  if (rankHits([starts, exact], "ZZ-2")[0] !== exact) {
    fail("a number typed in full loses to a longer one that starts with it");
  } else {
    ok("a number typed in full beats a longer one starting with it");
  }

  const named = hit("counselor", "ZZ Abernathy", undefined);
  const buried = hit("counselor", "ZQ with ZZ Abernathy inside", undefined);
  if (rankHits([buried, named], "ZZ Abernathy")[0] !== named) {
    fail("a name that starts with what was typed loses to one that merely contains it");
  } else {
    ok("a name that starts with what was typed comes first");
  }

  // Ties go to the kind, so the order is at least the same every time.
  const c1 = hit("client", "ZZ Same", undefined);
  const a1 = hit("authorization", "ZZ Same", undefined);
  if (rankHits([a1, c1], "ZZ Same")[0].kind !== "client") {
    fail("two equally close answers come back in whichever order the tables replied");
  } else {
    ok("equally close answers are ordered the same way every time");
  }

  if (score(auth, "") !== score(client, "")) {
    fail("an empty query scores some kinds above others, which reorders the recent list");
  } else {
    ok("an empty query leaves the order alone");
  }
}

// ── one letter is not a search ───────────────────────────────

{
  if (worthAsking("a") || worthAsking(" ") || worthAsking("")) {
    fail(`a query under ${MIN_QUERY} characters is sent to the database anyway`);
  } else if (!worthAsking("zz") || !worthAsking("  zz  ")) {
    fail(`a query of ${MIN_QUERY} characters is refused, so the box answers nothing`);
  } else {
    ok(`under ${MIN_QUERY} characters asks nothing, ${MIN_QUERY} asks`);
  }

  const action = await read("app/(app)/search-actions.ts");
  if (!/worthAsking\(/.test(action)) {
    fail("the search decides for itself what is too short to ask");
  } else {
    ok("the search asks worthAsking, so what it refuses is what the check ran");
  }
}

// ── the box uses both, and ranks them together ───────────────

{
  const box = await read("app/(app)/client-search.tsx");
  if (!/findEverything\(/.test(box)) {
    fail("the box still asks only for clients");
  } else if (!/rankHits\(/.test(box)) {
    fail("the box shows both sources in whichever order they arrived, so Enter is a coin toss");
  } else {
    ok("the box asks both sources and ranks them together");
  }
  if (!/router\.push\(row\.href\)/.test(box)) {
    fail("the box sends every result to a client's record, whatever the result is");
  } else {
    ok("a result opens its own screen, whatever kind it is");
  }
}

console.log("");
if (problems.length) {
  for (const p of problems) console.error(`  FAILED  ${p}`);
  process.exit(1);
}
console.log("--- SEARCH VERIFIED ---");
