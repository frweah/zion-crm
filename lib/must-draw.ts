/**
 * What a screen has to have drawn, read from the file that draws it.
 *
 * A screen that answers 200 and draws nothing has failed. The deploy check
 * has asked that of the client threads board since 24 November 2026, and of
 * nothing else — every other screen was opened and only its HTTP answer was
 * read. That gap cost twice in eight days, and on 29 December 2026 it was
 * about to cost a third time: the absence list went live with no assertion
 * reading its content, and a migration was queued behind it that changes what
 * the list contains. If that had gone first, nothing in the system could tell
 * "correctly empty" from "broken and drawing nothing".
 *
 * The owner's rule, 29 December 2026: **build the observer before you change
 * the observed.** No migration changes a screen's content while that screen
 * has no assertion reading its content.
 *
 * So this is the mechanism rather than one more special case. A screen says
 * what it must draw by marking the section `data-list="<name>"`, and the
 * expectation is read **out of that same source file** — the heading and the
 * empty sentence as the screen spells them. Two things follow, and both
 * matter:
 *
 *   The words stay in the screen, where `check-copy` and `check-words` read
 *   them. Moving them into a constant here would take a heading out of the
 *   "a title is a noun" rule and a button out of "a button names the action",
 *   which is losing a check to gain one.
 *
 *   And renaming either cannot leave a stale expectation behind. A sweep
 *   holding its own copy of a sentence is a sweep that passes the day
 *   somebody rewords the screen, which is the quietest way for a check to
 *   stop asking anything.
 *
 * When the reading itself fails — the marker gone, the heading moved — this
 * says so rather than returning "nothing required". A check that cannot get
 * an answer has not got the answer "no".
 */

export type MustDraw = {
  /** The `data-list` marker on the section, which the HTML has to carry. */
  marker: string;
  /** The heading over it, as the screen spells it. */
  heading: string;
  /** The sentence the list shows when it has no rows. */
  empty: string;
  /**
   * The attribute marking a control that does the thing the list is asking
   * for. Present on at least one row whenever the list has rows.
   */
  control: string;
};

/** Which file draws each screen's marked list. */
export const DRAWN_BY: Readonly<Record<string, string>> = {
  "/billing": "app/(app)/billing/page.tsx",
};

/** The marker each screen's list carries, and the control on its rows. */
const MARKED: Readonly<Record<string, { marker: string; control: string }>> = {
  "/billing": { marker: "delivery-not-recorded", control: "data-record=" },
};

/**
 * What this screen must draw, read from its source.
 *
 * Returns the expectation, or the reason it could not be read. The caller
 * fails on a reason: an unreadable expectation is how this check would
 * otherwise go quiet.
 */
export function mustDraw(path: string, source: string): MustDraw | { why: string } {
  const marked = MARKED[path];
  if (!marked) return { why: `${path} has no marked list` };

  const at = source.indexOf(`data-list="${marked.marker}"`);
  if (at === -1) {
    return { why: `${DRAWN_BY[path]} no longer marks a section data-list="${marked.marker}"` };
  }
  const after = source.slice(at);

  /*
   * The heading is the one that *opens* this section, not the first plain one
   * anywhere after it.
   *
   * Written as a forward search first, and two faults walked straight through
   * it: wrapping this heading in braces made the reader take the next
   * section's heading instead, and the same for the empty sentence. The
   * expectation then described a different list and would have passed against
   * a page where this one drew nothing — the question asked merely near the
   * rule, for the second time in two days on the same feature.
   */
  const opens = after.match(/^[^>]*>\s*(?:\{[\s\S]*?\}\s*)?<h2 className="h2">([^<{}]+)<\/h2>/);
  const heading = opens?.[1]?.trim();
  if (!opens || !heading) {
    return {
      why:
        `${DRAWN_BY[path]} marks the list and the heading that opens it is not plain text ` +
        "this can read",
    };
  }

  /*
   * And the empty sentence is bounded to this section: everything up to the
   * next section's heading. Unbounded, it found "Forms owed"'s.
   */
  const ends = after.slice(opens[0].length).search(/<h2 className="h2">/);
  const within = ends === -1 ? after : after.slice(0, opens[0].length + ends);
  const empty = within.match(/\bempty="([^"{}]+)"/)?.[1]?.trim();
  if (!empty) {
    return { why: `${DRAWN_BY[path]} marks the list and it has no plain empty sentence` };
  }

  return { marker: marked.marker, heading, empty, control: marked.control };
}

/**
 * The question asked of what came back.
 *
 * Both halves, on the owner's ruling: the heading always, and then either a
 * control or the empty state's own words. An assertion that fired only on a
 * list with rows would stop being a check the day the list empties — which is
 * the day the practice is working toward — and an empty table with no sentence
 * in it is a screen saying nothing at all.
 *
 * WHAT THIS DEPENDS ON, said here rather than discovered by a red deploy: it
 * asks for a control on a list that has rows, and a seat that may not act on a
 * row gets no control. That is safe today because only Admin and Billing have
 * `/billing` in their navigation and both may log hours and save a completion
 * date — checked, not assumed. If a role that may do neither is ever given the
 * screen, this fails, and failing is right: a seat shown thirty-four rows it
 * cannot act on is a screen worth a ruling, not a check worth loosening.
 */
export function whatIsMissing(wants: MustDraw, body: string): string | undefined {
  if (!body.includes(`data-list="${wants.marker}"`)) {
    return `the ${wants.marker} section is not in the page, so the screen drew none of it`;
  }
  if (!body.includes(wants.heading)) {
    return `the ${wants.marker} section is there without its heading "${wants.heading}"`;
  }
  if (body.includes(wants.control)) return undefined;
  if (body.includes(wants.empty)) return undefined;
  return (
    `the ${wants.marker} list drew neither a ${wants.control.replace("=", "")} control nor ` +
    `"${wants.empty}", so it has rows nobody can act on or none and nothing said so`
  );
}

/**
 * What it found, for the run to say out loud.
 *
 * A passing in-page assertion printed nothing, so the sweep's log read exactly
 * the same whether the question had been asked and answered or never asked at
 * all — `ok Billing /billing` either way. That is the gap this whole mechanism
 * exists to close, one level up: the run could not tell what production's HTML
 * actually said, only that it was 200. So a pass says which half satisfied it,
 * and the log becomes evidence rather than silence.
 */
export function whatItDrew(wants: MustDraw, body: string): string {
  const rows = body.includes(wants.control);
  return (
    `${wants.marker}: drew "${wants.heading}" and ` +
    (rows ? `at least one ${wants.control.replace("=", "")} control` : `"${wants.empty}"`)
  );
}
