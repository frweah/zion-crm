/**
 * The monthly counselor report: what it rests on, and what it does not say.
 *
 *   node --experimental-strip-types scripts/check-monthly-report.mjs
 *   (also runs before every build)
 *
 * Spec §5, built 9 December 2026. Two rules, and both of them are about
 * what the report is made of rather than how it reads:
 *
 *   **A month is the weeks somebody confirmed.** It used to be a second
 *   reading of the record: a week with a row contributed its lines whatever
 *   its status, and a week with no row at all was filled in by reading the
 *   record directly, with one sentence under the report saying "2 stretches
 *   of the month taken from the record without a weekly account". 155 weeks
 *   have been drafted and none has ever been confirmed, so every monthly
 *   report in the database was that second reading, and nothing said so in
 *   terms anybody would act on.
 *
 *   **Hours do not appear in it.** Not in the summary, not beside an entry,
 *   not under "How this was prepared". The figure stays in the row, because
 *   billing reconciles against it and it is read off the same lines the
 *   report is made of.
 *
 * The renderer is pure, so those questions are asked by rendering a month
 * and reading it. The builder needs a database and is `server-only`, so its
 * half is asked of the source - and the question is asked of what the code
 * does rather than of what it mentions, because the comments in that file
 * name every behaviour it stopped having.
 */
import { readFileSync } from "node:fs";

import { draftMonthlySummary, monthlyReportLines } from "../lib/report-text.ts";

let bad = 0;
const ok = (label) => console.log(`   OK  ${label}`);
const no = (label, got) => {
  bad += 1;
  console.log(`  BAD  ${label}${got === undefined ? "" : `\n       got: ${JSON.stringify(got)}`}`);
};
const is = (label, got, want) => (got === want ? ok(label) : no(label, got));
const has = (label, text, said) =>
  text.includes(said) ? ok(label) : no(label, text.slice(0, 300));
const hasnt = (label, text, said) =>
  text.includes(said) ? no(label, `found "${said}"`) : ok(label);

/** A file with its comments taken out, so a rule is read and not a paragraph. */
const bare = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

/** A month, made up. Synthetic names only: no client reaches this file. */
const month = (over = {}) => ({
  from: "2026-10-01",
  to: "2026-10-31",
  hours: 14.5,
  sections: [
    { service: "WSA Tier 2", code: "WSA2", lines: [] },
    {
      service: "Job Coaching",
      code: "JC",
      lines: [
        { on: "2026-10-06", kind: "hours", text: "Service visit", hours: 4.5 },
        { on: "2026-10-08", kind: "appointment", text: "Appointment on October 8" },
        { on: "2026-10-14", kind: "job", text: "Applied to Zq Warehousing on October 14" },
      ],
    },
  ],
  weeks: [
    { week_start: "2026-09-28", status: "Confirmed", note: "ZZ settled into the shift." },
    { week_start: "2026-10-05", status: "Draft", note: "ZZ not written up yet." },
  ],
  gaps: [{ from: "2026-10-05", to: "2026-10-11" }],
  ...over,
});

const render = (over) =>
  monthlyReportLines("2026-10", month(over), {
    clientName: "ZZ Test",
    counselorName: "ZQ Counselor",
    ownerName: "ZQ Staff",
    summary: "",
  });
const whole = (over) =>
  render(over)
    .map((l) => `${l.on ?? ""} ${l.text}`)
    .join("\n");

console.log("\n── hours do not reach the report ───────────────────────");
{
  const text = whole();
  for (const said of ["hr", "hours", "4.5", "14.5", "billable"]) {
    hasnt(`the report says nothing about ${said}`, text, said);
  }
  // The figure is still in the row, which is what billing reconciles with.
  is("and the content still carries it", month().hours, 14.5);
  const drafts = bare(readFileSync("lib/report-drafts.ts", "utf8"));
  is(
    "the builder still totals the hours onto the row",
    /hours: Math\.round\(hours \* 100\) \/ 100/.test(drafts),
    true,
  );

  // An hours line is an entry like any other, by its sentence.
  has("an hours line is in the report as what happened", text, "Service visit");
  const summary = draftMonthlySummary(month());
  has("the summary counts the visits", summary, "Job Coaching: 1 visit");
  hasnt("and not the hours", summary, "hour");
}

console.log("\n── a month is the weeks somebody confirmed ──────────────");
{
  const drafts = bare(readFileSync("lib/report-drafts.ts", "utf8"));
  is(
    "a week that is not Confirmed is a gap",
    /if \(!row \|\| row\.status !== "Confirmed"\)/.test(drafts),
    true,
  );
  /*
   * And the gap is not filled in from the record.
   *
   * This is the fault the phase exists to fix, so it is asked twice: the
   * gap-closing function takes nothing from the record, and `draftMonth`'s
   * whole path no longer builds a period for a month at all.
   */
  const closeGap = drafts.slice(drafts.indexOf("const closeGap"), drafts.indexOf("for (const week of weekStarts)"));
  hasnt("closing a gap reads nothing off the record", closeGap, "buildPeriodContent");
  const builder = drafts.slice(
    drafts.indexOf("export async function buildMonthContent"),
    drafts.indexOf("export async function draftMonth"),
  );
  hasnt("and neither does the rest of the month builder", builder, "buildPeriodContent");
  is(
    "the services come from the authorizations, not from the weeks",
    /servicesInWindow\(admin, clientId, from, to\)/.test(builder),
    true,
  );
}

console.log("\n── what the report says about its own account ──────────");
{
  // A month with a confirmed week says how many, and carries their words.
  const text = whole();
  has("it says how many weeks were confirmed", text, "1 of 2 weeks confirmed");
  has("and carries the confirmed week's own words", text, "ZZ settled into the shift.");
  hasnt("and not an unconfirmed week's", text, "not written up yet");

  // A month where nobody confirmed anything says that, rather than looking
  // like a month that happened.
  const none = whole({
    sections: [{ service: "Job Coaching", code: "JC", lines: [] }],
    weeks: [
      { week_start: "2026-09-28", status: "Draft", note: "" },
      { week_start: "2026-10-05", status: "Draft", note: "" },
    ],
    gaps: [{ from: "2026-10-01", to: "2026-10-31" }],
  });
  has("an unconfirmed month says so", none, "None of 2 weeks this month was confirmed");
  has("and says nothing from them is in the report", none, "nothing from them is in this report");
  has("the authorized service is still a section", none, "Job Coaching (JC)");
  has("saying nothing was recorded under it", none, "No activity recorded.");
  hasnt("and it does not claim no service was authorized", none, "No service was authorized");
  has("the summary says the month holds nothing", none, "Nothing was recorded for this month.");

  // A client with no authorization at all is a different fact, and says so.
  const unauthorized = whole({ sections: [], weeks: [], gaps: [] });
  has("a month with no authorization says that instead", unauthorized, "No service was authorized");
  has("and says no weekly account was kept", unauthorized, "No weekly account was kept");
}

console.log("\n── the stretches are the practice's own business ────────");
{
  /*
   * §5 puts the gaps in metadata rather than in the report. They were a
   * sentence in it - "2 stretches of the month taken from the record without
   * a weekly account" - which told a counselor about a Monday somebody here
   * missed, and 34 CFR 361.38 is the reason to tell them what the account
   * rests on rather than our own complaint about it.
   */
  const text = whole();
  for (const said of ["stretch", "stretches", "taken from the record", "without a weekly account"]) {
    hasnt(`the report does not say "${said}"`, text, said);
  }
  is("the content still carries them", month().gaps.length, 1);
  const screen = readFileSync("app/(app)/clients/[id]/reports/[month]/page.tsx", "utf8");
  is("and the screen is handed them", /gaps=\{content\.gaps \?\? \[\]\}/.test(screen), true);
  is("along with the weeks", /weeks=\{content\.weeks \?\? \[\]\}/.test(screen), true);
}

console.log("\n── nothing announces what it left out ──────────────────");
{
  // §2's rule, asked of the monthly as well, because the counter lived here.
  const text = whole().toLowerCase();
  for (const said of ["not included here", "held back", "withheld"]) {
    hasnt(`the report does not say "${said}"`, text, said);
  }
}

console.log(
  bad === 0
    ? "\n--- THE MONTHLY REPORT VERIFIED ---\n"
    : `\n--- ${bad} FAULTS IN THE MONTHLY REPORT ---\n`,
);
process.exit(bad === 0 ? 0 : 1);
