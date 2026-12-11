"use client";

import { useActionState } from "react";
import { saveFormServices, type FormServicesState } from "./actions";

const initial: FormServicesState = { error: null, ok: null };

/**
 * One form, and the services that ask for it.
 *
 * Every service is listed against every form rather than offered from a
 * picker, because the question a person is answering is "does a Job Coaching
 * authorization owe this one" and the answer is a tick or not. A service with
 * no live authorization is still shown: it is a service the practice can
 * authorize tomorrow.
 */
export function FormRow({
  id,
  usor,
  name,
  requiredForBilling,
  monthly,
  incoming,
  services,
  options,
  liveCount,
}: {
  id: string;
  usor: string;
  name: string;
  requiredForBilling: boolean;
  monthly: boolean;
  incoming: boolean;
  services: readonly string[];
  options: readonly string[];
  liveCount: Record<string, number>;
}) {
  const [state, action, pending] = useActionState(saveFormServices, initial);

  return (
    <div className="list-item">
      <div className="row2" style={{ alignItems: "baseline", marginBottom: 6 }}>
        <h3 style={{ margin: 0 }}>{usor}</h3>
        {requiredForBilling && <span className="chip">Required before billing</span>}
        {monthly && <span className="chip">Monthly</span>}
        {incoming && <span className="chip">Received from the counselor</span>}
      </div>
      <p className="lock" style={{ margin: "0 0 10px" }}>
        {name}
      </p>

      {state.error && <div className="alert bad">{state.error}</div>}
      {state.ok && <div className="alert ok">{state.ok}</div>}

      <form action={action}>
        <input type="hidden" name="template_id" value={id} />
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
            gap: 4,
          }}
        >
          {options.map((s) => (
            <label key={s} style={{ fontSize: "var(--text-md)", color: "var(--ink)" }}>
              <input
                type="checkbox"
                name="services"
                value={s}
                defaultChecked={services.includes(s)}
                style={{ width: "auto", marginRight: 8 }}
              />
              {s}
              {liveCount[s] ? <span className="lock"> · {liveCount[s]} live</span> : null}
            </label>
          ))}
        </div>
        <div className="row2" style={{ marginTop: 10, alignItems: "center" }}>
          <button className="btn gold" type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </button>
          {services.length === 0 && (
            <span className="lock">No service asks for this one</span>
          )}
        </div>
      </form>
    </div>
  );
}
