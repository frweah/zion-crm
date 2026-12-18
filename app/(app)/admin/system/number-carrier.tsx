"use client";

import { useActionState } from "react";
import { DataTable } from "../../data-table";
import { addOverride, removeOverride, type OverrideState } from "./number-carrier-actions";

const initial: OverrideState = { error: null, ok: null };

export type Override = {
  phone: string;
  provider: "ghl" | "twilio";
  note: string;
  since: string;
  staff_name: string | null;
};

const named = (provider: string) => (provider === "twilio" ? "Twilio" : "GoHighLevel");

/**
 * Admin → System → Client line, under the switch (0450).
 *
 * The switch above moves every number at once, which is what a cutover wants
 * and what proving one cannot use: the proof needs a single handset on the
 * new carrier while every client carries on as they were. A row here is that
 * handset.
 *
 * It sits under the switch rather than on its own screen because the two are
 * one question - which carrier carries this - and a screen that has to be
 * found separately is a screen where a forgotten row lives for months.
 */
export function NumberOverrides({ rows, provider }: { rows: Override[]; provider: string }) {
  const [state, action, pending] = useActionState(addOverride, initial);

  return (
    <div className="card" style={{ marginTop: 14 }}>
      <h3 style={{ marginTop: 0 }}>Number overrides</h3>
      <p className="sub">A number here ignores the switch above.</p>

      {state.error && <div className="alert bad">{state.error}</div>}
      {state.ok && <div className="alert ok">{state.ok}</div>}

      <DataTable
        label="Number overrides"
        columns={[
          { key: "phone", label: "Number" },
          { key: "carrier", label: "Carrier" },
          { key: "note", label: "Why" },
          { key: "since", label: "Since" },
          { key: "take", label: "" },
        ]}
        rows={rows.map((r) => ({
          key: r.phone,
          text: `${r.phone} ${named(r.provider)} ${r.note}`,
          sort: { since: r.since, phone: r.phone },
          cells: {
            phone: r.phone,
            carrier: <span className="chip">{named(r.provider)}</span>,
            note: r.note,
            since: r.staff_name ? `${r.since} \u00b7 ${r.staff_name}` : r.since,
            take: <RemoveButton phone={r.phone} />,
          },
        }))}
        empty={`Nothing here \u2014 every number goes by ${named(provider)}.`}
      />

      <form action={action} style={{ marginTop: 14, display: "grid", gap: 8 }}>
        <div className="row2" style={{ alignItems: "flex-end" }}>
          <label className="field">
            Number
            <input name="phone" type="tel" required placeholder="801-555-0123" />
          </label>
          <label className="field">
            Carrier
            <select name="provider" defaultValue="twilio">
              <option value="twilio">Twilio</option>
              <option value="ghl">GoHighLevel</option>
            </select>
          </label>
        </div>
        <label className="field">
          Why
          <input name="note" type="text" required placeholder="Proving the new carrier on a test handset" />
        </label>
        <button className="btn" type="submit" disabled={pending} style={{ justifySelf: "start" }}>
          {pending ? "Adding…" : "Add the number"}
        </button>
      </form>
    </div>
  );
}

/**
 * Its own component so the row being removed is the row that reports back.
 * One shared state across the table would put a refusal about one number
 * under every other one.
 */
function RemoveButton({ phone }: { phone: string }) {
  const [state, action, pending] = useActionState(removeOverride, initial);

  return (
    <form action={action} style={{ display: "inline" }}>
      <input type="hidden" name="phone" value={phone} />
      <button className="btn ghost" type="submit" disabled={pending} style={{ padding: "2px 10px" }}>
        {pending ? "…" : "Remove"}
      </button>
      {state.error && (
        <div style={{ color: "var(--bad)", fontSize: "var(--text-sm)" }}>{state.error}</div>
      )}
    </form>
  );
}
