"use client";

import Link from "next/link";
import { useActionState } from "react";

import { updateClient, type DetailState } from "./actions";

/**
 * Who bills this client, and what the billing needs to know about them
 * (client record brief, B3).
 *
 * These were on the Details card, which is a card about who somebody is. A
 * caseload, a referring office, a counselor and the WSA dates are none of
 * them about the person: they are how the work is paid for, and they are read
 * by the seat that bills rather than by the seat that does the job search.
 *
 * **The funding source is not editable here.** Who pays is a row now (0410):
 * the payer carries the type, the office, the counselor and the dates, and
 * the funding source is what that payer's type says. Leaving a box for it
 * would be a second place to answer the same question, and the two would
 * disagree within a month.
 */
const BILLING_FIELDS = [
  "billing_staff_id",
  "counselor_id",
  "referring_office",
  "caseload",
  "wsa_tier",
  "wsa_completed",
  "wsa_submitted",
  "wsa_paid",
].join(" ");

const initial: DetailState = { error: null, ok: null };

export type CounselorOption = { id: string; name: string; office: string | null };

export function BillingDetails({
  clientId,
  billingStaffId,
  counselorId,
  referringOffice,
  caseload,
  wsaTier,
  wsaCompleted,
  wsaSubmitted,
  wsaPaid,
  fundingSource,
  staff,
  counselors,
  offices,
  canEdit,
}: {
  clientId: string;
  billingStaffId: string | null;
  counselorId: string | null;
  referringOffice: string;
  caseload: string;
  wsaTier: number | null;
  wsaCompleted: string | null;
  wsaSubmitted: string | null;
  wsaPaid: string | null;
  fundingSource: string;
  staff: { id: string; name: string }[];
  counselors: CounselorOption[];
  offices: string[];
  canEdit: boolean;
}) {
  const [state, action, pending] = useActionState(updateClient, initial);
  const officeChoices = [...new Set([...offices, referringOffice].filter(Boolean))];

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <h3 style={{ marginTop: 0 }}>Billing details</h3>
      {state.error && <p className="alert bad">{state.error}</p>}
      {state.ok && <p className="alert ok">{state.ok}</p>}

      <form action={action}>
        <input type="hidden" name="id" value={clientId} />
        <input type="hidden" name="fields" value={BILLING_FIELDS} />

        <div className="row2">
          <label className="field">
            {/* Two people work a client (0121). This is the one who bills. */}
            Billing staff
            <select name="billing_staff_id" defaultValue={billingStaffId ?? ""} disabled={!canEdit}>
              <option value="">Nobody</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field" style={{ flex: 2 }}>
            Counselor
            <select name="counselor_id" defaultValue={counselorId ?? ""} disabled={!canEdit}>
              <option value="">Not set</option>
              {counselors.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.office ? ` · ${c.office}` : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Referring office
            <select name="referring_office" defaultValue={referringOffice} disabled={!canEdit}>
              <option value="">—</option>
              {officeChoices.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
          <label className="field">
            Caseload
            <input name="caseload" defaultValue={caseload} disabled={!canEdit} />
          </label>
        </div>

        <div className="row2" style={{ marginTop: 10 }}>
          <label className="field">
            WSA tier
            <select name="wsa_tier" defaultValue={wsaTier ? String(wsaTier) : ""} disabled={!canEdit}>
              <option value="">—</option>
              <option value="1">Tier 1</option>
              <option value="2">Tier 2</option>
            </select>
          </label>
          <label className="field">
            WSA completed
            <input name="wsa_completed" type="date" defaultValue={wsaCompleted ?? ""} disabled={!canEdit} />
          </label>
          <label className="field">
            WSA submitted
            <input name="wsa_submitted" type="date" defaultValue={wsaSubmitted ?? ""} disabled={!canEdit} />
          </label>
          <label className="field">
            WSA paid
            <input name="wsa_paid" type="date" defaultValue={wsaPaid ?? ""} disabled={!canEdit} />
          </label>
          {/* Read-only, and the payer says why. */}
          <label className="field">
            Funding source
            <input value={fundingSource} readOnly disabled />
            <span className="lock">
              from the <Link href={`/clients/${clientId}?tab=billing#payers`}>payer</Link>
            </span>
          </label>
        </div>

        {canEdit && (
          <div style={{ marginTop: 12 }}>
            <button className="btn" type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
