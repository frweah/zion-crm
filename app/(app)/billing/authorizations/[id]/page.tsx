import Link from "next/link";
import { authorizationNumberLabel } from "@/lib/billing";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/session";
import { can } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { loadServiceForms, templatesForService } from "@/lib/form-services";
import { templateById } from "@/lib/form-templates";
import { money, fmtStamp, today , PRACTICE_TZ } from "@/lib/constants";
import { STATUS_MEANING, type AuthorizationStatus } from "@/lib/billing";
import { RecordHeader } from "../../../record-header";
import { AuthorizationFiles } from "../../../clients/[id]/authorization-files";
import { AuthorizationPayments } from "../../../clients/[id]/authorization-payments";
import { readPayments } from "@/lib/payments";
import {
  SubmitPacket,
  MarkDue,
  ServiceDates,
  Delivered,
  MoveStale,
  CloseIt,
  ReopenIt,
  ZeroHours,
  Forms,
  RecordPayment,
  CorrectPayment,
  CorrectPaidDate,
  EditEverything,
  SetStatus,
} from "./panel";

/**
 * One authorization: what it is, whether it can be billed, and what has
 * happened to it (Billing Simplification Brief §§9, 12.3, 12.6, 13.11).
 *
 * §9 moved four screens onto this one. The forms, the signed authorization,
 * the submission checklist and Report & bill were each a tab somewhere; all
 * four were about this record, and a person billing had to hold four screens
 * in their head to answer one question. So: the one thing worth saying about
 * it at the top, then the checklist, then what is attached, then the moves.
 *
 * The checklist is the middle of the page rather than hidden behind the submit
 * button, because on most records it is the answer to "why can I not send
 * this?" - and a list of what is missing is a list of what to do next.
 */
export default async function AuthorizationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await requireStaff();
  const supabase = await createClient();

  const [{ data: rec }, { data: gate }, { data: events }, { data: files }, { data: entries }] =
    await Promise.all([
      supabase.from("authorization_record").select("*").eq("id", id).maybeSingle(),
      supabase.rpc("authorization_gate", { p_auth: id }),
      supabase
        .from("authorization_events")
        .select("at, staff_name, was, became, note")
        .eq("auth_id", id)
        .order("at", { ascending: false }),
      supabase
        .from("attachments")
        .select("id, storage_path, filename, category, auth_id, created_at, review_note")
        .eq("auth_id", id)
        .order("created_at", { ascending: false }),
      supabase
        .from("service_entries")
        .select("id, date, hours, non_billable, notes, outside_period")
        .eq("auth_id", id)
        .order("date", { ascending: false }),
    ]);

  if (!rec) notFound();

  // The client's other files, so one of them can be attached here, and what
  // the inbox read off the ones that came through it. §11: the file exists
  // once, in the client's record, and this references it.
  const [{ data: loose }, { data: readings }, { data: corrections }, payments, { data: billing }, { data: invoices }] = await Promise.all([
    supabase
      .from("attachments")
      .select("id, storage_path, filename, category, auth_id, created_at, review_note")
      .eq("client_id", rec.client_id as string)
      .is("auth_id", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("inbox_documents")
      .select("storage_path, parsed, proposal")
      .eq("client_id", rec.client_id as string)
      .eq("kind", "Authorization"),
    supabase
      .from("authorization_corrections")
      .select("auth_id, at, field, was_value, new_value, reason, staff_name")
      .eq("auth_id", id)
      .order("at"),
    readPayments(supabase, [id]),
    // What this authorization authorized, what has been invoiced against it,
    // and what has been paid (0306). Read from the rows rather than kept
    // beside them, so the three figures cannot drift apart.
    supabase
      .from("authorization_invoicing")
      .select("authorized, invoiced, paid, invoices, invoices_open")
      .eq("auth_id", id)
      .maybeSingle(),
    supabase
      .from("invoices")
      .select("id, number, claim, submitted_on, amount, status, paid_on, amount_paid, sent_to")
      .eq("auth_id", id)
      .order("number"),
  ]);

  /*
   * This authorization's own invoices, so a payment recorded by hand can say
   * which one it settles (0448). Separate from `invoices` above, which is a
   * count out of `authorization_invoicing` rather than the rows themselves.
   */
  const { data: invoiceRows } = await supabase
    .from("invoices")
    .select("id, number, amount")
    .eq("auth_id", id)
    .order("number", { ascending: true, nullsFirst: false });

  // §13.10: the forms this service requires, and the ones already produced.
  const [{ forms: serviceForms }, { data: formRows }] = await Promise.all([
    loadServiceForms(supabase),
    supabase
      .from("forms")
      .select("id, template_id, status, completed_at")
      .eq("auth_id", id),
  ]);
  const needed = templatesForService(rec.service_type as string, serviceForms).filter(
    (t) => t.requiredForBilling,
  );
  const haveTemplate = new Set((formRows ?? []).map((f) => f.template_id));
  const formsDone = (formRows ?? []).map((f) => ({
    id: f.template_id as string,
    usor: templateById(f.template_id as string)?.usor ?? (f.template_id as string),
    formId: f.id as string,
    signed: f.completed_at !== null,
  }));
  const formsOutstanding = needed
    .filter((t) => !haveTemplate.has(t.id))
    .map((t) => ({ id: t.id, usor: t.usor, name: t.name }));

  const readingByPath = new Map(
    (readings ?? []).map((d) => {
      const proposal = (d.proposal ?? {}) as { candidates?: { id: string }[] };
      const fields = ((d.parsed ?? {}) as { fields?: Record<string, { value: string }> }).fields ?? {};
      return [
        d.storage_path,
        {
          authIds: new Set((proposal.candidates ?? []).map((c) => c.id)),
          start: fields.startDate?.value ?? "",
          end: fields.endDate?.value ?? "",
        },
      ] as const;
    }),
  );
  const lines = (gate ?? []) as { line: string; passed: boolean; detail: string; blocking: boolean }[];
  const failing = lines.filter((l) => !l.passed);
  const stopping = failing.filter((l) => l.blocking);
  const canBill = can(me, "billing", "edit");
  const packet = (files ?? []).filter(
    (f) => f.category === "Authorization" || f.category === "Signed USOR form",
  );
  const monthName = rec.period
    ? new Date(`${rec.period}T00:00:00`).toLocaleDateString("en-US", { timeZone: PRACTICE_TZ, month: "long", year: "numeric" })
    : null;
  const leftToBill = Math.max(Number(billing?.authorized ?? 0) - Number(billing?.invoiced ?? 0), 0);
  const owed = Math.max(Number(billing?.invoiced ?? 0) - Number(billing?.paid ?? 0), 0);
  const remainingBalance = leftToBill > 0.005 || owed > 0.005;
  const settled =
    (rec.status === "Closed" || rec.status === "Paid") && !remainingBalance;

  return (
    <>
      <RecordHeader
        back={{ href: "/billing?tab=authorizations", label: "Authorizations" }}
        title={`${rec.client_name} — ${rec.service_type}${monthName ? `, ${monthName}` : ""}`}
        standing={[
          authorizationNumberLabel(rec),
          // The dash goes with the gloss. Paid has none since 15 Nov 2026, and
          // "Paid — " with nothing after it is a sentence that was cut off.
          [rec.status, STATUS_MEANING[rec.status as AuthorizationStatus]]
            .filter(Boolean)
            .join(" — "),
        ].join(" · ")}
      />

      {/* §13.11: one line, not four alerts. */}
      {rec.attention ? (
        <section className="page-section">
          <p className={`alert ${Number(rec.urgency) <= 3 ? "bad" : ""}`}>{rec.attention}</p>
        </section>
      ) : null}

      <section className="page-section">
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))" }}>
          <div className="card">
            <div className="stat">
              {money(Number(rec.amount ?? 0))}
              {/* What the figure is evidence of, from the record rather than
                  guessed from the rate type (0325, 0328). An hourly row with
                  nothing logged used to read $0.00 and call itself
                  "0 h × $45", which was true and useless: the hours are on
                  the paper 95. */}
              <small>
                {rec.amount_basis === "Invoiced"
                  ? "invoiced"
                  : rec.amount_basis === "Logged"
                    ? `${Number(rec.hours_logged ?? 0)} h × ${money(Number(rec.rate ?? 0))}`
                    : rec.amount_basis === "Flat fee"
                      ? "flat fee"
                      : "authorized — no work logged yet"}
              </small>
            </div>
          </div>
          {/* Phase 3: the two figures the invoice ledger answers. Left to
              bill is what was authorized and has not gone out; owed is what
              went out and has not come back. */}
          <div className="card">
            <div className="stat" style={{ fontSize: "var(--text-md)" }}>
              {money(leftToBill)}
              <small>
                left to bill
                {Number(billing?.invoices ?? 0) > 0
                  ? ` of ${money(Number(billing?.authorized ?? 0))}`
                  : ", nothing invoiced yet"}
              </small>
            </div>
          </div>
          <div className="card">
            <div
              className="stat"
              style={
                owed > 0
                  ? { fontSize: "var(--text-md)", color: "var(--bad)" }
                  : { fontSize: "var(--text-md)" }
              }
            >
              {money(owed)}
              <small>
                invoiced and not paid
                {Number(billing?.invoices_open ?? 0) > 0
                  ? ` on ${Number(billing?.invoices_open)} ${Number(billing?.invoices_open) === 1 ? "invoice" : "invoices"}`
                  : ""}
              </small>
            </div>
          </div>
          {rec.has_months ? null : (
            <div className="card">
              <div className="stat" style={{ fontSize: "var(--text-md)" }}>
                {(rec.delivered_on as string) ?? "not yet"}
                <small>
                  {rec.delivered_on
                    ? `service delivered${rec.delivered_by_name ? ` · ${rec.delivered_by_name}` : ""}`
                    : "service delivered"}
                </small>
              </div>
            </div>
          )}
          <div className="card">
            <div className="stat" style={{ fontSize: "var(--text-md)" }}>
              {rec.bill_by ?? "—"}
              <small>the counselor asked for it by</small>
            </div>
          </div>
          <div className="card">
            <div className="stat" style={{ fontSize: "var(--text-md)" }}>
              {rec.start_date ?? "—"} to {rec.end_date ?? "no end date"}
              <small>authorized</small>
            </div>
          </div>
          <div className="card">
            {/* §13.12: read from the client, and not editable here. */}
            <div className="stat" style={{ fontSize: "var(--text-md)" }}>
              {rec.counselor_name ?? "no counselor"}
              <small>{rec.billing_office_name ?? "no billing office"}</small>
            </div>
          </div>
        </div>
        <p className="lock">
          <Link href={`/clients/${rec.client_id}?tab=billing`}>
            Open {rec.client_name}&rsquo;s record
          </Link>
          {rec.client_no ? ` · client ${rec.client_no}` : ""}
          {rec.parent_id ? (
            <>
              {" · "}
              <Link href={`/billing/authorizations/${rec.parent_id}`}>
                one month of {rec.parent_number || "the coaching authorization"}
              </Link>
            </>
          ) : null}
        </p>
      </section>

      {rec.status === "Paid" ? (
        <section className="page-section">
          <h2 className="h2">Paid</h2>
          <p className="lock">
            {money(Number(rec.paid_amount ?? rec.amount ?? 0))} on {rec.paid_on}
          </p>
        </section>
      ) : null}

      {rec.status === "Closed" ? (
        <section className="page-section">
          <h2 className="h2">Closed</h2>
          <p className="lock">
            {rec.closed_reason ?? "No reason recorded."}
            {rec.closed_at ? ` · ${fmtStamp(rec.closed_at as string)}` : ""}
          </p>
        </section>
      ) : null}

      {/* §12.3: every line the database can check, checked by the database. */}
      <section className="page-section">
        <h2 className="h2">Before it is submitted</h2>
        <p className="lock">
          {failing.length === 0
            ? "Every line passes. The packet is the signed authorization and the signed forms."
            : stopping.length > 0
              ? `${failing.length} of ${lines.length} still to do, and ${stopping.length} of those stops a submission.`
              : `${failing.length} of ${lines.length} still to do. None of them stops a submission.`}
        </p>
        <div className="card" style={{ padding: 0 }}>
          <table
            className="t"
            data-layout="the submission checklist: a verdict, the check, what it looked at, and whether it stops the submission"
          >
            <tbody>
              {lines.map((l) => (
                <tr key={l.line}>
                  <td style={{ width: "1%" }}>
                    <span className={l.passed ? "chip ok" : l.blocking ? "chip bad" : "chip warn"}>
                      {l.passed ? "ok" : l.blocking ? "stops this" : "to do"}
                    </span>
                  </td>
                  <td>{l.line}</td>
                  <td className="lock">{l.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* §§8, 9, 11: the packet is references to the client's file, not copies. */}
      <section className="page-section">
        <h2 className="h2">Its papers</h2>
        <AuthorizationFiles
          clientId={rec.client_id as string}
          authId={rec.id as string}
          authNumber={(rec.number as string) ?? ""}
          linked={files ?? []}
          available={(loose ?? []).map((f) => {
            const reading = f.storage_path ? readingByPath.get(f.storage_path) : undefined;
            return {
              ...f,
              suggested: Boolean(reading?.authIds.has(rec.id as string)),
              start: reading?.start ?? "",
              end: reading?.end ?? "",
            };
          })}
          canConfirm={canBill}
          paidOn={(rec.paid_on as string) ?? null}
          corrections={corrections ?? []}
        />
        <AuthorizationPayments payments={payments} status={rec.status as string} />
        {canBill && (
          <div style={{ marginTop: 12 }}>
            <Forms
              authId={rec.id as string}
              clientId={rec.client_id as string}
              outstanding={formsOutstanding}
              done={formsDone}
            />
          </div>
        )}
        {rec.missing_forms ? (
          <p className="lock">
            Still wanted for {rec.service_type}: {rec.missing_forms}.
          </p>
        ) : null}
      </section>

      {rec.rate_type === "Hourly" ? (
        <section className="page-section">
          <h2 className="h2">Hours on this record</h2>
          {(entries ?? []).length === 0 ? (
            <p className="empty">
              None logged. Hours are logged where the work happened, on the client&rsquo;s record.
            </p>
          ) : (
            <div className="card" style={{ padding: 0 }}>
              <table className="t" data-layout="hours logged against this authorization: the day, how many, and what was done">
                <tbody>
                  {(entries ?? []).map((e) => (
                    <tr key={e.id}>
                      <td className="lock">{e.date}</td>
                      <td>
                        {Number(e.hours)} h{e.non_billable ? " (not billable)" : ""}
                        {e.outside_period ? " · outside the authorized period" : ""}
                      </td>
                      <td className="lock">{e.notes ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="lock">
            {Number(rec.hours_on_the_authorization ?? 0)} of{" "}
            {rec.authorized_hours == null ? "—" : Number(rec.authorized_hours)} authorized hours used
            {rec.parent_id ? ", counted across every month of this authorization" : ""}.
          </p>
        </section>
      ) : null}

      {/* ── the day the work was done ────────────────────────────
          Outside the Billing guard on purpose. The owner's ruling of 9
          November puts this in the hands of the person who did the work -
          whoever wrote the report, made the placement or ran the month - and
          most of them are not Billing. The database decides who may. */}
      {(rec.status === "Authorized" || rec.status === "Due") && !rec.has_months ? (
        <section className="page-section">
          <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))" }}>
            <Delivered
              authId={rec.id as string}
              deliveredOn={(rec.delivered_on as string) ?? null}
              deliveredBy={(rec.delivered_by_name as string) ?? null}
            />
          </div>
        </section>
      ) : null}

      {canBill && !settled ? (
        <section className="page-section">
          <h2 className="h2">What happens next</h2>
          <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))" }}>
            {rec.period && Number(rec.hours_logged ?? 0) === 0 && !rec.zero_hours_confirmed_at ? (
              <ZeroHours authId={rec.id as string} month={monthName ?? "this month"} />
            ) : null}
            <SubmitPacket
              authId={rec.id as string}
              ready={Boolean(rec.can_submit)}
              office={(rec.billing_office_email as string) ?? null}
              counselor={
                rec.counselor_email &&
                String(rec.counselor_email).toLowerCase() !==
                  String(rec.billing_office_email ?? "").toLowerCase()
                  ? (rec.counselor_email as string)
                  : null
              }
              attached={packet.length}
            />
            {/* Authorized as well as Submitted and Due (0375). record_payment
                has taken a payment against an Authorized record since 3
                November - money arrives for work nobody got round to marking
                as sent - and this condition had not been widened with it, so
                the one screen the rule is written on was the one screen that
                did not offer it. */}
            {rec.status === "Submitted" ||
            rec.status === "Due" ||
            rec.status === "Authorized" ||
            rec.status === "Paid" ||
            rec.status === "Closed" ||
            remainingBalance ? (
              <RecordPayment
                authId={rec.id as string}
                amount={Number(rec.amount ?? 0)}
                priced={Number(rec.amount ?? 0) > 0}
                today={today()}
                invoices={invoiceRows ?? []}
              />
            ) : null}
            {/* And correcting one that is already on the record, which is a
                different question from the authorization's paid date below. */}
            {payments.length > 0 ? (
              <CorrectPayment authId={rec.id as string} payments={payments} />
            ) : null}
            {rec.status === "Authorized" ? <MarkDue authId={rec.id as string} /> : null}
            <SetStatus authId={rec.id as string} status={rec.status as string} />
            <ServiceDates
              authId={rec.id as string}
              start={(rec.service_start as string) ?? null}
              end={(rec.service_end as string) ?? null}
            />
            <MoveStale authId={rec.id as string} staleDate={(rec.stale_date as string) ?? null} />
            {rec.status === "Closed" ? (
              <ReopenIt authId={rec.id as string} />
            ) : (
              <CloseIt authId={rec.id as string} />
            )}
          </div>
        </section>
      ) : null}

      {/* ── every field, whatever the status (owner, 14 Oct 2026) ──
          Shown on a settled record as well as a live one. A corrected USOR
          number arriving after payment is the ordinary case: the owner's own
          test for this is editing the number on a paid authorization and
          finding its PDF still attached. */}
      {/* The one field a paid record is corrected for on its own: the month
          Money counts it in. Everything else goes through the whole
          record below. */}
      {canBill && rec.status === "Paid" ? (
        <section className="page-section">
          <CorrectPaidDate
            authId={rec.id as string}
            paidOn={(rec.paid_on as string) ?? null}
            today={today()}
          />
        </section>
      ) : null}
      {canBill ? (
        <section className="page-section">
          <EditEverything
            authId={rec.id as string}
            rec={{
              number: (rec.number as string) ?? "",
              service_type: rec.service_type as string,
              funding_source: (rec.funding_source as string) ?? "Utah VR",
              total_hours: rec.authorized_hours == null ? null : Number(rec.authorized_hours),
              rate_type: rec.rate_type as string,
              rate: Number(rec.rate ?? 0),
              start_date: (rec.start_date as string) ?? null,
              end_date: (rec.end_date as string) ?? null,
              received_on: (rec.received_on as string) ?? null,
              bill_by: (rec.bill_by as string) ?? null,
              service_start: (rec.service_start as string) ?? null,
              service_end: (rec.service_end as string) ?? null,
              recipient: (rec.recipient as string) ?? null,
              note: (rec.note as string) ?? "",
            }}
          />
          {/* The invoices sent against it (0306). One line each, because the
              question here is what went out and what came back - the ledger
              itself is Billing - Invoices. */}
          {(invoices ?? []).length > 0 ? (
            <details className="card" style={{ marginTop: 12 }}>
              <summary>
                Invoices sent ({(invoices ?? []).length})
              </summary>
              <table className="t" data-layout="invoices against this authorization: the number, when it went, what it came to, and what came back">
                <tbody>
                  {(invoices ?? []).map((i) => (
                    <tr key={i.id}>
                      <td>
                        <b>{i.number}</b>
                        {i.claim ? <span className="lock"> claim {i.claim}</span> : null}
                      </td>
                      <td className="lock">{i.submitted_on ?? "day not on file"}</td>
                      <td>{money(Number(i.amount ?? 0))}</td>
                      <td>
                        <span className={"chip " + (i.status === "Short-paid" || i.status === "Rejected" ? "bad" : "")}>
                          {i.status}
                        </span>
                      </td>
                      <td className="lock">
                        {i.amount_paid
                          ? `${money(Number(i.amount_paid))}${i.paid_on ? ` on ${i.paid_on}` : ""}`
                          : i.sent_to || ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          ) : null}

          {(corrections ?? []).length > 0 ? (
            <details className="card" style={{ marginTop: 12 }}>
              <summary>Corrections to this record ({(corrections ?? []).length})</summary>
              <table className="t" data-layout="corrections to this authorization: when, which field, from what to what, why, and who">
                <tbody>
                  {(corrections ?? []).map((c, n) => (
                    <tr key={n}>
                      <td className="lock">{fmtStamp(c.at as string)}</td>
                      <td>
                        {c.field}: {(c.was_value as string) || "nothing"} &rarr;{" "}
                        {(c.new_value as string) || "nothing"}
                      </td>
                      <td className="lock">{c.reason as string}</td>
                      <td className="lock">{(c.staff_name as string) ?? "the system"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          ) : null}
        </section>
      ) : null}

      <section className="page-section">
        <h2 className="h2">What has happened to it</h2>
        {(events ?? []).length === 0 ? (
          <p className="empty">Nothing yet.</p>
        ) : (
          <div className="card" style={{ padding: 0 }}>
            <table className="t" data-layout="what has happened to this authorization: when, what changed, and who">
              <tbody>
                {(events ?? []).map((e, n) => (
                  <tr key={n}>
                    <td className="lock">{fmtStamp(e.at as string)}</td>
                    <td>
                      {e.was ? `${e.was} → ${e.became}` : e.became}
                      {e.note ? ` — ${e.note}` : ""}
                    </td>
                    <td className="lock">{(e.staff_name as string) ?? "the system"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
