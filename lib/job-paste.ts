/**
 * Jobs pasted in the shape Rei already writes them (owner, 3 December 2026).
 *
 * She keeps the openings she finds as one line each:
 *
 *   -PART-TIME - Dishwasher | Mountain View Cafe - (820 E 400 S) | Job ID: 44812 | Salary: $14/hr
 *
 * The screen takes a block of those, shows what it made of every line, and
 * creates the rows once she says so. Nothing is guessed: a line this cannot
 * read comes back as the line she typed, with what is wrong with it, and
 * anything in a line that is not one of the five fields is named as not used
 * rather than quietly dropped.
 *
 * The parsing lives here rather than in the action so that `check-job-paste`
 * can put real lines through it before every build. The first version of this
 * read the schedule marker by splitting on the first dash, which turned
 * "-PART-TIME - Dishwasher" into a job called "TIME - Dishwasher".
 */

/** The four the posting's `schedule` column accepts, blank being the fourth. */
export const SCHEDULES = ["Full-time", "Part-time", "Flexible"] as const;

export type PastedJob = {
  /** Which line of the box this came from, counting from 1. */
  line: number;
  /** What she typed, for a line that cannot be read. */
  raw: string;
  title: string;
  employer: string;
  location: string;
  requisition: string;
  wage_range: string;
  /** One of SCHEDULES, or "" where the line did not say. */
  schedule: string;
  /** Fields that were in the line and are not kept anywhere. */
  ignored: string[];
  /** Empty when the line can be made into a job. */
  problem: string;
};

/**
 * A dash, in any of the three characters a pasted job advert uses.
 *
 * A listing copied from a careers site arrives with an en or em dash about as
 * often as with a hyphen, and a parser that only knows the hyphen would hand
 * half of them back as unreadable.
 */
const DASH = "[-–—]";

/** The marker at the front of a line, which says how many hours it is. */
const MARKER = new RegExp(`^\\s*${DASH}?\\s*(full\\s*${DASH}?\\s*time|part\\s*${DASH}?\\s*time|flex\\w*)\\s*${DASH}\\s*(.*)$`, "i");

/** `Job ID: 44812`, `Salary: $14/hr`, and the words that mean the same. */
const LABELS: { field: "requisition" | "wage_range" | "location"; words: string[] }[] = [
  { field: "requisition", words: ["job id", "job no", "job number", "req", "req id", "requisition", "id"] },
  { field: "wage_range", words: ["salary", "pay", "wage", "rate", "hourly"] },
  { field: "location", words: ["address", "location", "where"] },
];

const tidy = (s: string) => s.replace(/\s+/g, " ").trim();

/** The parenthesised part of a field, which is where an address sits. */
function splitAddress(field: string): { name: string; address: string } {
  const m = field.match(/\(([^)]*)\)/);
  if (!m) return { name: tidy(field), address: "" };
  const name = field.slice(0, m.index).replace(new RegExp(`\\s*${DASH}\\s*$`), "");
  return { name: tidy(name), address: tidy(m[1]) };
}

/** The schedule as the column spells it. */
function scheduleFrom(word: string): string {
  const w = word.toLowerCase().replace(/[\s–—-]/g, "");
  if (w.startsWith("full")) return "Full-time";
  if (w.startsWith("part")) return "Part-time";
  if (w.startsWith("flex")) return "Flexible";
  return "";
}

/** One line. */
export function parseJobLine(raw: string, line: number): PastedJob | null {
  const text = raw.trim();
  if (!text) return null;

  const job: PastedJob = {
    line,
    raw: text,
    title: "",
    employer: "",
    location: "",
    requisition: "",
    wage_range: "",
    schedule: "",
    ignored: [],
    problem: "",
  };

  // An empty field is kept rather than dropped, because the first two fields
  // are read by where they are. Dropping them moved everything up a place, so
  // "| Diner | Job ID: 7" - a line with no title at all - came out as a job
  // called Diner working for "Job ID: 7". A blank in the labelled part is
  // skipped further down, where position means nothing.
  const fields = text.split("|").map((f) => f.trim());

  // The first field is the title, with the hours marker in front of it where
  // there is one.
  const first = fields.shift() ?? "";
  const marked = first.match(MARKER);
  if (marked) {
    job.schedule = scheduleFrom(marked[1]);
    job.title = tidy(marked[2]);
  } else {
    job.title = tidy(first.replace(new RegExp(`^\\s*${DASH}\\s*`), ""));
  }

  // The second field is the employer, and the address if it carries one.
  if (fields.length > 0) {
    const { name, address } = splitAddress(fields.shift() as string);
    job.employer = name;
    job.location = address;
  }

  // The rest say what they are.
  for (const field of fields) {
    if (!field) continue;
    const at = field.indexOf(":");
    const label = at === -1 ? "" : field.slice(0, at).trim().toLowerCase().replace(/[.#]/g, "");
    const value = at === -1 ? field : field.slice(at + 1).trim();
    const known = LABELS.find((l) => l.words.includes(label));
    if (!known || !value) {
      job.ignored.push(tidy(field));
      continue;
    }
    // A field said twice is not overwritten: the first one is hers and the
    // second is named as not used, which she can see.
    if (job[known.field]) job.ignored.push(tidy(field));
    else job[known.field] = value;
  }

  if (!job.title) job.problem = "No job title in this line";
  else if (!job.employer) job.problem = "No employer in this line — put it after the first |";
  return job;
}

/** A pasted block, one job to a line. */
export function parseJobPaste(text: string): PastedJob[] {
  return text
    .split(/\r?\n/)
    .map((raw, i) => parseJobLine(raw, i + 1))
    .filter((j): j is PastedJob => j !== null);
}
