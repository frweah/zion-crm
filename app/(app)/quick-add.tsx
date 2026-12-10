"use client";

import { useActionState, useEffect, useState } from "react";
import { codeValue, codesForService } from "@/lib/hours-door";
import { CONTACT_METHODS, NEEDS_METHOD, SHOWS_METHOD } from "@/lib/contact-methods";
import { NOTE_TYPES, JOB_STATUSES } from "@/lib/constants";
import { QUICK_KINDS, type QuickKind } from "@/lib/quick-add";
import { ClientPicker } from "./client-picker";
import { AddFileForm } from "./add-file";
import { AddAuthorizationForm } from "./billing/billing-forms";
import {
  quickAdd,
  quickAddOptions,
  jobsForClient,
  type QuickAddState,
} from "./quick-add-actions";

type Options = Awaited<ReturnType<typeof quickAddOptions>>;
type Job = Awaited<ReturnType<typeof jobsForClient>>[number];

/**
 * The "+" in the header.
 *
 * Six things people add all day, each asking for the client and the essentials
 * and nothing else. The lists are fetched the first time it is opened rather
 * than on every page — a button that costs two queries on every screen would
 * be a strange thing to add in the name of speed.
 */
export function QuickAdd({
  clientId: presetClientId,
  label,
}: {
  /** Opened from a client's record: that client is already chosen. */
  clientId?: string;
  label?: string;
} = {}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<QuickKind>("note");
  const [options, setOptions] = useState<Options | null>(null);
  /*
   * Which authorization the hours are going against, because the codes follow
   * its service. Held here rather than read off the form, so the pick-lists
   * appear as soon as a coaching authorization is chosen.
   */
  const [hoursAuth, setHoursAuth] = useState("");
  const [clientId, setClientId] = useState(presetClientId ?? "");
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [employerId, setEmployerId] = useState("");
  // The note's type, so the How question can appear only where it is needed.
  const [noteType, setNoteType] = useState("Phone call");

  const [state, action, pending] = useActionState<QuickAddState, FormData>(quickAdd, {
    error: null,
    ok: null,
  });

  useEffect(() => {
    if (open && !options) quickAddOptions().then(setOptions);
  }, [open, options]);

  // The interview picker needs this client's jobs, and only then.
  useEffect(() => {
    if (kind !== "interview" || !clientId) {
      setJobs(null);
      return;
    }
    let live = true;
    jobsForClient(clientId).then((j) => live && setJobs(j));
    return () => {
      live = false;
    };
  }, [kind, clientId]);

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);

  const allowed = QUICK_KINDS.filter((k) => !options || options.kinds.includes(k.key));
  const hoursCodes = codesForService(
    options?.auths.find((a) => a.id === hoursAuth)?.service,
  );
  const current = QUICK_KINDS.find((k) => k.key === kind)!;
  const needsClient = kind !== "session" && kind !== "hours" && kind !== "authorization";
  const today = options?.today ?? "";

  return (
    <>
      <button
        className={presetClientId ? "btn ghost" : "btn gold"}
        type="button"
        onClick={() => setOpen(true)}
        title="Add a note, task, job, interview, placement or work session"
      >
        {label ?? "+ Add"}
      </button>

      {open && (
      <div
        onClick={() => setOpen(false)}
        style={{
          position: "fixed",
          inset: 0,
          background: "var(--scrim)",
          zIndex: 40,
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "center",
          padding: "6vh 16px",
          overflowY: "auto",
        }}
      >
        <div
          className="card"
          role="dialog"
          aria-modal="true"
          aria-label="Add something"
          onClick={(e) => e.stopPropagation()}
          style={{ width: "min(560px, 100%)", zIndex: 41 }}
        >
          <div className="row2" style={{ justifyContent: "space-between" }}>
            <h3 style={{ margin: 0 }}>Quick add</h3>
            <button className="btn ghost" type="button" onClick={() => setOpen(false)}>
              Close
            </button>
          </div>

          {/* What to add is a choice inside the box, not a move to another screen, so it is segmented rather than tabs. */}
          <div className="segmented" role="group" aria-label="What to add" style={{ marginTop: 10 }}>
            {allowed.map((k) => (
              <button
                key={k.key}
                type="button"
                className={k.key === kind ? "on" : undefined}
                aria-pressed={k.key === kind}
                onClick={() => setKind(k.key)}
              >
                {k.label}
              </button>
            ))}
          </div>
          <p className="lock" style={{ margin: "6px 0 12px" }}>
            {current.hint}
          </p>

          {state.error && <div className="alert bad">{state.error}</div>}
          {state.ok && <div className="alert ok">{state.ok}</div>}

          {!options ? (
            <p className="sub">Loading…</p>
          ) : kind === "authorization" ? (
            /*
              An authorization is not a quickAdd() row either, and it is the one
              kind that finds its own client - so it is the whole form, outside
              the quickAdd form rather than nested in it. It used to be a
              sentence pointing at Billing, which meant the "+" offered a thing
              it could not do (owner, 26 Oct 2026).
            */
            <AddAuthorizationForm clients={options.clients} rates={options.rates} compact />
          ) : (
            <form action={action}>
              <input type="hidden" name="what" value={kind} />

              {(needsClient || kind === "session") && (
                <ClientPicker
                  clients={options.clients}
                  value={clientId}
                  onChange={setClientId}
                  label={kind === "session" ? "Client (optional)" : "Client"}
                  noneLabel={kind === "session" ? "Not about one client" : undefined}
                />
              )}

              {/* A file is not a quickAdd() row: its bytes go straight to
                  storage from here, so once a client is chosen the same form
                  Notes & documents uses takes over. */}
              {kind === "file" && clientId && (
                <AddFileForm
                  clientId={clientId}
                  canSeeRestricted={options.canRestrictFor.includes(clientId)}
                  categories={options.fileCategories}
                  restrictedNote=" You cannot add a restricted document for this client, so that box is off. An ID or anything medical should go on from their own record instead."
                  onAdded={() => setOpen(false)}
                />
              )}
              {kind === "file" && !clientId && (
                <p className="sub">Choose the client first, and the rest of the form appears.</p>
              )}

              {kind === "note" && (
                <>
                  {/*
                    No headings here, deliberately. Quick add exists to catch
                    the thing you would otherwise forget between the car and
                    the desk, and a box that opens with six headings is a box
                    that gets closed again. The full note screen is where a
                    session gets written up properly.
                  */}
                  <label className="field">
                    Type
                    <select name="type" value={noteType} onChange={(e) => setNoteType(e.target.value)}>
                      {NOTE_TYPES.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </label>
                  {/* How it happened, where the type does not say (Part 3).
                      A phone call is a phone call, which is the default type
                      here and the commonest thing this box catches. */}
                  {SHOWS_METHOD.includes(noteType) && (
                    <label className="field">
                      How we reached them
                      <select
                        name="method"
                        defaultValue={NEEDS_METHOD.includes(noteType) ? "In person" : ""}
                        required={NEEDS_METHOD.includes(noteType)}
                      >
                        {!NEEDS_METHOD.includes(noteType) && <option value="">Not said</option>}
                        {CONTACT_METHODS.map((m) => (
                          <option key={m}>{m}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="field">
                    What happened
                    <textarea name="text" rows={4} required autoFocus />
                  </label>
                  <p className="lock">
                    Visible to Admin and Job Search, as a note on the client.
                  </p>
                </>
              )}

              {kind === "task" && (
                <>
                  <label className="field">
                    Task
                    <input name="title" required autoFocus />
                  </label>
                  <label className="field">
                    Due
                    <input type="date" name="due" defaultValue={today} />
                  </label>
                  <p className="lock">Assigned to you unless you move it on My work → Tasks.</p>
                </>
              )}

              {kind === "job" && (
                <>
                  <label className="field">
                    Employer
                    <select
                      name="employer_id"
                      value={employerId}
                      onChange={(e) => setEmployerId(e.target.value)}
                      required
                    >
                      <option value="">Choose…</option>
                      {options.employers.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name}
                        </option>
                      ))}
                      <option value="new">Somewhere new…</option>
                    </select>
                  </label>
                  {employerId === "new" && (
                    <label className="field">
                      New employer
                      <input name="new_employer" required />
                    </label>
                  )}
                  <label className="field">
                    Position
                    <input name="title" required />
                  </label>
                  <label className="field">
                    Where it has got to
                    <select name="status" defaultValue="Applied">
                      {JOB_STATUSES.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                  <p className="lock">
                    One pipeline, seen from two ends: the leads board and the record.
                  </p>
                </>
              )}

              {kind === "interview" && (
                <>
                  {!clientId ? (
                    <p className="sub">Choose the client first.</p>
                  ) : jobs === null ? (
                    <p className="sub">Looking up their jobs…</p>
                  ) : jobs.length === 0 ? (
                    <p className="alert">
                      No job on this client to attach an interview to. Add the job first — an
                      interview belongs to a position, or the record ends up in two places.
                    </p>
                  ) : (
                    <>
                      <label className="field">
                        Which job
                        <select name="match_id" required>
                          {jobs.map((j) => (
                            <option key={j.id} value={j.id}>
                              {j.label}
                              {j.interview_on ? ` · already set for ${j.interview_on}` : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="field">
                        Interview date
                        <input type="date" name="interview_on" defaultValue={today} required />
                      </label>
                      <p className="lock">
                        Raises the prep reminder, the interview-day reminder and the appointment.
                      </p>
                    </>
                  )}
                </>
              )}

              {kind === "placement" && (
                <>
                  <label className="field">
                    Employer
                    <input name="employer" required list="quick-employers" />
                    <datalist id="quick-employers">
                      {options.employers.map((e) => (
                        <option key={e.id} value={e.name} />
                      ))}
                    </datalist>
                  </label>
                  <label className="field">
                    Job title
                    <input name="title" />
                  </label>
                  <label className="field">
                    Start date
                    <input type="date" name="start_date" defaultValue={today} />
                  </label>
                  <p className="lock">
                    Wage, hours and the checks go on the Placements tab.
                  </p>
                </>
              )}

              {/* §13.14: billable hours against an authorization. */}
              {kind === "hours" && (
                <>
                  {options.auths.length === 0 ? (
                    <p className="lock">
                      No hourly authorization is being worked, so there is nothing to log.
                    </p>
                  ) : (
                    <>
                      <label className="field">
                        Authorization
                        <select
                          name="auth_id"
                          required
                          value={hoursAuth}
                          onChange={(e) => setHoursAuth(e.target.value)}
                        >
                          <option value="" disabled>
                            Choose…
                          </option>
                          {options.auths.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="field">
                        Day worked
                        <input type="date" name="worked_on" defaultValue={today} required />
                      </label>
                      <label className="field">
                        Hours
                        <input type="number" name="hours" step="0.25" min="0" required />
                      </label>
                      {/* USOR 95's fifteen, for a coaching authorization and
                          nothing else - `lib/hours-door.ts`, the same rule the
                          client record and Billing read. */}
                      {hoursCodes.length > 0 && (
                        <>
                          <label className="field">
                            Primary service (USOR 95)
                            <select name="primary_code" required defaultValue="">
                              <option value="">—</option>
                              {hoursCodes.map((c) => (
                                <option key={c} value={codeValue(c)}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="field">
                            Secondary service
                            <select name="secondary_code" defaultValue="">
                              <option value="">—</option>
                              {hoursCodes.map((c) => (
                                <option key={c} value={codeValue(c)}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          </label>
                        </>
                      )}
                      <label className="field">
                        What was done
                        <textarea name="description" rows={3} />
                      </label>
                      <p className="lock">
                        Coaching hours land on the month worked. Over-authorization hours are refused.
                      </p>
                    </>
                  )}
                </>
              )}


              {kind === "session" && (
                <>
                  <label className="field">
                    Day worked
                    <input type="date" name="worked_on" defaultValue={today} required />
                  </label>
                  <label className="field">
                    Hours
                    <input type="number" name="hours" step="0.25" min="0" required />
                  </label>
                  {options.categories.length > 0 && (
                    <label className="field">
                      What kind of time
                      <select name="category" defaultValue="">
                        <option value="">— not said —</option>
                        {options.categories.map((c) => (
                          <option key={c.key} value={c.key}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="field">
                    What the time was spent on
                    <textarea name="description" rows={3} required />
                  </label>
                  <p className="lock">
                    Hours are append-only: a mistake is corrected, never edited.
                  </p>
                </>
              )}

              {/*
                Nothing to submit when there is nothing to submit: hours need an
                authorization to go against, and an interview needs a job.
              */}
              {!(kind === "hours" && options.auths.length === 0) &&
                !(kind === "interview" && (!clientId || (jobs?.length ?? 0) === 0)) && (
                <div className="row2" style={{ marginTop: 12 }}>
                  {/*
                    A hidden field cannot be `required`, so the thing that
                    used to stop an empty client reaching the server is gone
                    with the select. The button holds it instead.
                  */}
                  <button className="btn gold" type="submit" disabled={pending || (needsClient && !clientId)}>
                    {pending
                      ? "Saving…"
                      : kind === "hours"
                        ? "Log the hours"
                        : `Add ${current.label.toLowerCase()}`}
                  </button>
                  <span className="lock">
                    The same place the full screen writes to, under the same rules.
                  </span>
                </div>
              )}
            </form>
          )}
        </div>
      </div>
      )}
    </>
  );
}
