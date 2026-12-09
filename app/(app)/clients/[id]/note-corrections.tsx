"use client";

import { useActionState, useState } from "react";
import { correctNote, withdrawNote, type DetailState } from "./actions";
import { CONTACT_METHODS } from "@/lib/contact-methods";
import { NOTE_CATEGORIES } from "@/lib/report-shape";
import { fmtStamp } from "@/lib/constants";

const initial: DetailState = { error: null, ok: null };

/** One line of a note's history, as `note_events` records it. */
export type NoteEvent = {
  id: string;
  at: string;
  action: string;
  staff_name: string;
  changes: Record<string, { from: unknown; to: unknown }>;
};

/** What a field is called on the screen, rather than in the table. */
const FIELD_LABEL: Record<string, string> = {
  text: "Note",
  at: "Date",
  type: "Type",
  category: "Category",
  method: "How we reached them",
  visible_roles: "Visible to",
};

/** A stored value as a person reads it. An empty one says so. */
function shown(value: unknown): string {
  if (value === null || value === undefined || value === "") return "nothing";
  if (Array.isArray(value)) return value.join(", ");
  return String(value);
}

/**
 * Correct a note, mark one entered in error, and read what was changed.
 *
 * Offered to whoever wrote the note, and to Admin. The screen does not decide
 * that: `mine` is read off the row by the page, `notes_update` decides it
 * again at the database, and the actions report a refusal in a sentence
 * rather than showing a save that did not happen.
 *
 * The history is drawn from `note_events` and is not collapsible away to
 * nothing - a note that has been corrected says so on its face, because the
 * point of keeping the history is that somebody reading the note later knows
 * the words in front of them are not the words that were written.
 */
export function NoteCorrections({
  note,
  clientId,
  mine,
  isAdmin,
  history,
}: {
  note: {
    id: string;
    text: string;
    at: string;
    category: string;
    method: string | null;
    in_error_at: string | null;
  };
  clientId: string;
  mine: boolean;
  isAdmin: boolean;
  history: NoteEvent[];
}) {
  const [fixState, fixAction, fixing] = useActionState(correctNote, initial);
  const [outState, outAction, withdrawing] = useActionState(withdrawNote, initial);
  const [correcting, setCorrecting] = useState(false);
  const [asking, setAsking] = useState(false);
  const [showing, setShowing] = useState(false);

  const canCorrect = mine || isAdmin;
  const withdrawn = note.in_error_at !== null;
  const problem = fixState.error ?? outState.error;
  const edits = history.filter((h) => h.action === "Edited").length;

  return (
    <div style={{ marginTop: 6 }}>
      {withdrawn && (
        <div className="chip warn" style={{ marginBottom: 6 }}>
          Removed from view
        </div>
      )}

      <div className="row2" style={{ gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        {canCorrect && !withdrawn && !correcting && !asking && (
          <>
            {/* The button says what the person wants, not what the
                database does (owner, 9 December 2026). These read "Correct"
                and "Entered in error", which are the column's words: the
                note is marked `in_error_at` and drops out of the timeline and
                out of reports. What the person wants is to edit it, or to get
                rid of it, and the sentence beside the confirmation is where
                "it is kept and Admin can put it back" belongs. */}
            <button className="btn ghost" type="button" onClick={() => setCorrecting(true)}>
              Edit
            </button>
            <button className="btn ghost" type="button" onClick={() => setAsking(true)}>
              Delete
            </button>
          </>
        )}

        {canCorrect && withdrawn && (
          <form action={outAction} style={{ display: "inline" }}>
            <input type="hidden" name="client_id" value={clientId} />
            <input type="hidden" name="note_id" value={note.id} />
            <button className="btn ghost" type="submit" disabled={withdrawing}>
              {withdrawing ? "…" : "Put it back"}
            </button>
          </form>
        )}

        {asking && (
          <>
            <span className="lock">Removed from view. It stays on the record and Admin can put it back.</span>
            <form action={outAction} style={{ display: "inline" }}>
              <input type="hidden" name="client_id" value={clientId} />
              <input type="hidden" name="note_id" value={note.id} />
              <button className="btn danger" type="submit" disabled={withdrawing}>
                {withdrawing ? "…" : "Delete"}
              </button>
            </form>
            <button className="btn ghost" type="button" onClick={() => setAsking(false)}>
              Leave it
            </button>
          </>
        )}

        {history.length > 0 && (
          <button className="btn ghost" type="button" onClick={() => setShowing(!showing)}>
            {showing
              ? "Hide the history"
              : edits === 1
                ? "Corrected once"
                : edits > 1
                  ? `Corrected ${edits} times`
                  : "History"}
          </button>
        )}
      </div>

      {correcting && (
        <form action={fixAction} style={{ display: "grid", gap: 8, marginTop: 8, maxWidth: 520 }}>
          <input type="hidden" name="client_id" value={clientId} />
          <input type="hidden" name="note_id" value={note.id} />

          <label>
            Note
            <textarea name="text" rows={5} defaultValue={note.text} required />
          </label>

          <div className="row2" style={{ gap: 8 }}>
            <label>
              Date
              <input name="at" type="date" defaultValue={note.at} />
            </label>
            <label>
              Category
              <select name="category" defaultValue={note.category}>
                {NOTE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label>
              How we reached them
              <select name="method" defaultValue={note.method ?? ""}>
                <option value="">Not said</option>
                {CONTACT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div>
            <button className="btn gold" type="submit" disabled={fixing}>
              {fixing ? "…" : "Save"}
            </button>{" "}
            <button className="btn ghost" type="button" onClick={() => setCorrecting(false)}>
              Leave it
            </button>
          </div>
        </form>
      )}

      {showing && (
        <div style={{ marginTop: 8, display: "grid", gap: 8 }}>
          {history.map((h) => (
            <div key={h.id} className="lock" style={{ whiteSpace: "normal" }}>
              <b style={{ color: "var(--ink)" }}>{fmtStamp(h.at)}</b> · {h.staff_name || "—"} ·{" "}
              {h.action}
              {Object.entries(h.changes ?? {}).map(([field, change]) => (
                <div key={field} style={{ marginTop: 2 }}>
                  {FIELD_LABEL[field] ?? field}: {shown(change.from)} → {shown(change.to)}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {problem && (
        <div style={{ color: "var(--bad)", fontSize: "var(--text-sm)", marginTop: 6 }}>{problem}</div>
      )}
    </div>
  );
}
