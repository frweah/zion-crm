"use client";

import { useActionState } from "react";
import { saveMedicaidPayers, type MedicaidState } from "./medicaid-actions";

const initial: MedicaidState = { error: null, ok: null };

/**
 * Admin → System → Medicaid payers.
 *
 * One switch, and it is the only gate: a payer of type Medicaid and an HCBS
 * Medicaid funding source are both refused while it is off, by one rule in
 * the database that reads this setting (0411). Off is the default and off is
 * what keeps this CRM outside the practice's covered component.
 *
 * The sentence above the choices is the whole reason the screen exists, so it
 * says what off means rather than what the control does.
 */
export function MedicaidForm({ allowed }: { allowed: boolean }) {
  const [state, action, pending] = useActionState(saveMedicaidPayers, initial);

  const options = [
    { value: "off", name: "Off" },
    { value: "on", name: "On" },
  ] as const;

  return (
    <form action={action} className="card" style={{ marginTop: 14 }}>
      {state.error && <div className="alert bad">{state.error}</div>}
      {state.ok && <div className="alert ok">{state.ok}</div>}

      <p className="sub" style={{ marginTop: 0 }}>
        Off keeps every Medicaid record out of this CRM
      </p>

      <p className="sub">
        {allowed ? (
          <span className="chip warn">Medicaid work may be recorded here</span>
        ) : (
          <span className="chip ok">Medicaid work is refused here</span>
        )}
      </p>

      <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
        {options.map((o) => (
          <label key={o.value} style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="radio"
              name="medicaid"
              value={o.value}
              defaultChecked={allowed === (o.value === "on")}
            />
            <span>{o.name}</span>
          </label>
        ))}
      </div>

      <button className="btn" type="submit" disabled={pending} style={{ marginTop: 12 }}>
        {pending ? "Setting…" : "Set Medicaid payers"}
      </button>
    </form>
  );
}
