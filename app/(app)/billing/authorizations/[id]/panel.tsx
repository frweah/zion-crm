"use client";

import { useActionState, useState } from "react";
import { SERVICE_TYPES, FUNDING_SOURCES , PRACTICE_TZ } from "@/lib/constants";
import {
  generateForm,
  markDue,
  submitAuthorization,
  closeAuthorization,
  reopenAuthorization,
  moveStaleDate,
  recordServiceDates,
  markServiceDelivered,
  resolveZeroHours,
  recordPayment,
  correctPayment,
  correctPaymentDate,
  editAuthorization,
  setStatus,
  type ActionState,
} from "../actions";

const EMPTY: ActionState = { error: null, ok: null };

/**
 * The moves on one authorization (§12.4).
 *
 * Submit is the only one that is ever the obvious thing to do, so it is the
 * only one that looks like it. The rest are plain, and the ones that need a
 * reason ask for it in front of the button rather than after it - a reason
 * asked for afterwards is a field that stays empty.
 */
function Said({ state }: { state: ActionState }) {
  if (state.error) return <p className="alert bad">{state.error}</p>;
  if (state.ok) return <p className="alert ok">{state.ok}</p>;
  return null;
}

export function SubmitPacket({
  authId,
  ready,
  office,
  counselor,
  attached,
}: {
  authId: string;
  ready: boolean;
  office: string | null;
  counselor: string | null;
  attached: number;
}) {
  const [state, action, pending] = useActionState(submitAuthorization, EMPTY);
  return (
    <form action={action} className="card">
      <input type="hidden" name="auth_id" value={authId} />
      <h3 className="h2">Submit</h3>
      <p className="lock">
        {office
          ? `The packet goes to ${office}${counselor ? `, copied to ${counselor}` : ""}.`
          : "There is no billing office address on this client's record."}{" "}
        {attached === 0
          ? "Nothing is attached yet."
          : `${attached} file${attached === 1 ? "" : "s"} will go with it.`}
      </p>
      {/* The progress report is a different document for a different
          purpose, so it is offered and not assumed (owner, 30 Oct 2026). */}
      <label className="row2" style={{ gap: 6, alignItems: "center" }}>
        <input type="checkbox" name="with_report" value="1" />
        <span>Send the latest signed monthly report with it</span>
      </label>
      <button className="btn gold" disabled={!ready || pending || !office || attached === 0}>
        {pending ? "Sending…" : "Send the packet and mark it submitted"}
      </button>
      {!ready && (
        <p className="lock">
          The checklist above has something that stops this. Nothing is sent until it is clear.
        </p>
      )}
      <Said state={state} />
    </form>
  );
}

export function MarkDue({ authId }: { authId: string }) {
  const [state, action, pending] = useActionState(markDue, EMPTY);
  return (
    <form action={action} className="card">
      <input type="hidden" name="auth_id" value={authId} />
      <h3 className="h2">Ready to bill</h3>
      <p className="lock">Moves it onto the day&rsquo;s list. The bill-by date does this on its own overnight.</p>
      <button className="btn" disabled={pending}>
        {pending ? "…" : "Mark ready to bill"}
      </button>
      <Said state={state} />
    </form>
  );
}

export function ServiceDates({
  authId,
  start,
  end,
}: {
  authId: string;
  start: string | null;
  end: string | null;
}) {
  const [state, action, pending] = useActionState(recordServiceDates, EMPTY);
  return (
    <form action={action} className="card">
      <input type="hidden" name="auth_id" value={authId} />
      <h3 className="h2">When the work happened</h3>
      <p className="lock">
        Not when it was authorized. Dates outside the authorized period stop a submission.
      </p>
      <div className="grid">
        <label className="field">
          <span>Started</span>
          <input type="date" name="service_start" defaultValue={start ?? ""} required />
        </label>
        <label className="field">
          <span>Finished</span>
          <input type="date" name="service_end" defaultValue={end ?? ""} />
        </label>
      </div>
      <button className="btn" disabled={pending}>
        {pending ? "…" : "Record"}
      </button>
      <Said state={state} />
    </form>
  );
}

/**
 * The day the service was delivered (0325).
 *
 * The owner's ruling of 9 November: "Due" is not "late". An authorization
 * past its bill-by date with nothing delivered is not a bill anybody has
 * missed - the report is not written yet, the client is not hired yet, the
 * month is not closed yet. This is the day that changes, and the person who
 * did the work is the one who knows it.
 */
export function Delivered({
  authId,
  deliveredOn,
  deliveredBy,
}: {
  authId: string;
  deliveredOn: string | null;
  deliveredBy: string | null;
}) {
  const [state, action, pending] = useActionState(markServiceDelivered, EMPTY);
  return (
    <form action={action} className="card">
      <input type="hidden" name="auth_id" value={authId} />
      <h3 className="h2">Service delivered</h3>
      <p className="lock">
        {deliveredOn
          ? `Recorded by ${deliveredBy || "a member of staff"}`
          : "The day the report was finished, the client was hired, or the month closed"}
      </p>
      <label className="field">
        <span>Delivered on</span>
        <input type="date" name="delivered_on" defaultValue={deliveredOn ?? ""} />
      </label>
      {deliveredOn ? (
        <label className="field">
          <span>Why it is changing</span>
          <input name="reason" placeholder="The hire date on the offer letter is the 14th" />
        </label>
      ) : null}
      <button className="btn" disabled={pending}>
        {pending ? "…" : deliveredOn ? "Change it" : "Record"}
      </button>
      <Said state={state} />
    </form>
  );
}

export function MoveStale({ authId, staleDate }: { authId: string; staleDate: string | null }) {
  const [state, action, pending] = useActionState(moveStaleDate, EMPTY);
  return (
    <form action={action} className="card">
      <input type="hidden" name="auth_id" value={authId} />
      <h3 className="h2">Move the date it goes stale</h3>
      <p className="lock">
        Only when USOR has extended it. The reason is kept with the record, because somebody will
        ask why this was billed after it expired.
      </p>
      <label className="field">
        <span>New date</span>
        <input type="date" name="stale_date" defaultValue={staleDate ?? ""} required />
      </label>
      <label className="field">
        <span>Why</span>
        <input name="stale_reason" required placeholder="Extension confirmed by the counselor on…" />
      </label>
      <button className="btn" disabled={pending}>
        {pending ? "…" : "Move it"}
      </button>
      <Said state={state} />
    </form>
  );
}

export function CloseIt({ authId }: { authId: string }) {
  const [state, action, pending] = useActionState(closeAuthorization, EMPTY);
  return (
    <form action={action} className="card">
      <input type="hidden" name="auth_id" value={authId} />
      <h3 className="h2">Close without billing</h3>
      <p className="lock">For work that never happened, or a month with nothing in it.</p>
      <label className="field">
        <span>Why</span>
        <input name="closed_reason" required placeholder="Client withdrew before placement" />
      </label>
      <button className="btn" disabled={pending}>
        {pending ? "…" : "Close it"}
      </button>
      <Said state={state} />
    </form>
  );
}

export function ReopenIt({ authId }: { authId: string }) {
  const [state, action, pending] = useActionState(reopenAuthorization, EMPTY);
  return (
    <form action={action} className="card">
      <input type="hidden" name="auth_id" value={authId} />
      <h3 className="h2">Open it again</h3>
      <p className="lock">It goes back to Authorized, and the log keeps the reason.</p>
      <label className="field">
        <span>Why</span>
        <input name="reason" required placeholder="Closed in error: the hours had not been logged" />
      </label>
      <button className="btn" disabled={pending}>
        {pending ? "…" : "Open it"}
      </button>
      <Said state={state} />
    </form>
  );
}

export function ZeroHours({ authId, month }: { authId: string; month: string }) {
  const [state, action, pending] = useActionState(resolveZeroHours, EMPTY);
  return (
    <form action={action} className="card">
      <input type="hidden" name="auth_id" value={authId} />
      <h3 className="h2">No hours logged for {month}</h3>
      <p className="lock">
        Far more often this is a month whose hours were never logged than a month with no service.
        Which was it?
      </p>
      <div className="record-actions">
        <button className="btn" name="answer" value="not logged yet" disabled={pending}>
          The hours were not logged yet
        </button>
        <button className="btn" name="answer" value="no service" disabled={pending}>
          There was no service this month
        </button>
      </div>
      <Said state={state} />
    </form>
  );
}

/**
 * The forms this authorization needs, produced from the record (§13.10).
 *
 * "Forms are generated, not filled." Each one comes up filled in from what the
 * CRM recorded as it happened - the hours, the client, the counselor, the month
 * - and what staff do is read it and sign it. There is no blank-form screen
 * anywhere, because a blank form is a request to retype what is already known.
 */
export function Forms({
  authId,
  clientId,
  outstanding,
  done,
}: {
  authId: string;
  clientId: string;
  outstanding: { id: string; usor: string; name: string }[];
  done: { id: string; usor: string; formId: string; signed: boolean }[];
}) {
  const [state, action, pending] = useActionState(generateForm, EMPTY);
  if (outstanding.length === 0 && done.length === 0) return null;

  return (
    <div className="card">
      <h2 className="h2">Its USOR forms</h2>
      {done.length > 0 && (
        <ul className="list">
          {done.map((f) => (
            <li key={f.formId}>
              <span className={f.signed ? "chip ok" : "chip warn"}>{f.signed ? "signed" : "draft"}</span>{" "}
              <a href={`/clients/${clientId}/forms/${f.formId}`} style={{ color: "var(--teal)" }}>
                {f.usor}
              </a>
            </li>
          ))}
        </ul>
      )}
      {outstanding.length === 0 ? (
        <p className="lock">Every form this service needs is on file.</p>
      ) : (
        <>
          <p className="lock">
            Each of these comes up filled in from the record and the service log. Read it against
            what you remember, then sign it.
          </p>
          <form action={action} className="record-actions">
            <input type="hidden" name="auth_id" value={authId} />
            {outstanding.map((t) => (
              <button key={t.id} className="btn" name="template_id" value={t.id} disabled={pending}>
                {pending ? "…" : `Produce ${t.usor}`}
              </button>
            ))}
          </form>
        </>
      )}
      <Said state={state} />
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
 * The unlock (owner, 14 Oct 2026)
 * ══════════════════════════════════════════════════════════ */

/**
 * Record what arrived.
 *
 * On anything Submitted or Due, which is the point: the flow used to want a
 * submission before it would hear about a payment, and the practice has a
 * queue of work settled long before this system existed.
 *
 * Both defaults are filled in rather than described - today, and what the
 * authorization comes to - because the common act is to glance at them and
 * press the button.
 *
 * No warrant field. It was here until the owner moved warrants to Admin on
 * 14 November 2026: Billing records what arrived and when, and the warrant
 * goes on afterwards from the stub, on Admin → Warrants. `record_payment`
 * refuses a warrant number from anybody else, so a field here would be a box
 * that threw the whole payment away.
 */
export function RecordPayment({
  authId,
  amount,
  priced,
  today,
  invoices = [],
}: {
  authId: string;
  amount: number;
  priced: boolean;
  today: string;
  /**
   * This authorization's invoices, so a payment can say which one it settles.
   *
   * Optional, because the client record renders this same form from a list of
   * authorizations and does not read each one's invoices. A screen that does
   * not know them offers no invoice field rather than an empty one, and the
   * billing letter is offered either way.
   */
  invoices?: { id: string; number: number | null; amount: number | null }[];
}) {
  const [state, action, pending] = useActionState(recordPayment, EMPTY);
  return (
    <form action={action} className="card">
      <input type="hidden" name="auth_id" value={authId} />
      <h3 className="h2">Record a payment</h3>
      <p className="lock">
        {priced
          ? "Sets this one authorization to Paid. Not the client, not its other authorizations."
          : "This authorization comes to nothing yet, so the amount has to be typed. Put the rate and hours on the record and it will price itself."}
      </p>
      <div className="grid">
        <label className="field">
          <span>Date received</span>
          <input type="date" name="received" defaultValue={today} required />
        </label>
        <label className="field">
          <span>Amount</span>
          <input
            name="amount"
            inputMode="decimal"
            defaultValue={priced ? amount.toFixed(2) : ""}
            placeholder="0.00"
            required={!priced}
          />
        </label>
        {/* The billing letter, which USOR writes on the remittance when one
            authorization is settled in more than one claim. Optional, because
            most payments settle the whole thing and there is no letter to
            read. It is what tells a second claim apart from the same payment
            recorded twice, which is the question the nightly duplicate check
            asks. */}
        <label className="field">
          <span>Billing letter</span>
          <input name="claim" maxLength={1} placeholder="A" style={{ textTransform: "uppercase" }} />
        </label>
        {invoices.length > 0 ? (
          <label className="field">
            <span>Against invoice</span>
            <select name="invoice" defaultValue="">
              <option value="">Not against one invoice</option>
              {invoices.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.number ? `Invoice ${i.number}` : "Invoice, unnumbered"}
                  {i.amount == null ? "" : ` — ${i.amount.toFixed(2)}`}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      <button className="btn gold" disabled={pending}>
        {pending ? "Recording…" : "Record the payment"}
      </button>
      <Said state={state} />
    </form>
  );
}

/**
 * Correct a payment that is already on the record.
 *
 * The one beside it, `CorrectPaymentDate`, moves the authorization's paid
 * date and leaves the payment row alone, which is why three payments on file
 * tonight carry a December date against work delivered months earlier: the
 * date somebody would correct is not the date that screen corrects.
 *
 * Four fields since 0455. The amount, the warrant date, the day the money
 * arrived and the billing letter - the last two returned to Billing by the
 * ruling of 19 December, which split the four that were missing rather than
 * widening the reader for all of them.
 *
 * The warrant number and the voucher are still not here and are not an
 * oversight: they are Admin's by the ruling of 14 November, and a Billing seat
 * correcting one is the thing that ruling forbids.
 *
 * Two dates, which needs saying because they are the same day on a payment
 * until somebody corrects one. `warrant_date` - labelled Warrant date, shown
 * as `paid_on` in the list - is the one the authorization's paid date follows
 * and the one that settles the invoice. `received_on` is when the money came
 * and nothing else reads it. The three payments carrying a December date
 * against work delivered months earlier are the first, not the second.
 *
 * The labels are the practice's own words for these columns, taken from the
 * correction log: Payment warrant date, Payment received, Payment claim
 * letter. A form that calls a column one thing and the log another makes
 * somebody reconcile two vocabularies to read their own history.
 */
export function CorrectPayment({
  authId,
  payments,
}: {
  authId: string;
  payments: {
    id: string;
    amount: number;
    paid_on: string | null;
    claim: string | null;
    received_on: string | null;
  }[];
}) {
  const [state, action, pending] = useActionState(correctPayment, EMPTY);
  const [chosen, setChosen] = useState(payments[0]?.id ?? "");
  const pay = payments.find((p) => p.id === chosen) ?? payments[0];
  if (!pay) return null;

  return (
    <form action={action} className="card">
      <input type="hidden" name="auth_id" value={authId} />
      {/* What it was, beside what it is being changed to. The action sends a
          field only where the two differ, so an untouched box writes nothing
          and puts no row in the correction log. */}
      <input type="hidden" name="was_amount" value={pay.amount.toFixed(2)} />
      <input type="hidden" name="was_warrant_date" value={pay.paid_on ?? ""} />
      <input type="hidden" name="was_claim" value={pay.claim ?? ""} />
      <input type="hidden" name="was_received_on" value={pay.received_on ?? ""} />
      <h3 className="h2">Correct a payment</h3>
      <div className="grid">
        {payments.length > 1 ? (
          <label className="field">
            <span>Which payment</span>
            <select
              name="payment_id"
              value={chosen}
              onChange={(e) => setChosen(e.target.value)}
            >
              {payments.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.amount.toFixed(2)} — {p.paid_on ?? "no date"}
                  {p.claim ? ` — claim ${p.claim}` : ""}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <input type="hidden" name="payment_id" value={pay.id} />
        )}
        <label className="field">
          <span>Amount</span>
          <input
            key={`a-${pay.id}`}
            name="amount"
            inputMode="decimal"
            defaultValue={pay.amount.toFixed(2)}
          />
        </label>
        <label className="field">
          <span>Warrant date</span>
          <input key={`d-${pay.id}`} type="date" name="warrant_date" defaultValue={pay.paid_on ?? ""} />
        </label>
        <label className="field">
          <span>Date received</span>
          <input
            key={`r-${pay.id}`}
            type="date"
            name="received_on"
            defaultValue={pay.received_on ?? ""}
          />
        </label>
        <label className="field">
          <span>Billing letter</span>
          <input
            key={`c-${pay.id}`}
            name="claim"
            maxLength={1}
            style={{ textTransform: "uppercase" }}
            defaultValue={pay.claim ?? ""}
          />
        </label>
      </div>
      <p className="lock">The authorization&rsquo;s paid date follows the warrant date.</p>
      <label className="field">
        <span>Why</span>
        <input name="reason" required placeholder="Dated December, delivered in September" />
      </label>
      <button className="btn" disabled={pending}>
        {pending ? "Correcting…" : "Correct the payment"}
      </button>
      <Said state={state} />
    </form>
  );
}

/**
 * Every field, including on a record that is already settled.
 *
 * Settled deliberately does not hide this. The owner's own test is editing
 * the number on a paid authorization and finding its PDF still attached -
 * because a corrected USOR number arriving after payment is the ordinary
 * case, not an exception.
 *
 * The reason is one field at the bottom rather than a prompt per field. The
 * database decides which changes require it, and refuses with a message that
 * names the field and both values - so nobody has to guess in advance which
 * of these is the one that asks.
 */
export function EditEverything({
  authId,
  rec,
}: {
  authId: string;
  rec: {
    number: string;
    service_type: string;
    funding_source: string;
    total_hours: number | null;
    rate_type: string;
    rate: number;
    start_date: string | null;
    end_date: string | null;
    received_on: string | null;
    bill_by: string | null;
    service_start: string | null;
    service_end: string | null;
    recipient: string | null;
    note: string;
  };
}) {
  const [state, action, pending] = useActionState(editAuthorization, EMPTY);
  return (
    <form action={action} className="card">
      <input type="hidden" name="auth_id" value={authId} />
      <h2 className="h2">The record itself</h2>
      <p className="lock">
        Everything here is Billing&rsquo;s to change. Changing the number, the authorized hours or
        the rate asks why, and that answer is kept with the record.
      </p>

      <div className="grid">
        <label className="field">
          <span>USOR number</span>
          <input name="number" defaultValue={rec.number} placeholder="no number yet" />
        </label>
        <label className="field">
          <span>Service</span>
          <select name="service_type" defaultValue={rec.service_type}>
            {SERVICE_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Funding source</span>
          <select name="funding_source" defaultValue={rec.funding_source}>
            {FUNDING_SOURCES.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid">
        <label className="field">
          <span>Priced as</span>
          <select name="rate_type" defaultValue={rec.rate_type}>
            <option value="Flat Fee">Flat Fee</option>
            <option value="Hourly">Hourly</option>
          </select>
        </label>
        <label className="field">
          <span>Rate</span>
          <input name="rate" inputMode="decimal" defaultValue={Number(rec.rate ?? 0).toFixed(2)} />
        </label>
        <label className="field">
          <span>Authorized hours</span>
          <input
            name="total_hours"
            inputMode="decimal"
            defaultValue={rec.total_hours == null ? "" : String(rec.total_hours)}
            placeholder="flat fee"
          />
        </label>
      </div>

      <div className="grid">
        <label className="field">
          <span>Authorized from</span>
          <input type="date" name="start_date" defaultValue={rec.start_date ?? ""} />
        </label>
        <label className="field">
          <span>Authorized to</span>
          <input type="date" name="end_date" defaultValue={rec.end_date ?? ""} />
        </label>
        <label className="field">
          <span>Received</span>
          <input type="date" name="received_on" defaultValue={rec.received_on ?? ""} required />
        </label>
        <label className="field">
          <span>Bill by</span>
          <input type="date" name="bill_by" defaultValue={rec.bill_by ?? ""} />
        </label>
      </div>

      <div className="grid">
        <label className="field">
          <span>Work started</span>
          <input type="date" name="service_start" defaultValue={rec.service_start ?? ""} />
        </label>
        <label className="field">
          <span>Work finished</span>
          <input type="date" name="service_end" defaultValue={rec.service_end ?? ""} />
        </label>
        <label className="field">
          <span>Submitted to</span>
          <input name="recipient" defaultValue={rec.recipient ?? ""} placeholder="the billing office" />
        </label>
      </div>

      {/* The money is not here (0375). Paid on and Amount paid were two boxes
          on this form until a paid date went onto a record with no payment
          behind it, which left the board saying "Paid on 2026-11-11" and "no
          payment after 14 days" on the same row. A payment is recorded in
          Record a payment, moved in Date paid, and taken back on the payment
          itself - and the database refuses these two fields here, so this is
          not a screen being polite about a rule it could break. */}

      <label className="field">
        <span>Note</span>
        <textarea name="note" rows={2} defaultValue={rec.note} />
      </label>

      <label className="field">
        <span>Why, if this is a correction</span>
        <input
          name="reason"
          placeholder="USOR reissued it with a corrected number"
        />
      </label>

      <button className="btn" disabled={pending}>
        {pending ? "Saving…" : "Save the record"}
      </button>
      <Said state={state} />
    </form>
  );
}

/**
 * Setting the status, which used to be the one thing no screen offered.
 *
 * Paid is not here: it goes through Record a payment above, because an
 * authorization that says Paid with no payment behind it is the state this
 * practice already has 139 of and does not need more of. Closed asks why.
 */
export function SetStatus({ authId, status }: { authId: string; status: string }) {
  const [state, action, pending] = useActionState(setStatus, EMPTY);
  const open = ["Authorized", "Due", "Submitted"].filter((s) => s !== status);
  return (
    <form action={action} className="card">
      <input type="hidden" name="auth_id" value={authId} />
      <h3 className="h2">Set the status</h3>
      <p className="lock">
        It is {status} now. Paid is Record a payment, so that the two cannot say different things.
      </p>
      <label className="field">
        <span>To</span>
        <select name="status" defaultValue={open[0] ?? "Closed"}>
          {open.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
          <option value="Closed">Closed</option>
        </select>
      </label>
      <label className="field">
        <span>Why (needed to close)</span>
        <input name="reason" placeholder="Client withdrew before placement" />
      </label>
      <button className="btn" disabled={pending}>
        {pending ? "…" : "Set it"}
      </button>
      <Said state={state} />
    </form>
  );
}

/**
 * Moving a payment to the month it arrived in (owner, 26 Oct 2026).
 *
 * Income by month counts on this date, so a payment typed with the wrong one
 * is income reported in the wrong month. The whole record can already be
 * edited below, but a person correcting one date should not have to open a
 * form of twenty fields to do it, and the month it would move to is worth
 * saying before the button rather than after.
 */
export function CorrectPaidDate({
  authId,
  paidOn,
  today,
}: {
  authId: string;
  paidOn: string | null;
  today: string;
}) {
  const [state, action, pending] = useActionState(correctPaymentDate, EMPTY);
  const month = paidOn
    ? new Date(`${paidOn}T00:00:00`).toLocaleDateString("en-US", { timeZone: PRACTICE_TZ, month: "long", year: "numeric" })
    : null;
  return (
    <form action={action} className="card">
      <input type="hidden" name="auth_id" value={authId} />
      <h3 className="h2">Date paid</h3>
      <p className="lock">
        {month ? `Counted as ${month} income.` : "No date, so Money is not counting it."}
      </p>
      <div className="grid">
        <label className="field">
          <span>Date paid</span>
          <input type="date" name="paid_on" defaultValue={paidOn ?? ""} max={today} required />
        </label>
        <label className="field">
          <span>Why</span>
          <input name="reason" required placeholder="The remittance is dated the 3rd, not the 30th" />
        </label>
      </div>
      <button className="btn" disabled={pending}>
        {pending ? "Moving…" : "Move it"}
      </button>
      <Said state={state} />
    </form>
  );
}
