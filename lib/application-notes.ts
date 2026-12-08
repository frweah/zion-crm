/**
 * The applications the practice records as notes, read out of the two forms
 * they are typed into.
 *
 * No imports, so `check-application-notes.mjs` can run the parser over made-up
 * text before every build, the same reason `lib/report-shape.ts` and
 * `lib/period-shape.ts` have none.
 *
 * **Why this exists.** Measured 7 December 2026: since 1 November the practice
 * has recorded **91 applications as notes and 3 on the job board**, and 69 of
 * the 70 note-days have no board row within two days of them. `lead_matches`
 * is the one source the Friday client text has ever read, so for five weeks it
 * has read three rows and told four clients a week that there was nothing to
 * report while they were applying for jobs. The employer, the job title and
 * the outcome are all in the note.
 *
 * **Why reading it does not break the rule it looks like it breaks.** The
 * owner's amendment of 7 December: "summarize means fixed sentences from
 * structured fields. No free-text note body is auto-included and no AI call is
 * made over client data." These notes are not prose. They are a form typed
 * into a text box, and there are two of them.
 *
 * The **job-board paste**, 82 of the 91. A date line, then one line per
 * application with the fields separated by vertical bars, then the outcome:
 *
 *     November 30, 2026
 *     -PART-TIME - Cashier | ZQ Grocery - (455 S 500 E, Salt Lake City, UT, US) | Job ID: 253657 | Salary: Not specified
 *     Status: Waiting
 *
 * The **typed form**, 6 of the 91. Three labels, and the employer and the role
 * on one line between them:
 *
 *     Employer and role:
 *     ZZ Logistics & Forklift Operator
 *     How it was submitted:
 *     Company Website
 *     Who followed up, and when they will:
 *
 * So this reads those labelled fields and nothing else, and it is deliberately
 * the only place in the codebase that opens a note body. The owner decided it
 * on 7 December, choosing a strict parser over asking the approver to retype
 * 88 applications a month, on the condition that the parse rate be measured
 * before anything relied on it. It was, and the condition earned its keep:
 * the first version of this file read **2** of the 139 applications on file,
 * and it gave one of those two an employer's name made of the shop, its
 * street address, its job id and its hourly rate run together - because it
 * was written against a shape with the job id and the salary on lines of
 * their own, which is how the paste reads on a screen and not how it is
 * stored.
 *
 * **What makes it safe is what it refuses.** Four guards, and
 * `check-application-notes` puts each of them back:
 *
 *   The note has to be one of the two forms before a single block is trusted.
 *   A note that is ordinary prose yields nothing and is offered to the
 *   approver instead - three of the 91 are a single sentence, and a sentence
 *   is the approver's to read.
 *
 *   A block has to carry both a title and an employer, both inside a sane
 *   length. A sentence of somebody's prose that happens to contain a vertical
 *   bar cannot become an employer's name in a client's text message.
 *
 *   The date comes from the paste's own date line, never from when the note
 *   was typed. The practice types these up in batches. The typed form has no
 *   date field that can be trusted - its "how it was submitted" line holds
 *   "Company Website" as often as a date - so those return a null date and
 *   the assembler falls back to the note's own day.
 *
 *   Everything it cannot read is counted and reported, never skipped. A note
 *   whose blocks did not parse is a line the approver is shown.
 *
 * Nothing else in the body is returned. There is no field on
 * `ApplicationBlock` that can carry a sentence somebody wrote.
 */

/** One application, as the practice's forms record it. */
export type ApplicationBlock = {
  /** The paste's own date line, as YYYY-MM-DD, or nothing. */
  on: string | null;
  title: string | null;
  employer: string | null;
  /** The outcome line, with its leading asterisk dropped. */
  status: string | null;
};

export type ParsedApplicationNote = {
  blocks: ApplicationBlock[];
  /** Lines that were meant to be an application and could not be read. */
  unread: number;
  /** Which form this is, or nothing where it is neither. */
  form: "paste" | "typed" | null;
};

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

/**
 * The longest a job title and an employer may be before the line is treated
 * as something other than an application.
 *
 * The real ones run to 48 characters ("Central Production Daytime Sanitation
 * Associate"); the caps sit above the longest on file with room to spare, and
 * their job is to stop a paragraph becoming an employer name rather than to
 * police the practice's typing.
 */
export const TITLE_LIMIT = 90;
export const EMPLOYER_LIMIT = 70;

/** The typed form's three labels, as it stores them. */
export const FORM_LABELS = [
  "employer and role:",
  "how it was submitted:",
  "who followed up, and when they will:",
] as const;

const trim = (s: string | null | undefined): string => (s ?? "").trim();

/** A date line: "December 03, 2026". Nothing else is read as a date. */
export function dateLine(line: string): string | null {
  const m = /^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})$/.exec(trim(line));
  if (!m) return null;
  const month = MONTHS.indexOf(m[1].toLowerCase());
  if (month < 0) return null;
  const day = Number(m[2]);
  const year = Number(m[3]);
  if (day < 1 || day > 31 || year < 2000 || year > 2100) return null;
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** A status line: "Status: *Declined Application". */
export function statusLine(line: string): string | null {
  const m = /^Status:\s*\*?\s*(.+)$/i.exec(trim(line));
  if (!m) return null;
  const said = m[1].trim();
  return said && said.length <= 60 ? said : null;
}

/**
 * Whether a line was meant to be an application at all.
 *
 * A leading hyphen and a vertical bar. Both, because either alone is ordinary
 * typing: a hyphen starts half the practice's bullet points and a bar turns up
 * in pasted addresses.
 */
export function looksLikeAJobLine(line: string): boolean {
  const l = trim(line);
  return l.startsWith("-") && l.includes("|");
}

/**
 * The title and the employer out of one pasted job line, or nothing.
 *
 * The line is bar-separated and the bars are what it is read by: after the
 * leading hyphen, the first field is the basis and the title, the second is
 * the employer, and the rest are the job id and the salary, which are not
 * read. The employer is cut at its opening bracket, so a pasted street
 * address goes whether or not its closing bracket survived the bar split.
 */
export function jobLine(line: string): { title: string; employer: string } | null {
  const l = trim(line);
  if (!looksLikeAJobLine(l)) return null;
  const fields = l.slice(1).split("|");
  if (fields.length < 2) return null;

  let left = fields[0].trim();
  /**
   * The basis, where one is there: one or two words in capitals, then a
   * hyphen. FULL-TIME, PART-TIME, SEASONAL, FLEXIBLE, PER DIEM.
   *
   * One or two words rather than "as many capitals as possible", because a
   * job title in capitals carries a hyphen of its own often enough to matter:
   * "FULL-TIME - CNA - Night Shift" read greedily loses the CNA. And the tail
   * may be empty, which is how a line with a basis and no title at all -
   * "-FULL-TIME -  | ZZ Foods" - is refused rather than read as a job called
   * "FULL-TIME -".
   */
  const basis = /^([A-Z][A-Z\-/]*(?: [A-Z][A-Z\-/]*)?)\s*-\s*(.*)$/.exec(left);
  if (basis) left = basis[2].trim();

  const employer = fields[1].split("(")[0].replace(/\s*[-–]\s*$/, "").trim();

  if (!left || !employer) return null;
  if (left.length > TITLE_LIMIT || employer.length > EMPLOYER_LIMIT) return null;
  return { title: left, employer };
}

/**
 * The employer and the role off the typed form's one line.
 *
 * "ZZ Logistics & Forklift Operator", "ZQ Distribution - Warehouse Clerk".
 * Split on the first ampersand or spaced hyphen, and refused where there is
 * no separator at all - a line holding only a company name is an application
 * nobody can describe, and it goes to the approver.
 */
export function employerAndRole(line: string): { title: string; employer: string } | null {
  const m = /^(.+?)\s+[&–-]\s+(.+)$/.exec(trim(line));
  if (!m) return null;
  const employer = m[1].trim();
  const title = m[2].trim();
  if (!employer || !title) return null;
  if (title.length > TITLE_LIMIT || employer.length > EMPLOYER_LIMIT) return null;
  return { title, employer };
}

/**
 * Which of the two forms this note is, or nothing.
 *
 * Asked before any block is trusted, so that a note somebody wrote in
 * sentences yields nothing at all rather than whatever its punctuation
 * happens to look like. The paste needs both a date line and one of its
 * labelled fields - which may be a line of its own or a field inside a job
 * line, because the paste stores them inline. The typed form needs its own
 * first label and nothing else.
 */
export function formOf(text: string | null | undefined): "paste" | "typed" | null {
  const lines = (text ?? "").split(/\r?\n/);
  if (lines.some((l) => trim(l).toLowerCase() === FORM_LABELS[0])) return "typed";
  const hasDate = lines.some((l) => dateLine(l) !== null);
  const hasLabel = lines.some(
    (l) => /^(Job ID|Salary|Status)\s*:/i.test(trim(l)) || /\|\s*(Job ID|Salary)\s*:/i.test(l),
  );
  return hasDate && hasLabel ? "paste" : null;
}

/**
 * The applications in one note.
 *
 * In a paste, a date line sets the date for the job lines under it, so a note
 * holding five applications across three months dates each of them from its
 * own line, and a status line attaches to the job line above it. In the typed
 * form there is one application and no date of its own.
 */
export function parseApplicationNote(text: string | null | undefined): ParsedApplicationNote {
  const body = text ?? "";
  const lines = body.split(/\r?\n/);
  const form = formOf(body);

  if (form === null) {
    // Neither form. Nothing is read out of it, and the note is the
    // approver's to look at.
    const unread = lines.filter((l) => looksLikeAJobLine(l)).length;
    return { blocks: [], unread, form: null };
  }

  if (form === "typed") {
    const at = lines.findIndex((l) => trim(l).toLowerCase() === FORM_LABELS[0]);
    const said = trim(lines[at + 1]);
    // The label with nothing under it, or the next label under it, is a form
    // somebody left blank rather than one that could not be read.
    if (!said || (FORM_LABELS as readonly string[]).includes(said.toLowerCase())) {
      return { blocks: [], unread: 0, form };
    }
    const found = employerAndRole(said);
    if (!found) return { blocks: [], unread: 1, form };
    return {
      blocks: [{ on: null, title: found.title, employer: found.employer, status: null }],
      unread: 0,
      form,
    };
  }

  const blocks: ApplicationBlock[] = [];
  let unread = 0;
  let on: string | null = null;

  for (const line of lines) {
    const date = dateLine(line);
    if (date) {
      on = date;
      continue;
    }
    const status = statusLine(line);
    if (status) {
      const last = blocks[blocks.length - 1];
      if (last && last.status === null) last.status = status;
      continue;
    }
    if (!looksLikeAJobLine(line)) continue;
    const job = jobLine(line);
    if (!job) {
      unread++;
      continue;
    }
    blocks.push({ on, title: job.title, employer: job.employer, status: null });
  }

  return { blocks, unread, form };
}
