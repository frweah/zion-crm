import Link from "next/link";
import { money, PRACTICE_TZ } from "@/lib/constants";
import type { BoardAuthorization } from "@/lib/billing-board-shape";
import { moneyStrip, type HoursLine, type JobStanding, type LastContact, type ReportStanding } from "@/lib/client-dashboard-shape";

/**
 * The client record's front page (client dashboard brief, Part 3).
 *
 * What it is for: somebody opens a client and knows, without opening a tab,
 * what the client is owed and owes, where this month's report is, where the
 * job search has got to, what is on somebody's list, and what has happened.
 * Every one of those was a tab away, and the money was on two.
 *
 * **It shows summaries and edits nothing** (client record brief, B3, and the
 * line drawn on the brief's own Overview). Every figure links to the one
 * section where the fact behind it is edited, which is the rule the brief
 * turns on. The authorizations card is still the board's own component with
 * the board's own cells; those move to Billing with the rest of Billing.
 *
 * Each section is its own component so that hiding one from a role later is a
 * line in the page rather than an unpicking (brief, Part 3, visibility).
 */

const day = (iso: string | null) =>
  iso
    ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString("en-US", {
        timeZone: PRACTICE_TZ,
        weekday: "short",
        month: "short",
        day: "numeric",
      })
    : "";

const dayAndYear = (iso: string | null) =>
  iso
    ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString("en-US", {
        timeZone: PRACTICE_TZ,
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "";

/** Hours as the practice writes them: 6.5, not 6.50 and not 6 hours 30. */
const hrs = (n: number) => (Math.round(n * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });

/** Draft, Reviewed, Signed, Sent — in the colour each one means. */
function reportChip(status: string) {
  if (status === "Sent") return "chip ok";
  if (status === "Signed" || status === "Reviewed") return "chip";
  return "chip warn";
}

/**
 * The tiles across the top of Overview.
 *
 * It was the money and nothing else until B3, when the contact strip under it
 * went: the numbers are the rail's, with the one control that rings them, and
 * what was left of the strip was a single fact - when somebody last got hold
 * of this person - sitting in a card of its own. It is a tile now, beside the
 * others, linking to Communication, which is where contact happens.
 */
export function OverviewTiles({
  clientId,
  rows,
  hours,
  report,
  lastContact,
}: {
  clientId: string;
  rows: BoardAuthorization[];
  hours: HoursLine[];
  report: ReportStanding | null;
  lastContact: LastContact;
}) {
  const m = moneyStrip(rows);
  const billing = `/clients/${clientId}?tab=billing`;
  return (
    <div className="tiles">
      <Link className="tile" href={billing}>
        <span className="tile-label">Authorized</span>
        <span className="tile-value">{money(m.authorized)}</span>
        <span className="tile-note">
          {m.authorizations} {m.authorizations === 1 ? "authorization" : "authorizations"}
        </span>
      </Link>

      <Link className="tile" href={billing}>
        <span className="tile-label">Billed</span>
        <span className="tile-value">{money(m.billed)}</span>
        <span className="tile-note">
          {m.invoices === 0
            ? "nothing invoiced yet"
            : `${m.invoices} ${m.invoices === 1 ? "invoice" : "invoices"}${m.invoiceNumber ? ` · ${m.invoiceNumber}` : ""}`}
        </span>
      </Link>

      <Link className={`tile${m.needsInvoice > 0 ? " tile-bad" : ""}`} href={billing}>
        <span className="tile-label">Outstanding</span>
        <span className="tile-value">{money(m.outstanding)}</span>
        <span className="tile-note">
          {m.needsInvoice > 0
            ? `${m.needsInvoice} needs invoice`
            : m.outstanding > 0
              ? "invoiced, waiting on payment"
              : "nothing owed"}
        </span>
      </Link>

      <Link className="tile" href={billing}>
        <span className="tile-label">Paid</span>
        <span className="tile-value" style={m.paid > 0 ? { color: "var(--ok)" } : undefined}>
          {money(m.paid)}
        </span>
        <span className="tile-note">{m.lastPaidOn ? `last ${day(m.lastPaidOn)}` : "nothing paid yet"}</span>
      </Link>

      <div className="tile">
        <span className="tile-label">Hours this month</span>
        {hours.length === 0 ? (
          <>
            <span className="tile-value">—</span>
            <span className="tile-note">no hourly authorization</span>
          </>
        ) : (
          <>
            {hours.map((h) => (
              <span key={h.service} className="tile-note" style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                <span>{h.service}</span>
                <b style={{ fontVariantNumeric: "tabular-nums" }}>{hrs(h.hours)}</b>
              </span>
            ))}
            <span className="lock">one line per hourly authorization</span>
          </>
        )}
      </div>

      <Link className="tile" href={`/clients/${clientId}/reports`}>
        <span className="tile-label">This month&rsquo;s report</span>
        {report ? (
          <>
            <span className={reportChip(report.status)} style={{ alignSelf: "flex-start" }}>
              {report.status}
            </span>
            <span className="tile-note">
              {report.status === "Sent" ? `sent ${day(report.sent_at)}` : `due ${day(report.due_on)}`}
            </span>
          </>
        ) : (
          <>
            <span className="tile-value">—</span>
            <span className="tile-note">none raised yet</span>
          </>
        )}
      </Link>

      <Link className="tile" href={`/clients/${clientId}?tab=messages`}>
        <span className="tile-label">Last contact</span>
        {lastContact ? (
          <>
            <span className="tile-value" style={{ fontSize: "var(--text-lg)" }}>
              {day(lastContact.at)}
            </span>
            <span className="tile-note">{lastContact.channel}</span>
          </>
        ) : (
          <>
            <span className="tile-value">—</span>
            <span className="tile-note">nothing recorded</span>
          </>
        )}
      </Link>
    </div>
  );
}

export function WhereTheyAre({ clientId, jobs }: { clientId: string; jobs: JobStanding }) {
  return (
    <section className="card" style={{ marginBottom: 14 }}>
      <div className="row2" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
        <h3 style={{ margin: 0 }}>Where they are</h3>
        <Link className="lock" href={`/clients/${clientId}?tab=jobs`}>
          All applications →
        </Link>
      </div>

      <div className="tiles" style={{ marginTop: 10, marginBottom: 0 }}>
        <div className="tile">
          <span className="tile-label">Job status</span>
          <span className="tile-value" style={{ fontSize: "var(--text-lg)" }}>
            {jobs.status ?? "Not started"}
          </span>
          <span className="tile-note">{jobs.since ? `since ${day(jobs.since)}` : "nothing reported yet"}</span>
        </div>

        <div className="tile">
          <span className="tile-label">Applications</span>
          <span className="tile-value">{jobs.open} open</span>
          <span className="tile-note">
            {jobs.byStatus.length
              ? jobs.byStatus.map((s) => `${s.count} ${s.status.toLowerCase()}`).join(" · ")
              : "none open"}
          </span>
        </div>

        <div className="tile">
          <span className="tile-label">Last placement</span>
          <span className="tile-value" style={{ fontSize: "var(--text-lg)" }}>
            {jobs.lastPlacement?.employer || "—"}
          </span>
          <span className="tile-note">
            {jobs.lastPlacement
              ? [jobs.lastPlacement.title, dayAndYear(jobs.lastPlacement.start_date)].filter(Boolean).join(" · ")
              : "none yet"}
          </span>
        </div>
      </div>

      {jobs.next.length > 0 && (
        <table className="t" data-layout="what is next on this client's job search" style={{ marginTop: 12 }}>
          <tbody>
            {jobs.next.map((n) => (
              <tr key={`${n.match_id}-${n.status}-${n.when}`}>
                <td style={{ width: 110 }}>{n.status}</td>
                <td style={{ width: 180 }}>
                  <span className="chip">{n.employer}</span>
                </td>
                <td>
                  {n.detail}
                  {n.when && <span className="lock"> {day(n.when)}</span>}
                </td>
                <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{n.who}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/** The authorizations card's heading, over the board's own grid. */
export function AuthorizationsCard({
  rows,
  children,
}: {
  rows: BoardAuthorization[];
  children: React.ReactNode;
}) {
  return (
    <section className="card" style={{ marginBottom: 14 }}>
      <div className="row2" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
        <h3 style={{ margin: 0 }}>Authorizations</h3>
        <Link className="lock" href="/billing?tab=authorizations">
          Open in Billing board →
        </Link>
      </div>
      {rows.length === 0 ? (
        <p className="empty" style={{ margin: "10px 0 0" }}>
          Nothing authorized yet — add the first authorization in Billing.
        </p>
      ) : (
        <div style={{ marginTop: 10 }}>{children}</div>
      )}
    </section>
  );
}
