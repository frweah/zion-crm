"use client";

import { useRef, useState, useActionState } from "react";
import type { ServiceRate } from "@/lib/rate-schedule";
import { codeValue, codesForService } from "@/lib/hours-door";
import { outsidePeriodWarning } from "@/lib/outside-period";
import {
  addAuthorization,
  logServiceEntry,
  updateCompletion,
  type BillingState,
} from "./actions";
import {
  today,
  money,
  SERVICE_TYPES,
  COACHING_CODES,
} from "@/lib/constants";

const initial: BillingState = { error: null, ok: null };

type Option = { id: string; name: string };

export type AuthOption = {
  id: string;
  label: string;
  serviceType: string;
  rateType: string;
  rate: number;
  totalHours: number | null;
  used: number;
  startDate?: string | null;
  endDate?: string | null;
  staleDate?: string | null;
};

function Message({ state }: { state: BillingState }) {
  if (state.error) return <div className="alert bad">{state.error}</div>;
  if (state.ok) return <div className="alert ok">{state.ok}</div>;
  return null;
}


export function AddAuthorizationForm({
  clients,
  rates,
  client,
  compact,
}: {
  clients: Option[];
  /**
   * From the rate schedule, not from a constant in the code (§13.13).
   *
   * There used to be a hard-coded copy here, and it said Job Development + HQ
   * Indicator was 560 when the schedule says 1,120 - so the form offered half
   * the rate for a service the practice bills every month. A rate belongs in
   * the schedule Admin can change, in one place.
   */
  rates: Record<string, ServiceRate>;
  /** Preset and fixed, when the form is opened from a client's own record. */
  client?: Option;
  /** Without the card and heading, for a panel that has its own. */
  compact?: boolean;
}) {
  const [state, action, pending] = useActionState(addAuthorization, initial);
  const [service, setService] = useState("Job Coaching");
  const scheduled = rates[service];
  const [rateType, setRateType] = useState(scheduled?.rateType ?? "Hourly");
  const [paid, setPaid] = useState(false);
  const [find, setFind] = useState("");

  /**
   * The client, found by typing rather than scrolled to.
   *
   * A select of every client the practice has ever had is a scroll of several
   * hundred, and the one being billed is the one just spoken to (owner,
   * 26 Oct 2026). Opened from a client's own record there is nothing to find:
   * the name is shown and the id travels in a hidden field.
   */
  const matching = client
    ? []
    : find.trim().length < 2
      ? []
      : clients
          .filter((c) => c.name.toLowerCase().includes(find.trim().toLowerCase()))
          .slice(0, 8);
  const [chosen, setChosen] = useState<Option | null>(null);
  const picked = client ?? chosen;

  const body = (
    <form action={action}>
      <Message state={state} />

      {/* ── who it is for ─────────────────────────────────── */}
      {client ? (
        <input type="hidden" name="client_id" value={client.id} />
      ) : (
        <div className="field">
          <label htmlFor="add-auth-client">Client</label>
          {picked ? (
            <div className="row2" style={{ gap: 8, alignItems: "center" }}>
              <input type="hidden" name="client_id" value={picked.id} />
              <b>{picked.name}</b>
              <button type="button" className="btn ghost" onClick={() => { setChosen(null); setFind(""); }}>
                Somebody else
              </button>
            </div>
          ) : (
            <>
              <input
                id="add-auth-client"
                type="search"
                value={find}
                onChange={(e) => setFind(e.target.value)}
                placeholder="Start typing a name"
                autoComplete="off"
              />
              {matching.length > 0 && (
                <div className="file-targets" style={{ marginTop: 4 }}>
                  {matching.map((c) => (
                    <button key={c.id} type="button" className="file-target" onClick={() => setChosen(c)}>
                      <span>{c.name}</span>
                    </button>
                  ))}
                </div>
              )}
              {find.trim().length >= 2 && matching.length === 0 && (
                <p className="empty" style={{ margin: "4px 0 0" }}>
                  Nobody matches “{find}”.
                </p>
              )}
            </>
          )}
        </div>
      )}

      {/* ── what it is ────────────────────────────────────── */}
      <div className="row2">
        <label className="field">
          Authorization number
          <input name="number" placeholder="V10…" autoComplete="off" />
        </label>
        <label className="field">
          Service
          <select
            name="service_type"
            value={service}
            onChange={(e) => {
              setService(e.target.value);
              const d = rates[e.target.value];
              if (d) setRateType(d.rateType);
            }}
          >
            {SERVICE_TYPES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="field" style={{ maxWidth: 170 }}>
          Start
          <input name="start_date" type="date" defaultValue={today()} />
        </label>
        <label className="field" style={{ maxWidth: 170 }}>
          End
          <input name="end_date" type="date" />
        </label>
      </div>

      {/* ── what it is worth ──────────────────────────────── */}
      <div className="row2" style={{ marginTop: 10 }}>
        <label className="field" style={{ maxWidth: 150 }}>
          Priced
          <select
            name="rate_type"
            value={rateType}
            onChange={(e) => setRateType(e.target.value as "Hourly" | "Flat Fee")}
          >
            <option value="Flat Fee">As an amount</option>
            <option value="Hourly">By the hour</option>
          </select>
        </label>
        <label className="field" style={{ maxWidth: 150 }}>
          {rateType === "Hourly" ? "Rate an hour ($)" : "Amount ($)"}
          <input
            name="rate"
            type="number"
            step="0.01"
            key={service}
            defaultValue={scheduled?.fee ?? ""}
            required
          />
        </label>
        {rateType === "Hourly" && (
          <label className="field" style={{ maxWidth: 150 }}>
            Hours
            <input name="total_hours" type="number" step="0.25" required />
          </label>
        )}
        {/* Where the figure came from, so a different one on the PDF is a
            decision somebody makes rather than a field they overwrite
            without knowing what it was (§13.13). */}
        <p className="lock" style={{ alignSelf: "end", margin: 0, flex: 1 }}>
          {scheduled ? scheduled.basis : "The rate schedule does not price this service"}
        </p>
      </div>

      <div className="row2" style={{ marginTop: 10 }}>
        <label className="field" style={{ maxWidth: 180 }}>
          Received on
          <input name="received_on" type="date" defaultValue={today()} />
        </label>
        {/*
         * Was "Required forms before payment", writing free text to
         * authorizations.requires_forms. Which forms a service asks for is
         * form_templates now, edited on Settings -> Forms and shown on the
         * authorization itself, so the field stopped being a list and went
         * back to being what it always was: a note. Of the fourteen rows that
         * ever carried anything, eleven said exactly what the table says.
         * The column itself went in 0439.
         */}
        <label className="field" style={{ flex: 2 }}>
          Note
          <input name="note" placeholder="e.g. work schedule attached, hours 211-230" />
        </label>
      </div>

      {/* ── already paid ──────────────────────────────────── */}
      <label className="row2" style={{ gap: 8, alignItems: "baseline", marginTop: 12 }}>
        <input type="checkbox" name="mark_paid" checked={paid} onChange={(e) => setPaid(e.target.checked)} />
        <span>
          Already paid <span className="lock">it was issued, worked and settled before now</span>
        </span>
      </label>

      {paid && (
        <div className="row2" style={{ marginTop: 8 }}>
          <label className="field" style={{ maxWidth: 180 }}>
            Date paid
            <input name="paid_on" type="date" defaultValue={today()} required max={today()} />
          </label>
          <label className="field" style={{ maxWidth: 170 }}>
            Amount paid ($)
            <input name="paid_amount" type="number" step="0.01" placeholder="what it is worth" />
          </label>
        </div>
      )}

      <button
        className="btn gold"
        type="submit"
        disabled={pending || !picked}
        style={{ marginTop: 12 }}
      >
        {pending ? "Saving…" : paid ? "Save it as paid" : "Save authorization"}
      </button>
    </form>
  );

  if (compact) return body;
  return (
    <div className="card">
      <h3>Type it in</h3>
      {body}
    </div>
  );
}

export function ServiceEntryForm({ auths }: { auths: AuthOption[] }) {
  const [state, action, pending] = useActionState(logServiceEntry, initial);
  const [authId, setAuthId] = useState("");
  const [on, setOn] = useState(today());

  const auth = auths.find((a) => a.id === authId);
  const outside = auth
    ? outsidePeriodWarning(
        {
          number: auth.label.split(" · ")[0],
          service_type: auth.serviceType,
          start_date: auth.startDate,
          end_date: auth.endDate,
          stale_date: auth.staleDate,
        },
        on,
      )
    : null;
  const remaining = auth?.totalHours != null ? auth.totalHours - auth.used : null;
  // The same rule the client record's door reads (`lib/hours-door.ts`), so
  // the two cannot drift: they had three different answers before step 3.
  const codes = codesForService(auth?.serviceType);

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <Message state={state} />
      <form action={action}>
        <div className="row2">
          <label className="field" style={{ flex: 2 }}>
            Authorization
            <select
              name="auth_id"
              required
              value={authId}
              onChange={(e) => setAuthId(e.target.value)}
            >
              <option value="">— choose —</option>
              {auths.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field" style={{ maxWidth: 170 }}>
            Date
            <input
              name="date"
              type="date"
              max={today()}
              value={on}
              onChange={(e) => setOn(e.target.value)}
              required
            />
          </label>
          <label className="field" style={{ maxWidth: 110 }}>
            Hours
            <input name="hours" type="number" step="0.25" required />
          </label>
        </div>

        <div className="row2" style={{ marginTop: 10 }}>
          {codes.length > 0 && (
            <>
              <label className="field">
                Primary service (USOR 95)
                <select name="primary_code" required>
                  <option value="">—</option>
                  {codes.map((c) => (
                    <option key={c} value={codeValue(c)}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Secondary service
                <select name="secondary_code" defaultValue="">
                  <option value="">—</option>
                  {codes.map((c) => (
                    <option key={c} value={codeValue(c)}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          <label className="field" style={{ flex: 3 }}>
            Activity notes
            <input name="notes" />
          </label>
          <label style={{ fontSize: "var(--text-sm)", whiteSpace: "nowrap" }}>
            <input type="checkbox" name="non_billable" style={{ width: "auto", marginRight: 4 }} />
            Non-billable
          </label>
          <button className="btn gold" type="submit" disabled={pending}>
            {pending ? "Logging…" : "Log"}
          </button>
        </div>

        {outside ? <div className="alert">{outside}</div> : null}

        {auth && remaining !== null && (
          <div
            style={{
              fontSize: "var(--text-sm)",
              marginTop: 10,
              color: remaining <= 0 ? "var(--bad)" : "var(--muted)",
            }}
          >
            {remaining <= 0
              ? `No hours left on ${auth.label.split(" · ")[0]} — request additional hours before logging more.`
              : `${remaining} hrs remaining on ${auth.label.split(" · ")[0]}.`}
          </div>
        )}
      </form>
    </div>
  );
}

/**
 * The start and completion dates of one flat-fee completion, saved in place.
 *
 * This is one cell of the completions table, not a whole row: the page draws
 * the row's other columns as plain values, so the list can be the one table
 * with sorting and filtering like every other list of records.
 */
export function CompletionDates({
  completionId,
  startDate,
  completion,
}: {
  completionId: string;
  startDate: string | null;
  completion: string | null;
}) {
  const [state, action, pending] = useActionState(updateCompletion, initial);

  return (
    <>
      <form action={action} className="row2" style={{ gap: 6 }}>
        <input type="hidden" name="completion_id" value={completionId} />
        <input
          name="start_date"
          type="date"
          max={today()}
          defaultValue={startDate ?? ""}
          style={{ maxWidth: 150 }}
          aria-label="Start date"
        />
        <input
          name="completion"
          type="date"
          max={today()}
          defaultValue={completion ?? ""}
          style={{ maxWidth: 150 }}
          aria-label="Completion date"
        />
        <button className="btn ghost" type="submit" disabled={pending}>
          {pending ? "…" : "Save"}
        </button>
      </form>
      {state.error && <div style={{ color: "var(--bad)", fontSize: "var(--text-sm)" }}>{state.error}</div>}
    </>
  );
}

/*
 * NewInvoiceForm and InvoiceAction were here. §10: there is no "New invoice"
 * anywhere, and no status to mark by hand - an authorization becomes Submitted
 * when its packet is sent and Paid when a warrant matches it.
 */

