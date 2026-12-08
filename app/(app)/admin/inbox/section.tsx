import { can } from "@/lib/roles";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

import { DataTable } from "../../data-table";
import { fmtStamp, PRACTICE_TZ } from "@/lib/constants";

/** The day something arrived, read in the practice's own zone. */
const fmtDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", {
    timeZone: PRACTICE_TZ,
    month: "short",
    day: "numeric",
  });

import { InboxView, type PendingRow, type Placeholder } from "./inbox-view";

/**
 * The document inbox, a section of Admin → Documents - Admin's alone.
 *
 * An agent on the owner's machine posts every PDF from the client folders.
 * Nothing it sends is filed on arrival — this is where a person looks at what
 * arrived and says what it is. The authorizations in it are Billing's to
 * confirm too, on Billing → Authorizations, which is also where the agent's
 * status is shown (./agent-status.tsx). The database holds the same line
 * (0103): Billing reads the authorizations and nothing else here.
 */
export default async function InboxSection() {
  const me = await requireStaff();
  /**
   * Admin, or somebody holding a billing edit grant (owner, 23 Oct 2026).
   *
   * This used to redirect everybody who was not Admin and then, on the very
   * next line, work out whether they held the grant - a question that could
   * only ever be asked of an Admin. The grant meant one thing here and
   * another in the database, where `inbox_documents` has opened the
   * authorization documents to a billing edit grant since 0103.
   *
   * The database is still what limits them: a grantee reads and writes the
   * authorizations in this inbox and nothing else in it, so the section is
   * safe to draw for them without a second rule here deciding which rows.
   */
  const canBill = can(me, "billing", "edit");
  if (me.role !== "Admin" && !canBill) redirect("/dashboard");

  const supabase = await createClient();

  const [pendingResult, clientsResult, doneResult, placeholderResult, counselorResult, officeResult] =
    await Promise.all([
    /**
     * Oldest first (owner, 7 December 2026).
     *
     * It was newest first, which put the row that had been waiting 86 days at
     * the bottom of the page — and a queue is worked from the end that has
     * waited, not from the end that just arrived.
     */
    supabase.from("inbox_pending").select("*").order("first_seen", { ascending: true }),
    supabase.from("clients").select("id, name").order("name"),
    supabase.from("inbox_documents").select("state").neq("state", "Pending"),
    // Authorizations USOR has not numbered yet, which a confirmed scan can
    // replace. One definition, on the row (0251).
    supabase
      .from("authorizations")
      .select("id, client_id, number, service_type, carried_used, total_hours")
      .eq("has_usor_number", false),
    // Who a new client from a document can be given to, and which office
    // referred them. Both are on the PDF and both are chosen from the
    // practice's own lists rather than typed (C3, 9 Nov 2026).
    supabase.from("counselors").select("id, name").order("name"),
    supabase.from("offices").select("name").order("name"),
  ]);

  /**
   * Mail the reader could not turn into a document at all.
   *
   * A PDF inside a forward, and a stranger who attached one: both used to be
   * recorded as "no pdf" and that was the end of them. There is no document to
   * show for either, so they are listed here beside the queue rather than in
   * it - a person opens the message in Outlook and files what is inside.
   */
  const { data: mailWaiting } = await supabase
    .from("needs_a_person")
    .select("id, waiting_since, stopped_because, what, who_sent_it")
    .eq("source", "mail")
    .order("waiting_since")
    .limit(50);

  const pending = (pendingResult.data ?? []) as unknown as PendingRow[];
  const done = doneResult.data ?? [];
  const mail = mailWaiting ?? [];

  return (
    <>
      <h2 className="h2">Document inbox</h2>
      <p className="sub">
        Everything the agent has found in the client folders, waiting for somebody to say what it
        is. Warrant stubs in the _Warrants folder never come here: they are read line by line on{" "}
        <Link href="/admin/warrants">Admin → Warrants</Link>.
        {canBill && (
          <>
            {" "}
            Billing confirms the authorizations from here on{" "}
            <Link href="/billing?tab=authorizations#from-documents">Billing → Authorizations</Link>, where
            the agent's status is too.
          </>
        )}
      </p>

      <div
        className="grid"
        style={{ gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", marginBottom: 18 }}
      >
        <div className="card">
          <div className="stat" style={pending.length > 0 ? { color: "var(--gold)" } : undefined}>
            {pending.length}
            {/* The count said how many and never how long, and how long is the
                half that decides whether anybody opens this today. The rows
                arrive oldest first, so the first one is it. */}
            <small>
              waiting for somebody
              {pending.length > 0 && pending[0].first_seen
                ? `, the oldest since ${fmtDay(pending[0].first_seen)}`
                : ""}
            </small>
          </div>
        </div>
        <div className="card">
          <div className="stat">
            {done.filter((d) => d.state === "Filed").length}
            <small>filed</small>
          </div>
        </div>
        <div className="card">
          <div className="stat">
            {done.filter((d) => d.state === "Ignored").length}
            <small>set aside</small>
          </div>
        </div>
        <div className="card">
          <div className="stat" style={mail.length > 0 ? { color: "var(--gold)" } : undefined}>
            {mail.length}
            <small>mail with no document</small>
          </div>
        </div>
      </div>

      <InboxView
        counselors={counselorResult.data ?? []}
        offices={(officeResult.data ?? []).map((o) => o.name)}
        pending={pending}
        clients={clientsResult.data ?? []}
        canBill={canBill}
        placeholders={(placeholderResult.data ?? []) as Placeholder[]}
      />

      {mail.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <h3 style={{ margin: 0 }}>Mail with no document</h3>
          <p className="sub" style={{ margin: "4px 0 8px" }}>
            Open each one in Outlook and file what is inside.
          </p>
          <div className="card" style={{ padding: 0 }}>
            <DataTable
              label="messages"
              sortBy
              columns={[
                { key: "waiting", label: "Waiting on" },
                { key: "who", label: "From" },
                { key: "subject", label: "Subject" },
                { key: "since", label: "Arrived" },
              ]}
              rows={mail.map((m) => ({
                key: String(m.id),
                sort: {
                  waiting: m.stopped_because ?? "",
                  who: m.who_sent_it ?? "",
                  subject: m.what ?? "",
                  since: m.waiting_since ?? "",
                },
                text: [m.what, m.who_sent_it, m.stopped_because].filter(Boolean).join(" "),
                cells: {
                  waiting: <span className="chip bad">{m.stopped_because}</span>,
                  who: m.who_sent_it,
                  subject: m.what,
                  since: (
                    <span style={{ whiteSpace: "nowrap" }}>
                      {m.waiting_since ? fmtStamp(m.waiting_since) : ""}
                    </span>
                  ),
                },
              }))}
              empty="Every message reached a document."
            />
          </div>
        </div>
      )}

      <p className="lock" style={{ marginTop: 14 }}>
        The agent only reads. Renaming or reorganising the folders is safe.</p>
    </>
  );
}
