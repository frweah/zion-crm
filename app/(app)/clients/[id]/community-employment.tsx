"use client";

import { useActionState } from "react";

import { updateClient, type DetailState } from "./actions";

/**
 * Whether this client is in community employment.
 *
 * It came in with the import and had no screen at all until the owner's
 * unlock of 14 October 2026, when it joined the Details card - a card about
 * who somebody is, which this is not. It is a fact about the work and it is
 * read off the record with the intake, so it is here with it (client record
 * brief, B3, the approved mapping).
 *
 * One box, one save, and the form says it carries one field: a form that
 * claimed more would blank what it did not show.
 */
const CE_FIELDS = ["ce"].join(" ");

const initial: DetailState = { error: null, ok: null };

export function CommunityEmployment({
  clientId,
  ce,
  canEdit,
}: {
  clientId: string;
  ce: boolean;
  canEdit: boolean;
}) {
  const [state, action, pending] = useActionState(updateClient, initial);

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <h3 style={{ marginTop: 0 }}>Community employment</h3>
      {state.error && <p className="alert bad">{state.error}</p>}
      {state.ok && <p className="alert ok">{state.ok}</p>}

      <form action={action} className="row2" style={{ alignItems: "center", gap: 12 }}>
        <input type="hidden" name="id" value={clientId} />
        <input type="hidden" name="fields" value={CE_FIELDS} />
        <label className="field" style={{ margin: 0 }}>
          <span>In community employment</span>
          <input type="checkbox" name="ce" defaultChecked={ce} disabled={!canEdit} />
        </label>
        {canEdit && (
          <button className="btn" type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </button>
        )}
      </form>
    </div>
  );
}
