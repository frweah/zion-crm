/**
 * What a form may be pre-filled from.
 *
 *   node --experimental-strip-types scripts/check-form-autofill.mjs
 *   (also runs before every build)
 *
 * A USOR form leaves the practice. §2 of the reporting spec keeps staff prose
 * out of what a counselor reads, and the three reporting surfaces were rebuilt
 * around an assembled month that does not select a prose column at all - but
 * the form path is older than the rebuild and was not changed with it. On
 * 9 December 2026 `autofillForm` still put `notes.text` in the Outcome column
 * of USOR 96 and `service_entries.notes` in the Activity column of USOR 148.
 * Both of those forms go to the state.
 *
 * So this asks four things of `lib/form-autofill.ts`:
 *
 *   **No autofill selects a prose column.** Table by table, against the
 *   columns the live schema actually has - the list is checked against the
 *   generated types, because a check naming a column that was renamed is a
 *   check that passes everything.
 *
 *   **No autofill reads `notes` or `contact_log` at all.** Those are the
 *   narrative sources, and classifying them is the assembler's single job. A
 *   form that reads them is a second classifier with its own idea of what a
 *   month was, which is the fault the rebuild exists to prevent.
 *
 *   **USOR 96 reads the assembled month, through the one audience gate.** Not
 *   a query of its own, and not a hand-written re-statement of rules the
 *   assembly already keeps: the Personal category and `in_error_at` are
 *   `audienceForNote`'s business and the assembler's, and a second copy of
 *   either is a second answer nobody can compare.
 *
 *   **Every item kind has a word for the Activity column.** The month
 *   classifies seventeen kinds; a kind with no word reaches a form as
 *   `undefined`.
 *
 * Each of those four faults was put back and watched to fail before this was
 * trusted, which is the house rule and, on this check's first draft, the thing
 * that caught it passing the USOR 148 half.
 */
import { readFileSync } from "node:fs";

import { ITEM_KINDS } from "../lib/period-shape.ts";
import { ACTIVITY_SAID, FORM_TEMPLATES } from "../lib/form-templates.ts";

let bad = 0;
const ok = (label) => console.log(`   OK  ${label}`);
const no = (label, got) => {
  bad += 1;
  console.log(`  BAD  ${label}${got === undefined ? "" : `\n       got: ${JSON.stringify(got)}`}`);
};
/*
 * Compared as JSON, because most of what this check asks is "which ones", and
 * the answer is a list: `[] === []` is false, so an identity comparison
 * reported every empty offender list as a fault. It did, on the first run.
 */
const is = (label, got, want) =>
  JSON.stringify(got) === JSON.stringify(want) ? ok(label) : no(label, got);

const AUTOFILL = "lib/form-autofill.ts";
const src = readFileSync(AUTOFILL, "utf8");

/** A file with its comments taken out, so a rule is read and not a paragraph. */
const bare = (text) =>
  text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const code = bare(src);

/**
 * The columns that are somebody writing, by the table they are on.
 *
 * Staff prose and a client's own words - the things a fixed sentence is built
 * instead of. A job title, an employer, a status and a service code are not
 * here: they are structured, the practice already prints them, and the forms
 * ask for them by name.
 */
const PROSE = {
  notes: ["text"],
  contact_log: ["topic", "outcome", "follow_up"],
  service_entries: ["notes"],
  tasks: ["title"],
  job_status_history: ["note"],
  recordings: ["transcript"],
  work_sessions: ["description", "correction_reason", "decision_reason"],
};

/** The narrative sources. The assembler is the only thing that classifies one. */
const NARRATIVE = ["notes", "contact_log", "sms_messages", "recordings"];

console.log("\n── the list of prose columns is the schema's, not last month's ──");
{
  /*
   * Read the generated types rather than trusting the list above. Columns are
   * at ten spaces inside a Row block, tables at six - the shape
   * `scripts/gen-types.mjs` writes.
   */
  const types = readFileSync("lib/database.types.ts", "utf8").split(/\r?\n/);
  const columns = {};
  let table = null;
  let inRow = false;
  for (const line of types) {
    const head = /^ {6}(\w+): \{/.exec(line);
    if (head) {
      table = head[1];
      inRow = false;
      continue;
    }
    if (!table) continue;
    if (/^ {8}Row: \{/.test(line)) {
      inRow = true;
      columns[table] = [];
      continue;
    }
    if (inRow && /^ {8}\}/.test(line)) {
      inRow = false;
      continue;
    }
    if (inRow) {
      const col = /^ {10}(\w+):/.exec(line);
      if (col) columns[table].push(col[1]);
    }
  }

  for (const [table, cols] of Object.entries(PROSE)) {
    const live = columns[table];
    if (!live) {
      no(`${table} is a table in the generated types`);
      continue;
    }
    const missing = cols.filter((c) => !live.includes(c));
    is(`${table}.${cols.join(", ")} still exist`, missing, []);
  }
}

console.log("\n── no form is pre-filled from somebody's prose ─────────");
{
  /*
   * Every `.from("table")` with the `.select(...)` that follows it in the same
   * chain. Table by table, because `placements.title` is a job title and
   * `tasks.title` is a staff member writing, and a check that forbade the word
   * would forbid the employer half of three forms.
   */
  const reads = [];
  const from = /\.from\("(\w+)"\)/g;
  for (const m of code.matchAll(from)) {
    const after = code.slice(m.index + m[0].length);
    const select = /^[\s\S]{0,400}?\.select\(\s*(["`])([\s\S]*?)\1/.exec(after);
    reads.push({
      table: m[1],
      columns: select
        ? select[2]
            .split(",")
            .map((c) => c.trim().replace(/\s+/g, " "))
            .filter(Boolean)
        : null,
    });
  }
  is("the autofill's reads were found", reads.length > 0, true);

  let offenders = [];
  for (const read of reads) {
    const forbidden = PROSE[read.table] ?? [];
    if (forbidden.length === 0 || !read.columns) continue;
    for (const column of read.columns) {
      if (forbidden.includes(column)) offenders.push(`${read.table}.${column}`);
    }
  }
  is("no prose column is selected", offenders, []);

  const narrative = reads.filter((r) => NARRATIVE.includes(r.table)).map((r) => r.table);
  is("and the narrative sources are not read at all", narrative, []);
}

console.log("\n── USOR 96 is filled from the assembled month ──────────");
{
  /** One `case "id": { … }` of the autofill's switch, by brace count. */
  const branch = (id) => {
    const start = code.indexOf(`case "${id}": {`);
    if (start < 0) return null;
    let depth = 0;
    for (let i = code.indexOf("{", start); i < code.length; i += 1) {
      if (code[i] === "{") depth += 1;
      else if (code[i] === "}") {
        depth -= 1;
        if (depth === 0) return code.slice(start, i + 1);
      }
    }
    return null;
  };

  const usor96 = branch("usor96");
  is("the branch is there", usor96 !== null, true);
  if (usor96) {
    is("it assembles the month", /assembleClientPeriod\(/.test(usor96), true);
    is("and reads it through forAudience", /forAudience\(/.test(usor96), true);
    is("for the counselor", /forAudience\([^)]*"counselor"\)/.test(usor96), true);
    is("it queries no table itself", /\.from\(/.test(usor96), false);
    // The two filters it used to apply by hand, which are the assembly's own.
    is("it does not re-state the Personal category", /PERSONAL|category/.test(usor96), false);
    is("nor the entered-in-error exclusion", /in_error/.test(usor96), false);
    // What goes on the form is the template's own services, not a roster.
    is(
      "the rows are the services the table says ask for it",
      /servicesForTemplate\("usor96", serviceForms\)/.test(usor96),
      true,
    );
    // Admin can untick every service on a form from 10 December, and an
    // empty monthly form reads as a month with nothing in it.
    is(
      "and it refuses rather than filling a form with none",
      /services\.length === 0[\s\S]{0,120}throw new Error/.test(usor96),
      true,
    );
    is("and the activity column is the vocabulary", /ACTIVITY_SAID\[/.test(usor96), true);
    // Hours are step 3 of the brief, and an apportioned hour is nobody's figure.
    is("the hours column is left blank", /hours: ""/.test(usor96), true);
  }
}

console.log("\n── every kind the month classifies has a word ──────────");
{
  const missing = ITEM_KINDS.filter((k) => !ACTIVITY_SAID[k]);
  is("no kind reaches a form as undefined", missing, []);
  const extra = Object.keys(ACTIVITY_SAID).filter((k) => !ITEM_KINDS.includes(k));
  is("and no word is kept for a kind that is gone", extra, []);
  const empty = Object.entries(ACTIVITY_SAID)
    .filter(([, said]) => !said || !said.trim())
    .map(([k]) => k);
  is("none of them is blank", empty, []);
}

console.log("\n── the forms that fill from a month ────────────────────");
{
  /*
   * This block used to assert that every monthly template named at least one
   * service, reading `t.services` out of the code. The services left the code
   * on 10 December - they are `form_templates.services`, Admin's to edit - so
   * the question is now one for the database and is asked twice there:
   * `check-form-templates`, by hand, and `verify_a_form_knows_who_asks_for_it`
   * in the nightly suite, which is the half that cannot rot.
   *
   * What stays here is the half that is still code: there are monthly forms at
   * all, and the autofill refuses an empty service list rather than producing
   * a form that looks filled, which is asserted above.
   */
  const monthly = FORM_TEMPLATES.filter((t) => t.monthly);
  is("there are monthly forms", monthly.length > 0, true);
  is("and none of them carries its own service list", monthly.filter((t) => "services" in t), []);
}

console.log(
  bad === 0 ? "\n--- FORM AUTOFILL VERIFIED ---\n" : `\n--- ${bad} FAULTS IN FORM AUTOFILL ---\n`,
);
process.exit(bad === 0 ? 0 : 1);
