"use client";

import { useActionState, useState } from "react";
import {
  correctTeamFile,
  deleteTeamFile,
  getTeamFileUrl,
  withdrawTeamFile,
  type TeamFileState,
} from "./actions";

const initial: TeamFileState = { error: null, ok: null };

export type CorrectableFile = {
  id: string;
  storage_path: string;
  filename: string;
  month: string;
  category: string;
  client_id: string | null;
  note: string;
  in_error_at: string | null;
};

/**
 * Open a report, correct one, withdraw one, and — for Admin — take one down.
 *
 * Open is the client-document pattern unchanged: a signed link is minted on
 * the submit and opened the moment it comes back, because it lasts two
 * minutes and a URL sitting on a page is a URL somebody copies.
 *
 * Correct and withdraw are offered to whoever added the file, and to Admin.
 * The screen does not decide that: `canCorrect` is read off the row by the
 * page, the policy decides it again at the database, and the actions report
 * the refusal in a sentence rather than showing a save that did not happen.
 *
 * Taking one down asks once, and so does withdrawing one. A client document
 * does not, and the difference is who it belongs to: these are in a drawer
 * other people read from, so the second click is where somebody notices the
 * row is not the one they meant. The log records all of it either way.
 */
export function TeamFileActions({
  file,
  canRemove,
  canCorrect,
  categories,
  clients,
  months,
}: {
  file: CorrectableFile;
  canRemove: boolean;
  canCorrect: boolean;
  categories: { key: string; label: string }[];
  clients: { id: string; name: string }[];
  months: [string, string][];
}) {
  const [openState, openAction, opening] = useActionState(getTeamFileUrl, initial);
  const [delState, delAction, deleting] = useActionState(deleteTeamFile, initial);
  const [fixState, fixAction, fixing] = useActionState(correctTeamFile, initial);
  const [outState, outAction, withdrawing] = useActionState(withdrawTeamFile, initial);
  const [asking, setAsking] = useState(false);
  const [askingOut, setAskingOut] = useState(false);
  const [correcting, setCorrecting] = useState(false);

  if (openState.url) {
    window.open(openState.url, "_blank", "noopener");
    openState.url = undefined;
  }

  const withdrawn = file.in_error_at !== null;
  const problem = openState.error ?? delState.error ?? fixState.error ?? outState.error;

  // The month the row carries may be older than the fifteen the picker offers,
  // and a correction must not silently move it. Offer it alongside the rest.
  const monthChoices = months.some(([value]) => value === file.month)
    ? months
    : ([[file.month, file.month]] as [string, string][]).concat(months);

  return (
    <div style={{ textAlign: "right", whiteSpace: "nowrap" }}>
      <form action={openAction} style={{ display: "inline" }}>
        <input type="hidden" name="storage_path" value={file.storage_path} />
        <button className="btn ghost" type="submit" disabled={opening}>
          {opening ? "…" : "Open"}
        </button>
      </form>

      {canCorrect && !withdrawn && !correcting && !asking && !askingOut && (
        <>
          {" "}
          <button className="btn ghost" type="button" onClick={() => setCorrecting(true)}>
            Edit
          </button>
        </>
      )}

      {canCorrect && !withdrawn && !correcting && !asking && !askingOut && (
        <>
          {" "}
          {/* The same two words as a note. "Take it down" below is a
              different thing and keeps its own words: it removes the file,
              and this only takes it out of view. */}
          <button className="btn ghost" type="button" onClick={() => setAskingOut(true)}>
            Delete
          </button>
        </>
      )}

      {canCorrect && withdrawn && (
        <>
          {" "}
          <form action={outAction} style={{ display: "inline" }}>
            <input type="hidden" name="file_id" value={file.id} />
            <button className="btn ghost" type="submit" disabled={withdrawing}>
              {withdrawing ? "…" : "Put it back"}
            </button>
          </form>
        </>
      )}

      {askingOut && (
        <>
          {" "}
          <span className="lock">Removed from view. It stays on the record and Admin can put it back.</span>{" "}
          <form action={outAction} style={{ display: "inline" }}>
            <input type="hidden" name="file_id" value={file.id} />
            <button className="btn danger" type="submit" disabled={withdrawing}>
              {withdrawing ? "…" : "Delete"}
            </button>
          </form>{" "}
          <button className="btn ghost" type="button" onClick={() => setAskingOut(false)}>
            Keep it
          </button>
        </>
      )}

      {canRemove && !asking && !correcting && !askingOut && (
        <>
          {" "}
          <button className="btn ghost" type="button" onClick={() => setAsking(true)}>
            Take it down
          </button>
        </>
      )}

      {canRemove && asking && (
        <>
          {" "}
          <form action={delAction} style={{ display: "inline" }}>
            <input type="hidden" name="file_id" value={file.id} />
            <button className="btn danger" type="submit" disabled={deleting}>
              {deleting ? "…" : "Take it down"}
            </button>
          </form>{" "}
          <button className="btn ghost" type="button" onClick={() => setAsking(false)}>
            Keep it
          </button>
        </>
      )}

      {correcting && (
        <form
          action={fixAction}
          style={{
            display: "grid",
            gap: 8,
            marginTop: 8,
            textAlign: "left",
            whiteSpace: "normal",
            minWidth: 260,
          }}
        >
          <input type="hidden" name="file_id" value={file.id} />

          <label>
            Month
            <select name="month" defaultValue={file.month}>
              {monthChoices.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>

          <label>
            Type
            <select name="category" defaultValue={file.category}>
              {categories.map((k) => (
                <option key={k.key} value={k.key}>
                  {k.label}
                </option>
              ))}
            </select>
          </label>

          <label>
            Name
            <input name="filename" type="text" defaultValue={file.filename} required />
          </label>

          <label>
            Client
            <select name="client_id" defaultValue={file.client_id ?? ""}>
              <option value="">Nobody in particular</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          <label>
            Note
            <input name="note" type="text" defaultValue={file.note} />
          </label>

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

      {problem && (
        <div style={{ color: "var(--bad)", fontSize: "var(--text-sm)", whiteSpace: "normal" }}>
          {problem}
        </div>
      )}
    </div>
  );
}
