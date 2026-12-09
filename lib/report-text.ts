import { GENERAL, type PeriodContent, type ReportLine } from "./report-shape.ts";
import { PRACTICE_TZ } from "./constants.ts";

/**
 * The monthly report as words.
 *
 * One renderer, for the same reason the forms have one: the screen the owner
 * reads before signing, the PDF the counselor receives, and the copy filed on
 * the client record all have to be the same document. A screen that lays the
 * sections out itself would be a second renderer, and the day the two
 * disagreed the practice would have signed something it had not read.
 *
 * So the screen renders `monthlyReportLines` and the PDF draws the same
 * array, and the only difference between them is the paper.
 *
 * No imports from the database and nothing async, so `scripts/check-reports.mjs`
 * can run it over made-up content and assert what reaches a counselor.
 */

/**
 * A month, as the month builder leaves it.
 *
 * Declared here rather than imported from lib/report-drafts.ts, which cannot
 * be loaded outside a request: the renderer has to run in a check, and the
 * two weeks-and-gaps fields are the whole of what the month adds.
 */
export type MonthlyShape = PeriodContent & {
  weeks: { week_start: string; status: string; note: string }[];
  gaps: { from: string; to: string }[];
};

export type ReportLineOut = {
  /** How the line is set: a heading, a dated entry, or plain text. */
  as: "title" | "heading" | "label" | "entry" | "text" | "blank";
  text: string;
  /** On an entry, the date in its own column. */
  on?: string;
};

export type MonthlyMeta = {
  clientName: string;
  clientNo: string | number | null;
  agencyId: string | null;
  counselorName: string | null;
  ownerName: string | null;
  /** The summary as somebody left it. Empty falls back to the drafted one. */
  summary: string;
  signedBy?: string | null;
  signedAt?: string | null;
};

const MONTH = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: PRACTICE_TZ, month: "long", year: "numeric" });

const DAY = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: PRACTICE_TZ, day: "numeric", month: "short" });

const LONG = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: PRACTICE_TZ,
    day: "numeric",
    month: "long",
    year: "numeric",
  });

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Round to one place and drop a trailing zero, so 2.0 reads as 2. */
const hrs = (n: number) => {
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
};

/**
 * The summary, drafted from what the month contains.
 *
 * Counted, never characterised: "12.5 hours over 7 visits" is in the record
 * and "good progress" is not. Five lines is the brief's cap and it is a cap
 * on what is offered, not on what the owner may then write - they replace
 * this with their own words, and the whole point of drafting it is that
 * replacing something is quicker than starting.
 *
 * A month with nothing in it says so in one line. That sentence is the most
 * useful one this function produces: it is how a counselor finds out that a
 * month went by without the service being delivered, which is exactly what
 * the practice was failing to tell them.
 */
export const MOST_SUMMARY_LINES = 5;

export function draftMonthlySummary(content: MonthlyShape): string {
  const lines: string[] = [];
  const all = content.sections.flatMap((s) => s.lines);
  const of = (kind: ReportLine["kind"]) => all.filter((l) => l.kind === kind);

  /*
   * The visits, per authorized service, and not the hours (§5).
   *
   * This led with "Job Coaching: 12.5 hours over 7 visits" until 9 December
   * 2026. Hours do not appear in the monthly report - they are what billing
   * reconciles against, and a progress report that opens with a figure
   * invites the counselor to read it as the account of the service. The
   * visits are the same fact without the invoice: how often somebody was
   * seen, under which authorization.
   */
  const byService = content.sections
    .map((s) => ({
      service: s.service,
      visits: s.lines.filter((l) => l.kind === "hours").length,
    }))
    .filter((s) => s.visits > 0);

  if (byService.length > 0) {
    lines.push(
      byService
        .map((s) =>
          s.service === GENERAL
            ? `${plural(s.visits, "visit")}`
            : `${s.service}: ${plural(s.visits, "visit")}`,
        )
        .join("; ") + ".",
    );
  }

  const kept = of("appointment");
  if (kept.length > 0) lines.push(`${plural(kept.length, "appointment")} on the calendar.`);

  const jobs = of("job");
  if (jobs.length > 0) lines.push(`${plural(jobs.length, "job application")} moved this month.`);

  // The standing line where there is one, and the month's placement events
  // only where there is not. Both would say the hire date twice: the standing
  // line names it and a "Started —" entry in the same month is the same fact.
  const placed = of("placement");
  const standing = placed.filter((l) => l.standing);
  const chosen = standing.length > 0 ? standing : placed;
  if (chosen.length > 0) lines.push(chosen.map((l) => l.text.replace(/\.$/, "")).join("; ") + ".");

  const assessments = of("assessment");
  if (assessments.length > 0) {
    lines.push(assessments.map((l) => l.text).join("; ") + ".");
  }

  /*
   * And a month with nothing in it says so, in the one line that used to be
   * "No service hours were logged this month".
   *
   * Still the most useful sentence this function produces: it is how a
   * counselor finds out that a month went by without the service being
   * delivered, which is exactly what the practice was failing to tell them.
   * It no longer says it in hours, and it is now also true of a month whose
   * weeks nobody confirmed - which is the same thing from the counselor's
   * side, because an account nobody stood behind is not an account.
   */
  if (lines.length === 0) lines.push("Nothing was recorded for this month.");

  // Five is the brief's cap and this is the only place it is applied, so a
  // sixth kind of line added above cannot quietly make the summary six long.
  return lines.slice(0, MOST_SUMMARY_LINES).join("\n");
}

/**
 * The whole report, as lines something can draw.
 *
 * The order is the brief's: who it is about, the summary, then one section per
 * service with its dated entries. A service the client holds an authorization
 * for appears whether or not anything happened under it and says "No activity
 * recorded"; a service they do not hold is not a section at all, which is the
 * brief's "empty sections omitted".
 *
 * What is deliberately not in it: the stretches of the month no weekly report
 * covered. The days themselves are here - they were read straight off the
 * record - and whether a member of staff confirmed them is said plainly under
 * "How this was prepared". A counselor reading this needs to know what the
 * account rests on; they do not need our internal complaint about which
 * Monday somebody missed, and 34 CFR 361.38 is the reason to tell them the
 * first and not the second.
 */
export function monthlyReportLines(
  month: string,
  content: MonthlyShape,
  meta: MonthlyMeta,
): ReportLineOut[] {
  const out: ReportLineOut[] = [];
  const say = (as: ReportLineOut["as"], text: string, on?: string) => out.push({ as, text, on });

  say("title", "Monthly progress report");
  say(
    "heading",
    [
      meta.clientName,
      meta.clientNo ? `Client #${meta.clientNo}` : null,
      meta.agencyId ? `USOR ID ${meta.agencyId}` : null,
    ]
      .filter(Boolean)
      .join("  ·  "),
  );
  say("text", `${MONTH(month)} — ${LONG(content.from)} to ${LONG(content.to)}`);
  if (meta.counselorName) say("text", `Counselor: ${meta.counselorName}`);
  if (meta.ownerName) say("text", `Prepared by: ${meta.ownerName}`);
  say("blank", "");

  say("label", "Summary");
  for (const line of (meta.summary.trim() || draftMonthlySummary(content)).split("\n")) {
    say("text", line);
  }
  say("blank", "");

  for (const section of content.sections) {
    say("label", section.code && section.code !== "—" ? `${section.service} (${section.code})` : section.service);

    // Where things stand, before what happened. A placement's hire date and
    // its retention checks are the frame the month's entries sit inside, and a
    // counselor reading them in the other order has to hold the entries in
    // their head until the frame arrives.
    //
    // No date column: the line is dated at the end of the period so the month
    // can slice on it, and printing that date would say the hire happened on
    // the last day of the month.
    const standing = section.lines.filter((l) => l.standing);
    const happened = section.lines.filter((l) => !l.standing);

    for (const line of standing) say("text", line.text);

    if (happened.length === 0) {
      // A section with a placement in it and nothing done this month has said
      // something already, so it does not also say "no activity".
      if (standing.length === 0) say("text", "No activity recorded.");
      else say("text", "Nothing further recorded this month.");
    } else {
      for (const line of happened) {
        say(
          "entry",
          // The sentence, never the hours beside it (§5). An entry read
          // "Job coaching — 1.5 hr" and the hour is the invoice's business.
          line.text,
          line.on,
        );
      }
    }
    say("blank", "");
  }

  if (content.sections.length === 0) {
    say("label", "Services");
    say("text", "No service was authorized for this month.");
    say("blank", "");
  }

  /*
   * ── what the account rests on ──────────────────────────────
   *
   * Three things left this block on 9 December 2026 (§5).
   *
   * **The hours.** "14.5 billable hours recorded in the month" opened it.
   * Hours do not appear in the monthly report; the figure is still in the
   * row, which is what billing reconciles against.
   *
   * **The stretches nobody wrote up.** "2 stretches of the month taken from
   * the record without a weekly account" was true of the old builder, which
   * read those stretches off the record to fill them in. Nothing is filled
   * in now - a month is the confirmed weeks and only those - so the sentence
   * would be describing something that did not happen. What did happen is
   * said plainly in the line below: how many of the month's weeks somebody
   * put their name to. The stretches are on the screen for whoever is about
   * to sign, which is the practice's own account of how good its account is.
   *
   * **"Taken from the client record."** It is not, any more.
   */
  say("label", "How this was prepared");
  const confirmed = content.weeks.filter((w) => w.status === "Confirmed");
  if (confirmed.length === 0) {
    say(
      "text",
      content.weeks.length === 0
        ? "No weekly account was kept for this month."
        : `None of ${plural(content.weeks.length, "week")} this month was confirmed by the staff member who did the work, so nothing from them is in this report.`,
    );
  } else {
    say(
      "text",
      `${confirmed.length} of ${plural(content.weeks.length, "week")} confirmed by the staff member who did the work.`,
    );
    for (const week of confirmed.filter((w) => w.note.trim())) {
      say("entry", week.note.trim(), week.week_start);
    }
  }
  /*
   * And nothing about what was left out (§2's withholding rule).
   *
   * This said "N notes on this client's record are not included here", which
   * is the sentence the owner struck out: "a report that announces its own
   * redactions tells the counselor there is something they are not seeing,
   * which is worse than a shorter report."
   */

  return out;
}

/** The same report as plain text, for an email body or a filed copy. */
export function monthlyReportText(
  month: string,
  content: MonthlyShape,
  meta: MonthlyMeta,
): string {
  return monthlyReportLines(month, content, meta)
    .map((l) => {
      if (l.as === "blank") return "";
      if (l.as === "title") return l.text.toUpperCase();
      if (l.as === "label") return l.text.toUpperCase();
      if (l.as === "entry") return `  ${(l.on ? DAY(l.on) : "").padEnd(9)}${l.text}`;
      return l.text;
    })
    .join("\n");
}
