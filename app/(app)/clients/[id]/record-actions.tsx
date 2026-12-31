"use client";

import { useActionState, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { addTask, type DetailState } from "./actions";
import { logVisit, type VisitState } from "./visit-actions";
import { codesForService, codeValue } from "@/lib/hours-door";
import { outsidePeriodWarning } from "@/lib/outside-period";
import { BillFlow, type BillOption } from "../../bill-flow";
import { today } from "@/lib/constants";

type Option = { id: string; name: string };

export type { BillOption };

/**
 * An authorization hours may be logged against.
 *
 * It carries the service because the codes follow it: `lib/hours-door.ts`
 * says which codes a service asks for, and USOR 95's fifteen are Job
 * Coaching's alone. Which authorizations are offered at all is the same
 * file's `takesHours`, applied where the rows are read.
 */
export type VisitAuth = {
  id: string;
  label: string;
  service: string | null;
  number?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  staleDate?: string | null;
};
const initialTask: DetailState = { error: null, ok: null };
const initialVisit: VisitState = { error: null, ok: null };

/**
 * What you can do to a client, on the section where you do it.
 *
 * These seven were a row of buttons under the client's name, on every section
 * of the record: the row and the tab strip under it were two strips of links
 * saying different kinds of thing in the same shape, and five of the seven did
 * nothing on five sections out of six. Report & bill on the Overview of a
 * client with nothing to bill is a button somebody presses once and learns to
 * stop looking at.
 *
 * So each section carries its own, at the top of its panel, and nothing else
 * offers them (client record brief, item 4):
 *
 *   Overview       Log hours · Add note · Add task
 *   Communication  Message · Email counselor
 *   Job search     the panel's own two, at the top of it rather than the end
 *   Reports        Send report
 *   Billing        Report & bill
 *
 * **Who sees what has not changed.** Every condition that decided whether a
 * button appeared decides it here: no authorization open, no visit to log and
 * nothing to bill; no counselor on the record, nobody to email; and the seats
 * that could not bill before still cannot, because what they are offered is
 * worked out by the page from the same facts it always was.
 *
 * Two of the seven are gone rather than moved. "Job update" was a link to the
 * Job search section, which is now a tab a press away - on that section it
 * would be a link to the page you are reading. "Add note" stays a link,
 * because the note is written where the notes are kept.
 */
export function SectionActions({
  section,
  clientId,
  clientName,
  staff,
  myId,
  canLogHours,
  visitAuths,
  bills,
  counselorEmail,
  counselorName,
  agency,
  preparedBy,
  billingOffice,
}: {
  section: string;
  clientId: string;
  clientName: string;
  staff: Option[];
  myId: string;
  canLogHours: boolean;
  visitAuths: VisitAuth[];
  bills: BillOption[];
  counselorEmail: string | null;
  counselorName: string;
  agency: string;
  preparedBy: string;
  billingOffice: string | null;
}) {
  const group = (children: ReactNode) => <div className="panel-actions no-print">{children}</div>;

  if (section === "dashboard") {
    return group(
      <>
        {canLogHours && visitAuths.length > 0 && (
          <LogVisit clientId={clientId} auths={visitAuths}  />
        )}
        <Link
          className="btn ghost"
          href={`/clients/${clientId}?tab=documents#notes`}
          style={{ textDecoration: "none" }}
        >
          Add note
        </Link>
        <AddTask clientId={clientId} staff={staff} myId={myId} />
      </>,
    );
  }

  if (section === "messages") {
    return group(
      <>
        {/* The thread can be long, and the box to type in is under it. */}
        <Link className="btn ghost" href="#send" style={{ textDecoration: "none" }}>
          Message
        </Link>
        {counselorEmail && (
          <Link className="btn ghost" href={`/mail/compose?client=${clientId}`} style={{ textDecoration: "none" }}>
            Email counselor
          </Link>
        )}
      </>,
    );
  }

  if (section === "billing" && bills.length > 0) {
    return group(
      <ReportAndBill
        clientId={clientId}
        clientName={clientName}
        bills={bills}
        counselorName={counselorName}
        agency={agency}
        preparedBy={preparedBy}
        billingOffice={billingOffice}
      />,
    );
  }

  if (section === "reports") return group(<SendReport clientId={clientId} />);

  return null;
}

/**
 * Send report, as its own export.
 *
 * Reports is the one section that is a page of its own, and that page holds
 * none of the facts the rest of these need. So this is the control and
 * `SectionActions` uses it too, rather than the page drawing a second copy of
 * a button that opens the same dialog.
 *
 * It lands on Notes & documents with the dialog open, which is where a link
 * written to the old `?tab=report` has landed since the sections were
 * consolidated - one destination for the dialog rather than one per section.
 */
export function SendReport({ clientId }: { clientId: string }) {
  return (
    <Link
      className="btn ghost"
      href={`/clients/${clientId}?tab=documents&report=Weekly`}
      style={{ textDecoration: "none" }}
    >
      Send report
    </Link>
  );
}

/** The shell every one of these opens in, so they behave the same way. */
function Dialog({
  label,
  open,
  onClose,
  children,
}: {
  label: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="record-dialog-scrim" onClick={onClose}>
      <div className="card record-dialog" role="dialog" aria-label={label} onClick={(e) => e.stopPropagation()}>
        <div className="row2" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <h3 style={{ margin: 0 }}>{label}</h3>
          <button className="btn ghost" type="button" onClick={onClose}>
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * A visit, logged against the authorization it is billable to.
 *
 * Against an authorization rather than loose, because that is what makes it
 * appear on USOR 95 and what makes it billable. Hours with no authorization
 * are somebody's time that nobody will ever be paid for.
 */
function LogVisit({ clientId, auths }: { clientId: string; auths: VisitAuth[] }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(logVisit, initialVisit);
  const router = useRouter();
  /*
   * Which authorization is chosen, because the codes follow the service.
   *
   * USOR 95's fifteen are Job Coaching's, and this dialog offered all fifteen
   * against every authorization with "Not stated" as the default - so a WSA
   * visit could be filed as a coaching activity and a coaching visit as
   * nothing. `lib/hours-door.ts` holds the rule and Billing reads the same
   * one.
   */
  const [authId, setAuthId] = useState(auths[0]?.id ?? "");
  const [on, setOn] = useState(today());
  const chosen = auths.find((a) => a.id === authId) ?? auths[0];
  const codes = codesForService(chosen?.service);
  const outside = chosen
    ? outsidePeriodWarning(
        {
          number: chosen.number,
          service_type: chosen.service,
          start_date: chosen.startDate,
          end_date: chosen.endDate,
          stale_date: chosen.staleDate,
        },
        on,
      )
    : null;

  useEffect(() => {
    if (state.ok) {
      setOpen(false);
      router.refresh();
    }
  }, [state, router]);

  return (
    <>
      <button className="btn ghost" type="button" onClick={() => setOpen(true)}>
        Log hours
      </button>
      <Dialog label="Log hours" open={open} onClose={() => setOpen(false)}>
        {state.error && <div className="alert bad">{state.error}</div>}
        <form action={action} style={{ marginTop: 10 }}>
          <input type="hidden" name="client_id" value={clientId} />
          <label className="field">
            Against
            <select
              name="auth_id"
              required
              value={authId}
              onChange={(e) => setAuthId(e.target.value)}
            >
              {auths.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <div className="row2">
            <label className="field" style={{ maxWidth: 180 }}>
              Date
              <input
                name="date"
                type="date"
                value={on}
                onChange={(e) => setOn(e.target.value)}
                max={today()}
                required
              />
            </label>
            <label className="field" style={{ maxWidth: 140 }}>
              Hours
              <input name="hours" type="number" step="0.25" min="0.25" required autoFocus />
            </label>
          </div>
          {outside ? <div className="alert">{outside}</div> : null}
          {codes.length > 0 && (
            <div className="row2">
              <label className="field">
                Primary service (USOR 95)
                <select name="primary_code" required defaultValue="">
                  <option value="">—</option>
                  {codes.map((c) => (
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
                  {codes.map((c) => (
                    <option key={c} value={codeValue(c)}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          {/* One line, and it says what it is for. It used to promise that
              USOR would read it, which was true of the old USOR 96 and 148
              autofill and is not true of anything now: step 2 took this
              column off both forms. It is the practice's own note. */}
          <label className="field">
            Note (optional)
            <input name="notes" placeholder="For the practice, not for the form" />
          </label>
          <label style={{ fontSize: "var(--text-base)", display: "block", marginBottom: 10 }}>
            <input type="checkbox" name="non_billable" style={{ width: "auto", marginRight: 8 }} />
            Not billable — record the time without claiming for it
          </label>
          <button className="btn gold" type="submit" disabled={pending}>
            {pending ? "Logging…" : "Log the visit"}
          </button>
          <p className="lock" style={{ margin: "8px 0 0" }}>
            Onto the authorization now, and onto the USOR form when billed.</p>
        </form>
      </Dialog>
    </>
  );
}

/**
 * Report & bill.
 *
 * Pick the authorization; the form it needs is already decided by the service
 * it is for, so there is nothing to choose from a list of templates. The form
 * opens pre-filled from the log, and signing and sending it is the forms
 * engine as it already was.
 */
/**
 * Report & bill, on the record.
 *
 * A dialog around the same three steps the screen at /billing/report shows -
 * one component, so what somebody sees does not depend on which door they
 * came through.
 */
function ReportAndBill({
  clientId,
  clientName,
  bills,
  counselorName,
  agency,
  preparedBy,
  billingOffice,
}: {
  clientId: string;
  clientName: string;
  bills: BillOption[];
  counselorName: string;
  agency: string;
  preparedBy: string;
  billingOffice: string | null;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn gold" type="button" onClick={() => setOpen(true)}>
        Report &amp; bill
      </button>
      <Dialog label={`Report and bill for ${clientName}`} open={open} onClose={() => setOpen(false)}>
        {open && (
          <BillFlow
            clientId={clientId}
            bills={bills}
            counselorName={counselorName}
            agency={agency}
            preparedBy={preparedBy}
            billingOffice={billingOffice}
          />
        )}
      </Dialog>
    </>
  );
}

function AddTask({ clientId, staff, myId }: { clientId: string; staff: Option[]; myId: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(addTask, initialTask);
  const router = useRouter();

  useEffect(() => {
    if (state.ok) router.refresh();
  }, [state, router]);

  return (
    <>
      <button className="btn ghost" type="button" onClick={() => setOpen(true)}>
        Add task
      </button>
      <Dialog label="Add a task" open={open} onClose={() => setOpen(false)}>
        {state.error && <div className="alert bad">{state.error}</div>}
        {state.ok && <div className="alert ok">{state.ok}</div>}
        <form action={action} style={{ marginTop: 10 }}>
          <input type="hidden" name="id" value={clientId} />
          <label className="field">
            Task
            <input name="title" placeholder="What needs doing" required autoFocus />
          </label>
          <div className="row2">
            <label className="field" style={{ maxWidth: 190 }}>
              Due
              <input name="due" type="date" defaultValue={today()} />
            </label>
            <label className="field">
              Assign to
              <select name="assigned_staff_id" defaultValue={myId}>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button className="btn gold" type="submit" disabled={pending}>
            {pending ? "Adding…" : "Add task"}
          </button>
          <p className="lock" style={{ margin: "8px 0 0" }}>
            Open tasks sit atop Activity; done ones join the feed.</p>
        </form>
      </Dialog>
    </>
  );
}
