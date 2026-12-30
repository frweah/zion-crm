"use client";

import { useState, useActionState } from "react";
import { codeValue, codesForService } from "@/lib/hours-door";
import { logServiceEntry, updateCompletion, type BillingState } from "./actions";
import { today } from "@/lib/constants";

/**
 * Recording delivery from the row that says it is missing.
 *
 * The absence list is the half of Property 1 that turns the structure into
 * behaviour, and it only does that if the thing it asks for can be done where
 * it is asked. A list that says "no delivery recorded" and sends somebody to
 * the Hours tab to find the authorization again is a list that gets read once.
 * So the row carries the door: an hourly authorization takes hours and a flat
 * fee takes its completion date, both in place, both through the actions the
 * rest of Billing already uses.
 *
 * The form opens rather than sitting there. Thirty-four rows each holding a
 * date field and an hours field is a wall, and a wall is as unreadable as no
 * list at all.
 */

const initial: BillingState = { error: null, ok: null };

/**
 * Hours, against one authorization, from its row.
 *
 * `logServiceEntry` is the door — the same one the Hours tab and the client
 * record use — so the three rules in `lib/hours-door.ts` apply here without
 * being restated, and the trigger that refuses a future date or an overrun
 * still refuses. What is pinned is the authorization: it is the one thing the
 * row already knows and the one thing somebody could pick wrongly.
 */
export function RecordHours({
  authId,
  serviceType,
}: {
  authId: string;
  serviceType: string;
}) {
  const [state, action, pending] = useActionState(logServiceEntry, initial);
  const [open, setOpen] = useState(false);
  const codes = codesForService(serviceType);

  if (!open && !state.ok && !state.error) {
    return (
      <button
        type="button"
        className="btn ghost"
        data-record="hours"
        onClick={() => setOpen(true)}
      >
        Log hours
      </button>
    );
  }

  return (
    <>
      {state.error && (
        <div style={{ color: "var(--bad)", fontSize: "var(--text-sm)" }}>{state.error}</div>
      )}
      {state.ok && (
        <div style={{ color: "var(--good)", fontSize: "var(--text-sm)" }}>{state.ok}</div>
      )}
      <form action={action} className="row2" style={{ gap: 6, flexWrap: "wrap" }}>
        <input type="hidden" name="auth_id" value={authId} />
        <input
          name="date"
          type="date"
          max={today()}
          defaultValue={today()}
          required
          style={{ maxWidth: 150 }}
          aria-label="Date"
        />
        <input
          name="hours"
          type="number"
          step="0.25"
          required
          placeholder="Hours"
          style={{ maxWidth: 90 }}
          aria-label="Hours"
        />
        {codes.length > 0 && (
          <select name="primary_code" required style={{ maxWidth: 190 }} aria-label="Primary service">
            <option value="">USOR 95 service</option>
            {codes.map((c) => (
              <option key={c} value={codeValue(c)}>
                {c}
              </option>
            ))}
          </select>
        )}
        <input name="notes" placeholder="Activity" aria-label="Activity notes" style={{ maxWidth: 180 }} />
        <button className="btn gold" type="submit" disabled={pending}>
          {pending ? "Logging" : "Log hours"}
        </button>
      </form>
    </>
  );
}

/**
 * A flat fee's delivery, which is the day the work finished.
 *
 * `updateCompletion` saves it on the completion row the authorization already
 * has. Every flat fee on this list has one; where a row has none the list
 * offers the record instead, because a date field that cannot save is worse
 * than a link.
 *
 * The start date rides along as a hidden field holding what is already there.
 * That action writes both dates in one update, so a form sending the
 * completion on its own writes null over a start date somebody entered — which
 * is how a screen built to record one fact quietly deletes another.
 */
export function RecordCompletion({
  completionId,
  startDate,
}: {
  completionId: string;
  startDate: string | null;
}) {
  const [state, action, pending] = useActionState(updateCompletion, initial);
  const [open, setOpen] = useState(false);

  if (!open && !state.ok && !state.error) {
    return (
      <button
        type="button"
        className="btn ghost"
        data-record="completion"
        onClick={() => setOpen(true)}
      >
        Record completion
      </button>
    );
  }

  return (
    <>
      {state.error && (
        <div style={{ color: "var(--bad)", fontSize: "var(--text-sm)" }}>{state.error}</div>
      )}
      {state.ok && (
        <div style={{ color: "var(--good)", fontSize: "var(--text-sm)" }}>{state.ok}</div>
      )}
      <form action={action} className="row2" style={{ gap: 6 }}>
        <input type="hidden" name="completion_id" value={completionId} />
        <input type="hidden" name="start_date" value={startDate ?? ""} />
        <input
          name="completion"
          type="date"
          max={today()}
          required
          style={{ maxWidth: 150 }}
          aria-label="Completion date"
        />
        <button className="btn gold" type="submit" disabled={pending}>
          {pending ? "Saving" : "Record completion"}
        </button>
      </form>
    </>
  );
}
