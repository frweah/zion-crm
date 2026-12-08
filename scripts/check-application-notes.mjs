/**
 * The parser that reads an application out of the note it was typed into.
 *
 * Run as `node --experimental-strip-types scripts/check-application-notes.mjs`
 * because it imports `lib/application-notes.ts`, which has no imports of its
 * own so that this can run its rules rather than grep for them.
 *
 * **What this is protecting.** `lib/application-notes.ts` is the only place
 * in the codebase that opens a note body, and the owner's amendment of 7
 * December 2026 says no free-text note body is auto-included. The two are
 * reconciled by the template being a form rather than prose, and that
 * reconciliation holds only as long as four guards do: the note has to look
 * like the template, a block has to carry a title and an employer inside a
 * sane length, the date comes from the template's own line, and anything
 * unreadable is counted rather than skipped. Each is asked here, with the
 * fault put back by `fault-application-notes.mjs`.
 *
 * **Every piece of text below is made up.** Employers are ZZ and ZQ names,
 * the fixture convention, and no line of it came off a client's record - the
 * practice's own notes stay in the practice's database. The shapes are real:
 * the basis prefix, the bar, the bracketed address, `Job ID:`, `Salary:`,
 * `Status: *`.
 */
import { readFileSync } from "node:fs";
import {
  EMPLOYER_LIMIT,
  FORM_LABELS,
  TITLE_LIMIT,
  dateLine,
  employerAndRole,
  formOf,
  jobLine,
  looksLikeAJobLine,
  parseApplicationNote,
  statusLine,
} from "../lib/application-notes.ts";
import {
  NOTE_TYPED_EARLIER_DAYS,
  NOTE_TYPED_LATER_DAYS,
  SAME_APPLICATION_DAYS,
  sameApplicationDay,
  shiftDay,
  statusSaysSomethingHappened,
} from "../lib/period-shape.ts";

const root = new URL("../", import.meta.url);
const src = (p) => readFileSync(new URL(p, root), "utf8");
const problems = [];
const fail = (why) => problems.push(why);
const ok = (what) => console.log(`  ok  ${what}`);

/**
 * A note in the practice's job-board paste, with made-up employers.
 *
 * The line shape is the stored one, bar-separated, which is the thing the
 * first version of the parser got wrong: it read 2 of the 139 applications on
 * file because it expected the job id and the salary on lines of their own.
 * So this fixture is copied from the shape of the stored text and not from
 * how the paste looks on a screen.
 */
const PASTE = [
  "December 03, 2026",
  "-FULL-TIME - Child Care Teacher | ZZ Horizons - (455 S 500 E, Salt Lake City, UT, US) | Job ID: JR-147246 | Salary: $16.10 - $21.70/hr",
  "Status: Waiting",
  "-PART-TIME - Cart Clerk | ZQ Foods - (South Jordan, UT, US) | Job ID: 88213 | Salary: Not specified",
  "Status: *Declined Application",
  "November 24, 2026",
  "-SEASONAL - Sanitation Associate | ZZ Produce | Job ID: 4 | Salary: Not specified",
  "Status: Interview scheduled",
].join("\n");

/** And the typed form, six of the ninety-one. */
const TYPED = [
  "Employer and role:",
  "ZZ Logistics & Forklift Operator",
  "How it was submitted:",
  "Company Website",
  "Who followed up, and when they will:",
].join("\n");

console.log("");
console.log("the job-board paste");
{
  const parsed = parseApplicationNote(PASTE);

  if (parsed.form !== "paste") {
    fail(`the practice's own paste is read as ${parsed.form}`);
  } else if (parsed.blocks.length !== 3) {
    fail(`${parsed.blocks.length} of 3 applications were read out of the paste`);
  } else if (parsed.unread !== 0) {
    fail(`${parsed.unread} lines of the paste could not be read`);
  } else {
    ok("three applications out of one note, nothing unread");
  }

  const [first, second, third] = parsed.blocks;

  // The employer and the title, with the basis and the address taken off.
  if (first?.employer !== "ZZ Horizons" || first?.title !== "Child Care Teacher") {
    fail(`the first application reads employer "${first?.employer}" and title "${first?.title}"`);
  } else {
    ok("the employer loses its bracketed address and the title loses its FULL-TIME prefix");
  }

  // An employer with no address at all.
  if (third?.employer !== "ZZ Produce" || third?.title !== "Sanitation Associate") {
    fail(`an application with no address reads employer "${third?.employer}"`);
  } else {
    ok("an employer with no address is read whole");
  }

  /**
   * The date, which is the one that matters most.
   *
   * The block's own date line, and the second date line re-dating what comes
   * under it. A note typed on 7 December holding an 8 October application is
   * the case this exists for: dated by the note, that application turns up in
   * December's first week, in a text message to the client.
   */
  if (first?.on !== "2026-12-03" || second?.on !== "2026-12-03") {
    fail(`the blocks under one date line read ${first?.on} and ${second?.on}, not 2026-12-03`);
  } else if (third?.on !== "2026-11-24") {
    fail(`a second date line does not re-date what follows it: ${third?.on}`);
  } else {
    ok("every block is dated by the paste's own date line, and a second line re-dates what follows");
  }

  // The status, attached to the block above it.
  if (first?.status !== "Waiting") {
    fail(`the first application's status reads "${first?.status}"`);
  } else if (second?.status !== "Declined Application") {
    fail(`a status line's leading asterisk survives: "${second?.status}"`);
  } else {
    ok("a status attaches to the block above it, and loses its asterisk");
  }

  // And a status line with no block above it attaches to nothing.
  const orphan = parseApplicationNote(["Status: Hired", "December 03, 2026", "Job ID: 1"].join("\n"));
  if (orphan.blocks.length !== 0) {
    fail("a status line with no application above it invented one");
  } else {
    ok("a status with no application above it attaches to nothing");
  }
}

console.log("");
console.log("what it refuses");
{
  /**
   * A note that is neither form.
   *
   * This is the guard that makes the whole thing safe, so it is asked with
   * prose that contains the punctuation a job line is recognised by. Without
   * the form test, "- asked about hours | she would prefer mornings" is an
   * application to an employer called "she would prefer mornings", in a text
   * message to a client.
   */
  const prose = [
    "Talked through what she wants next.",
    "- asked about hours | she would prefer mornings",
    "- will send two more applications this week",
  ].join("\n");
  const parsed = parseApplicationNote(prose);
  if (parsed.form !== null) {
    fail(`ordinary prose is read as the ${parsed.form} form`);
  } else if (parsed.blocks.length !== 0) {
    fail(`${parsed.blocks.length} applications were invented out of prose`);
  } else if (parsed.unread < 1) {
    fail("prose that looks like a job line is dropped silently rather than offered");
  } else {
    ok("a note that is neither form yields no applications, and says it could not be read");
  }

  // A sentence is the approver's to read: three of the ninety-one are one.
  const sentence = parseApplicationNote("Applied for Part-Time Cart Clerk at ZQ Foods.");
  if (sentence.form !== null || sentence.blocks.length) {
    fail("a one-sentence note is parsed rather than offered");
  } else {
    ok("a one-sentence note yields nothing and is the approver's to read");
  }

  // Half the paste is not the paste: a date and no labelled field.
  if (formOf("December 03, 2026\nShe is applying this week")) {
    fail("a date line alone is read as the paste");
  } else if (formOf("Job ID: 4\nStatus: Waiting")) {
    fail("a labelled field with no date is read as the paste");
  } else if (formOf(PASTE) !== "paste") {
    fail("the paste is not recognised as the paste");
  } else {
    ok("the paste needs both a date line and a labelled field");
  }

  /**
   * A job line too long to be one.
   *
   * The cap is what stops a pasted paragraph becoming an employer's name.
   * Asked at the limit and one past it, because a cap compared against a
   * value already equal to it is the fault `check-upload-limits` shipped.
   */
  const atTheLimit = `-FULL-TIME - ${"a".repeat(TITLE_LIMIT)} | ZZ Foods`;
  const pastIt = `-FULL-TIME - ${"a".repeat(TITLE_LIMIT + 1)} | ZZ Foods`;
  if (!jobLine(atTheLimit)) {
    fail(`a title of exactly ${TITLE_LIMIT} characters is refused`);
  } else if (jobLine(pastIt)) {
    fail(`a title of ${TITLE_LIMIT + 1} characters is read as a job title`);
  } else if (jobLine(`-FULL-TIME - Clerk | ${"z".repeat(EMPLOYER_LIMIT + 1)}`)) {
    fail(`an employer of ${EMPLOYER_LIMIT + 1} characters is read as an employer`);
  } else {
    ok(`a title over ${TITLE_LIMIT} or an employer over ${EMPLOYER_LIMIT} characters is not a job line`);
  }

  // A line that was meant to be a job line and could not be read is counted.
  const broken = ["December 03, 2026", "Status: Waiting", `-FULL-TIME - ${"a".repeat(200)} | ZZ Foods`].join("\n");
  const parsedBroken = parseApplicationNote(broken);
  if (parsedBroken.blocks.length !== 0) {
    fail("an unreadable job line became an application");
  } else if (parsedBroken.unread !== 1) {
    fail(`an unreadable job line is counted ${parsedBroken.unread} times, and it has to be counted once`);
  } else {
    ok("a job line that cannot be read is counted, not skipped");
  }

  /**
   * The basis, and the title it must not eat.
   *
   * A job title in capitals carries a hyphen of its own often enough to
   * matter, and a basis matched greedily takes the first half of the title
   * with it: "CNA - Night Shift" becomes "Night Shift", and the client is
   * told they applied for a job they did not apply for.
   */
  const cna = jobLine("-FULL-TIME - CNA - Night Shift | ZZ Care");
  const perDiem = jobLine("-PER DIEM - Aide | ZQ Home");
  const noBasis = jobLine("-Child Care Teacher | ZZ Horizons");
  if (cna?.title !== "CNA - Night Shift") {
    fail(`a capitalised job title loses its first half: "${cna?.title}"`);
  } else if (perDiem?.title !== "Aide") {
    fail(`a two-word basis is not dropped: "${perDiem?.title}"`);
  } else if (noBasis?.title !== "Child Care Teacher") {
    fail(`a job line with no basis at all reads as "${noBasis?.title}"`);
  } else {
    ok("the basis is dropped, one word or two, and a hyphen inside a title survives");
  }

  // Both halves are needed, so a line with nothing after the bar is not one.
  if (jobLine("-FULL-TIME - Clerk |")) {
    fail("a job line with no employer is read as an application");
  } else if (jobLine("-FULL-TIME -  | ZZ Foods")) {
    fail("a job line with no title is read as an application");
  } else {
    ok("a job line needs a title and an employer, both");
  }

  // The two things a job line is recognised by, each alone.
  if (looksLikeAJobLine("- she will apply tomorrow")) {
    fail("a bullet point with no bar is read as a job line");
  } else if (looksLikeAJobLine("Sent her the posting | ZZ Foods")) {
    fail("a sentence with a bar and no hyphen is read as a job line");
  } else if (!looksLikeAJobLine("-FULL-TIME - Clerk | ZZ Foods")) {
    fail("a real job line is not recognised as one");
  } else {
    ok("a job line needs the hyphen and the bar, and neither alone is enough");
  }

  // A date that is not a date.
  if (dateLine("Decembre 03, 2026") || dateLine("December 45, 2026") || dateLine("03/12/2026")) {
    fail("something that is not the template's date line is read as a date");
  } else if (dateLine("December 03, 2026") !== "2026-12-03") {
    fail(`the date line reads as ${dateLine("December 03, 2026")}`);
  } else {
    ok("only the date shape the paste uses is a date, and it reads as the day it says");
  }

  // A status line, and its cap.
  if (statusLine(`Status: ${"a".repeat(61)}`)) {
    fail("a 61-character status is read as a status");
  } else if (statusLine("Status:") !== null) {
    fail("an empty status line is read as a status");
  } else if (statusLine("status: hired") !== "hired") {
    fail("a lower-case status label is not recognised");
  } else {
    ok("a status is short, non-empty, and recognised whatever its case");
  }
}

console.log("");
console.log("the typed form");
{
  const parsed = parseApplicationNote(TYPED);
  const [one] = parsed.blocks;
  if (parsed.form !== "typed") {
    fail(`the typed form is read as ${parsed.form}`);
  } else if (parsed.blocks.length !== 1) {
    fail(`${parsed.blocks.length} applications were read out of a form that holds one`);
  } else if (one?.employer !== "ZZ Logistics" || one?.title !== "Forklift Operator") {
    fail(`the typed form reads employer "${one?.employer}" and role "${one?.title}"`);
  } else {
    ok("the typed form yields one application, employer and role apart");
  }

  /**
   * The date, which the typed form does not have.
   *
   * Its "how it was submitted" line holds "Company Website" as often as a
   * date, so there is nothing there to read and the block says so with a
   * null. The assembler falls back to the note's own day, which is the
   * closest true thing available.
   */
  if (one?.on !== null) {
    fail(`the typed form invented a date: ${one?.on}`);
  } else if (one?.status !== null) {
    fail(`the typed form invented a status: ${one?.status}`);
  } else {
    ok("the typed form carries no date and no status of its own");
  }

  // Both separators the practice uses, and neither one is guessed at.
  if (employerAndRole("ZQ Distribution - Warehouse Clerk")?.employer !== "ZQ Distribution") {
    fail("a hyphen between the employer and the role is not read");
  } else if (employerAndRole("ZZ Beverage Company & Filling Operator")?.title !== "Filling Operator") {
    fail("an ampersand between the employer and the role is not read");
  } else if (employerAndRole("ZZ Logistics")) {
    fail("a line holding only a company name is read as an application nobody can describe");
  } else if (employerAndRole(`ZZ Logistics & ${"a".repeat(TITLE_LIMIT + 1)}`)) {
    fail(`a role of ${TITLE_LIMIT + 1} characters on the typed form is read as a role`);
  } else if (employerAndRole(`${"z".repeat(EMPLOYER_LIMIT + 1)} & Clerk`)) {
    fail(`an employer of ${EMPLOYER_LIMIT + 1} characters on the typed form is read as an employer`);
  } else {
    ok("the employer and the role split on an ampersand or a spaced hyphen, and neither alone is enough");
  }

  // A form somebody left blank is empty, not unreadable.
  const blank = parseApplicationNote([FORM_LABELS[0], "", "How it was submitted:"].join("\n"));
  const halfFilled = parseApplicationNote([FORM_LABELS[0], "How it was submitted:"].join("\n"));
  if (blank.blocks.length || blank.unread !== 0) {
    fail(`a blank form reads as ${blank.blocks.length} applications and ${blank.unread} unread`);
  } else if (halfFilled.blocks.length || halfFilled.unread !== 0) {
    fail("a form whose next label sits where the employer should be is read as an unreadable application");
  } else {
    ok("a form somebody left blank is empty rather than unreadable");
  }

  // And a form whose one line cannot be split is offered.
  const unreadable = parseApplicationNote([FORM_LABELS[0], "ZZ Logistics", "How it was submitted:"].join("\n"));
  if (unreadable.blocks.length !== 0 || unreadable.unread !== 1) {
    fail("a form naming only a company is parsed or dropped rather than offered");
  } else {
    ok("a form naming only a company is offered to the approver");
  }
}

console.log("");
console.log("what a block can carry");
{
  /**
   * The parser's output, field by field.
   *
   * The reason the body can be opened at all is that nothing the parser
   * returns can carry a sentence somebody wrote. A fifth field would be the
   * whole of that argument gone, so the keys are asserted by name rather
   * than described in a comment.
   */
  const [block] = parseApplicationNote(PASTE).blocks;
  const keys = Object.keys(block ?? {}).sort();
  const expected = ["employer", "on", "status", "title"];
  if (keys.join(",") !== expected.join(",")) {
    fail(`a parsed application carries ${keys.join(", ")} — only ${expected.join(", ")} may leave the parser`);
  } else {
    ok("a parsed application carries four labelled fields and nothing else");
  }

  // And no field of it holds a line of the note.
  const lines = PASTE.split("\n");
  const carried = Object.values(block ?? {}).filter((v) => typeof v === "string");
  const leaked = carried.filter((v) => lines.some((l) => l.trim() === v.trim()));
  if (leaked.length) {
    fail("a whole line of the note survives in a parsed field");
  } else {
    ok("no field holds a line of the note");
  }

  // The file has no imports, which is what lets this run its rules.
  const parser = src("lib/application-notes.ts");
  if (/^\s*import\s/m.test(parser)) {
    fail("lib/application-notes.ts imports something, so a check cannot run it without a bundler");
  } else {
    ok("the parser imports nothing");
  }
}

console.log("");
console.log("where a parsed application lands");
{
  // The widened read, and its direction. Forward, because the practice types
  // up a fortnight at a time and nobody logs an application before making it.
  if (!(NOTE_TYPED_LATER_DAYS > NOTE_TYPED_EARLIER_DAYS)) {
    fail(`the application notes are read ${NOTE_TYPED_EARLIER_DAYS} days back and only ${NOTE_TYPED_LATER_DAYS} forward`);
  } else if (shiftDay("2026-12-07", -NOTE_TYPED_EARLIER_DAYS) !== "2026-11-23") {
    fail(`shifting 7 December back ${NOTE_TYPED_EARLIER_DAYS} days gives ${shiftDay("2026-12-07", -NOTE_TYPED_EARLIER_DAYS)}`);
  } else if (shiftDay("2026-11-30", 1) !== "2026-12-01") {
    fail("shifting a day across the end of a month is wrong");
  } else {
    ok(`the notes are read ${NOTE_TYPED_EARLIER_DAYS} days back and ${NOTE_TYPED_LATER_DAYS} forward, and a shift crosses a month`);
  }

  // One application, two records of it.
  if (!sameApplicationDay("2026-12-03", "2026-12-05")) {
    fail(`two records ${SAME_APPLICATION_DAYS} days apart are not one application`);
  } else if (sameApplicationDay("2026-12-03", "2026-12-06")) {
    fail(`two records ${SAME_APPLICATION_DAYS + 1} days apart are read as one application`);
  } else if (sameApplicationDay("2026-12-03", null)) {
    fail("a missing date is read as the same application");
  } else {
    ok(`two records of an application within ${SAME_APPLICATION_DAYS} days are one, and three days apart are two`);
  }

  /**
   * Which statuses are worth a line.
   *
   * Four in five of the practice's say "Waiting", and "Waiting - ZZ Horizons"
   * under "Applied to ZZ Horizons" is one fact said twice.
   */
  if (statusSaysSomethingHappened("Waiting") || statusSaysSomethingHappened("waiting")) {
    fail("Waiting is reported as something that happened");
  } else if (statusSaysSomethingHappened("Submitted Application")) {
    fail("Submitted Application is reported as something that happened");
  } else if (statusSaysSomethingHappened("") || statusSaysSomethingHappened(null)) {
    fail("a missing status is reported as something that happened");
  } else if (!statusSaysSomethingHappened("Declined Application") || !statusSaysSomethingHappened("Hired")) {
    fail("a decision is not reported as something that happened");
  } else {
    ok("a decision is a line of its own and Waiting is not");
  }
}

console.log("");
if (problems.length) {
  for (const p of problems) console.error(`  FAILED  ${p}`);
  process.exit(1);
}
console.log("--- APPLICATION NOTES VERIFIED ---");
