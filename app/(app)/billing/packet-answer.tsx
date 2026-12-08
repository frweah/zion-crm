"use client";

import { useActionState } from "react";
import { answerPacket, type PacketState } from "./packet-actions";

const initial: PacketState = { error: null, ok: null };

export type AuthChoice = {
  id: string;
  number: string | null;
  service_type: string;
  status: string;
  monthly: boolean;
};

/**
 * The two answers, and the one question that cannot be guessed.
 *
 * Where the client holds a single open authorization it is already chosen and
 * the answer is one press. Where they hold more than one it is picked, because
 * a guess between two authorizations bills the wrong one and that is found at
 * the end of a month when the payment is short.
 *
 * The month is asked only for a monthly service. Job Coaching bills on a
 * monthly child authorization, and a month taken off a document filed in
 * December for November's hours would open a child for the wrong period.
 */
export function PacketAnswer({
  documentId,
  choices,
  suggestedMonth,
}: {
  documentId: string;
  choices: AuthChoice[];
  suggestedMonth: string;
}) {
  const [state, action, pending] = useActionState(answerPacket, initial);

  if (state.ok) return <span className="chip ok">{state.ok}</span>;

  const only = choices.length === 1 ? choices[0] : null;
  const monthly = only ? only.monthly : choices.some((c) => c.monthly);

  return (
    <form action={action} style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
      <input type="hidden" name="document_id" value={documentId} />
      {only ? (
        <input type="hidden" name="auth_id" value={only.id} />
      ) : (
        <select name="auth_id" defaultValue="" aria-label="Which authorization">
          <option value="">Which authorization</option>
          {choices.map((c) => (
            <option key={c.id} value={c.id}>
              {(c.number || c.service_type) + " — " + c.service_type}
            </option>
          ))}
        </select>
      )}
      {monthly && (
        <input
          type="month"
          name="month"
          defaultValue={suggestedMonth}
          aria-label="Which month"
          style={{ width: 150 }}
        />
      )}
      <button type="submit" name="answer" value="Submitted" className="btn" disabled={pending}>
        It went out
      </button>
      <button
        type="submit"
        name="answer"
        value="Not a submission"
        className="btn ghost"
        disabled={pending}
      >
        Not a submission
      </button>
      {state.error && <span className="chip bad">{state.error}</span>}
    </form>
  );
}
