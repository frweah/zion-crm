import { can } from "@/lib/roles";
import Link from "next/link";
import { authorizationNumberLabel, invoiceNumberLabel } from "@/lib/billing";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { money, CAN_LOG_HOURS, today, PRACTICE_TZ } from "@/lib/constants";
import {
  AddAuthorizationForm,
  ServiceEntryForm,
  type AuthOption,
} from "./billing-forms";
import { readRateSchedule } from "@/lib/rate-schedule";
import { PageHead } from "../page-head";
import { DataTable, type DataRow } from "../data-table";
import { readBillingOffices, readBoParam, matchesBo } from "@/lib/billing-offices";
import { BillingOfficeFilter, withBo } from "../billing-office-filter";
import { ADD_AUTHORIZATION, BILLING_AUTHORIZATIONS } from "@/lib/roles";
import PendingAuthorizations from "./pending-authorizations";
import PacketsToConfirm from "./packets";
import { ImportForm } from "./import/import-form";
import { Worklist, type WorklistRow } from "./worklist";
import { BoardGrid } from "./board-grid";
import { readBoard } from "@/lib/billing-board";
import { byClient } from "@/lib/billing-board-shape";
import { isLive } from "@/lib/billing";
import { takesHours } from "@/lib/hours-door";
import { readFormsOwed, owesAForm, noServiceThisMonth } from "@/lib/forms-owed";
import {
  readDeliveryGaps,
  aged,
  amountWaiting,
  AGED_DAYS,
  NO_INVOICE,
} from "@/lib/delivery-not-recorded";
import { RecordHours, RecordCompletion } from "./record-delivery";

/**
 * Billing: two tabs (Billing Simplification Brief §9).
 *
 * There were seven places to look - Overview, Items, Authorizations, Service
 * log, Invoices, Report & bill, Forms, Export - and all seven were about the
 * same records. §9 cut it to Authorizations and Hours, and §12.6 put the forms,
 * the signed authorization, the checklist and Report & bill on the
 * authorization record where they belong.
 *
 * The working list is one list (§12.2). There is no separate Due section,
 * because Due is one of the things a row can say about itself, and a list
 * split by status makes a person look in two places for the same job. It is
 * ordered by what is most pressing and then by the day it was meant to be
 * billed.
 *
 * Nothing that needs no action is shown (§§9, 11). Three views: what needs
 * action, all of it, and Stale - the ones past the grace, which can no longer
 * be submitted and are there to be closed in a batch (owner, 19 Oct 2026).
 * Paid and Closed are not here at all - they are on the client's record under
 * History, and in Admin → Money.
 */
const TABS = ["overview", "authorizations", "hours"];

/** Where the tabs that were cut now live. A bookmark should still land somewhere. */
// "overview" came back on 9 November 2026 as the landing page, so it is no
// longer one of the tabs that went. The rest still redirect: a bookmark from
// before the consolidation should land somewhere.
const GONE_TO_AUTHORIZATIONS = ["items", "invoices", "completions", "rates"];
const GONE_TO_HOURS = ["log", "service-log", "service_log", "servicelog", "service"];

/**
 * The hours log is read a month at a time, sixty rows to a page.
 *
 * It used to ask for every service entry ever logged, with no filter and no
 * limit, and serialise the lot into the page. That was free while the table
 * was empty and would not have stayed free: the practice logs hours daily
 * against every coaching month, and the screen only ever shows a period
 * (stress test finding 2, owner 16 Oct 2026).
 */
const LOG_PAGE = 60;

/** The month a log page is showing, as the first of that month. */
function logMonth(raw: string | undefined): string {
  if (raw && /^\d{4}-\d{2}$/.test(raw)) return `${raw}-01`;
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
}

/** The month before or after one, as YYYY-MM. */
function shiftMonth(first: string, by: number): string {
  const d = new Date(`${first}T00:00:00`);
  d.setMonth(d.getMonth() + by);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    show?: string;
    bo?: string;
    doc?: string;
    month?: string;
    page?: string;
    add?: string;
  }>;
}) {
  const me = await requireStaff();
  const {
    tab: rawTab,
    show,
    bo: rawBo,
    doc: rawDoc,
    month: rawMonth,
    page: rawPage,
    add: rawAdd,
  } = await searchParams;

  if (rawTab && GONE_TO_AUTHORIZATIONS.includes(rawTab)) redirect(BILLING_AUTHORIZATIONS);
  if (rawTab && GONE_TO_HOURS.includes(rawTab)) redirect("/billing?tab=hours");
  const tab = TABS.includes(rawTab ?? "") ? rawTab! : "overview";

  const monthStart = logMonth(rawMonth);
  const monthEnd = `${shiftMonth(monthStart, 1)}-01`;
  const logPage = Math.max(0, Number(rawPage ?? 0) || 0);

  const supabase = await createClient();
  const canBill = can(me, "billing", "edit");
  const canLog = CAN_LOG_HOURS.includes(me.role) || canBill;
  const showAll = show === "all";
  const showStale = show === "stale";

  const [worklistResult, authsResult, clientsResult, entriesResult, billing, rates] = await Promise.all([
    supabase.rpc("billing_worklist"),
    // What the hours form needs to offer, and what the log needs to name.
    supabase
      .from("authorizations")
      .select("id, client_id, number, service_type, total_hours, carried_used, rate_type, rate, status, parent_id, period, start_date, end_date, stale_date")
      .order("number"),
    supabase.from("clients").select("id, name, status, agency_id").order("name"),
    // The month on screen, that page of it. Never the whole table.
    tab === "hours"
      ? supabase
          .from("service_entries")
          .select("id, auth_id, date, hours, non_billable, notes, primary_code, secondary_code, staff_id, outside_period")
          .gte("date", monthStart)
          .lt("date", monthEnd)
          .order("date", { ascending: false })
          .order("created_at", { ascending: false })
          .range(logPage * LOG_PAGE, logPage * LOG_PAGE + LOG_PAGE - 1)
      : Promise.resolve({ data: [] as never[] }),
    readBillingOffices(supabase),
    // §13.13: the rate comes from the schedule, which Admin can change,
    // and never from a constant in the code.
    readRateSchedule(supabase),
  ]);

  /*
   * The board's row, read on its own rather than inside the wait above.
   *
   * It was a seventh entry there with a ternary in it, and a conditional
   * entry in a Promise.all widens the whole tuple: every other result lost
   * its type and eleven unrelated lines of this file stopped compiling. One
   * await, asked only on the tab that draws it.
   *
   * It carries Paid and Closed as well, which `billing_worklist` cannot by
   * design, and the board has a group for each.
   */
  const boardRows = tab === "authorizations" ? await readBoard(supabase) : [];

  const worklist = (worklistResult.data ?? []) as WorklistRow[];
  const auths = authsResult.data ?? [];
  const clients = clientsResult.data ?? [];
  const entries = entriesResult.data ?? [];
  const clientName = new Map(clients.map((c) => [c.id, c.name]));


  const bo = readBoParam(rawBo, billing.billingOffices);

  const header = (
    <PageHead
      title="Billing"
      context={
        tab === "hours"
          ? "The service log: hours against coaching authorizations"
          : tab === "overview"
            ? "The month, and the four lists it comes from"
            : "Every authorization waiting to be billed, chased or paid"
      }
      actions={
        canBill ? (
          <Link href={ADD_AUTHORIZATION} className="btn" style={{ textDecoration: "none" }}>
            Add authorization
          </Link>
        ) : undefined
      }
    />
  );

  // ── Overview ──────────────────────────────────────────────
  /**
   * The Billing landing page (owner, 9 November 2026).
   *
   * Four figures about the month and the four lists they come from. The
   * figures come from `billing_overview`, which the Home tile reads as well,
   * so the number on the dashboard and the number on the screen it opens
   * cannot disagree.
   *
   * The four lists are not four screens. Each is the shortest useful answer
   * to "what now" and each row links to the record it is about - the same
   * working-list row component the Authorizations tab uses, so a row reads
   * the same whichever list it is in.
   */
  if (tab === "overview") {
    const [
      { data: overviewRows },
      { data: openInvoices },
      { data: paidRows },
      formsOwed,
      deliveryGaps,
    ] = await Promise.all([
      supabase.rpc("billing_overview"),
      supabase
        .from("invoices")
        .select("id, number, client_id, auth_id, amount, amount_paid, status, submitted_on")
        .in("status", ["Submitted", "Short-paid"])
        .order("submitted_on", { ascending: true, nullsFirst: false }),
      /*
       * The month's payments, through the function rather than the table: the
       * warrant number, the warrant date and the voucher are closed to
       * everybody signed in since 0360, and `payments_paid_between` answers
       * with the amount and the day the money arrived. Which is the figure
       * this list is for.
       */
      supabase.rpc("payments_paid_between", {
        p_from: `${new Date().toISOString().slice(0, 7)}-01`,
        p_to: `${new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1))
          .toISOString()
          .slice(0, 10)}`,
      }),
      /*
       * Ruling 1 of the forms brief, through the one function that holds it
       * (0440). Read here rather than queried, because the plausible-looking
       * query gives the wrong number: 190 not-closed authorizations, 40 live,
       * and 34 that can owe a form in a month once the coaching parents are
       * left to their children.
       */
      readFormsOwed(supabase, today()),
      /*
       * What has been authorized and has no delivery recorded against it, from
       * the one module that reads `delivery_not_recorded` (0472). The view is
       * the rule; this screen is where somebody acts on it.
       */
      readDeliveryGaps(supabase),
    ]);

    const over = (Array.isArray(overviewRows) ? overviewRows[0] : overviewRows) as
      | {
          submitted_this_month: number | null;
          paid_this_month: number | null;
          to_bill: number | null;
          to_bill_count: number | null;
          overdue_count: number | null;
          outstanding: number | null;
          outstanding_count: number | null;
          needs_attention: number | null;
        }
      | null;

    const authNumber = new Map(auths.map((a) => [a.id, a]));
    const needsBilling = worklist.filter((w) => w.delivered_on && !w.invoiced);
    const needsAttention = worklist.filter((w) => (w.attention ?? "") !== "" && w.urgency <= 3);
    const invoiceRows = (openInvoices ?? []) as {
      id: string; number: number | null; client_id: string | null; auth_id: string | null;
      amount: number | null; amount_paid: number | null; status: string; submitted_on: string | null;
    }[];
    const paid = (paidRows ?? []) as {
      id: string; auth_id: string | null; amount: number | null; paid_on: string | null;
    }[];

    const dayCount = (from: string | null) =>
      from ? Math.floor((Date.now() - new Date(`${from}T00:00:00Z`).getTime()) / 86400000) : null;

    return (
      <>
        {header}

        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
          <div className="card">
            <div className="stat">
              {money(Number(over?.submitted_this_month ?? 0))}
              <small>invoiced this month</small>
            </div>
          </div>
          <div className="card">
            <div className="stat">
              {money(Number(over?.paid_this_month ?? 0))}
              <small>paid this month</small>
            </div>
          </div>
          <div className="card">
            <div className="stat">
              {money(Number(over?.to_bill ?? 0))}
              <small>
                to bill
                {Number(over?.to_bill_count ?? 0) > 0
                  ? ` · ${Number(over?.to_bill_count)} delivered, not invoiced`
                  : ""}
              </small>
            </div>
          </div>
          <div className="card">
            <div
              className="stat"
              style={Number(over?.overdue_count ?? 0) > 0 ? { color: "var(--bad)" } : undefined}
            >
              {Number(over?.overdue_count ?? 0)}
              <small>delivered and not invoiced for a fortnight</small>
            </div>
          </div>
        </div>

        <section className="page-section">
          <h2 className="h2">Needs billing</h2>
          <div className="card" style={{ padding: 0 }}>
            <Worklist
              rows={needsBilling}
              withClient
              empty="Nothing delivered is waiting for an invoice."
            />
          </div>
        </section>

        {/*
          Delivery not recorded (owner, 29 December 2026). The last step of the
          money half of Property 1, and the one that turns it into behaviour: a
          view answering with nobody reading it is the same failure as a screen
          answering 200 and drawing nothing.

          On Billing's landing page because this is where "what now" is already
          asked, and the two cases land on the same desk — the hours and the
          completion dates are Billing's and the coaches', and a seat that can
          do neither still needs to see what the practice is carrying.

          The money line underneath is not decoration. Thirty-four rows each
          reading "no delivery recorded" is a number nobody can weigh; what it
          comes to, and how much of it is a month old, is the argument for
          working the list.

          The row carries the door. Ruling 3 is explicit that recording
          delivery has to be reachable from the row rather than from a screen
          somebody remembers to open, so an hourly authorization takes hours
          here and a flat fee takes its completion date here, both through the
          actions the rest of Billing uses.
        */}
        {/*
          `data-list` is a marker, not copy. The deploy check reads this file
          for what the section must draw — the heading and the empty
          sentence — and then asserts production's HTML drew it, so renaming
          either of those here can never leave a stale expectation in the
          sweep. `check-delivery-list` asserts that the reading still works,
          because a check that cannot find its anchor must fail in prebuild
          rather than quietly stop asking.
        */}
        <section className="page-section" data-list="delivery-not-recorded">
          <h2 className="h2">Delivery not recorded</h2>
          {deliveryGaps.error ? (
            <div className="alert bad">{deliveryGaps.error}</div>
          ) : (
            <>
              <div className="card" style={{ padding: 0 }}>
                <DataTable
                  label="authorizations with nothing recorded"
                  sortBy
                  pageSize={12}
                  initialSort={{ key: "waiting", dir: "desc" }}
                  columns={[
                    { key: "client", label: "Client" },
                    { key: "auth", label: "Authorization" },
                    { key: "case", label: "Missing" },
                    { key: "waiting", label: "Waiting", align: "right" },
                    { key: "amount", label: "Amount", align: "right" },
                    { key: "record", label: "Record it" },
                  ]}
                  rows={deliveryGaps.rows.map((g) => {
                    const a = authNumber.get(g.authId);
                    return {
                      key: g.authId,
                      text: [
                        g.clientId ? clientName.get(g.clientId) : "",
                        g.authNumber,
                        g.serviceType,
                        g.theCase,
                      ]
                        .filter(Boolean)
                        .join(" "),
                      sort: {
                        client: g.clientId ? (clientName.get(g.clientId) ?? "") : "",
                        auth: g.authNumber ?? "",
                        case: g.theCase,
                        waiting: g.daysWaiting,
                        amount: g.amount,
                      },
                      cells: {
                        client: g.clientId ? (
                          <Link
                            href={`/clients/${g.clientId}?tab=billing`}
                            style={{ color: "var(--teal)", fontWeight: 600 }}
                          >
                            {clientName.get(g.clientId) ?? "—"}
                          </Link>
                        ) : (
                          <span className="lock">—</span>
                        ),
                        auth: (
                          <Link
                            href={`/billing/authorizations/${g.authId}`}
                            style={{ color: "var(--teal)" }}
                          >
                            {a ? authorizationNumberLabel(a) : (g.authNumber ?? g.serviceType)}
                          </Link>
                        ),
                        case: (
                          <>
                            <span className={g.theCase === NO_INVOICE ? "chip bad" : "chip warn"}>
                              {g.theCase}
                            </span>
                            {g.monthsUnrecorded > 0 && (
                              <span className="lock">
                                {" "}
                                {g.monthsUnrecorded} of {g.months} months
                              </span>
                            )}
                          </>
                        ),
                        waiting: (
                          <span className={g.daysWaiting >= AGED_DAYS ? "chip bad" : undefined}>
                            {g.daysWaiting} days
                          </span>
                        ),
                        amount: money(g.amount),
                        record:
                          g.theCase === NO_INVOICE ? (
                            <span className="lock">Nothing to log</span>
                          ) : g.rateType === "Flat Fee" ? (
                            canBill && g.completionId ? (
                              <RecordCompletion
                                completionId={g.completionId}
                                startDate={g.completionStart}
                              />
                            ) : (
                              <span className="lock">On the record</span>
                            )
                          ) : canLog ? (
                            <RecordHours authId={g.authId} serviceType={g.serviceType} />
                          ) : (
                            <span className="lock">Not yours to log</span>
                          ),
                      },
                    };
                  })}
                  empty="Nothing authorized is waiting for a delivery record."
                />
              </div>
              {deliveryGaps.rows.length > 0 && (
                <p className="lock" style={{ margin: "8px 0 0" }}>
                  {money(amountWaiting(deliveryGaps.rows))} authorized with nothing recorded,{" "}
                  {money(amountWaiting(aged(deliveryGaps.rows)))} of it over {AGED_DAYS} days old.
                </p>
              )}
            </>
          )}
        </section>

        {/*
          Forms owed, under ruling 1 of 9 December 2026: a month owes a form
          when the authorization is live *and* something was delivered under
          that service in the month. On Overview rather than in a tab of its
          own, because §9 of the Billing Simplification Brief cut seven places
          to look down to two and a Forms tab was one of the five it cut. This
          is the page that already answers "what needs doing", and under ruling
          1 most of these rows need nothing.

          The count underneath is the half of the ruling that would otherwise
          be invisible. Today it reads 34, and the table is empty: nothing has
          been delivered in December, so nothing owes a form. Without the line,
          an empty table is indistinguishable from a broken query - and 30 of
          those 34 do have a required form outstanding, which is the number a
          board written the obvious way would have shouted.
        */}
        <section className="page-section">
          <h2 className="h2">Forms owed</h2>
          {formsOwed.error ? (
            <div className="alert bad">{formsOwed.error}</div>
          ) : (
            <>
              <div className="card" style={{ padding: 0 }}>
                <DataTable
                  label="forms owed"
                  sortBy
                  columns={[
                    { key: "client", label: "Client" },
                    { key: "service", label: "Service" },
                    { key: "owed", label: "Wanted" },
                    { key: "delivered", label: "Delivered", align: "right" },
                  ]}
                  rows={owesAForm(formsOwed.rows).map((r) => ({
                    key: r.authId,
                    text: [r.clientName, r.serviceType, r.owed].join(" "),
                    sort: {
                      client: r.clientName,
                      service: r.serviceType,
                      owed: r.owed,
                      delivered: r.hours,
                    },
                    cells: {
                      client: (
                        <Link
                          href={`/clients/${r.clientId}?tab=billing`}
                          style={{ color: "var(--teal)", fontWeight: 600 }}
                        >
                          {r.clientName}
                        </Link>
                      ),
                      service: (
                        <Link
                          href={`/billing/authorizations/${r.authId}`}
                          style={{ color: "var(--teal)" }}
                        >
                          {r.serviceType}
                        </Link>
                      ),
                      owed: <span className="chip warn">{r.owed}</span>,
                      delivered:
                        r.hours > 0 ? (
                          `${r.hours} hours`
                        ) : (
                          <span className="lock">{r.weekLines} in the week</span>
                        ),
                    },
                  }))}
                  empty="Nothing delivered this month is waiting for a form."
                />
              </div>
              {noServiceThisMonth(formsOwed.rows).length > 0 && (
                <p className="lock" style={{ margin: "8px 0 0" }}>
                  {noServiceThisMonth(formsOwed.rows).length} live authorizations had no service
                  this month.
                </p>
              )}
            </>
          )}
        </section>

        <section className="page-section">
          <h2 className="h2">Waiting on USOR</h2>
          <div className="card" style={{ padding: 0 }}>
            <DataTable
              label="invoices waiting"
              sortBy
              columns={[
                { key: "invoice", label: "Invoice" },
                { key: "client", label: "Client" },
                { key: "auth", label: "Authorization" },
                { key: "sent", label: "Sent" },
                { key: "waiting", label: "Waiting", align: "right" },
                { key: "owed", label: "Owed", align: "right" },
              ]}
              rows={invoiceRows.map((i) => {
                const days = dayCount(i.submitted_on);
                const a = i.auth_id ? authNumber.get(i.auth_id) : undefined;
                const owed = Number(i.amount ?? 0) - Number(i.amount_paid ?? 0);
                return {
                  key: i.id,
                  text: [i.number, i.status].filter(Boolean).join(" "),
                  sort: { invoice: i.number ?? 0, sent: i.submitted_on, waiting: days ?? -1, owed },
                  cells: {
                    invoice: (
                      <Link href={`/billing/invoices?invoice=${i.id}`} style={{ color: "var(--teal)", fontWeight: 600 }}>
                        {invoiceNumberLabel(i)}
                      </Link>
                    ),
                    client: i.client_id ? (
                      <Link href={`/clients/${i.client_id}?tab=billing`} style={{ color: "var(--teal)" }}>
                        {clientName.get(i.client_id) ?? "—"}
                      </Link>
                    ) : (
                      <span className="lock">—</span>
                    ),
                    auth: a ? (
                      <Link href={`/billing/authorizations/${a.id}`} style={{ color: "var(--teal)" }}>
                        {authorizationNumberLabel(a)}
                      </Link>
                    ) : (
                      <span className="lock">None</span>
                    ),
                    sent: i.submitted_on ?? <span className="lock">not on file</span>,
                    waiting:
                      days === null ? (
                        <span className="lock">—</span>
                      ) : (
                        <span className={days >= 30 ? "chip warn" : undefined}>{days} days</span>
                      ),
                    owed: money(owed),
                  },
                };
              })}
              empty="Nothing is waiting on USOR."
            />
          </div>
        </section>

        <section className="page-section">
          <h2 className="h2">Paid this month</h2>
          <div className="card" style={{ padding: 0 }}>
            <DataTable
              label="payments this month"
              sortBy
              columns={[
                { key: "day", label: "Paid on" },
                { key: "auth", label: "Authorization" },
                { key: "amount", label: "Amount", align: "right" },
              ]}
              rows={paid.map((y) => {
                const a = y.auth_id ? authNumber.get(y.auth_id) : undefined;
                return {
                  key: y.id,
                  text: a ? authorizationNumberLabel(a) : "",
                  sort: { day: y.paid_on, amount: Number(y.amount ?? 0) },
                  cells: {
                    day: y.paid_on ?? <span className="lock">—</span>,
                    auth: a ? (
                      <Link href={`/billing/authorizations/${a.id}`} style={{ color: "var(--teal)" }}>
                        {authorizationNumberLabel(a)}
                      </Link>
                    ) : (
                      <span className="lock">None</span>
                    ),
                    amount: money(Number(y.amount ?? 0)),
                  },
                };
              })}
              empty="Nothing has been paid this month yet."
            />
          </div>
        </section>

        <section className="page-section">
          <h2 className="h2">Needs attention</h2>
          <div className="card" style={{ padding: 0 }}>
            <Worklist rows={needsAttention} withClient empty="Nothing needs attention today." />
          </div>
        </section>
      </>
    );
  }

  // ── Hours ─────────────────────────────────────────────────
  // The log records hours and prices nothing (§10). There is no billing action
  // on it, and it cannot create a record: hours land on the coaching month and
  // the month works out what it comes to.
  if (tab === "hours") {
    const staffResult = await supabase.from("staff").select("id, name");
    const staffName = new Map((staffResult.data ?? []).map((s) => [s.id, s.name]));
    const authById = new Map(auths.map((a) => [a.id, a]));
    // `takesHours` is this same expression, moved to `lib/hours-door.ts` so
    // the client record's door reads it rather than its own looser one.
    const hourly = auths.filter((a) => takesHours(a));

    /**
     * How many hours each authorization has used — from the database, not
     * from the rows on this page.
     *
     * It was counted here, over whatever entries the page had loaded, per
     * authorization and its own entries only. That was wrong twice over: it
     * missed every hour logged on a coaching month (so a parent showing 40
     * used read 0), and now that the log is one month at a time it would see
     * only that month. authorization_hours_used (0205) is the same function
     * check_entry_hours enforces with, so the figure the form shows is the
     * figure the database will hold it to.
     */
    const { data: usedRows } = await supabase.rpc("authorization_hours_used", {
      p_auths: auths.map((a) => a.id),
    });
    // A function's output columns are nullable to the type generator; this
    // one never returns a null id, since it selects them from what was asked.
    const usedByAuth = new Map<string, number>(
      (usedRows ?? []).flatMap((r) => (r.auth_id ? [[r.auth_id, Number(r.used)] as [string, number]] : [])),
    );
    const toOption = (a: (typeof auths)[number]): AuthOption => ({
      id: a.id,
      label: `${authorizationNumberLabel(a)} · ${clientName.get(a.client_id) ?? "—"} · ${a.service_type}`,
      serviceType: a.service_type,
      rateType: a.rate_type,
      rate: Number(a.rate),
      totalHours: a.total_hours == null ? null : Number(a.total_hours),
      used: usedByAuth.get(a.id) ?? 0,
      startDate: a.start_date,
      endDate: a.end_date,
      staleDate: a.stale_date,
    });

    const logRows: DataRow[] = [...entries]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((e) => {
        const a = authById.get(e.auth_id);
        const client = a ? (clientName.get(a.client_id) ?? "—") : "—";
        const staff = e.staff_id ? (staffName.get(e.staff_id) ?? "—").split(" ")[0] : "—";
        return {
          key: e.id,
          cells: {
            date: e.date,
            auth: a ? (
              <Link href={`/billing/authorizations/${a.id}`} style={{ color: "var(--teal)" }}>
                {a.number || (a.period ? new Date(`${a.period}T00:00:00`).toLocaleDateString("en-US", { timeZone: PRACTICE_TZ, month: "short", year: "numeric" }) : "—")}
              </Link>
            ) : (
              "—"
            ),
            client,
            hours: (
              <>
                {e.hours}
                {e.non_billable && (
                  <span className="chip" style={{ marginLeft: 6 }}>
                    non-billable
                  </span>
                )}
                {e.outside_period && (
                  <span className="chip warn" style={{ marginLeft: 6 }}>
                    outside the authorized period
                  </span>
                )}
              </>
            ),
            staff,
            notes: (
              <>
                {e.primary_code && (
                  <span className="chip" style={{ marginRight: 4 }}>
                    #{e.primary_code}
                    {e.secondary_code ? `/${e.secondary_code}` : ""}
                  </span>
                )}
                {e.notes}
              </>
            ),
          },
          sort: { hours: Number(e.hours), notes: e.notes ?? "" },
          text: [e.date, a?.number, client, staff, e.notes, e.primary_code, e.non_billable ? "non-billable" : ""]
            .filter(Boolean)
            .join(" "),
        };
      });

    return (
      <>
        {header}
        <h2 className="h2">Service log</h2>
        <div className="alert">
          Log hours on the date the service actually happened. Coaching hours land on that
          month&apos;s record on their own, and the month works out what it comes to — nothing here
          prices anything or raises a bill.
        </div>

        {canLog && <ServiceEntryForm auths={hourly.map(toOption)} />}

        {/* The month being read. Hours belong to a month everywhere else in
            billing, so the log is read the same way. */}
        <nav className="segmented no-print" aria-label="The month of hours shown">
          <Link href={`/billing?tab=hours&month=${shiftMonth(monthStart, -1)}`}>Earlier</Link>
          <span aria-current="page">
            {new Date(`${monthStart}T00:00:00`).toLocaleDateString("en-US", { timeZone: PRACTICE_TZ,
              month: "long",
              year: "numeric",
            })}
          </span>
          <Link href={`/billing?tab=hours&month=${shiftMonth(monthStart, 1)}`}>Later</Link>
        </nav>

        <div className="card" style={{ padding: 0 }}>
          <DataTable
            label="service entries"
            columns={[
              { key: "date", label: "Date" },
              { key: "auth", label: "Authorization" },
              { key: "client", label: "Client" },
              { key: "hours", label: "Hours", align: "right" },
              { key: "staff", label: "Staff" },
              { key: "notes", label: "Notes" },
            ]}
            rows={logRows}
            empty="No hours logged in this month. Hours can also be logged from the client's record, by whoever did the work."
          />
        </div>

        {(logPage > 0 || logRows.length === LOG_PAGE) && (
          <nav className="pager no-print" aria-label="Pages of hours">
            {logPage > 0 && (
              <Link href={`/billing?tab=hours&month=${monthStart.slice(0, 7)}&page=${logPage - 1}`}>
                Newer
              </Link>
            )}
            {logRows.length === LOG_PAGE && (
              <Link href={`/billing?tab=hours&month=${monthStart.slice(0, 7)}&page=${logPage + 1}`}>
                Older
              </Link>
            )}
          </nav>
        )}
      </>
    );
  }

  // ── Authorizations ────────────────────────────────────────
  const inOffice = worklist.filter((w) => matchesBo(bo, billing.forClient(w.client_id)));
  const needingAction = inOffice.filter((w) => (w.attention ?? "") !== "");
  /**
   * Stale: past the grace, so it can no longer be submitted (owner, 19 Oct).
   *
   * The flag comes from the database (0221) rather than from reading the
   * attention sentence, because the sentence is copy and copy gets rewritten.
   * These are the rows with nothing left to do but close, which is why the
   * filter and the bulk close belong on the same screen.
   */
  const stale = inOffice.filter((w) => w.blocked);
  const shown = showStale ? stale : showAll ? inOffice : needingAction;
  const quiet = inOffice.length - needingAction.length;

  return (
    <>
      {header}

      <BillingOfficeFilter
        billingOffices={billing.billingOffices}
        selected={bo}
        href={(b) => withBo(BILLING_AUTHORIZATIONS, b)}
      />

      {/*
        The board (owner, 17 November 2026), and at the top of the page since
        the 18th.

        Needs action / Show all / Stale are gone: the groups say the same
        thing in one list, and Stale is a group of its own - "Too late to
        bill" - rather than a filter somebody has to remember to look at.

        It is first because it is what the tab is for. The confirm queue sat
        above it and pushed what a client owes below the fold on most days,
        including the days when there was nothing in the queue at all.
      */}
      <BoardGrid
        clients={byClient(boardRows.filter((r) => matchesBo(bo, billing.forClient(r.client_id))))}
        canBill={canBill}
        canExport={me.role === "Admin"}
        today={today()}
        // Keeps the office that is being looked at, which the bare fragment
        // used to keep by being no navigation at all.
        addHref={`${withBo("/billing?tab=authorizations&add=1", bo)}#new-authorization`}
      />

      {/* A packet that went out by hand, waiting for somebody to say so (0429). */}
      {canBill && <PacketsToConfirm />}

      {/* §12.1: the authorizations the agent found, waiting for one click. */}
      {canBill && (
        <PendingAuthorizations
          selected={rawDoc && /^[0-9a-f-]{36}$/.test(rawDoc) ? rawDoc : null}
          // Somebody who came here to add an authorization: the panel opens
          // whether or not the queue has anything in it.
          openAdd={rawAdd === "1"}
          /**
           * Where Open on a row of the confirm queue goes: this page, with the
           * document chosen, which is the view with its PDF and the
           * pick-and-confirm form beside it (§9).
           *
           * Built with URLSearchParams rather than by appending "&doc=". It
           * used to append, which worked while the base was
           * "/billing?tab=authorizations" and always carried a "?" - and §9
           * made the base "/billing". The href became
           * "/billing&doc=<id>#from-documents", where "&doc=<id>" is part of
           * the path and not a parameter, so every row of the queue answered
           * 404. Composing the query means there is no arrangement of the
           * filters where the separator is wrong.
           */
          hrefFor={(docId) => {
            // On the Authorizations tab, where the document opens; /billing
            // alone is the Overview, which does not draw it (inventory, 11
            // Nov 2026: every Open on the queue landed on the month's figures).
            const params = new URLSearchParams({ tab: "authorizations" });
            if (showAll) params.set("show", "all");
            if (showStale) params.set("show", "stale");
            if (docId) params.set("doc", docId);
            const query = params.toString();
            return withBo(`/billing${query ? `?${query}` : ""}`, bo) + "#from-documents";
          }}
        >
{      /*
        §§9, 12.1: Add authorization at the top of the page, two ways in.

        The PDF was the way in and typing was a fold at the bottom marked "No
        text in the PDF?", which made the commoner case the apologetic one -
        most of what the practice enters has no PDF at all, or has one that is
        a photograph (owner, 26 Oct 2026). They are side by side now, same
        heading, neither behind the other.
      */}
      {canBill && (
        <section id="new-authorization" className="page-section">
          <h2 className="h2">Add authorization</h2>
          <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", gap: 12 }}>
            <div>
              <h3 className="h2" style={{ fontSize: "var(--text-md)", margin: "0 0 6px" }}>
                From the PDF
              </h3>
              <ImportForm clients={clients.filter((c) => c.status !== "Closed")} />
            </div>
            <div>
              <h3 className="h2" style={{ fontSize: "var(--text-md)", margin: "0 0 6px" }}>
                Type it in
              </h3>
              <div className="card">
                <AddAuthorizationForm
                  clients={clients.filter((c) => c.status === "Active")}
                  rates={rates}
                  compact
                />
              </div>
            </div>
          </div>
          <details className="card" style={{ marginTop: 12 }}>
            <summary>How this reads a file</summary>
            <p className="sub" style={{ marginTop: 8 }}>
              Rules, not judgement. The PDF is opened here, its text is read, and each field is
              found by a labelled pattern &mdash; &ldquo;Total Hours&rdquo; followed by a number,
              &ldquo;Rate&rdquo; followed by an amount. Nothing is sent to any outside service, no
              model sees a client&apos;s authorization, and the same file gives the same answer
              every time.
            </p>
            <p className="sub">
              That also sets the limits. A label the rules do not know is left blank rather than
              guessed at, and a scanned or photographed authorization has no text to read at all.
              The rules live in one file with names on them, so a field that comes out wrong on a
              real USOR form is a rule to fix rather than a mystery.
            </p>
          </details>
        </section>
      )}
        </PendingAuthorizations>
      )}

      {canBill && (
        <p className="lock" style={{ margin: "0 0 14px" }}>
          Have the PDF USOR sent? <Link href={ADD_AUTHORIZATION}>Read the authorization off it</Link>{" "}
          instead of typing it — a rate keyed as 4.50 instead of 45.00 is not noticed until the
          payment is short.
        </p>
      )}

    </>
  );
}
