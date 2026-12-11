"use client";

import Link from "next/link";
import { useActionState } from "react";
import { generateForm } from "../../../../billing/authorizations/actions";
import { templateById } from "@/lib/form-templates";
import { NO_SERVICE } from "@/lib/forms-owed";

/**
 * The forms this month owes, where the month is read and signed.
 *
 * Step 5 of the forms brief: the month hands the forms over. Which had to be
 * built carefully, because §13.10 says forms are generated and not filled, and
 * the client record's Forms tab had its "Start a form" taken out for exactly
 * that reason - "a list of blank forms to pick from, and three questions the
 * authorization already knows the answers to".
 *
 * This is not that. It asks nothing. Each row names one form, one
 * authorization and one month, and the button calls `generateForm`, which is
 * the same maker the authorization record calls and the only one there is. The
 * rule that says which forms are owed is `forms_owed_board`, read through
 * `lib/forms-owed.ts`, so this screen and Billing's own list cannot disagree.
 *
 * It renders for whoever may bill, because `generateForm` is gated on
 * `billingHands()` and a button that fails for the person looking at it is
 * worse than no button. Everybody else gets the list, which is the half that
 * tells them where the month stands.
 */
export function FormsForTheMonth({
  month,
  clientId,
  canProduce,
  rows,
}: {
  /** "2026-11-01"; the form wants "2026-11". */
  month: string;
  clientId: string;
  canProduce: boolean;
  rows: {
    authId: string;
    serviceType: string;
    status: string;
    owedIds: readonly string[];
    state: string;
  }[];
}) {
  const [state, action, pending] = useActionState(generateForm, {
    error: null as string | null,
    ok: null as string | null,
  });

  const owing = rows.filter((r) => r.owedIds.length > 0);
  if (owing.length === 0) return null;

  return (
    <section className="page-section">
      <h2 className="h2">Forms this month</h2>
      {state.error && <div className="alert bad">{state.error}</div>}
      <div className="card">
        <ul className="list">
          {owing.map((r) => (
            <li key={r.authId}>
              <Link href={`/billing/authorizations/${r.authId}`} style={{ color: "var(--teal)" }}>
                {r.serviceType}
              </Link>{" "}
              <span className="chip">{r.status}</span>
              {r.state === NO_SERVICE && (
                <span className="lock"> · nothing delivered this month</span>
              )}
              <form action={action} className="record-actions" style={{ marginTop: 6 }}>
                <input type="hidden" name="auth_id" value={r.authId} />
                <input type="hidden" name="asked_month" value={month.slice(0, 7)} />
                {r.owedIds.map((id) => (
                  <button
                    key={id}
                    className="btn"
                    name="template_id"
                    value={id}
                    disabled={pending || !canProduce}
                  >
                    {pending ? "…" : `Produce ${templateById(id)?.usor ?? id}`}
                  </button>
                ))}
              </form>
            </li>
          ))}
        </ul>
        <p className="lock" style={{ margin: "8px 0 0" }}>
          Each comes up filled in from this month, on{" "}
          <Link href={`/clients/${clientId}?tab=documents`} style={{ color: "var(--teal)" }}>
            the client&apos;s forms
          </Link>
          .
        </p>
      </div>
    </section>
  );
}
