import Link from "next/link";
import { fmtStamp } from "@/lib/constants";
import { createClient } from "@/lib/supabase/server";
import { DataTable } from "../data-table";
import { PacketAnswer, type AuthChoice } from "./packet-answer";

/**
 * Packets that may have gone out by hand (0429).
 *
 * There is one door that marks an authorization submitted and it is the one
 * that sends the packet. A packet put together in Word and emailed from
 * Outlook calls nothing, and the only trace it leaves is the copy filed in the
 * client's folder, which the agent brings in. This is that copy, as a
 * question: did the packet go out, and if so which authorization was it for.
 *
 * It asks rather than decides. A signed USOR 148 proves the client signed the
 * hours, which is the step before sending, and a second copy of an invoice
 * already paid arrives after. So nothing moves until somebody presses, and
 * "Not a submission" is recorded too — a question nobody can say no to is a
 * list that stops being read.
 */
export default async function PacketsToConfirm() {
  const supabase = await createClient();

  /**
   * Bounded, like every other read of a queue on this page. The view already
   * only reaches back a quarter; fifty rows is more than this practice has
   * filed in a year, and a page of a list is all anybody works at once.
   */
  const { data: rows } = await supabase
    .from("packets_to_confirm")
    .select("*")
    .order("filed_at", { ascending: true })
    .limit(50);

  const packets = rows ?? [];
  if (packets.length === 0) return null;

  /**
   * The authorizations to pick from, for the rows where the view could not
   * choose. It names one only when the client holds exactly one open, which
   * is the whole of the difference between one press and a question.
   */
  const undecided = [...new Set(packets.filter((p) => (p.choices ?? 0) > 1).map((p) => p.client_id))];
  const choicesFor = new Map<string, AuthChoice[]>();
  if (undecided.length > 0) {
    const [{ data: auths }, { data: rules }] = await Promise.all([
      supabase
        .from("authorizations")
        .select("id, client_id, number, service_type, status")
        .in("client_id", undecided as string[])
        .in("status", ["Authorized", "Due"])
        .eq("is_placeholder", false),
      supabase.from("billing_service_rules").select("service, recurrence"),
    ]);
    const monthlyServices = new Set(
      (rules ?? []).filter((r) => r.recurrence === "Monthly").map((r) => r.service),
    );
    for (const a of auths ?? []) {
      const list = choicesFor.get(a.client_id) ?? [];
      list.push({
        id: a.id,
        number: a.number,
        service_type: a.service_type,
        status: a.status,
        monthly: monthlyServices.has(a.service_type),
      });
      choicesFor.set(a.client_id, list);
    }
  }

  return (
    <section id="packets" className="page-section">
      <h2 className="h2">Packets to confirm</h2>
      <p className="sub">Say whether the packet went out.</p>
      <div className="card" style={{ padding: 0 }}>
        <DataTable
          label="packets"
          sortBy
          columns={[
            { key: "client", label: "Client" },
            { key: "paper", label: "What arrived" },
            { key: "auth", label: "Authorization" },
            { key: "filed", label: "Filed" },
            { key: "answer", label: "Did it go out" },
          ]}
          rows={packets.map((p) => {
            const choices: AuthChoice[] =
              (p.choices ?? 0) === 1 && p.auth_id
                ? [
                    {
                      id: p.auth_id,
                      number: p.auth_number,
                      service_type: p.service_type ?? "",
                      status: p.auth_status ?? "",
                      monthly: Boolean(p.monthly),
                    },
                  ]
                : (choicesFor.get(p.client_id ?? "") ?? []);
            return {
              key: String(p.document_id),
              sort: {
                client: p.client_name ?? "",
                paper: p.what_arrived ?? "",
                auth: p.auth_number ?? p.service_type ?? "",
                filed: p.filed_at ?? "",
                answer: "",
              },
              text: [p.client_name, p.what, p.what_arrived, p.auth_number].filter(Boolean).join(" "),
              cells: {
                client: p.client_id ? (
                  <Link href={`/clients/${p.client_id}?tab=billing`}>{p.client_name}</Link>
                ) : (
                  p.client_name
                ),
                paper: (
                  <>
                    {p.what_arrived}
                    <span className="lock"> {p.what}</span>
                  </>
                ),
                auth:
                  (p.choices ?? 0) === 1 ? (
                    <>
                      {p.auth_number ?? p.service_type}
                      <span className="lock"> {p.auth_status}</span>
                    </>
                  ) : (
                    <span className="chip warn">{p.choices} to choose from</span>
                  ),
                filed: (
                  <span style={{ whiteSpace: "nowrap" }}>
                    {p.filed_at ? fmtStamp(p.filed_at) : ""}
                    {p.late && (
                      <span className="chip bad" style={{ marginLeft: 6 }}>
                        {p.working_days_waiting} working days
                      </span>
                    )}
                  </span>
                ),
                answer: (
                  <PacketAnswer
                    documentId={String(p.document_id)}
                    choices={choices}
                    suggestedMonth={p.suggested_month ?? ""}
                  />
                ),
              },
            };
          })}
          empty="Every packet on file has been accounted for."
        />
      </div>
    </section>
  );
}
