import "server-only";
import { authorizationNumberLabel } from "@/lib/billing";
import { createClient } from "@/lib/supabase/server";
import { ORG } from "@/lib/roles";
import { NOT_IN_REPORTS_FILTER } from "@/lib/contact-methods";
import { money, fmtStamp, today } from "@/lib/constants";
import { REPORT_PRESETS, presetByKey, type ReportPresetKey, type ReportSection } from "@/lib/report-presets";

export { REPORT_PRESETS, presetByKey };
export type { ReportPresetKey, ReportSection };

/**
 * Client activity report, ported from the prototype's buildReport / reportText.
 *
 * The notes that reach here are already filtered by row-level security, so a
 * report never contains anything the person running it could not read on the
 * client record itself.
 */
export type ReportPeriod = "Weekly" | "Monthly";

export async function buildReportText(
  clientId: string,
  kind: ReportPeriod,
  start: string,
  end: string,
  presetKey: ReportPresetKey = "general",
): Promise<{ text: string; noteCount: number; hours: number }> {
  const preset = presetByKey(presetKey);
  const wants = (s: ReportSection) => preset.sections.includes(s);
  const supabase = await createClient();

  const { data: client } = await supabase
    .from("clients")
    .select(
      "id, name, client_no, agency_id, funding_source, referring_office, stage, counselor_id",
    )
    .eq("id", clientId)
    .maybeSingle();

  if (!client) return { text: "Client not found.", noteCount: 0, hours: 0 };

  const [
    counselorResult,
    notesResult,
    authsResult,
    stagesResult,
    tasksResult,
    placementsResult,
    contactsResult,
    jobsResult,
  ] = await Promise.all([
    client.counselor_id
      ? supabase.from("counselors").select("name").eq("id", client.counselor_id).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase
      .from("notes")
      .select("text, type, ts, at, staff_name, category")
      .eq("client_id", clientId)
      // Entered in error is out of reports, in the query as well as in the
      // read policy, because not every caller of this path holds a session.
      .is("in_error_at", null)
      .gte("at", start)
      .lte("at", end)
      .order("ts"),
    supabase
      .from("authorizations")
      .select("id, number, service_type")
      .eq("client_id", clientId),
    supabase
      .from("client_stage_history")
      .select("stage, at")
      .eq("client_id", clientId)
      .gte("at", start)
      .lte("at", end)
      .order("at"),
    supabase
      .from("tasks")
      .select("title, done_at")
      .eq("client_id", clientId)
      .eq("status", "Done")
      .gte("done_at", start)
      .lte("done_at", end),
    supabase.from("placements").select("*").eq("client_id", clientId),
    supabase
      // A voicemail's outcome is the client's own words - read off the
      // recording by a machine - and they stay on the record and out of
      // anything sent to a counselor (owner, 27 Nov 2026). The exclusion is
      // the `.not()` below. It is commented here rather than beside itself
      // because check-unbounded-reads walks a method chain to the first comma
      // at depth zero and does not skip comments: a comma inside the chain
      // ends it early and the `.eq()` that bounds this read is never seen.
      .from("contact_log")
      .select("date, method, topic, outcome")
      .not("method", "in", NOT_IN_REPORTS_FILTER)
      .eq("client_id", clientId)
      .gte("date", start)
      .lte("date", end)
      .order("date"),
    supabase
      .from("client_job_history")
      .select(
        "employer_name, title, status, applied_on, interview_on, follow_up_on, decided_on, outcome, wage_range, location",
      )
      .eq("client_id", clientId)
      // Not the ones entered in error (0421). This is the report that goes to
      // the counselor, so a job nobody applied for must not be in it.
      .is("in_error_at", null)
      .order("status_rank", { ascending: false }),
  ]);

  const auths = authsResult.data ?? [];
  const authIds = auths.map((a) => a.id);
  const authById = new Map(auths.map((a) => [a.id, a]));

  const [entriesResult, invoicesResult] = await Promise.all([
    authIds.length
      ? supabase
          .from("service_entries")
          .select("auth_id, date, hours, non_billable, notes")
          .in("auth_id", authIds)
          .gte("date", start)
          .lte("date", end)
          .order("date")
      : Promise.resolve({ data: [] }),
    authIds.length
      ? supabase
          .from("billed_work")
          .select("number, billed_on, amount, status, paid_on, paid_amount")
          .in("auth_id", authIds)
          .gte("billed_on", start)
          .lte("billed_on", end)
          .order("billed_on")
      : Promise.resolve({ data: [] }),
  ]);

  // Personal is dropped here rather than in each of the three places below,
  // because this builder hands the same array to the summary, the body and the
  // count it returns, and a filter applied to two of the three is the kind of
  // near-miss that puts somebody's housing in front of their counselor. 0266
  // has the reasoning; lib/report-period does the same thing for the monthly
  // report.
  const notes = (notesResult.data ?? []).filter((n) => n.category !== "Personal");
  const entries = entriesResult.data ?? [];
  const stages = stagesResult.data ?? [];
  const tasksDone = tasksResult.data ?? [];
  const contacts = contactsResult.data ?? [];
  const invoices = invoicesResult.data ?? [];

  const inRange = (d: string | null) => Boolean(d && d >= start && d <= end);

  // A job belongs in the report if something happened to it in the period, or
  // if it is still live — a counselor asking about the job search wants the
  // interview next week as much as the application last week.
  const OPEN = ["Applied", "Follow-up", "Interview", "Offer"];
  const jobs = (jobsResult.data ?? []).filter(
    (j) =>
      inRange(j.applied_on) ||
      inRange(j.interview_on) ||
      inRange(j.decided_on) ||
      OPEN.includes(j.status ?? ""),
  );
  const placements = (placementsResult.data ?? []).filter(
    (p) =>
      inRange(p.start_date) || inRange(p.check30) || inRange(p.check60) || inRange(p.check90),
  );

  const billable = entries.filter((e) => !e.non_billable);
  const hours = billable.reduce((t, e) => t + Number(e.hours), 0);
  const nonBillable = entries.length - billable.length;

  const byType: Record<string, number> = {};
  for (const n of notes) byType[n.type || "General"] = (byType[n.type || "General"] ?? 0) + 1;

  const L: string[] = [];
  L.push(`${ORG.name.toUpperCase()} — ${kind.toUpperCase()} ${preset.label.toUpperCase()}`);
  L.push(`${ORG.address} · ${ORG.phone} · ${ORG.email} · ${ORG.web}`);
  L.push(
    `Client: ${client.name}${client.client_no ? `  (Client #${client.client_no})` : ""}${
      client.agency_id ? `  USOR ID ${client.agency_id}` : ""
    }`,
  );
  L.push(
    `Counselor: ${counselorResult.data?.name ?? "—"}    Office: ${
      client.referring_office || "—"
    }    Funding: ${client.funding_source}`,
  );
  L.push(
    `Period: ${start} to ${end}    Current stage: ${client.stage}    Prepared: ${today()}`,
  );
  L.push("");
  L.push("SUMMARY");
  L.push(
    `- ${notes.length} activity note${notes.length === 1 ? "" : "s"}${
      Object.keys(byType).length
        ? " (" +
          Object.entries(byType)
            .map(([k, v]) => `${k}: ${v}`)
            .join(", ") +
          ")"
        : ""
    }`,
  );
  L.push(
    `- ${hours} billable service hour${hours === 1 ? "" : "s"} logged${
      nonBillable ? ` (+${nonBillable} non-billable entries)` : ""
    }`,
  );
  if (stages.length) {
    L.push(
      `- Stage change${stages.length === 1 ? "" : "s"}: ${stages
        .map((h) => `${h.stage} (${h.at})`)
        .join(" → ")}`,
    );
  }
  if (placements.length) {
    L.push(
      `- Placement activity: ${placements
        .map(
          (p) =>
            `${p.employer || "employer TBD"}${p.start_date ? " started " + p.start_date : ""}${
              p.check30 ? ", 30-day check " + p.check30 : ""
            }${p.check60 ? ", 60-day check " + p.check60 : ""}${
              p.check90 ? ", 90-day check " + p.check90 : ""
            }`,
        )
        .join("; ")}`,
    );
  }
  if (jobs.length && wants("jobs")) {
    const applied = jobs.filter((j) => inRange(j.applied_on)).length;
    const interviews = jobs.filter((j) => inRange(j.interview_on)).length;
    L.push(
      `- ${applied} application${applied === 1 ? "" : "s"} and ${interviews} interview${
        interviews === 1 ? "" : "s"
      } in the period; ${jobs.length} job${jobs.length === 1 ? "" : "s"} being worked`,
    );
  }
  if (contacts.length) {
    L.push(`- ${contacts.length} counselor contact${contacts.length === 1 ? "" : "s"}`);
  }
  if (tasksDone.length) {
    L.push(`- ${tasksDone.length} task${tasksDone.length === 1 ? "" : "s"} completed`);
  }

  if (wants("jobs") && jobs.length) {
    L.push("");
    L.push("JOB SEARCH");
    for (const j of jobs) {
      const dates = [
        j.applied_on && `applied ${j.applied_on}`,
        j.interview_on && `interview ${j.interview_on}`,
        j.follow_up_on && `follow-up ${j.follow_up_on}`,
        j.decided_on && `decided ${j.decided_on}`,
      ].filter(Boolean);
      L.push(
        `${j.status} — ${j.employer_name}${j.title ? " — " + j.title : ""}${
          j.location ? " (" + j.location + ")" : ""
        }`,
      );
      if (dates.length) L.push(`   ${dates.join(", ")}`);
      if (j.outcome) L.push(`   ${j.outcome}`);
    }
  }

  if (wants("activity")) {
    L.push("");
    L.push("ACTIVITY LOG");
    if (!notes.length) L.push("(no notes in this period)");
    for (const n of notes) {
      L.push(`${n.ts ? fmtStamp(n.ts) : n.at} — ${n.type || "General"} — ${n.staff_name || "—"}`);
      L.push(`   ${n.text}`);
    }
  }

  if (entries.length && wants("hours")) {
    L.push("");
    L.push("SERVICE HOURS");
    for (const e of entries) {
      const a = authById.get(e.auth_id);
      L.push(
        `${e.date} — ${e.hours} hr${e.non_billable ? " (non-billable)" : ""} — ${
          a?.service_type ?? ""
        } ${a?.number ?? ""}${e.notes ? " — " + e.notes : ""}`,
      );
    }
  }

  if (wants("placements") && placements.length) {
    L.push("");
    L.push("PLACEMENTS");
    for (const p of placements) {
      L.push(
        `${p.employer || "employer TBD"}${p.title ? " — " + p.title : ""}${
          p.start_date ? " — started " + p.start_date : ""
        }`,
      );
      const checks = [
        p.check30 && `30-day ${p.check30}`,
        p.check60 && `60-day ${p.check60}`,
        p.check90 && `90-day ${p.check90}`,
      ].filter(Boolean);
      if (checks.length) L.push(`   checks: ${checks.join(", ")}`);
    }
  }

  if (contacts.length && wants("contacts")) {
    L.push("");
    L.push("COUNSELOR CONTACTS");
    for (const c of contacts) {
      L.push(`${c.date} — ${c.method} — ${c.topic}${c.outcome ? " — " + c.outcome : ""}`);
    }
  }

  if (tasksDone.length && wants("tasks")) {
    L.push("");
    L.push("TASKS COMPLETED");
    for (const t of tasksDone) L.push(`- ${t.title}`);
  }

  if (invoices.length && wants("billing")) {
    L.push("");
    L.push("BILLING IN PERIOD");
    for (const i of invoices) {
      L.push(
        `${i.billed_on} — ${authorizationNumberLabel(i)} — ${money(
          Number(i.paid_amount ?? i.amount),
        )} — ${i.status}${i.paid_on ? " " + i.paid_on : ""}`,
      );
    }
  }

  if (wants("next")) {
    L.push("");
    L.push("NEXT STEPS");
    L.push("(staff to complete)");
  }

  return { text: L.join("\n"), noteCount: notes.length, hours };
}
