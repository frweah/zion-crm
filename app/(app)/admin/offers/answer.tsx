"use client";

import { useActionState } from "react";
import { answerOffer } from "./actions";
import type { InboxState } from "../inbox/actions";

const initial: InboxState = { error: null, ok: null };

/** Two buttons and no question about whether anybody is sure. */
export function Answer({ documentId }: { documentId: string }) {
  const [state, action, pending] = useActionState(answerOffer, initial);

  if (state.ok) return <span className="chip ok">{state.ok}</span>;

  return (
    <form action={action} style={{ display: "flex", gap: 6, alignItems: "center" }}>
      <input type="hidden" name="document_id" value={documentId} />
      <button type="submit" name="answer" value="Responded" className="btn" disabled={pending}>
        Responded
      </button>
      <button type="submit" name="answer" value="Declined" className="btn ghost" disabled={pending}>
        Declined
      </button>
      {state.error && <span className="chip bad">{state.error}</span>}
    </form>
  );
}
