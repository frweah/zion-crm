"use client";

import { useActionState } from "react";

import { updateClient, type DetailState } from "./actions";

/**
 * What this client is looking for, and who is looking with them.
 *
 * Three fields that were on the Details card, which is a card about who
 * somebody is: what work they want, when they can do it, and which staff
 * member is running their search. They are read every day by the person
 * logging an application and by the Job search board, which draws the same
 * three under "Looking for" - one place, two views, as the brief puts it -
 * and they were edited on a screen nobody doing a job search had a reason to
 * open.
 *
 * The billing seat is not here. Two people work a client (0121): the one who
 * runs the search and the one who bills, and the second is Billing's.
 */
const JOB_SEARCH_FIELDS = ["target_jobs", "schedule", "assigned_staff_id"].join(" ");

const initial: DetailState = { error: null, ok: null };

export function JobSearchPreferences({
  clientId,
  targetJobs,
  schedule,
  assignedStaffId,
  staff,
  canEdit,
}: {
  clientId: string;
  targetJobs: string;
  schedule: string;
  assignedStaffId: string | null;
  staff: { id: string; name: string }[];
  canEdit: boolean;
}) {
  const [state, action, pending] = useActionState(updateClient, initial);

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <h3 style={{ marginTop: 0 }}>Looking for</h3>
      {state.error && <p className="alert bad">{state.error}</p>}
      {state.ok && <p className="alert ok">{state.ok}</p>}

      <form action={action}>
        <input type="hidden" name="id" value={clientId} />
        <input type="hidden" name="fields" value={JOB_SEARCH_FIELDS} />

        <div className="row2">
          <label className="field" style={{ flex: 2 }}>
            Target jobs or employers
            <input name="target_jobs" defaultValue={targetJobs} disabled={!canEdit} />
          </label>
          <label className="field">
            Hours they can work
            <select name="schedule" defaultValue={schedule} disabled={!canEdit}>
              <option value="">—</option>
              <option>FT</option>
              <option>PT</option>
              <option>FT / PT</option>
              <option>Flexible</option>
            </select>
          </label>
          <label className="field">
            {/* Two people work a client (0121). This is the one who runs the
                search; who bills is Billing's. */}
            Job search staff
            <select name="assigned_staff_id" defaultValue={assignedStaffId ?? ""} disabled={!canEdit}>
              <option value="">Nobody</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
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
