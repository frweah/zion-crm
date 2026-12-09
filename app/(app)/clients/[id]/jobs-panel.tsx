"use client";

import { useState, useActionState } from "react";
import Link from "next/link";
import {
  addClientJob,
  updateClientJob,
  removeClientJob,
  putClientJobBack,
  recordApplicationStatus,
  addJobsFromPaste,
  type JobState,
} from "./job-actions";
import { parseJobPaste, SCHEDULES } from "@/lib/job-paste";
import { createPlacementFromMatch } from "../../leads/actions";
import { JOB_STATUSES, JOB_DONE, APPLICATION_STATUSES, INTERVIEW_KINDS, INTERVIEW_CONFIRMED, INTERVIEW_RESULTS, applicationStatusTone } from "@/lib/constants";
import { DataTable } from "../../data-table";

const initial: JobState = { error: null, ok: null };

export type JobRow = {
  match_id: string;
  status: string;
  status_rank: number;
  applied_on: string | null;
  interview_on: string | null;
  follow_up_on: string | null;
  decided_on: string | null;
  outcome: string;
  notes: string;
  placement_id: string | null;
  lead_id: string;
  title: string;
  wage_range: string;
  location: string;
  employer_id: string;
  employer_name: string;
  contact_name: string;
  contact_phone: string;
  contact_email: string;
  // The job-search spreadsheet's columns (0117).
  interview_time: string | null;
  interview_kind: string;
  interview_location: string;
  interview_confirmed: string;
  interview_result: string;
  requisition: string;
  posting_url: string;
  apply_url: string;
  hours_week: string;
  industry: string;
  /** Full-time, Part-time, Flexible, or blank, as the posting says it (0422). */
  schedule: string;
  /** Set when somebody marked this job as entered in error (0421). */
  in_error_at: string | null;
  in_error_by: string | null;
};

/**
 * A job somebody removed as entered in error (0421).
 *
 * Admin's list, and nowhere else: the ruling was the columns and this list,
 * and nothing on the client's own timeline (owner, 3 December 2026). `by_name`
 * is filled in on the page from the staff list it already holds.
 */
/**
 * One application put back onto the board after being marked as entered in
 * error (0424). Admin's, by the log's own policy rather than by this page.
 */
export type PutBackRow = {
  seq: number;
  match_id: string;
  at: string;
  staff_name: string;
  employer_name: string;
  title: string | null;
};

export type RemovedJobRow = {
  match_id: string;
  title: string;
  employer_name: string;
  applied_on: string | null;
  status: string;
  in_error_at: string | null;
  in_error_by: string | null;
  by_name?: string;
};

/**
 * What the client said about working there (0387-0389).
 *
 * Their reply to the Friday text, newest first. `said` is the message they
 * sent, whole: the screen shows the answer and their sentence, because "too
 * far by bus" is the part anybody can act on.
 */
export type FeedbackRow = {
  match_id: string;
  answer: string;
  said: string;
  at: string;
};

/** The newest answer per application. */
function newestByMatch(feedback: FeedbackRow[]): Map<string, FeedbackRow> {
  const out = new Map<string, FeedbackRow>();
  // The rows arrive newest first, so the first one seen for a match is theirs.
  for (const f of feedback) if (!out.has(f.match_id)) out.set(f.match_id, f);
  return out;
}

/**
 * Where an application got to, one entry at a time (0270).
 *
 * Latest first, which is the order the screen reads them in.
 */
export type StatusRow = {
  id: string;
  match_id: string;
  status: string;
  at: string;
  note: string;
  automatic: boolean;
  reported_by_name: string;
  /** The word it moved from (0419). Empty on the first entry of all. */
  from_status: string;
};

/** "14:30:00" as "2:30 pm". */
function clock(t: string | null): string {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

function Message({ state }: { state: JobState }) {
  if (state.error) return <div className="alert bad">{state.error}</div>;
  if (state.ok) return <div className="alert ok">{state.ok}</div>;
  return null;
}

/** Creating the placement stays its own decision, as it is on the board. */
function CreatePlacement({ matchId }: { matchId: string }) {
  const [state, action, pending] = useActionState(createPlacementFromMatch, initial);
  const [asked, setAsked] = useState(false);

  if (!asked) {
    return (
      <button className="btn gold" type="button" onClick={() => setAsked(true)}>
        Create placement
      </button>
    );
  }

  return (
    <div className="alert">
      A placement carries the 30, 60 and 90 day retention checks USOR measures, and the placement
      fee. Create it?
      {state.error && <div style={{ color: "var(--bad)", fontSize: "var(--text-sm)" }}>{state.error}</div>}
      <div className="row2" style={{ gap: 6, marginTop: 8 }}>
        <form action={action} style={{ display: "inline" }}>
          <input type="hidden" name="match_id" value={matchId} />
          <button className="btn gold" type="submit" disabled={pending}>
            {pending ? "Creating…" : "Yes, create it"}
          </button>
        </form>
        <button className="btn ghost" type="button" onClick={() => setAsked(false)}>
          Not yet
        </button>
      </div>
    </div>
  );
}

/**
 * Where an application got to, and everywhere it has been.
 *
 * The status is added rather than changed, so this is the only control on the
 * screen that moves an application along — the editor below still carries the
 * dates and the interview's own details, and its Status field is the one word
 * the leads board reads.
 */
function WhereItGotTo({
  job,
  clientId,
  statuses,
  canRecordStatus,
}: {
  job: JobRow;
  clientId: string;
  statuses: StatusRow[];
  canRecordStatus: boolean;
}) {
  const [state, action, pending] = useActionState(recordApplicationStatus, initial);
  const [shown, setShown] = useState(false);

  return (
    <div style={{ marginTop: 8 }}>
      <Message state={state} />

      {canRecordStatus && (
        <form action={action} className="row2" style={{ gap: 6, alignItems: "flex-end" }}>
          <input type="hidden" name="match_id" value={job.match_id} />
          <input type="hidden" name="client_id" value={clientId} />
          <label className="field" htmlFor={`got-${job.match_id}`}>
            Where it got to
            <select id={`got-${job.match_id}`} name="status" defaultValue="" required>
              <option value="" disabled>
                Choose…
              </option>
              {APPLICATION_STATUSES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="field" htmlFor={`got-on-${job.match_id}`}>
            When
            <input id={`got-on-${job.match_id}`} type="date" name="at" />
          </label>
          <label className="field" style={{ flex: 2 }} htmlFor={`got-note-${job.match_id}`}>
            What was said
            <input id={`got-note-${job.match_id}`} name="note" />
          </label>
          <button className="btn" type="submit" disabled={pending}>
            {pending ? "Saving…" : "Record it"}
          </button>
        </form>
      )}

      {statuses.length > 0 && (
        <>
          <button
            className="btn ghost"
            type="button"
            onClick={() => setShown(!shown)}
            style={{ marginTop: 6 }}
          >
            {shown ? "Hide history" : `History (${statuses.length})`}
          </button>
          {shown && (
            <ul style={{ margin: "6px 0 0", paddingLeft: 18, fontSize: "var(--text-sm)" }}>
              {statuses.map((h) => (
                <li key={h.id}>
                  {/* Where it came from, where it went, when and who. An entry
                      with nothing before it says the one word, because
                      "— → Applied" is punctuation pretending to be a fact. */}
                  <b>
                    {h.from_status && `${h.from_status} → `}
                    {h.status}
                  </b>{" "}
                  {h.at}
                  {h.reported_by_name && ` · ${h.reported_by_name}`}
                  {h.automatic && !h.reported_by_name && " · recorded by a rule"}
                  {h.note && ` — ${h.note}`}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

/**
 * One job, and its editor when opened.
 *
 * An item in a list rather than a table row: the editor opens underneath the
 * job with a form of its own, which a table cell cannot hold sensibly.
 */
function JobItem({
  job,
  clientId,
  statuses,
  said,
  canRecordStatus,
  employers,
  shared,
}: {
  job: JobRow;
  clientId: string;
  statuses: StatusRow[];
  said: FeedbackRow | null;
  canRecordStatus: boolean;
  employers: { id: string; name: string }[];
  /** How many other clients have this same posting on their board (0419). */
  shared: number;
}) {
  const [state, action, pending] = useActionState(updateClientJob, initial);
  const [remState, remAction, removing] = useActionState(removeClientJob, initial);
  const [open, setOpen] = useState(false);
  const [newEmployer, setNewEmployer] = useState(false);
  const latest = statuses[0] ?? null;

  return (
    <div>
      <div className="row2" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <b>{job.employer_name}</b>
        {/*
          What the client said, before anything staff wrote. It is the only
          line on this card that is not ours, so it says whose it is.
        */}
        {said && (
          <div style={{ marginTop: 4 }}>
            <span className={"chip " + (said.answer === "Yes" ? "ok" : "warn")}>
              {said.answer === "Yes" ? "Would work there" : "Would not work there"}
            </span>
            {said.said && (
              <span style={{ fontSize: "var(--text-sm)", marginLeft: 6 }}>
                &ldquo;{said.said}&rdquo;
              </span>
            )}
            <span className="lock" style={{ marginLeft: 6 }}>
              their reply, {said.at.slice(0, 10)}
            </span>
          </div>
        )}
        <div style={{ fontSize: "var(--text-sm)", color: "var(--muted)" }}>
          {job.title}
          {job.schedule && ` · ${job.schedule}`}
          {job.hours_week && ` · ${job.hours_week}`}
          {job.location && ` · ${job.location}`}
          {job.wage_range && ` · ${job.wage_range}`}
        </div>
        {(job.requisition || job.posting_url || job.apply_url) && (
          <div className="lock">
            {job.requisition && `Job ID ${job.requisition}`}
            {job.posting_url && (
              <>
                {job.requisition && " · "}
                <a href={job.posting_url} target="_blank" rel="noopener noreferrer">
                  posting
                </a>
              </>
            )}
            {job.apply_url && job.apply_url !== job.posting_url && (
              <>
                {" · "}
                <a href={job.apply_url} target="_blank" rel="noopener noreferrer">
                  application
                </a>
              </>
            )}
          </div>
        )}
        {job.interview_on && (
          <div style={{ fontSize: "var(--text-sm)", marginTop: 2 }}>
            Interview {job.interview_on}
            {job.interview_time && ` at ${clock(job.interview_time)}`}
            {job.interview_kind && ` · ${job.interview_kind.toLowerCase()}`}
            {job.interview_location && ` · ${job.interview_location}`}
            {job.interview_confirmed && (
              <span className={"chip " + (job.interview_confirmed === "Confirmed" ? "ok" : "warn")} style={{ marginLeft: 6 }}>
                {job.interview_confirmed === "Confirmed" ? "client confirmed" : "not confirmed"}
              </span>
            )}
            {job.interview_result && <span className="chip" style={{ marginLeft: 6 }}>{job.interview_result}</span>}
          </div>
        )}
        {(job.contact_name || job.contact_phone) && (
          <div className="lock">
            {job.contact_name}
            {job.contact_phone && ` · ${job.contact_phone}`}
          </div>
        )}
        {job.outcome && <div style={{ fontSize: "var(--text-sm)", marginTop: 2 }}>{job.outcome}</div>}
      </div>

      <div style={{ whiteSpace: "nowrap" }}>
        {/* Where the application got to, which is the latest of the nine, and
            not the one word lead_matches carries for the board. A job nobody
            has applied for yet has neither. */}
        <span className={"chip " + applicationStatusTone(latest?.status ?? job.status)}>
          {latest?.status ?? job.status}
        </span>
        <div style={{ fontSize: "var(--text-xs)", color: "var(--muted)", marginTop: 4 }}>
          {latest && (
            <div>
              {latest.at}
              {latest.reported_by_name && ` · ${latest.reported_by_name}`}
            </div>
          )}
          {job.interview_on && <div>interview {job.interview_on}{job.interview_time && ` ${clock(job.interview_time)}`}</div>}
          {job.follow_up_on && <div>follow up {job.follow_up_on}</div>}
        </div>
      </div>

      <div style={{ textAlign: "right", whiteSpace: "nowrap" }}>
        {job.status === "Hired" && !job.placement_id && (
          <CreatePlacement matchId={job.match_id} />
        )}
        {job.placement_id && (
          <Link className="chip ok" href={`/clients/${clientId}?tab=jobs`}>
            placed
          </Link>
        )}{" "}
        <button className="btn ghost" type="button" onClick={() => setOpen(!open)}>
          {open ? "Close" : "Edit"}
        </button>
      </div>
      </div>

        <Message state={state} />
        {remState.error && (
          <div style={{ color: "var(--bad)", fontSize: "var(--text-sm)" }}>{remState.error}</div>
        )}

        <WhereItGotTo
          job={job}
          clientId={clientId}
          statuses={statuses}
          canRecordStatus={canRecordStatus}
        />

        {open && (
          <form action={action} style={{ marginTop: 10 }}>
            <input type="hidden" name="match_id" value={job.match_id} />
            <input type="hidden" name="client_id" value={clientId} />
            <input type="hidden" name="lead_id" value={job.lead_id} />

            {/* The posting itself, which until now was editable nowhere: a
                typo in a title meant removing the job and adding it again.
                Status is not here — it moves through "Where it got to" above,
                which keeps the history. */}
            {shared > 0 && (
              <div className="alert warn">
                This posting is on {shared} other {shared === 1 ? "board" : "boards"}, so the change
                shows there too
              </div>
            )}
            <div className="row2">
              <label className="field" style={{ flex: 2 }} htmlFor={`title-${job.match_id}`}>
                Position
                <input id={`title-${job.match_id}`} name="title" defaultValue={job.title} required />
              </label>
              <label className="field" style={{ flex: 2 }} htmlFor={`emp-${job.match_id}`}>
                Employer
                {newEmployer ? (
                  <input name="new_employer" required placeholder="Name of the employer" />
                ) : (
                  <select id={`emp-${job.match_id}`} name="employer_id" defaultValue={job.employer_id}>
                    {employers.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  className="btn ghost"
                  type="button"
                  onClick={() => setNewEmployer(!newEmployer)}
                  style={{ marginTop: 4 }}
                >
                  {newEmployer ? "Choose from the directory instead" : "Not in the directory yet"}
                </button>
              </label>
              <label className="field" htmlFor={`req-${job.match_id}`}>
                Job ID
                <input id={`req-${job.match_id}`} name="requisition" defaultValue={job.requisition} placeholder="Requisition #" />
              </label>
              <label className="field" htmlFor={`wage-${job.match_id}`}>
                Pay
                <input id={`wage-${job.match_id}`} name="wage_range" defaultValue={job.wage_range} placeholder="$16–18/hr" />
              </label>
              {/* The posting's hours (0422). The paste box can set this, so the
                  editor has to be able to correct it. */}
              <label className="field" htmlFor={`sched-${job.match_id}`}>
                Hours
                <select id={`sched-${job.match_id}`} name="schedule" defaultValue={job.schedule ?? ""}>
                  <option value="">Not said</option>
                  {SCHEDULES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="row2">
              <label className="field">
                Applied
                <input type="date" name="applied_on" defaultValue={job.applied_on ?? ""} />
              </label>
              <label className="field">
                Interview
                <input type="date" name="interview_on" defaultValue={job.interview_on ?? ""} />
              </label>
              <label className="field">
                Follow up
                <input type="date" name="follow_up_on" defaultValue={job.follow_up_on ?? ""} />
              </label>
            </div>
            <div className="row2">
              <label className="field" htmlFor={`iv-time-${job.match_id}`}>
                Interview time
                <input id={`iv-time-${job.match_id}`} type="time" name="interview_time" defaultValue={job.interview_time?.slice(0, 5) ?? ""} />
              </label>
              <label className="field" htmlFor={`iv-kind-${job.match_id}`}>
                How
                <select id={`iv-kind-${job.match_id}`} name="interview_kind" defaultValue={job.interview_kind}>
                  <option value="">—</option>
                  {INTERVIEW_KINDS.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              <label className="field" htmlFor={`iv-conf-${job.match_id}`}>
                Client confirmed?
                <select id={`iv-conf-${job.match_id}`} name="interview_confirmed" defaultValue={job.interview_confirmed}>
                  <option value="">Not asked</option>
                  {INTERVIEW_CONFIRMED.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              <label className="field" htmlFor={`iv-res-${job.match_id}`}>
                Interview result
                <select id={`iv-res-${job.match_id}`} name="interview_result" defaultValue={job.interview_result}>
                  <option value="">—</option>
                  {INTERVIEW_RESULTS.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
            </div>
            <label className="field" htmlFor={`iv-loc-${job.match_id}`}>
              Where the interview is
              <input id={`iv-loc-${job.match_id}`} name="interview_location" defaultValue={job.interview_location} placeholder="Address, or the video link" />
            </label>
            <label className="field">
              How did it go?
              <input name="outcome" defaultValue={job.outcome} placeholder="The outcome, in a line" />
            </label>
            <label className="field">
              Notes
              <input name="notes" defaultValue={job.notes} />
            </label>
            <div className="row2" style={{ gap: 6 }}>
              <button className="btn" type="submit" disabled={pending}>
                {pending ? "Saving…" : "Save"}
              </button>
              <button className="btn ghost" type="button" onClick={() => setOpen(false)}>
                Cancel
              </button>
            </div>
          </form>
        )}

        {open && (
          <form action={remAction} style={{ marginTop: 8 }}>
            <input type="hidden" name="match_id" value={job.match_id} />
            <input type="hidden" name="client_id" value={clientId} />
            {/* The same two words as a note (owner, 9 December 2026).
                The mark this leaves has its own record either way (0423) and
                the Removed list below has a Put it back on every row. */}
            <button className="btn ghost" type="submit" disabled={removing}>
              {removing ? "…" : "Delete"}
            </button>
            <div className="lock">Removed from view. It stays on the record and Admin can put it back.</div>
          </form>
        )}
    </div>
  );
}

function AddJob({
  clientId,
  employers,
  saidNo,
}: {
  clientId: string;
  employers: { id: string; name: string }[];
  /** Employers this client has said they would not work at, and why. */
  saidNo: Map<string, FeedbackRow>;
}) {
  const [state, action, pending] = useActionState(addClientJob, initial);
  const [open, setOpen] = useState(false);
  const [newEmployer, setNewEmployer] = useState(false);
  const [chosen, setChosen] = useState("");
  const warned = saidNo.get(chosen) ?? null;

  if (!open) {
    return (
      <button className="btn" type="button" onClick={() => setOpen(true)}>
        + Add job
      </button>
    );
  }

  return (
    <div style={{ marginTop: 10 }}>
      <Message state={state} />
      <form action={action}>
        <input type="hidden" name="client_id" value={clientId} />

        <div className="row2">
          <label className="field" style={{ flex: 2 }}>
            Employer
            {newEmployer ? (
              <input name="new_employer" required placeholder="Name of the employer" />
            ) : (
              <select
                name="employer_id"
                required
                defaultValue=""
                onChange={(e) => setChosen(e.target.value)}
              >
                <option value="" disabled>
                  Choose…
                </option>
                {employers.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            )}
            <button
              className="btn ghost"
              type="button"
              onClick={() => setNewEmployer(!newEmployer)}
              style={{ marginTop: 4 }}
            >
              {newEmployer ? "Choose from the directory instead" : "Not in the directory yet"}
            </button>
            {/*
              Said at the moment it matters, which is before the application
              is made rather than on the record afterwards.
            */}
            {warned && (
              <div className="alert warn" style={{ marginTop: 6 }}>
                They said on {warned.at.slice(0, 10)} they would not work here
                {warned.said ? `: "${warned.said}"` : ""}
              </div>
            )}
          </label>
          <label className="field" style={{ flex: 2 }}>
            Position
            <input name="title" required placeholder="What the job is" />
          </label>
          <label className="field">
            Status
            <select name="status" defaultValue="Saved">
              {JOB_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        </div>

        {newEmployer && (
          <div className="row2">
            <label className="field">
              Contact name
              <input name="contact_name" />
            </label>
            <label className="field">
              Contact phone
              <input name="contact_phone" />
            </label>
            <label className="field">
              Contact email
              <input name="contact_email" type="email" />
            </label>
          </div>
        )}

        <div className="row2">
          <label className="field">
            Applied
            <input type="date" name="applied_on" />
          </label>
          <label className="field">
            Interview
            <input type="date" name="interview_on" />
          </label>
          <label className="field">
            Follow up
            <input type="date" name="follow_up_on" />
          </label>
          <label className="field">
            Wage
            <input name="wage_range" placeholder="$16–18/hr" />
          </label>
          <label className="field">
            Where
            <input name="location" placeholder="Site, if not the main address" />
          </label>
        </div>

        <div className="row2">
          <label className="field">
            Job ID
            <input name="requisition" placeholder="Requisition #" />
          </label>
          <label className="field" style={{ flex: 2 }}>
            Posting link
            <input name="posting_url" type="url" placeholder="https://" />
          </label>
          <label className="field" style={{ flex: 2 }}>
            Application link
            <input name="apply_url" type="url" placeholder="https://" />
          </label>
        </div>

        <label className="field">
          Notes
          <input name="notes" />
        </label>

        <div className="row2" style={{ gap: 6 }}>
          <button className="btn gold" type="submit" disabled={pending}>
            {pending ? "Adding…" : "Add job"}
          </button>
          <button className="btn ghost" type="button" onClick={() => setOpen(false)}>
            Cancel
          </button>
        </div>
        <p className="lock" style={{ marginBottom: 0 }}>
          One pipeline, seen from two ends. Adding it writes a note.</p>
      </form>
    </div>
  );
}

/**
 * Jobs we have tried, on the client's own record.
 *
 * Under stage history, because the question "where is this person up to" and
 * the question "what have we tried" are asked together and were two screens
 * apart.
 */
/**
 * A list of openings, pasted in the shape Rei already writes them (0422).
 *
 * The parser is `lib/job-paste`, and this screen runs the same one the action
 * does — so the table below is what will be made, rather than a guess at it.
 * A line it cannot read is shown as the line she typed, and the two marks that
 * matter before she commits are the employer the directory has never heard of
 * and the job this client is already on.
 */
function PasteJobs({
  clientId,
  employers,
  jobs,
}: {
  clientId: string;
  employers: { id: string; name: string }[];
  jobs: JobRow[];
}) {
  const [state, action, pending] = useActionState(addJobsFromPaste, initial);
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);

  const read = text.trim() ? parseJobPaste(text) : [];
  const good = read.filter((j) => !j.problem);
  const known = new Set(employers.map((e) => e.name.trim().toLowerCase()));
  const onBoard = new Set(
    jobs.map((j) => `${j.employer_name.trim().toLowerCase()}|${j.title.trim().toLowerCase()}`),
  );

  if (!open) {
    return (
      <button className="btn ghost" type="button" onClick={() => setOpen(true)}>
        Paste a list
      </button>
    );
  }

  return (
    <div>
      <h3 className="h3">Paste a list</h3>
      {state.error && <div className="alert bad">{state.error}</div>}
      {state.ok && <div className="alert ok">{state.ok}</div>}
      <form action={action}>
        <input type="hidden" name="client_id" value={clientId} />
        <textarea
          id="pasted-jobs"
          name="lines"
          rows={6}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="-PART-TIME - Dishwasher | Mountain View Cafe - (820 E 400 S) | Job ID: 44812 | Salary: $14/hr"
          style={{ width: "100%" }}
        />

        {read.length > 0 && (
          <div style={{ marginTop: 8 }}>
            <table className="table" data-layout="what the box made of each pasted line, before any of it is saved">
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Employer</th>
                  <th>Hours</th>
                  <th>Job ID</th>
                  <th>Pay</th>
                </tr>
              </thead>
              <tbody>
                {read.map((j) =>
                  j.problem ? (
                    <tr key={j.line}>
                      <td colSpan={5}>
                        <span className="chip bad">{j.problem}</span>{" "}
                        <span className="sub">{j.raw}</span>
                      </td>
                    </tr>
                  ) : (
                    <tr key={j.line}>
                      <td>
                        {j.title}
                        {onBoard.has(`${j.employer.toLowerCase()}|${j.title.toLowerCase()}`) && (
                          <span className="chip warn" style={{ marginLeft: 6 }}>
                            already on the board
                          </span>
                        )}
                        {j.ignored.length > 0 && (
                          <span className="chip" style={{ marginLeft: 6 }}>
                            not used: {j.ignored.join(", ")}
                          </span>
                        )}
                      </td>
                      <td>
                        {j.employer}
                        {!known.has(j.employer.toLowerCase()) && (
                          <span className="chip warn" style={{ marginLeft: 6 }}>
                            new employer
                          </span>
                        )}
                        {j.location && <div className="sub">{j.location}</div>}
                      </td>
                      <td>{j.schedule || "—"}</td>
                      <td>{j.requisition || "—"}</td>
                      <td>{j.wage_range || "—"}</td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        )}

        <div className="row2" style={{ gap: 6, marginTop: 8 }}>
          <button className="btn" type="submit" disabled={pending || good.length === 0}>
            {pending ? "Adding…" : `Add ${good.length} ${good.length === 1 ? "job" : "jobs"}`}
          </button>
          <button
            className="btn ghost"
            type="button"
            onClick={() => {
              setText("");
              setOpen(false);
            }}
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

/**
 * Puts one removed job back, from the Removed list it is sitting in.
 *
 * One button and no question. The mark it undoes has its own record either
 * way (0423), so the expensive mistake here is not an accidental click - it is
 * a mistaken application nobody can get off the board, which is what this
 * exists to answer.
 */
function PutBack({ clientId, matchId }: { clientId: string; matchId: string }) {
  const [state, action, pending] = useActionState(putClientJobBack, initial);

  return (
    <form action={action}>
      <input type="hidden" name="match_id" value={matchId} />
      <input type="hidden" name="client_id" value={clientId} />
      <button className="btn ghost" type="submit" disabled={pending}>
        {pending ? "…" : "Put it back"}
      </button>
      {state.error && (
        <div style={{ color: "var(--bad)", fontSize: "var(--text-sm)" }}>{state.error}</div>
      )}
    </form>
  );
}

export function JobsPanel({
  clientId,
  jobs,
  employers,
  statuses,
  feedback,
  canEdit,
  canRecordStatus,
  sharedByLead,
  removed,
  putBacks,
  isAdmin,
}: {
  clientId: string;
  jobs: JobRow[];
  employers: { id: string; name: string }[];
  statuses: StatusRow[];
  feedback: FeedbackRow[];
  canEdit: boolean;
  canRecordStatus: boolean;
  /**
   * How many other clients each posting is on, by lead (0419).
   *
   * Counted on the page from `lead_matches` rather than worked out here: the
   * editor changes the posting for everybody on it, and a warning drawn from
   * the rows this tab happens to hold would say "no other boards" for every
   * posting, because this tab only ever holds one client's.
   */
  sharedByLead: Record<string, number>;
  /**
   * The jobs marked as entered in error (0421), which the page fills in for
   * Admin and leaves empty for everybody else.
   */
  removed: RemovedJobRow[];
  /**
   * The ones put back, newest first (0424), which the page fills in for Admin
   * and leaves empty for everybody else - and which the view would leave
   * empty anyway for anybody whose seat cannot read the log.
   */
  putBacks: PutBackRow[];
  /**
   * Whether the person reading this is Admin, which is who may put one back
   * (owner, 4 December 2026). Asked for rather than inferred from `removed`
   * being filled in: the two happen to agree today, and a button whose rule
   * is "whoever the page happened to give rows to" is a button nobody can
   * check. The database refuses the rest either way (0423).
   */
  isAdmin: boolean;
}) {
  const newest = newestByMatch(feedback);
  /**
   * Which employers they have said no to, by the application the answer was
   * about. Built from the rows already on the page rather than asked for
   * again: every answer belongs to an application, and every application on
   * this tab names its employer.
   */
  const saidNo = new Map<string, FeedbackRow>();
  for (const job of jobs) {
    const f = newest.get(job.match_id);
    if (f && f.answer === "No" && !saidNo.has(job.employer_id)) saidNo.set(job.employer_id, f);
  }
  const done = (s: string) => (JOB_DONE as readonly string[]).includes(s);
  const open = jobs.filter((j) => !done(j.status));
  const closed = jobs.filter((j) => done(j.status));
  // The spreadsheet counted applications week by week; so does this.
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
  const thisWeek = jobs.filter((j) => j.applied_on && j.applied_on >= weekAgo).length;
  const history = new Map<string, StatusRow[]>();
  for (const h of statuses) {
    const list = history.get(h.match_id);
    if (list) list.push(h);
    else history.set(h.match_id, [h]);
  }
  // Applications nobody has heard about, which is the one count the nine
  // statuses add that the eight could not answer.
  const quiet = statuses.filter((h) => h.status === "No response" && history.get(h.match_id)?.[0] === h).length;

  return (
    <section style={{ marginTop: 14 }}>
      {/*
        The section's own two actions, at the top of it (client record brief,
        item 4). They were at the end, under the removed jobs, which on a
        client with thirty applications is two screens below the thing they
        act on. "Job update", the third the brief names for this section, was
        a link to this section from the old row of buttons under the client's
        name: on the section itself it would be a link to the page you are
        reading, so what it led to - the status on each application's own row
        - is where it stays.
      */}
      {canEdit && (
        <div className="panel-actions no-print">
          <PasteJobs clientId={clientId} employers={employers} jobs={jobs} />
          <AddJob clientId={clientId} employers={employers} saidNo={saidNo} />
        </div>
      )}

      <h2 className="h2">Jobs we have tried</h2>
      <p className="sub" style={{ marginTop: 4 }}>
        {open.length} still going
        {closed.length > 0 && `, ${closed.length} finished`}. {thisWeek} applied for in the last 7 days
        {quiet > 0 && `, ${quiet} with no reply`}.
      </p>

      {jobs.length === 0 ? (
        <div className="empty">Nothing yet — add the first job this client has applied for.</div>
      ) : (
        // A table so the jobs sort by status, employer or date; each keeps its
        // own editor in its row. Still going first, then finished, until sorted.
        <div className="card" style={{ padding: 0 }}>
          <DataTable
            label="jobs"
            columns={[
              { key: "job", label: "Job", sortLabel: "Employer" },
              { key: "status", label: "Status" },
              { key: "applied", label: "Applied" },
              { key: "next", label: "Next date" },
            ]}
            rows={[...open, ...closed].map((job) => ({
              key: job.match_id,
              sort: {
                job: job.employer_name,
                status: job.status_rank,
                applied: job.applied_on,
                next: job.interview_on ?? job.follow_up_on,
              },
              text: [
                job.employer_name,
                job.title,
                job.location,
                history.get(job.match_id)?.[0]?.status ?? job.status,
                job.outcome,
              ].filter(Boolean).join(" "),
              cells: {
                job: (
                  <JobItem
                    job={job}
                    clientId={clientId}
                    statuses={history.get(job.match_id) ?? []}
                    said={newest.get(job.match_id) ?? null}
                    canRecordStatus={canRecordStatus}
                    employers={employers}
                    shared={sharedByLead[job.lead_id] ?? 0}
                  />
                ),
                status: (
                  <span className="chip">
                    {history.get(job.match_id)?.[0]?.status ?? job.status}
                  </span>
                ),
                applied: <span style={{ whiteSpace: "nowrap" }}>{job.applied_on ?? "—"}</span>,
                next: (
                  <span style={{ whiteSpace: "nowrap" }}>
                    {job.interview_on ? `interview ${job.interview_on}` : job.follow_up_on ? `follow up ${job.follow_up_on}` : "—"}
                  </span>
                ),
              },
            }))}
            empty="Nothing yet — add the first job this client has applied for."
          />
        </div>
      )}

      {removed.length > 0 && (
        <div style={{ marginTop: 22 }}>
          <h2 className="h2">Removed</h2>
          <DataTable
            columns={[
              { key: "job", label: "Job" },
              { key: "applied", label: "Applied" },
              { key: "who", label: "Removed by" },
              { key: "when", label: "Removed" },
              ...(isAdmin ? [{ key: "back", label: "", sortable: false }] : []),
            ]}
            rows={removed.map((r) => ({
              key: r.match_id,
              sort: { job: r.employer_name, applied: r.applied_on, who: r.by_name ?? "", when: r.in_error_at },
              text: [r.employer_name, r.title, r.by_name ?? ""].filter(Boolean).join(" "),
              cells: {
                job: (
                  <span>
                    <b>{r.employer_name}</b>
                    {r.title && ` · ${r.title}`}
                  </span>
                ),
                applied: <span style={{ whiteSpace: "nowrap" }}>{r.applied_on ?? "—"}</span>,
                who: <span>{r.by_name || "—"}</span>,
                when: (
                  <span style={{ whiteSpace: "nowrap" }}>
                    {r.in_error_at ? r.in_error_at.slice(0, 10) : "—"}
                  </span>
                ),
                ...(isAdmin ? { back: <PutBack clientId={clientId} matchId={r.match_id} /> } : {}),
              },
            }))}
            empty="Nothing removed"
          />
        </div>
      )}

      {/*
        And the ones that came back. Removed above says what is off the board
        now; this says what was taken off and put back, which is the only
        place a person reads that it happened - the row itself is back on the
        board saying nothing about it.
      */}
      {isAdmin && putBacks.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <h2 className="h2">Put back</h2>
          <DataTable
            columns={[
              { key: "job", label: "Job" },
              { key: "who", label: "Put back by" },
              { key: "when", label: "Put back" },
            ]}
            rows={putBacks.map((p) => ({
              key: String(p.seq),
              sort: { job: p.employer_name, who: p.staff_name, when: p.at },
              text: [p.employer_name, p.title ?? "", p.staff_name].filter(Boolean).join(" "),
              cells: {
                job: (
                  <span>
                    <b>{p.employer_name}</b>
                    {p.title && ` · ${p.title}`}
                  </span>
                ),
                who: <span>{p.staff_name || "—"}</span>,
                when: <span style={{ whiteSpace: "nowrap" }}>{p.at.slice(0, 10)}</span>,
              },
            }))}
            empty="Nothing put back"
          />
        </div>
      )}
    </section>
  );
}
