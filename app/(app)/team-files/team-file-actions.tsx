"use client";

import { useActionState, useState } from "react";
import { deleteTeamFile, getTeamFileUrl, type TeamFileState } from "./actions";

const initial: TeamFileState = { error: null, ok: null };

/**
 * Open a report, and — for Admin — take one down.
 *
 * Open is the client-document pattern unchanged: a signed link is minted on
 * the submit and opened the moment it comes back, because it lasts two
 * minutes and a URL sitting on a page is a URL somebody copies.
 *
 * Taking one down asks once. A client document does not, and the difference
 * is who it belongs to: this one is in a drawer other people are reading
 * from, so the second click is the point at which somebody notices the row
 * they are about to remove is not the row they meant. The log records it
 * either way.
 */
export function TeamFileActions({
  file,
  canRemove,
}: {
  file: { id: string; storage_path: string };
  canRemove: boolean;
}) {
  const [openState, openAction, opening] = useActionState(getTeamFileUrl, initial);
  const [delState, delAction, deleting] = useActionState(deleteTeamFile, initial);
  const [asking, setAsking] = useState(false);

  if (openState.url) {
    window.open(openState.url, "_blank", "noopener");
    openState.url = undefined;
  }

  return (
    <div style={{ textAlign: "right", whiteSpace: "nowrap" }}>
      <form action={openAction} style={{ display: "inline" }}>
        <input type="hidden" name="storage_path" value={file.storage_path} />
        <button className="btn ghost" type="submit" disabled={opening}>
          {opening ? "…" : "Open"}
        </button>
      </form>

      {canRemove && !asking && (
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

      {(openState.error || delState.error) && (
        <div style={{ color: "var(--bad)", fontSize: "var(--text-sm)", whiteSpace: "normal" }}>
          {openState.error ?? delState.error}
        </div>
      )}
    </div>
  );
}
