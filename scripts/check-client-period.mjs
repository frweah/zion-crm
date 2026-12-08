/**
 * The assembly layer, and who each part of the record is for.
 *
 *   node --experimental-strip-types scripts/check-client-period.mjs
 *   (also runs before every build)
 *
 * Three surfaces read one classifier - the Friday client text, the Monday
 * weekly report and the monthly counselor report - and the whole value of
 * doing it that way is that what may be said to a client cannot drift from
 * what may be said to a counselor. Nothing here throws when it drifts. A
 * report with a staff member's shorthand in it reads exactly like a good one,
 * and a client text that says "we noticed you did not reply to us" is a
 * perfectly valid text message.
 *
 * So four kinds of thing are asked, and none of them is "does the code have a
 * line that looks like the rule":
 *
 * **The classification itself**, by running it. Every contact method on the
 * practice's own file, every note type and every category go through
 * `audienceForContact` and `audienceForNote`, and what is asserted is the
 * answer rather than the shape of the function.
 *
 * **That nothing can be promoted.** `collapse` keeps the narrower of two
 * audiences and `forAudience` admits nothing wider than it was asked for.
 * Both are one conditional, both have no error case, and both are the whole
 * gate.
 *
 * **That the free-text columns are not even read.** The owner's amendment of
 * 7 December 2026: no free-text note body is auto-included and no AI call is
 * made over client data. The strongest form of that is not a renderer that
 * declines to print a note body, it is an assembler that never selects one -
 * so the select lists in lib/client-period.ts are read here, and a `text`,
 * `body`, `subject`, `topic`, `outcome` or `transcript` appearing in one is a
 * failure whatever the renderer does with it.
 *
 * **That the two halves of the end-of-day rule agree.** The dashboard asks
 * the view and the assembler reads the same view, and a dashboard that
 * flagged a row the assembler had quietly kept would send somebody looking
 * for work that was never missing.
 */
import { readFileSync } from "node:fs";
import {
  ADMIN_CONTACT_METHODS,
  AUDIENCES,
  CLIENT_NOTE_TYPES,
  COUNSELOR_CATEGORIES,
  COUNSELOR_NOTE_TYPES,
  ITEM_KINDS,
  NARRATIVE_CONTACT_METHODS,
  NEEDS_READING_NOTE_TYPE,
  NOTE_IS_FOR,
  PERSONAL_CATEGORY,
  audienceAdmits,
  audienceForContact,
  audienceForNote,
  collapse,
  dedupeKey,
  forAudience,
  hoursAreService,
  applicationNeedsAnEmployer,
  isStanding,
  offers,
  sentenceFor,
  taskIsTheSystemTalking,
} from "../lib/period-shape.ts";

const root = new URL("../", import.meta.url);
const src = (p) => readFileSync(new URL(p, root), "utf8");

/**
 * A file with its comments taken out.
 *
 * The house style here is long comments explaining why, and this file's
 * subject is a layer whose comments have to be able to say "no note body is
 * selected" and "this replaces the withheld counter". Asking the raw source
 * whether it mentions `withheld` fails on the sentence that says it does not,
 * which is precisely the fault CLAUDE.md names twice: a question asked merely
 * near the rule. So the comments go before the code is asked.
 *
 * `countsSelects` below is this function's own assertion. A stripper that
 * ate the file would make every question here pass.
 */
const codeOf = (text) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .split("\n")
    .map((line) => line.replace(/(^|[^:"'`\\])\/\/.*$/, "$1"))
    .join("\n");
const problems = [];
const fail = (why) => problems.push(why);
const ok = (what) => console.log(`  ok  ${what}`);

const item = (over = {}) => ({
  source: "notes",
  date: "2026-11-30",
  kind: "meeting",
  text: "Meeting on November 30",
  service: null,
  audience: "counselor",
  standing: false,
  offered: false,
  ...over,
});

// ── the contact log's admin marker ────────────────────────────
console.log("the contact log, by method");
{
  const both = ADMIN_CONTACT_METHODS.filter((m) => NARRATIVE_CONTACT_METHODS.includes(m));
  if (both.length) {
    fail(`${both.join(", ")} is on both the admin and the narrative list, so the answer depends on which is read first`);
  } else {
    ok(`${ADMIN_CONTACT_METHODS.length} admin methods and ${NARRATIVE_CONTACT_METHODS.length} narrative ones, and no method on both`);
  }

  const leaked = ADMIN_CONTACT_METHODS.filter((m) => audienceForContact(m).audience !== null);
  if (leaked.length) {
    fail(`${leaked.join(", ")} is an administrative method and is still a narrative source`);
  } else {
    ok("no administrative method is a narrative source — the end-of-day report reaches no report");
  }

  // The one that matters most, named rather than counted: 449 of 557 rows.
  if (audienceForContact("End of day report").audience !== null) {
    fail("the end-of-day report is a narrative source, which is four fifths of the contact log");
  } else {
    ok("'End of day report' is excluded by name");
  }

  const wrong = NARRATIVE_CONTACT_METHODS.filter((m) => {
    const { audience, needsReading } = audienceForContact(m);
    return audience === null || needsReading;
  });
  if (wrong.length) {
    fail(`${wrong.join(", ")} is on the narrative list and is not classified`);
  } else {
    ok("every narrative method has an audience and needs nobody to read it first");
  }

  // Only the client's own appointment reaches the client.
  const toClient = NARRATIVE_CONTACT_METHODS.filter((m) => audienceForContact(m).audience === "client");
  if (toClient.join(",") !== "Appointment") {
    fail(`the contact methods a client is told about are ${toClient.join(", ") || "none"}, not their own appointment alone`);
  } else {
    ok("of the contact log, only an appointment is the client's own business");
  }

  const unknown = audienceForContact("Something the system started writing in March");
  if (!unknown.needsReading || unknown.audience === "client") {
    fail("a contact method this classifier has not heard of is used without anybody reading it");
  } else {
    ok("an unknown method goes to a person to read, never into a client's text");
  }
}

// ── the notes ─────────────────────────────────────────────────
console.log("");
console.log("the notes, by category and type");
{
  // Personal first, and over everything. Asked of every type there is,
  // because the fault to prevent is a client-facing type overriding it.
  const promoted = [...CLIENT_NOTE_TYPES, ...COUNSELOR_NOTE_TYPES, NEEDS_READING_NOTE_TYPE, ""]
    .filter((type) => audienceForNote({ category: PERSONAL_CATEGORY, type }).audience !== "internal");
  if (promoted.length) {
    fail(`a Personal note of type ${promoted.map((t) => t || "(none)").join(", ")} is not internal`);
  } else {
    ok("a Personal note is internal whatever its type says");
  }

  const service = COUNSELOR_CATEGORIES.filter(
    (category) => audienceForNote({ category, type: "Coaching session" }).audience === "internal",
  );
  if (service.length) {
    fail(`${service.join(", ")} is a service category and is classified internal`);
  } else {
    ok(`all ${COUNSELOR_CATEGORIES.length} service categories reach the counselor`);
  }

  const notClient = CLIENT_NOTE_TYPES.filter(
    (type) => audienceForNote({ category: "Job coaching", type }).audience !== "client",
  );
  if (notClient.length) {
    fail(`${notClient.join(", ")} is a client-facing note type and is not classified client`);
  } else {
    ok(`${CLIENT_NOTE_TYPES.length} note types are the client's own business`);
  }

  const tooWide = COUNSELOR_NOTE_TYPES.filter(
    (type) => audienceForNote({ category: "Job development", type }).audience === "client",
  );
  if (tooWide.length) {
    fail(`${tooWide.join(", ")} is service-delivery detail and would reach a client's text`);
  } else {
    ok("employer and counselor contact stay with the counselor");
  }

  /**
   * The four roles, in two files.
   *
   * `lib/report-period.ts` has held them since the first monthly report and
   * reaches the database; this classifier holds a copy so that a check and a
   * script can load it without one. Two copies of a rule in two files is a
   * rule that drifts, so they are compared rather than trusted - the same way
   * the service-family map in TypeScript is compared with the one in SQL.
   */
  const declared = src("lib/report-period.ts").match(
    /REPORT_ROLES = \[([^\]]*)\]/,
  );
  const theirs = declared
    ? declared[1].split(",").map((r) => r.trim().replace(/^"|"$/g, "")).filter(Boolean)
    : [];
  if (!declared) {
    fail("REPORT_ROLES could not be read out of lib/report-period.ts, so the two copies cannot be compared");
  } else if (theirs.join(",") !== NOTE_IS_FOR.join(",")) {
    fail(`the note roles are ${NOTE_IS_FOR.join(", ")} here and ${theirs.join(", ")} in lib/report-period.ts`);
  } else {
    ok(`the ${NOTE_IS_FOR.length} roles an ordinary note is visible to match lib/report-period.ts`);
  }

  /**
   * And that the roles are not the gate.
   *
   * 440 of 1,082 notes are narrowed below those four, and `visible_roles`
   * records which screen wrote the note rather than a decision about
   * sensitivity: 272 come from the job board, 131 from the Reports screen.
   * The old gate therefore called two fifths of the record held back. Putting
   * that conditional back is a one-line change in the assembly layer, so the
   * absence of it is asserted rather than assumed.
   */
  const assembler = codeOf(src("lib/client-period.ts"));
  if (/visible_roles/.test(assembler)) {
    fail("the assembly layer reads visible_roles, which records which screen wrote the note and would call two fifths of the record held back");
  } else {
    ok("the assembly layer does not use a note's roles as the audience gate");
  }
  if (audienceForNote({ category: "Job search", type: "Application submitted" }).audience !== "client") {
    fail("a job-board note is not the client's own business, and 272 of the practice's notes were written from that screen");
  } else {
    ok("a note written from the job board is still the client's own business");
  }

  const general = audienceForNote({ category: "General progress", type: NEEDS_READING_NOTE_TYPE });
  if (!general.needsReading) {
    fail("a General note is classified without a person reading it, and it is the catch-all");
  } else {
    ok("a General note is offered to a person, never classified for them");
  }

  if (!audienceForNote({ category: "General progress", type: "A type added next March" }).needsReading) {
    fail("a note type this classifier has not heard of is used without anybody reading it");
  } else {
    ok("an unknown note type goes to a person to read");
  }
}

// ── nothing is promoted ───────────────────────────────────────
console.log("");
console.log("what cannot be widened");
{
  const admits = [];
  for (const reader of AUDIENCES) {
    if (audienceAdmits(reader, "internal")) admits.push(reader);
  }
  if (admits.length) {
    fail(`an internal item is admitted to ${admits.join(", ")}, and internal means it never leaves the CRM`);
  } else {
    ok("no reader is admitted to an internal item");
  }

  if (audienceAdmits("client", "counselor")) {
    fail("a counselor item is admitted to a client text");
  } else if (!audienceAdmits("counselor", "client")) {
    fail("a client item is not admitted to a counselor report, so the two surfaces would disagree");
  } else {
    ok("client is a subset of counselor, and not the other way round");
  }

  // Two rows of one fact, through two tables, with two audiences.
  const [kept] = collapse([
    item({ source: "contact_log", audience: "counselor" }),
    item({ source: "notes", audience: "client" }),
  ]);
  if (!kept || kept.audience !== "client") {
    fail(`two rows of one fact collapse to ${kept ? kept.audience : "nothing"}, not to the narrower of the two`);
  } else {
    ok("two rows of one fact keep the narrower audience");
  }

  const [internal] = collapse([item({ audience: "counselor" }), item({ audience: "internal" })]);
  if (!internal || internal.audience !== "internal") {
    fail("a fact that is internal through one table is not internal after collapsing");
  } else {
    ok("internal through one table is internal after collapsing");
  }

  const two = collapse([item(), item({ source: "contact_log" })]);
  if (two.length !== 1) {
    fail(`the same date and the same sentence collapse to ${two.length} lines, not one`);
  } else {
    ok("the same fact twice is one line");
  }

  if (dedupeKey(item({ text: "Meeting on November 30" })) !== dedupeKey(item({ text: "  meeting   on November 30 " }))) {
    fail("the dedupe key is not normalized, so spacing decides whether a fact is said twice");
  } else {
    ok("the dedupe key ignores case and spacing");
  }

  const offered = forAudience([item({ offered: true }), item({ text: "Coaching session on November 30" })], "counselor");
  if (offered.some((i) => i.offered)) {
    fail("an offered item is rendered without anybody choosing it, which is the fault this rebuild is fixing");
  } else if (offered.length !== 1) {
    fail(`forAudience returned ${offered.length} items where one was for the counselor`);
  } else {
    ok("an offered item is never rendered — a person chooses it or it does not appear");
  }

  /**
   * An application with no employer is not a line anybody can read.
   *
   * The largest thing the first run of the acceptance tests found: since 1
   * November the practice has recorded 91 applications as notes and 3 on the
   * job board, and a note has no employer column. "Applied to an employer on
   * 4 December" is worse than silence, so those go to the approver.
   */
  const nameless = item({ kind: "application", employer: null, audience: "client", text: "Applied to an employer on December 4" });
  if (!applicationNeedsAnEmployer(nameless)) {
    fail("an application with no employer is treated as a readable line");
  } else if (forAudience([nameless], "client").length) {
    fail("an application with no employer is rendered to a client, and it tells them their week was spent on somebody unnamed");
  } else if (!forAudience([item({ kind: "application", employer: "ZZ Grocery", audience: "client", text: "Applied to ZZ Grocery on December 4" })], "client").length) {
    fail("an application that does name its employer is not rendered either");
  } else {
    ok("an application is rendered only where it names the employer");
  }

  if (!offers([item({ offered: true })]).length) {
    fail("an offered item is not offered to anybody either, so it is a silent exclusion");
  } else if (offers([item({ offered: true, audience: "internal" })]).length) {
    fail("an internal item is offered to the approver, and internal means nobody outside the CRM");
  } else {
    ok("an offered item is put to the approver, unless it is internal");
  }
}

// ── the sentences ─────────────────────────────────────────────
console.log("");
console.log("the fixed sentences");
{
  const empty = ITEM_KINDS.filter(
    (kind) => !sentenceFor({ kind, date: "2026-11-30", employer: "ZZ Test Employer" }),
  );
  if (empty.length) {
    fail(`${empty.join(", ")} has no sentence, so a renderer would print nothing for it`);
  } else {
    ok(`all ${ITEM_KINDS.length} kinds have a sentence`);
  }

  const undef = ITEM_KINDS.filter((kind) =>
    /undefined|null|NaN|Invalid/.test(sentenceFor({ kind, date: "2026-11-30" })),
  );
  if (undef.length) {
    fail(`${undef.join(", ")} prints a missing value into the sentence`);
  } else {
    ok("no sentence prints undefined, null or an invalid date when a field is missing");
  }

  // The recording rule, which is the owner's amendment in one line: "at most
  // 'call on <date>'. Transcripts and audio never leave the record."
  const call = sentenceFor({ kind: "call", date: "2026-11-30" });
  if (call !== "Call on November 30") {
    fail(`a confirmed recording says "${call}", and the ruling is at most "call on <date>"`);
  } else {
    ok("a confirmed recording says the date and nothing else");
  }

  // An application names the employer, because test 1 asks for exactly that.
  const applied = sentenceFor({
    kind: "application",
    date: "2026-12-03",
    employer: "ZZ Child Care",
    title: "Teacher",
  });
  if (!applied.includes("ZZ Child Care") || !applied.includes("December 3")) {
    fail(`an application says "${applied}", and a client's own text names the employer and the date`);
  } else {
    ok("an application names the employer and the date");
  }

  // A date is read in the practice's time zone. 1 December at noon UTC is 1
  // December in Utah; midnight UTC would be 30 November.
  if (sentenceFor({ kind: "appointment", date: "2026-12-01" }) !== "Appointment on December 1") {
    fail("a date is printed in the machine's time zone, so half the practice's dates are a day out");
  } else {
    ok("a date is printed in the practice's own time zone");
  }
}

// ── what the assembler does not read ──────────────────────────
console.log("");
console.log("what the assembly layer reads");
{
  const whole = src("lib/client-period.ts");
  const period = codeOf(whole);

  // The stripper's own assertion. Every question below is asked of `period`,
  // so a stripper that returned nothing would make all of them pass.
  const countsSelects = (period.match(/\.select\(/g) ?? []).length;
  if (countsSelects < 8) {
    fail(`the comment stripper left ${countsSelects} select calls, so the questions below are being asked of the wrong text`);
  } else if (/no note body/.test(period)) {
    fail("the comment stripper left the comments in, so a question about the code is a question about the prose");
  } else {
    ok(`the comments are out and ${countsSelects} select calls are still there`);
  }

  /**
   * The select lists, and nothing else.
   *
   * Asked of `.select("…")` rather than of the whole file, because the file
   * has to be able to say the word "text" in a comment explaining why it does
   * not read one - and a check that reads the comments is a check that is
   * turned off by rewording them. This is the question asked merely near the
   * rule that CLAUDE.md warns about twice, and the near version would be
   * `period.includes("text")`.
   */
  const selects = [...period.matchAll(/\.select\(\s*\n?\s*"([^"]*)"/g)].map((m) => m[1]);
  if (selects.length < 8) {
    fail(`only ${selects.length} select lists were found in the assembly layer, so this check is reading the wrong thing`);
  } else {
    ok(`${selects.length} select lists read`);
  }

  // `notes` is a column on lead_matches and placements as well as a table.
  const freeText = ["text", "body", "subject", "topic", "outcome", "transcript", "turns", "summary", "notes", "description", "title"];
  const allowed = { title: ["client_job_history", "client_application_status", "placements"] };
  const offenders = [];
  const opensANote = [];
  for (const list of selects) {
    const columns = list.split(",").map((c) => c.trim());
    if (columns.includes("text")) opensANote.push(list);
    for (const column of columns) {
      if (!freeText.includes(column)) continue;
      // `title` is a job title and a placement's role, which are the
      // employer's words rather than the practice's, and test 1 asks for one
      // by name. `text` is the application template, held to the four rules
      // below. Every other free-text column is a failure wherever it is.
      if (allowed[column] || column === "text") continue;
      offenders.push(column);
    }
  }
  if (offenders.length) {
    fail(`the assembly layer selects ${[...new Set(offenders)].join(", ")} — staff writing is one renderer away from a counselor`);
  } else {
    ok("no message body, mail subject, contact topic or transcript is selected at all");
  }

  /**
   * The one read that opens a note, held to being the one read that opens a
   * note.
   *
   * The owner chose on 7 December 2026 to parse the application template
   * rather than lose 91 of 94 applications, so "no free-text column is read"
   * stopped being true and had to be replaced by something stronger than a
   * promise: exactly one select may name `text`, it may only be the
   * `Application submitted` read, and the value it returns may reach nothing
   * but the parser. Each of the three is a separate question, because each
   * fails on its own - a second read, a widened filter, or one line that
   * puts `n.text` into a sentence.
   */
  if (opensANote.length !== 1) {
    fail(`${opensANote.length} select lists name text, and exactly one - the application template - may`);
  } else if (!/\.eq\(\s*"type",\s*"Application submitted"\s*\)/.test(period)) {
    fail("the read that opens a note is not filtered to the application template");
  } else {
    ok("one select names text, and it is the application template");
  }

  const usesTheBody = [...period.matchAll(/\bn\.text\b/g)].length;
  const toTheParser = [...period.matchAll(/parseApplicationNote\(\s*n\.text\s*\)/g)].length;
  if (usesTheBody !== 1 || toTheParser !== 1) {
    fail(`the note body is used ${usesTheBody} times and reaches the parser ${toTheParser} times — it may only reach the parser`);
  } else {
    ok("the note body reaches the parser and nothing else");
  }

  // The parser's own output, which is the other half: a block carries four
  // labelled fields, and `put` is handed them by name rather than spread, so
  // a fifth field added to the parser cannot arrive in a sentence unnoticed.
  if (/\.\.\.\s*block\b/.test(period)) {
    fail("a parsed block is spread into an item, so a new field on it reaches a report without anybody deciding to put it there");
  } else {
    ok("a parsed block is read field by field, never spread");
  }

  // The tables that are never a source.
  const banned = ["staff_day_lines", "staff_day_events", "staff_days", "chat_files", "conversations"];
  const read = banned.filter((t) => new RegExp(`\\.from\\(\\s*"${t}"`).test(period));
  if (read.length) {
    fail(`${read.join(", ")} is read by the assembly layer, and the end-of-day report and staff chat are never a source`);
  } else {
    ok("no staff-day table and no staff chat is read");
  }

  // The entered-in-error mark, which is the one filter that keeps an employer
  // a client never applied to out of their own text message (0423).
  if (!/client_job_history[\s\S]{0,400}?is\("in_error_at", null\)/.test(period)) {
    fail("the applications are read without excluding the ones marked as entered in error");
  } else {
    ok("an application marked as entered in error is not an application");
  }

  // A recording that nobody confirmed is not in a report.
  if (!/from\("recordings"\)[\s\S]{0,300}?not\("confirmed_at", "is", null\)/.test(period)) {
    fail("an unconfirmed recording reaches the assembly layer");
  } else {
    ok("only a confirmed recording is read");
  }

  /**
   * An application typed into a note: read out of the template, dated by the
   * template, not counted twice, and never silently lost.
   *
   * Four questions, one per rule, because the branch they describe is where
   * 91 of the practice's last 94 applications come from and each rule fails
   * on its own. The dating one is the easiest to get wrong and the hardest to
   * see: `block.on ?? typed` reads almost identically to `typed`, and the
   * difference is whether an October application turns up in December's
   * first week.
   */
  if (!/for \(const block of parsed\.blocks\)/.test(period)) {
    fail("the application notes are not read block by block, so a note holding five applications contributes one line or none");
  } else if (
    !/const on = block\.on \?\? typed;/.test(period) ||
    !/if \(inRange\(on\)\) \{\s*put\(\{\s*source: "notes",\s*date: on,\s*kind: "application"/.test(period)
  ) {
    // The gate and the line it guards together, not `inRange(on)` anywhere:
    // the same expression is the retention-check filter two hundred lines
    // down, and asking for it loosely passed a tree whose application blocks
    // had no date filter at all. The fault-injection run of 7 December 2026
    // caught that.
    fail("an application is dated by when the note was typed rather than by the template's own date line");
  } else if (
    /const on = block\.on \?\? typed;[\s\S]*?kind: "job_outcome"/.test(period) &&
    /const on = block\.on \?\? typed;[\s\S]*?if \(!inRange\(on\)\) continue;[\s\S]*?kind: "job_outcome"/.test(period)
  ) {
    /**
     * The defect of 8 December 2026, put back as its own question.
     *
     * The outcome used to sit behind a `continue` on the *application's*
     * date, so an outcome read off an employer's portal inside the period
     * was dropped whenever the application was made before it - which is the
     * ordinary case for a week. Six client items went missing from the week
     * of 30 November, three of them one client's entire week: declined by
     * one employer and two background checks, all reported as nothing.
     */
    fail(
      "an outcome is dropped when the application it belongs to falls outside the period, so a decision heard this week about last week's application is reported as nothing",
    );
  } else if (!/onBoard\) continue/.test(period) || !/sameApplicationDay/.test(period)) {
    fail("an application on the board and in a note is counted twice");
  } else if (!/parsed\.unread > 0 \|\| parsed\.form === null[\s\S]{0,300}?offered: true/.test(period)) {
    fail("a note the parser could not read is dropped instead of being offered to the approver");
  } else {
    ok("an application is read out of the template, dated by it, counted once, and offered where it cannot be read");
  }

  // And the withholding rule: no counter, no announcement.
  if (/withheld/.test(period)) {
    fail("the assembly layer still counts withheld items, and a report that announces its redactions is worse than a short one");
  } else {
    ok("nothing counts or announces what was left out");
  }
}

// ── the tasks the system wrote ────────────────────────────────
console.log("");
console.log("the tasks");
{
  if (!taskIsTheSystemTalking({ source_kind: "text_unanswered" })) {
    fail("a text_unanswered task is not recognised as the system talking, and it would read as 'we noticed you did not reply'");
  } else if (!taskIsTheSystemTalking({ system_generated: true })) {
    fail("a task flagged system_generated is not recognised as the system talking");
  } else if (taskIsTheSystemTalking({ source_kind: null, system_generated: false })) {
    fail("a hand-written task is treated as the system talking, so nothing a person did would be offered");
  } else {
    ok("a task is the system talking if either column says so, and a hand-written one is not");
  }

  const period = codeOf(src("lib/client-period.ts"));
  if (!/taskIsTheSystemTalking\(t\)\) continue/.test(period)) {
    fail("the assembly layer does not drop the system's own tasks");
  } else {
    ok("the assembly layer drops the system's own tasks");
  }
}

// ── hours ─────────────────────────────────────────────────────
console.log("");
console.log("hours");
{
  const counted = ["admin", "documentation", "Admin", "DOCUMENTATION"].filter((c) => hoursAreService(c));
  if (counted.length) {
    fail(`${counted.join(", ")} is counted as service time`);
  } else if (!hoursAreService("client_development") || !hoursAreService(null)) {
    fail("service time or uncategorised time is not counted, and 73 sessions have no category at all");
  } else {
    ok("admin and documentation time is not service time, whatever its case; everything else is");
  }
}

// ── standing facts ────────────────────────────────────────────
console.log("");
console.log("standing facts");
{
  if (!isStanding("2026-10-01", "2026-11-01")) {
    fail("a placement that began before the period is not standing, which is how one line was printed six times");
  } else if (isStanding("2026-11-05", "2026-11-01")) {
    fail("a placement that began inside the period is standing, so the hire would never be reported as news");
  } else if (isStanding(null, "2026-11-01")) {
    fail("a fact with no date is standing");
  } else {
    ok("a fact true before the period is standing, and one that happened in it is not");
  }
}

// ── the end-of-day rule, both halves ──────────────────────────
console.log("");
console.log("the end-of-day entries with no note behind them");
{
  /**
   * One implementation, and this is the check that there is only one.
   *
   * The rule was a number of days until 0432, and a number can live in two
   * languages with a check holding them equal. It is now about words - an
   * end-of-day entry is answered by a note that shares one with it - and
   * prebuild has no database, so a second copy in TypeScript would be a
   * second answer nobody could compare. So the assertion inverted: the copy
   * must be *gone*, and the assembler must ask the view.
   */
  const shape = src("lib/period-shape.ts");
  if (/export function endOfDayNeedsANote|export const NOTE_WITHIN_DAYS/.test(shape)) {
    fail(
      "lib/period-shape.ts holds its own end-of-day rule again, so Home and the assembly layer can disagree about whose work went unrecorded",
    );
  } else {
    ok("the rule is not duplicated in TypeScript");
  }

  const period = src("lib/client-period.ts");
  if (!/from\("end_of_day_without_note"\)/.test(period)) {
    fail("the assembly layer does not read the end-of-day view, so its gaps come from somewhere else");
  } else if (/\.from\("notes"\)[\s\S]{0,200}?c\.date - 2/.test(period)) {
    fail("the assembly layer works the end-of-day gaps out for itself as well as reading the view");
  } else {
    ok("the assembly layer asks the view for its gaps");
  }

  // And the rule itself, read out of the migration that holds it.
  const migration = src("supabase/migrations/0432_a_note_nearby_is_not_the_same_as_the_note.sql");
  const window = migration.match(/n\.at between c\.date - (\d+) and c\.date \+ (\d+)/);
  if (!window) {
    fail("the view does not ask for a note within a window of the end-of-day entry");
  } else if (window[1] !== window[2]) {
    fail(`the view allows ${window[1]} days before an entry and ${window[2]} after, so a Friday report about Thursday is judged differently from the reverse`);
  } else {
    ok(`the view looks ${window[1]} days either side of an entry`);
  }

  if (!/note_covers_the_entry\(\s*\n?\s*concat_ws\(' ', c\.topic, c\.outcome\), n\.text\)/.test(migration)) {
    fail(
      "the view asks only whether a note exists nearby, not whether it is about the same work — which is the fault of 8 December 2026: four entries saying a client had been hired were called covered by a note about his monthly report",
    );
  } else if (!/cardinality\(q\.ws\) < 4/.test(migration)) {
    fail("the rule has no floor, so an entry with nothing distinctive in it is flagged as missing work");
  } else if (!/exists \(select 1 from unnest\(q\.ws\) as x where x = any \(q\.ns\)\)/.test(migration)) {
    fail("the rule no longer asks whether one distinctive word is shared");
  } else {
    ok("an entry is answered by a note that shares a word with it, and an entry with nothing in it is not asked about");
  }

  if (!/security_invoker = true/.test(migration)) {
    fail("the view reads as its owner, so it would answer for clients the reader may not see");
  } else if (!/revoke all on public\.end_of_day_without_note from anon, authenticated/.test(migration)) {
    fail("the view arrives writable, which is what Supabase grants every new view");
  } else {
    ok("the view reads as the person reading it, and is not writable");
  }

  // And it is on the screen, for the person who can do something about it.
  const dashboard = src("app/(app)/dashboard/page.tsx");
  if (!/from\("end_of_day_without_note"\)/.test(dashboard)) {
    fail("Home -> Today does not read the end-of-day gaps, so they are a silent exclusion after all");
  } else if (!/isAdmin \? gapQuery : gapQuery\.eq\("staff_id", me\.id\)/.test(dashboard)) {
    fail("Home -> Today shows everybody's end-of-day gaps to everybody, so the line belongs to nobody");
  } else {
    ok("Home -> Today shows somebody their own end-of-day gaps, and Admin all of them");
  }
}

console.log("");
if (problems.length) {
  for (const p of problems) console.error(`  FAILED  ${p}`);
  process.exit(1);
}
console.log("--- ASSEMBLY LAYER VERIFIED ---");
