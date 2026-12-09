/**
 * The Friday text: what it says, and who it is sent to.
 *
 *   node --experimental-strip-types scripts/check-weekly-text.mjs
 *   (also runs before every build)
 *
 * The text used to be written in the database and the reason it moved is the
 * reason this check exists: `weekly_update_facts` read `lead_matches` and
 * nothing else, so a week holding a meeting, a coaching session, an interview
 * being arranged and a start date came out as "We have nothing to report from
 * our side". Nothing failed. A text message that says the wrong thing is a
 * perfectly valid text message, which is why the renderer is asked questions
 * rather than read for the shape of its code.
 *
 * Every assertion below is made by running `weeklyText` over a week this
 * script made up, so the fault that started it can be put back and watched to
 * fail:
 *
 *   **The fallback fires only on nothing.** A week with one client item is
 *   not a week with nothing in it, whatever kind that item is - which is the
 *   bug, stated as a rule.
 *
 *   **A standing fact is not news.** Three clients' only client item in the
 *   week of 30 November was their own job, dated at the end of the window
 *   because that is where the window ends. A text that announces it is a text
 *   that teaches somebody to ignore the next one, and - worse - it stops the
 *   fallback from firing, so the client is told something they knew instead of
 *   being asked a question.
 *
 *   **Nothing but a client item reaches a client.** The assembly carries
 *   counselor and internal items in the same list, and `audience` is the only
 *   thing between them and a text message.
 *
 *   **The numbered list and the sentence that counts it cannot disagree**,
 *   which is why the sentence counts the list. And the list is the client's
 *   own copy alone (the owner's ruling of 24 November 2026): a contact hears
 *   the count.
 *
 *   **An item number means the row written beside it**, so the order is the
 *   one the old SQL function used - the day, then the employer - and a reply
 *   of "3 NO" next week resolves against a row rather than a recount.
 *
 *   **The gate holds what it can see.** Status, and a closure the record
 *   carries, over the whole history rather than the week.
 */
import { readFileSync } from "node:fs";

import { ITEM_KINDS } from "../lib/period-shape.ts";
import { MOST_LINES, cutTo, mayDraft, numberedList, smsPlain, weeklyText } from "../lib/weekly-text.ts";

let bad = 0;
const ok = (label) => console.log(`   OK  ${label}`);
const no = (label, got) => {
  bad += 1;
  console.log(`  BAD  ${label}${got === undefined ? "" : `\n       got: ${JSON.stringify(got)}`}`);
};
const is = (label, got, want) => (got === want ? ok(label) : no(label, got));
const has = (label, body, want) =>
  body.includes(want) ? ok(label) : no(`${label} — wanted ${JSON.stringify(want)}`, body);
const hasnt = (label, body, want) =>
  body.includes(want) ? no(`${label} — found ${JSON.stringify(want)}`, body) : ok(label);

/** A week, made up. Synthetic names only: no client reaches this file. */
const week = (items) => ({
  client_id: "zz-0000",
  from: "2026-11-30",
  to: "2026-12-06",
  items: items.map((i) => ({
    source: i.source ?? "notes",
    date: i.date ?? "2026-12-02",
    kind: i.kind,
    text: i.text ?? "something happened",
    service: i.service ?? null,
    audience: i.audience ?? "client",
    standing: i.standing ?? false,
    offered: i.offered ?? false,
    employer: i.employer ?? null,
    title: i.title ?? null,
    match_id: i.match_id ?? null,
    hours: i.hours ?? null,
  })),
  services: [],
  hours: [],
  gaps: [],
});

const ZQ = { clientFirst: "Zq Aaa" };

console.log("\n── the week with nothing in it ─────────────────────────");
{
  const empty = weeklyText(week([]), ZQ);
  is("a week with no items falls back", empty.fallback, true);
  has("it asks about the week", empty.body, "How did this week go?");
  hasnt("it does not claim silence", empty.body, "nothing to report");
  hasnt("and invites no numbered reply", empty.body, "Reply with the number");
  is("with no list written", empty.items.length, 0);

  const forContact = weeklyText(week([]), { ...ZQ, contactFirst: "Zq Bbb" });
  has("a contact is asked about them by name", forContact.body, "How did this week go for Zq?");

  /*
   * The fault, put back, asked of every kind the assembly can build.
   *
   * Asked of `ITEM_KINDS` rather than of a list written here: the fault was a
   * kind the renderer had no sentence for - three job outcomes read as a
   * quiet week - and a check that listed the kinds it knew about would have
   * agreed with the renderer about the one they were both missing.
   */
  for (const kind of ITEM_KINDS) {
    const one = weeklyText(week([{ kind, employer: "Zq Foods", title: "Clerk", match_id: "m1" }]), ZQ);
    is(`one ${kind} is not a week with nothing in it`, one.fallback, false);
    const forThem = weeklyText(
      week([{ kind, employer: "Zq Foods", title: "Clerk", match_id: "m1" }]),
      { ...ZQ, contactFirst: "Zq Bbb" },
    );
    is(`and a contact hears about the ${kind} too`, forThem.fallback, false);
  }
}

console.log("\n── a standing fact is not news ─────────────────────────");
{
  const standing = week([{ kind: "placement", employer: "Zq Foods", date: "2026-12-06", standing: true }]);
  const text = weeklyText(standing, ZQ);
  is("a standing placement leaves the week empty", text.fallback, true);
  hasnt("and is not printed", text.body, "Zq Foods");

  const offered = weeklyText(week([{ kind: "contact", offered: true }]), ZQ);
  is("an item nobody has read is not news either", offered.fallback, true);
}

console.log("\n── nothing but a client item reaches a client ──────────");
{
  for (const audience of ["counselor", "internal"]) {
    const text = weeklyText(week([{ kind: "meeting", audience, text: "ZZ internal note" }]), ZQ);
    is(`a ${audience} item does not make a line`, text.fallback, true);
    hasnt(`and is not printed to a client (${audience})`, text.body, "ZZ internal");
  }
}

console.log("\n── the list, and the sentence that counts it ───────────");
{
  const three = week([
    { kind: "application", date: "2026-12-03", employer: "Zq Foods", title: "Clerk", match_id: "m3" },
    { kind: "application", date: "2026-12-01", employer: "Zq Hotels", title: "Porter", match_id: "m1" },
    { kind: "application", date: "2026-12-02", employer: "Zq Foods", title: "Baker", match_id: "m2" },
  ]);
  const own = weeklyText(three, ZQ);
  is("three applications are three items", own.items.length, 3);
  has("and the sentence counts them", own.body, "You applied for 3 jobs this week:");
  is("the earliest day is item 1", own.items[0].match_id, "m1");
  is("the same employer twice is told apart by the title", own.items[1].label, "Zq Foods - Baker");
  is("and the other one too", own.items[2].label, "Zq Foods - Clerk");
  is("one employer once is named alone", own.items[0].label, "Zq Hotels");
  has("the list is numbered in the body", own.body, "1. Zq Hotels");
  has("with the invitation to answer by number", own.body, "Reply with the number and YES or NO");
  hasnt("and not two instructions to reply", own.body, "If anything has changed");

  const one = weeklyText(week([{ kind: "application", employer: "Zq Hotels", match_id: "m1" }]), ZQ);
  has("one application says one", one.body, "You applied for one job this week:");

  /*
   * An application with no employer to name is not printed at all.
   *
   * Not listed, and not counted into a sentence either: §3 offers those to
   * the approver, who can see the note, and "what they are not is printed".
   * The renderer filtered by audience itself and so counted four of them into
   * "You applied for 4 jobs this week"; it goes through `forAudience` now,
   * which is the house gate and leaves them out.
   */
  const nameless = week([
    { kind: "application", date: "2026-12-01", employer: "Zq Hotels", match_id: "m1" },
    { kind: "application", date: "2026-12-02", employer: null, match_id: "m2" },
  ]);
  const counted = weeklyText(nameless, ZQ);
  is("an application with no employer is not listed", counted.items.length, 1);
  has("and the sentence says one, not two", counted.body, "You applied for one job this week:");
  const onlyNameless = weeklyText(week([{ kind: "application", employer: null, match_id: "m1" }]), ZQ);
  is("an application with no employer at all leaves the week empty", onlyNameless.fallback, true);

  /*
   * Where an application has an employer but no lead-match row, the places
   * are named and nothing is numbered.
   *
   * `weekly_update_items.match_id` is not null, so a numbered line with no
   * match behind it is a number next week's reply cannot resolve - and
   * numbering half of them would print numbers that do not line up with the
   * places under them. Most of the practice's applications arrive this way:
   * for the week of 30 November, 2 of 23 had a lead-match row.
   */
  const unmatched = week([
    { kind: "application", date: "2026-12-01", employer: "Zq Hotels", match_id: "m1" },
    { kind: "application", date: "2026-12-02", employer: "Zq Foods", match_id: null },
  ]);
  const resolvable = weeklyText(unmatched, ZQ);
  is("a week it cannot number is not numbered", resolvable.items.length, 0);
  has("and names the places instead", resolvable.body, "You applied to Zq Hotels and Zq Foods this week.");
  hasnt("with no invitation to answer by number", resolvable.body, "Reply with the number");
  is("every listed item names its match", numberedList(three).every((i) => i.match_id), true);

  const four = week([
    { kind: "application", date: "2026-12-01", employer: "Zq A", match_id: null },
    { kind: "application", date: "2026-12-02", employer: "Zq B", match_id: null },
    { kind: "application", date: "2026-12-03", employer: "Zq C", match_id: null },
    { kind: "application", date: "2026-12-04", employer: "Zq D", match_id: null },
  ]);
  has(
    "three places are named and the rest counted",
    weeklyText(four, ZQ).body,
    "You applied to Zq A, Zq B, Zq C and 1 more place this week.",
  );
  has(
    "a contact still hears a count rather than the places",
    weeklyText(four, { ...ZQ, contactFirst: "Zq Bbb" }).body,
    "Zq applied for 4 jobs this week.",
  );

  const theirs = weeklyText(three, { ...ZQ, contactFirst: "Zq Bbb" });
  is("a contact's copy writes no list", theirs.items.length, 0);
  has("and counts instead", theirs.body, "Zq applied for 3 jobs this week.");
  hasnt("naming no employer", theirs.body, "Zq Foods");
  hasnt("and inviting no numbered reply", theirs.body, "Reply with the number");
  has("a contact's copy says who it is about", theirs.body, "Here is this week about Zq, from Zion");
}

console.log("\n── the list is capped, and labels are cut ──────────────");
{
  const many = week(
    Array.from({ length: 25 }, (_, n) => ({
      kind: "application",
      date: "2026-12-01",
      employer: `Zq Employer ${String(n).padStart(2, "0")}`,
      match_id: `m${n}`,
    })),
  );
  is("twenty is the most that are listed", numberedList(many).length, 20);
  is("a long employer is cut to thirty", cutTo("Zq Employer With A Very Long Name Indeed", 30).length, 30);
  is("and says it was cut", cutTo("Zq Employer With A Very Long Name Indeed", 30).endsWith("..."), true);
  is("a short one is left alone", cutTo("Zq Foods", 30), "Zq Foods");
}

console.log("\n── the lines, and how many ─────────────────────────────");
{
  const busy = week([
    { kind: "application", date: "2026-12-01", employer: "Zq Hotels", match_id: "m1" },
    { kind: "interview", date: "2026-12-02" },
    { kind: "placement", date: "2026-12-03", employer: "Zq Foods" },
    { kind: "appointment", date: "2026-12-04" },
    { kind: "meeting", date: "2026-12-04" },
    { kind: "coaching", date: "2026-12-05" },
  ]);
  const text = weeklyText(busy, { ...ZQ, nextInterview: "2026-12-10", nextAppointment: "2026-12-11T19:30:00Z" });
  const lines = text.body.split("\n");
  // The opening, the closing, and the list's own two lines are not among the
  // five: the cap is on the facts.
  is("a busy week is capped", lines.length <= MOST_LINES + 4, true);
  has("the opening greets them", text.body, "Hi Zq. Here is your week from Zion.");
  has("an interview held is said", text.body, "You had an interview.");
  has("a start in the week names the employer", text.body, "You started at Zq Foods on");

  const next = weeklyText(week([{ kind: "appointment", date: "2026-12-01" }]), {
    ...ZQ,
    nextInterview: "2026-12-10",
    nextAppointment: "2026-12-11T19:30:00Z",
  });
  has("an interview coming up is said", next.body, "You have an interview on");
  has("and the next appointment", next.body, "Your next appointment with us is");
  const theirs = weeklyText(week([{ kind: "appointment", date: "2026-12-01" }]), {
    ...ZQ,
    contactFirst: "Zq Bbb",
    nextAppointment: "2026-12-11T19:30:00Z",
  });
  has("a contact hears whose appointment it is", theirs.body, "Zq's next appointment with us is");

  // A job outcome is the counselor report's language and is deliberately not
  // a line. The decision is the assertion: if somebody makes it one, this
  // fails and they have to choose the wording on purpose.
  const outcome = weeklyText(
    week([{ kind: "job_outcome", employer: "Zq Foods", text: "Declined Application - Zq Foods, December 4" }]),
    ZQ,
  );
  hasnt("a job outcome does not carry the report's words", outcome.body, "Declined");
  has("it names the employer and leaves the rest", outcome.body, "We heard back from Zq Foods");
  const outcomes = weeklyText(
    week([
      { kind: "job_outcome", employer: "Zq Foods" },
      { kind: "job_outcome", employer: "Zq Hotels" },
    ]),
    ZQ,
  );
  has("and counts them where there are several", outcomes.body, "We heard back from 2 of the places you applied.");
}

console.log("\n── GSM-safe ────────────────────────────────────────────");
{
  is("a curly quote is straightened", smsPlain("‘a’"), "'a'");
  is("a dash is plain", smsPlain("a—b"), "a-b");
  is("an ellipsis is three dots", smsPlain("a…"), "a...");
  is("anything else is dropped", smsPlain("aéb"), "ab");
  is("but a newline survives", smsPlain("a\nb"), "a\nb");
  const body = weeklyText(week([{ kind: "application", employer: "Zq — Foods", match_id: "m1" }]), ZQ).body;
  hasnt("and the body is swept", body, "—");
}

console.log("\n── who gets one at all ─────────────────────────────────");
{
  is("an active client does", mayDraft({ status: "Active", closed: false }), true);
  for (const status of ["On hold", "Inactive", "Closed", ""]) {
    is(`a ${status || "blank"} status does not`, mayDraft({ status, closed: false }), false);
  }
  is("and neither does a closure on the record", mayDraft({ status: "Active", closed: true }), false);
}

console.log("\n── the drafting reads the renderer ─────────────────────");
{
  const draft = readFileSync("lib/draft-week.ts", "utf8");
  is("the sweep renders with weeklyText", /weeklyText\(/.test(draft), true);
  is("asks the gate before drafting", /mayDraft\(/.test(draft), true);
  is("reads the closure over the whole history", /"Closed", "Reactivated"/.test(draft), true);
  is(
    "and writes the items from the render that made the body",
    /own\.items\.map/.test(draft),
    true,
  );
  const route = readFileSync("app/api/cron/week/route.ts", "utf8");
  is("the Friday sweep calls it", /draftWeeklyUpdates\(/.test(route), true);
  is(
    "and no longer asks the database to draft",
    /rpc\(\s*"draft_weekly_updates"/.test(route),
    false,
  );
  const button = readFileSync("app/(app)/messages/weekly-updates/actions.ts", "utf8");
  is("the button calls it too", /draftWeeklyUpdates\(/.test(button), true);
  is("and not the old function", /rpc\(\s*"draft_weekly_updates"/.test(button), false);
}

console.log(
  bad === 0 ? "\n--- THE FRIDAY TEXT VERIFIED ---\n" : `\n--- ${bad} FAULTS IN THE FRIDAY TEXT ---\n`,
);
process.exit(bad === 0 ? 0 : 1);
