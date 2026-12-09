/**
 * The Monday weekly report: what is in it, and what is not.
 *
 *   node --experimental-strip-types scripts/check-weekly-report.mjs
 *   (also runs before every build)
 *
 * The weekly has been drafted every Monday for months - 21 rows for the week
 * of 30 November, 20 the week before, not one of them ever confirmed - and
 * what was in them was the practice's own writing, pasted. A note's body
 * behind its type, a contact's topic and outcome, the free-text note on a
 * service entry, somebody's end-of-day description, an email's subject, an
 * Outlook appointment's title. §2 forbids all of it: "`notes` and
 * `contact_log` are internal staff writing and must not be pasted raw into
 * anything a client or counselor reads."
 *
 * Nothing failed while that was true, which is the reason for this file. A
 * report with a staff member's shorthand in it reads exactly like a good one.
 *
 * So the questions are asked by building a week out of made-up items and
 * reading what comes back:
 *
 *   **No prose reaches a line.** The sentence on a line is the one the
 *   assembler built from structured fields. A line carrying the words
 *   somebody typed into a note is the fault, put back below and watched to
 *   fail.
 *
 *   **`internal` reaches no report**, and `client` does - §2 makes one
 *   audience a subset of the other, so a counselor report that dropped the
 *   client items would be missing the applications and the interviews.
 *
 *   **Nothing announces what was left out.** No `withheld`, anywhere.
 *
 *   **Every kind has a line.** Asked of `ITEM_KINDS` rather than of a list
 *   written beside it: a kind with no mapping is drawn as whatever the
 *   default is, which is how the Friday text came to say nothing about a week
 *   holding three job outcomes.
 *
 *   **A service held is a section**, whether or not anything happened under
 *   it, and a line with no service goes to General rather than inventing one.
 *
 *   **The hours are two numbers, not one**: what may be billed, and what was
 *   worked (§4).
 *
 *   **The plan is structured fields only.** A task's title is free text, so
 *   the tasks are counted; an appointment's title is staff-written, so only
 *   its day is printed.
 */
import { readFileSync } from "node:fs";

import { ITEM_KINDS, outcomeOf, sentenceFor, statusSaysSomethingHappened } from "../lib/period-shape.ts";
import { LINE_KIND_FOR, planLines, weekContent } from "../lib/weekly-report.ts";

let bad = 0;
const ok = (label) => console.log(`   OK  ${label}`);
const no = (label, got) => {
  bad += 1;
  console.log(`  BAD  ${label}${got === undefined ? "" : `\n       got: ${JSON.stringify(got)}`}`);
};
const is = (label, got, want) => (got === want ? ok(label) : no(label, got));

/** A week, made up. Synthetic names only: no client reaches this file. */
const week = (items, services = []) => ({
  client_id: "zz-0000",
  from: "2026-11-30",
  to: "2026-12-06",
  items: items.map((i) => ({
    source: i.source ?? "notes",
    date: i.date ?? "2026-12-02",
    kind: i.kind,
    text: i.text ?? "Something happened on December 2",
    service: i.service ?? null,
    audience: i.audience ?? "counselor",
    standing: i.standing ?? false,
    offered: i.offered ?? false,
    employer: i.employer ?? null,
    title: i.title ?? null,
    match_id: i.match_id ?? null,
    hours: i.hours ?? null,
  })),
  services,
  hours: 0,
  gaps: [],
});

const NOTHING_PLANNED = { appointments: [], interviews: [], tasksDue: 0, authsEnding: [] };
const lines = (content) => content.sections.flatMap((s) => s.lines);

/**
 * A file with its comments taken out.
 *
 * Every assertion that reads a source file reads this instead. The house
 * style is long comments explaining why, so the comments in these two files
 * name every column they stopped reading - and a check that greps the file
 * whole finds the words it was written to forbid, in the paragraph explaining
 * that they are gone.
 */
const bare = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const texts = (content) => lines(content).map((l) => l.text);

console.log("\n── no prose reaches a line ─────────────────────────────");
{
  // What a pasted note looked like: the type, then the words. The item's own
  // sentence is what the assembler built, and it is the only thing a line
  // may carry.
  const PROSE = "Meeting — mom called again about the SSI letter, told her";
  const content = weekContent(
    week([{ kind: "meeting", text: "Meeting on December 2", note: PROSE }]),
    [],
    NOTHING_PLANNED,
  );
  is("a line carries the assembler's sentence", texts(content)[0], "Meeting on December 2");
  is(
    "and nothing anybody typed",
    texts(content).some((t) => t.includes("SSI")),
    false,
  );
  /*
   * The builder reads nothing at all: the period, the hours and the plan
   * arrive as arguments, which is what makes the question above answerable
   * without a database.
   */
  const src = bare(readFileSync("lib/weekly-report.ts", "utf8"));
  is("the builder reads no table", /\bfrom\("/.test(src), false);
  const period = bare(readFileSync("lib/report-period.ts", "utf8"));
  for (const table of ["notes", "contact_log", "mail_log", "staff_day_lines", "placements"]) {
    is(`what calls it reads no ${table}`, new RegExp(`from\\("${table}"\\)`).test(period), false);
  }
  is("it reads the assembly layer instead", /assembleClientPeriod\(/.test(period), true);
  /*
   * And where it does still read a table - the hours, and what the coming
   * week holds - it names no prose column. The same rule
   * `check-client-period` holds the assembler to, asked again here because
   * these reads are this file's own.
   */
  for (const column of ["notes", "topic", "outcome", "subject", "description", "title", "text"]) {
    is(
      `no select asks for ${column}`,
      new RegExp(`\\.select\\("[^"]*\\b${column}\\b[^"]*"\\)`).test(period),
      false,
    );
  }
  // And where it does still read a table, it names no prose column - the same
  // rule `check-client-period` holds the assembler to.
  for (const column of ["notes", "topic", "outcome", "subject", "description", "title"]) {
    is(
      `no select asks for ${column}`,
      new RegExp(`\.select\("[^"]*\b${column}\b[^"]*"\)`).test(period),
      false,
    );
  }
}

console.log("\n── a typed status is read, not quoted ──────────────────");
{
  /*
   * The second prose route, found by building last week against production
   * rather than by reading the code.
   *
   * A note-logged application's status is typed, not chosen: the board has
   * seven values and every one of its 548 rows holds one of them, while the
   * status inside a note is whatever somebody wrote. The weekly was printing
   * those words - "For Interview (Hiring Event: 11 December)" reached a
   * counselor report through this classifier's own sentence, which is the
   * thing §2 forbids, arriving by the route §1 opened.
   *
   * The phrases below are the practice's, with the employers and dates
   * changed. Each is a status somebody typed, and what the report may print
   * of it is one of five words.
   */
  const typed = [
    ["For Interview (Hiring Event: December 11, 2026)", "interview"],
    ["Declined Application/Cancelled", "declined"],
    ["Waiting for an employer's reply", "waiting"],
    ["Hired - starts December 15", "hired"],
    ["Client withdrew after the interview", "withdrawn"],
    ["Declined after second round interview", "declined"],
    ["No response", "waiting"],
    ["Applied", "waiting"],
    ["", "waiting"],
    ["Portal says something else entirely", null],
  ];
  for (const [said, want] of typed) {
    is(`"${said || "(empty)"}" reads as ${want ?? "unreadable"}`, outcomeOf(said), want);
  }
  is("a waiting status makes no outcome line", statusSaysSomethingHappened("Waiting for an employer's reply"), false);
  is("and one that happened does", statusSaysSomethingHappened("For Interview (Hiring Event)"), true);

  // The sentence, which is what actually reaches the report.
  const PROSE = "For Interview (Hiring Event: December 11, 2026)";
  const line = sentenceFor({
    kind: "job_outcome",
    date: "2026-12-02",
    employer: "Zq Hospital",
    title: "Custodian",
    status: PROSE,
  });
  is("the sentence says the outcome", line, "Interview - Zq Hospital - Custodian, December 2");
  is(
    "and not a word of what was typed",
    line.includes("Hiring Event") || line.includes("December 11"),
    false,
  );
  is(
    "a status it cannot read says Update",
    sentenceFor({
      kind: "job_outcome",
      date: "2026-12-02",
      employer: "Zq Hospital",
      status: "Portal says something else entirely",
    }),
    "Update - Zq Hospital, December 2",
  );

  // And through the whole builder, which is where it was found.
  const content = weekContent(
    week([{ kind: "job_outcome", date: "2026-12-02", employer: "Zq Hospital", text: sentenceFor({ kind: "job_outcome", date: "2026-12-02", employer: "Zq Hospital", status: PROSE }) }]),
    [],
    NOTHING_PLANNED,
  );
  is(
    "no line in the report carries it",
    texts(content).some((t) => t.includes("Hiring Event")),
    false,
  );
}

console.log("\n── who the report is for ───────────────────────────────");
{
  const content = weekContent(
    week([
      { kind: "application", audience: "client", employer: "Zq Foods", text: "Applied to Zq Foods on December 1" },
      { kind: "meeting", audience: "counselor", text: "Meeting on December 2" },
      { kind: "note", audience: "internal", text: "ZZ internal matter" },
      { kind: "contact", audience: "internal", text: "ZZ housing" },
    ]),
    [],
    NOTHING_PLANNED,
  );
  is("a client item is in a counselor's report", texts(content).includes("Applied to Zq Foods on December 1"), true);
  is("a counselor item is too", texts(content).includes("Meeting on December 2"), true);
  is(
    "an internal item is not",
    texts(content).some((t) => t.includes("ZZ")),
    false,
  );
  is("and nothing says one was left out", "withheld" in content, false);

  // An offer is something a person is asked about before it goes in, and an
  // application with no employer to name is not printed anywhere.
  const held = weekContent(
    week([
      { kind: "contact", offered: true, text: "Contact on December 3" },
      { kind: "application", employer: null, text: "Applied to an employer on December 4" },
    ]),
    [],
    NOTHING_PLANNED,
  );
  is("an offer nobody has read is not a line", lines(held).length, 0);
}

console.log("\n── nothing announces its own redactions ────────────────");
{
  const shape = readFileSync("lib/report-shape.ts", "utf8");
  is("the content shape has no withheld", /withheld\??:/.test(shape), false);
  const card = readFileSync("app/(app)/clients/[id]/reports/week-card.tsx", "utf8");
  is("the week card does not count them", /withheld/.test(card), false);
  is("nor say they were held back", /held back/.test(card), false);
  const text = readFileSync("lib/report-text.ts", "utf8");
  is("and neither does the rendered report", /content\.withheld/.test(text), false);
  const drafts = readFileSync("lib/report-drafts.ts", "utf8");
  is("nor the month it adds up to", /withheld/.test(drafts), false);
}

console.log("\n── every kind has a line ───────────────────────────────");
{
  for (const kind of ITEM_KINDS) {
    is(`a ${kind} is drawn as something`, Boolean(LINE_KIND_FOR[kind]), true);
    const content = weekContent(
      week([{ kind, employer: "Zq Foods", text: `A ${kind} on December 2` }]),
      [],
      NOTHING_PLANNED,
    );
    is(`and a week of one ${kind} has a line`, lines(content).length, 1);
  }
}

console.log("\n── sections ────────────────────────────────────────────");
{
  const services = [
    { service: "Job Coaching", family: "coaching", standing: true, number: null },
    { service: "Job Development", family: "development", standing: false, number: null },
  ];
  const content = weekContent(week([], services), [], NOTHING_PLANNED);
  is("a service held is a section with nothing in it", content.sections.length, 2);
  is("in the order the work happens", content.sections[0].service, "Job Development");
  is("and the later one after it", content.sections[1].service, "Job Coaching");
  is("General is not there when nothing is in it", content.sections.some((s) => s.service === "General"), false);

  const mixed = weekContent(
    week(
      [
        { kind: "meeting", service: "Job Coaching", text: "Meeting on December 2" },
        { kind: "contact", service: null, text: "Contact on December 3" },
      ],
      services,
    ),
    [],
    NOTHING_PLANNED,
  );
  const general = mixed.sections.find((s) => s.service === "General");
  is("a line with no service goes to General", general?.lines.length, 1);
  is("and one with a service goes under it", mixed.sections.find((s) => s.service === "Job Coaching")?.lines.length, 1);
  // §5, test 4: a line never invents a grouping it was not authorized under.
  const unheld = weekContent(
    week([{ kind: "coaching", service: "Job Coaching", text: "Coaching session on December 2" }], []),
    [],
    NOTHING_PLANNED,
  );
  is("a service nobody holds is not made into a section", unheld.sections.length, 1);
  is("the line lands in General instead", unheld.sections[0].service, "General");
}

console.log("\n── where things stand, and when they happened ──────────");
{
  const content = weekContent(
    week([{ kind: "placement", standing: true, date: "2026-12-06", text: "Employed at Zq Foods since 16 September" }]),
    [],
    NOTHING_PLANNED,
  );
  is("a standing line is marked as one", lines(content)[0].standing, true);
  const event = weekContent(
    week([{ kind: "placement", date: "2026-12-02", text: "Started at Zq Foods on December 2" }]),
    [],
    NOTHING_PLANNED,
  );
  is("and something that happened is not", lines(event)[0].standing, undefined);
  const card = readFileSync("app/(app)/clients/[id]/reports/week-card.tsx", "utf8");
  is("the card prints no date on a standing line", /l\.standing \? "As at"/.test(card), true);
}

console.log("\n── the hours are two numbers ───────────────────────────");
{
  const content = weekContent(
    { ...week([]), hours: 7.5 },
    [
      { on: "2026-12-01", service: null, hours: 2, nonBillable: false },
      { on: "2026-12-02", service: null, hours: 1.5, nonBillable: false },
      { on: "2026-12-03", service: null, hours: 4, nonBillable: true },
    ],
    NOTHING_PLANNED,
  );
  is("the billable total adds up the billable ones", content.hours, 3.5);
  is("a non-billable entry is a line with no hours on it", lines(content)[2].hours, 0);
  is("and says so", lines(content)[2].text, "Service visit (non-billable)");
  is("what was worked is carried beside it", content.worked, 7.5);
  /*
   * The figure is in the field and not in the sentence (§5).
   *
   * The line said "2 hr", which put the hours into the text - and the
   * monthly report renders the same text while §5 keeps hours out of it. The
   * week card prints the number beside the sentence, because a staff screen
   * may.
   */
  is("an hours line says what happened", lines(content)[0].text, "Service visit");
  is("and carries the figure in its own field", lines(content)[0].hours, 2);
  is(
    "the card prints the figure beside the sentence",
    /l\.hours \? <span className="lock"> \{l\.hours\} hr<\/span>/.test(
      readFileSync("app/(app)/clients/[id]/reports/week-card.tsx", "utf8"),
    ),
    true,
  );

  /*
   * And a week with nothing recorded prints no number at all.
   *
   * `service_entries` has never held a row and all 128 work sessions are
   * clocked without a client, so every weekly in the database would say
   * "0 hr billable" - a zero that reads as a measurement of a week nobody
   * measured.
   */
  const card = readFileSync("app/(app)/clients/[id]/reports/week-card.tsx", "utf8");
  is("the card prints hours only where there are some", /hours > 0 \|\| worked > 0/.test(card), true);
}

console.log("\n── what the coming week holds ──────────────────────────");
{
  const said = planLines({
    appointments: ["2026-12-09"],
    interviews: [{ on: "2026-12-10", employer: "Zq Foods" }, { on: "2026-12-11", employer: null }],
    tasksDue: 2,
    authsEnding: [{ on: "2026-12-12", service: "Job Coaching" }],
  });
  is("an appointment is a day and nothing else", said[0], "Appointment on Dec 9");
  is("an interview names the employer", said[1], "Interview with Zq Foods on Dec 10");
  is("and says nothing where there is none", said[2], "Interview on Dec 11");
  is("an authorization running out is worth saying", said[3], "Job Coaching authorization ends Dec 12");
  is("and the tasks are counted, never quoted", said[4], "2 tasks due");
  is("one task reads as one", planLines({ ...NOTHING_PLANNED, tasksDue: 1 })[0], "1 task due");
  is("a quiet week plans nothing", planLines(NOTHING_PLANNED).length, 0);

  // A task's title and an appointment's title are free text, and the
  // select-list loop above asks that of every read this file makes - which
  // is a stronger question than asking it of these two.
  const reads = bare(readFileSync("lib/report-period.ts", "utf8"));
  is("the tasks are read for nothing but their count", /from\("tasks"\)[\s\S]{0,80}select\("id"\)/.test(reads), true);
  is(
    "and an appointment for nothing but its day",
    /from\("calendar_events"\)[\s\S]{0,80}select\("starts_at"\)/.test(reads),
    true,
  );
}

console.log("\n── the end-of-day gaps are not dropped ─────────────────");
{
  const content = weekContent(
    { ...week([]), gaps: [{ date: "2026-12-02" }, { date: "2026-12-04" }] },
    [],
    NOTHING_PLANNED,
  );
  is("a week carries its gaps", content.gaps?.length, 2);
  const card = readFileSync("app/(app)/clients/[id]/reports/week-card.tsx", "utf8");
  is("and the card says how many", /no note on the\s*\n?\s*record/.test(card), true);
}

console.log(
  bad === 0 ? "\n--- THE WEEKLY REPORT VERIFIED ---\n" : `\n--- ${bad} FAULTS IN THE WEEKLY REPORT ---\n`,
);
process.exit(bad === 0 ? 0 : 1);
