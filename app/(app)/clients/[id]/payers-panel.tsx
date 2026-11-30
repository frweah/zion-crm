import { PRACTICE_TZ } from "@/lib/constants";
import { DataTable } from "../../data-table";

/**
 * Who pays for this client, in rank order (0410, and the brief's Billing
 * mock-up).
 *
 * Every client today has one payer and it is USOR, which is why the practice
 * has lived with a single `funding_source` column. The row exists so that the
 * first DSPD or private-pay client slots in without a rebuild: a payer is
 * ranked and dated, carries how it bills and what reference it bills under,
 * and the authorizations hang off it.
 *
 * **Read-only.** Nothing here adds or changes a payer yet: a second payer is
 * a decision with money behind it, Medicaid payers are refused until the
 * owner switches them on (0411), and a form that offered a type the database
 * refuses would teach people to ignore the refusal. It shows what is on the
 * record and where it came from.
 */
export type PayerRow = {
  id: string;
  rank: number;
  payer_type: string;
  name: string;
  bills_through: string | null;
  reference: string | null;
  effective_from: string | null;
  effective_to: string | null;
  counselor_name?: string | null;
};

const day = (iso: string | null) =>
  iso
    ? new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
        timeZone: PRACTICE_TZ,
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "—";

export function PayersPanel({ rows }: { rows: PayerRow[] }) {
  return (
    <section id="payers" style={{ marginBottom: 14 }}>
      <h2 className="h2" style={{ margin: "0 0 8px" }}>
        Payers on this client
      </h2>
      <div className="card" style={{ padding: 0 }}>
        <DataTable
          label="payers"
          columns={[
            { key: "rank", label: "Rank", width: 70 },
            { key: "payer", label: "Payer" },
            { key: "type", label: "Type", width: 120 },
            { key: "bills", label: "Bills through", width: 160 },
            { key: "reference", label: "Reference", width: 140 },
            { key: "effective", label: "Effective", width: 190 },
          ]}
          rows={rows.map((p) => ({
            key: p.id,
            sort: {
              rank: p.rank,
              payer: p.name,
              type: p.payer_type,
              bills: p.bills_through ?? "",
              reference: p.reference ?? "",
              effective: p.effective_from ?? "",
            },
            text: `${p.rank} ${p.name} ${p.payer_type} ${p.reference ?? ""}`,
            cells: {
              rank: p.rank,
              payer: (
                <>
                  <b>{p.name}</b>
                  {p.counselor_name && <div className="lock">counselor {p.counselor_name}</div>}
                </>
              ),
              type: p.payer_type,
              bills: <span className="lock">{p.bills_through || "—"}</span>,
              reference: <span className="lock">{p.reference || "—"}</span>,
              effective: (
                <span className="lock">
                  {day(p.effective_from)} → {p.effective_to ? day(p.effective_to) : "open"}
                </span>
              ),
            },
          }))}
          empty="No payer on this client — every authorization needs one, so this is a record to fix."
        />
      </div>
    </section>
  );
}
