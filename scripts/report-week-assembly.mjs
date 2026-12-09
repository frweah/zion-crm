/**
 * What the assembly layer makes of one week, client by client.
 *
 *   node --env-file=.env.local scripts/report-week-assembly.mjs 2026-11-30
 *
 * Acceptance tests 1 and 2 of the reporting spec, which are a question rather
 * than a rule: how many clients come out of a week with nothing that may be
 * said to them, and is each of those really empty. Nothing is asserted and
 * nothing is written - it reads the week through `assembleClientPeriod` and
 * prints what came back, because the number it prints is the evidence the
 * owner reads before anybody tunes a classifier.
 *
 * It names clients, so its output goes to the scratchpad and never into the
 * repository. Run with the service key: the scheduler sees every client, and
 * a count taken through one person's row-level security is a count of their
 * caseload rather than of the week.
 */
import { registerHooks } from "node:module";
import { createClient } from "@supabase/supabase-js";

import { addDays } from "../lib/report-weeks.ts";

/*
 * `lib/client-period.ts` opens with `import "server-only"`, which is there to
 * stop the assembler being bundled into a browser and throws for anything
 * that is not a server component - a command-line script included. A script
 * run with the service key is the server, so the import is answered with
 * nothing rather than the guard being taken out of the module: the guard is
 * doing its job for the build, and weakening it there to run a report would
 * be the wrong trade.
 */
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
    return next(spec, ctx);
  },
});
const { assembleClientPeriod } = await import("../lib/client-period.ts");

const from = (process.argv[2] ?? "").trim();
if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) {
  console.error(
    "Usage: node --env-file=.env.local scripts/report-week-assembly.mjs <from> [to]",
  );
  process.exit(1);
}
/*
 * A week by default, and any window with a second date: the acceptance tests
 * ask about one week, and the question underneath them - what a month holds -
 * is the same read over a longer span.
 */
const to = (process.argv[3] ?? "").trim() || addDays(from, 6);

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed.");
  process.exit(1);
}
const supabase = createClient(url, key, { auth: { persistSession: false } });

const { data: clients, error } = await supabase
  .from("clients")
  .select("id, name, client_no, stage, status")
  .eq("status", "Active")
  .order("client_no");

if (error) {
  console.error(error.message);
  process.exit(1);
}

console.log(`Week ${from} to ${to} — ${clients.length} active clients\n`);

const rows = [];
for (const c of clients) {
  const period = await assembleClientPeriod(supabase, c.id, from, to);
  const by = (a) => period.items.filter((i) => i.audience === a);
  rows.push({
    no: c.client_no,
    name: c.name,
    stage: c.stage,
    client: by("client"),
    counselor: by("counselor"),
    internal: by("internal"),
    items: period.items.length,
    hours: period.hours,
    gaps: period.gaps.length,
  });
}

const fallbacks = rows.filter((r) => r.client.length === 0);

for (const r of rows) {
  const mark = r.client.length === 0 ? "FALLBACK" : "        ";
  console.log(
    `${mark}  #${r.no ?? "----"}  ${r.name.padEnd(26)}  ${r.stage.padEnd(18)}  ` +
      `client ${String(r.client.length).padStart(2)}  counselor ${String(r.counselor.length).padStart(2)}  ` +
      `internal ${String(r.internal.length).padStart(2)}  hours ${r.hours}  gaps ${r.gaps}`,
  );
  for (const i of r.client) {
    console.log(`            client item: ${i.kind} ${i.date} ${i.standing ? "[standing] " : ""}${i.offered ? "[offered] " : ""}${i.text}`);
  }
}

console.log(
  `\n${fallbacks.length} of ${rows.length} clients have nothing that may be said to them this week.`,
);
console.log("Each of those, with everything the week did hold:\n");
for (const r of fallbacks) {
  console.log(`#${r.no ?? "----"}  ${r.name}  (${r.stage})`);
  for (const i of [...r.counselor, ...r.internal]) {
    console.log(`    ${i.audience.padEnd(9)} ${i.kind} ${i.date} ${i.standing ? "[standing] " : ""}${i.offered ? "[offered] " : ""}${i.text}`);
  }
  if (r.items === 0) console.log("    nothing at all in the window");
  console.log("");
}
