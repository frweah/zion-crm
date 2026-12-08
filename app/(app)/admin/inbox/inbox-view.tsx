"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { fmtStamp, SERVICE_TYPES } from "@/lib/constants";
import {
  mapFolder,
  fileDocument,
  ignoreDocument,
  confirmAuthorization,
  linkNamedDocument,
  replacePlaceholder,
  type InboxState,
} from "./actions";
import { notOurs } from "./whose-actions";
import { familyOf } from "@/lib/filename-rules";
import { DataTable } from "../../data-table";
import { WhoseDocument, type Counselor } from "./whose-document";

/** An imported "(workbook)" authorization with no USOR number yet. */
export type Placeholder = {
  id: string;
  client_id: string;
  number: string;
  service_type: string;
  carried_used: number;
  total_hours: number | null;
};

const initial: InboxState = { error: null, ok: null };

export type PendingRow = {
  id: string;
  folder_name: string;
  relative_path: string;
  filename: string;
  first_seen: string;
  file_modified: string | null;
  kind: string;
  client_id: string | null;
  client_name: string | null;
  parsed: Record<string, unknown> | null;
  proposal: Record<string, unknown> | null;
  needs_a_client: boolean;
  /** What a person has to do before it can be confirmed. Null means nothing. */
  stopped_because: string | null;
  what_to_do: string | null;
};


type NamedChoice = {
  id: string;
  number: string;
  service_type: string;
  status: string;
  start_date: string | null;
  end_date: string | null;
};

/** What lib/file-by-name read off the document's name, and why it stopped. */
type NamedReading = {
  pattern?: string;
  label?: string;
  v_numbers?: string[];
  services?: string[];
  named?: "Authorization" | "Invoice";
  number?: string | null;
  service_type?: string | null;
  why?: string;
  choices?: NamedChoice[];
};

const namedOf = (doc: PendingRow): NamedReading =>
  ((doc.proposal ?? {}) as { filename?: NamedReading }).filename ?? {};

/** The order the queue starts in, and what each kind is called there. */
const KIND_ORDER = ["Authorization", "Invoice", "Warrant", "USOR form", "Other", "Unreadable"] as const;
const KIND_LABEL: Record<string, string> = { Other: "Everything else" };

const CATEGORIES = [
  "Signed USOR form",
  "Authorization",
  "Signed intake",
  "Employer verification",
  "Work schedule",
  "Invoice",
  "Other",
];

function Message({ state }: { state: InboxState }) {
  if (state.error) return <div className="alert bad">{state.error}</div>;
  if (state.ok) return <div className="alert ok">{state.ok}</div>;
  return null;
}

/** A folder whose name is nobody in the CRM. Answered once, then remembered. */
function UnmatchedFolder({
  folder,
  clients,
}: {
  folder: string;
  clients: { id: string; name: string }[];
}) {
  const [state, action, pending] = useActionState(mapFolder, initial);

  // Both answers share one state, so they sit in one cell of the table.
  return (
    <>
      <Message state={state} />
      <div className="row2" style={{ gap: 6, alignItems: "center" }}>
        <form action={action} className="row2" style={{ gap: 6 }}>
          <input type="hidden" name="folder" value={folder} />
          <select name="client_id" defaultValue="" style={{ maxWidth: 240 }}>
            <option value="">Choose the client…</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <button className="btn gold" type="submit" disabled={pending}>
            {pending ? "…" : "That is them"}
          </button>
        </form>
        <form action={action}>
          <input type="hidden" name="folder" value={folder} />
          <input type="hidden" name="not_a_client" value="yes" />
          <button className="btn ghost" type="submit" disabled={pending}>
            Not a client
          </button>
        </form>
      </div>
    </>
  );
}

type AuthCandidate = {
  id: string;
  number: string;
  status: string;
  start_date: string | null;
  end_date: string | null;
  how: string;
};

/**
 * An authorization that arrived, and what to do with it.
 *
 * The choices are the authorizations on file for this client whose number the
 * document carries, and "go by its number". Either way the database decides
 * the rest: a number already on file gets the PDF attached rather than a
 * second authorization, and a date on file is kept.
 */
/**
 * "This is the real authorization for a placeholder."
 *
 * Offered beside confirming a new authorization when the client has an
 * imported "(workbook)" placeholder for the same service. Replacing keeps the
 * placeholder - and the hours carried on it - rather than creating a second
 * authorization that starts from zero.
 */
function ReplacePlaceholder({
  doc,
  placeholder,
  number,
  start,
  end,
}: {
  doc: PendingRow;
  placeholder: Placeholder;
  number: string;
  start: string;
  end: string;
}) {
  const [state, action, replacing] = useActionState(replacePlaceholder, initial);
  return (
    <form action={action} className="card" style={{ marginTop: 10, background: "var(--bone)" }}>
      <Message state={state} />
      <p className="sub" style={{ margin: "0 0 6px" }}>
        Or: this is the real authorization for the placeholder <b>{placeholder.number}</b> (
        {placeholder.service_type}, {Number(placeholder.carried_used)} hrs carried
        {placeholder.total_hours ? ` of ${Number(placeholder.total_hours)}` : ""}). Replacing keeps its
        hours, entries and invoices.
      </p>
      <input type="hidden" name="document_id" value={doc.id} />
      <input type="hidden" name="placeholder_id" value={placeholder.id} />
      <div className="row2">
        <label className="field" style={{ maxWidth: 170 }}>
          Real number
          <input name="number" defaultValue={number} required />
        </label>
        <label className="field" style={{ maxWidth: 190 }}>
          Start date
          <input type="date" name="start_date" defaultValue={start} />
        </label>
        <label className="field" style={{ maxWidth: 190 }}>
          End date
          <input type="date" name="end_date" defaultValue={end} />
        </label>
      </div>
      <button className="btn" type="submit" disabled={replacing}>
        {replacing ? "…" : `Replace ${placeholder.number} with this number`}
      </button>
    </form>
  );
}

export function AuthorizationProposal({
  doc,
  canBill,
  placeholders,
  clientChosen = true,
}: {
  doc: PendingRow;
  canBill: boolean;
  placeholders: Placeholder[];
  /**
   * Whether somebody has said whose the document is (owner, 19 November
   * 2026). Admin's inbox only draws this for a document that already has a
   * client, so it defaults true; Billing's panel draws the client dropdown
   * and this together, and Confirm waits for both.
   */
  clientChosen?: boolean;
}) {
  const [state, action, confirming] = useActionState(confirmAuthorization, initial);

  const parsed = (doc.parsed ?? {}) as Record<string, unknown>;
  const fields = (parsed.fields ?? {}) as Record<string, { value: string; source: string }>;
  const named = namedOf(doc);
  const read = (((doc.proposal ?? {}) as Record<string, unknown>).candidates ?? []) as AuthCandidate[];
  // A scan offers what its name matched instead, none of them chosen for you.
  const candidates: AuthCandidate[] = read.length
    ? read
    : (named.choices ?? []).map((c) => ({ ...c, how: `${c.service_type} on file` }));
  const v = (k: string) => fields[k]?.value ?? "";
  const serviceRead = v("serviceType") || named.service_type || "";
  const known = (SERVICE_TYPES as readonly string[]).includes(serviceRead);

  const [which, setWhich] = useState(read[0]?.id ?? "");
  // Chosen for them where the parse read one of the practice's services, and
  // empty where it read something else - which it does: the field is read off
  // the PDF and comes back as whatever the form printed there.
  const [service, setService] = useState(known ? serviceRead : "");
  const byNumber = which === "";
  // What Confirm is waiting for. The database refuses both - "Say whose folder
  // that document came from first" and "A new authorization needs its service"
  // - and this is so that nobody meets either sentence: the button says it
  // before it is pressed instead of the screen saying it afterwards.
  const missing = [
    clientChosen ? null : "whose it is",
    !byNumber || service ? null : "the service",
  ].filter(Boolean) as string[];

  return (
    <div style={{ marginTop: 8 }}>
      <Message state={state} />
      <p className="sub" style={{ margin: 0 }}>
        {!read.length && named.why
          ? `By its name: ${named.why}.`
          : candidates.length === 0
          ? "Read from it. No authorization on file for this client carries a number found in it."
          : candidates.length === 1
            ? `It carries ${candidates[0].number}, which is on file for this client.`
            : `It carries ${candidates.length} numbers on file for this client. Choose the one it is.`}
      </p>

      <table className="t" data-layout="fields read from one document, as name and value" style={{ marginTop: 6 }}>
        <tbody>
          {Object.entries(fields).map(([key, f]) => (
            <tr key={key}>
              <td style={{ width: 170 }}>{key}</td>
              <td>
                <b>{f.value}</b>
                <div className="lock">{f.source}</div>
              </td>
            </tr>
          ))}
          {Object.keys(fields).length === 0 && (
            <tr>
              <td className="empty">Nothing could be read from it.</td>
            </tr>
          )}
        </tbody>
      </table>

      {!canBill ? (
        <p className="lock" style={{ margin: "8px 0 0" }}>
          Admin or Billing confirms an authorization.
        </p>
      ) : (
        <form action={action} style={{ marginTop: 10 }}>
          <input type="hidden" name="document_id" value={doc.id} />

          {candidates.map((c) => (
            <label key={c.id} className="row2" style={{ gap: 6, alignItems: "center", marginBottom: 4 }}>
              <input
                type="radio"
                name="auth_id"
                value={c.id}
                checked={which === c.id}
                onChange={() => setWhich(c.id)}
                style={{ width: "auto" }}
              />
              <span>
                <b>{c.number}</b> on file · {c.start_date || "no start date"} →{" "}
                {c.end_date || "no end date"} · {c.status} <span className="lock">({c.how})</span>
              </span>
            </label>
          ))}
          <label className="row2" style={{ gap: 6, alignItems: "center", marginBottom: 8 }}>
            <input
              type="radio"
              name="auth_id"
              value=""
              checked={byNumber}
              onChange={() => setWhich("")}
              style={{ width: "auto" }}
            />
            <span>
              {candidates.length ? "None of these — go by the number below" : "Go by its number"}
            </span>
          </label>

          {byNumber && (
            <div className="row2">
              <label className="field" style={{ maxWidth: 170 }}>
                Number
                <input name="number" defaultValue={v("authNumber") || named.number || ""} required />
              </label>
              <label className="field" style={{ maxWidth: 220 }}>
                Service
                <select
                  name="service_type"
                  value={service}
                  onChange={(e) => setService(e.target.value)}
                  required
                >
                  <option value="">Choose…</option>
                  {SERVICE_TYPES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label className="field" style={{ maxWidth: 130 }}>
                Rate type
                <select name="rate_type" defaultValue={v("rateType") || "Hourly"}>
                  <option>Hourly</option>
                  <option>Flat Fee</option>
                </select>
              </label>
              <label className="field" style={{ maxWidth: 110 }}>
                Rate or fee
                <input name="rate" inputMode="decimal" defaultValue={v("rate")} />
              </label>
              <label className="field" style={{ maxWidth: 100 }}>
                Hours
                <input name="total_hours" inputMode="decimal" defaultValue={v("totalHours")} />
              </label>
            </div>
          )}

          <div className="row2">
            <label className="field" style={{ maxWidth: 190 }}>
              Start date
              <input type="date" name="start_date" defaultValue={v("startDate")} />
            </label>
            <label className="field" style={{ maxWidth: 190 }}>
              End date
              <input type="date" name="end_date" defaultValue={v("endDate")} />
            </label>
          </div>

          <p className="lock" style={{ margin: "0 0 8px" }}>
            A number already on file takes the PDF. Dates fill blanks only.
          </p>

          <button className="btn gold" type="submit" disabled={confirming || missing.length > 0}>
            {confirming ? "…" : byNumber ? "Confirm" : "Attach the PDF and fill blank dates"}
          </button>
          {missing.length > 0 && (
            <p className="lock" style={{ marginTop: 6 }}>
              Still to choose: {missing.join(" and ")}
            </p>
          )}
          {byNumber && serviceRead && !known && (
            <p className="lock" style={{ marginTop: 6 }}>
              The form reads the service as {serviceRead}, which is not one of the practice&rsquo;s
            </p>
          )}
        </form>
      )}

      {canBill &&
        byNumber &&
        placeholders
          .filter((p) => p.client_id === doc.client_id)
          .filter((p) => !service || familyOf(p.service_type) === familyOf(service))
          .map((p) => (
            <ReplacePlaceholder
              key={p.id}
              doc={doc}
              placeholder={p}
              number={v("authNumber") || named.number || ""}
              start={v("startDate")}
              end={v("endDate")}
            />
          ))}
    </div>
  );
}

/**
 * An invoice, by its name, that could be for more than one authorization.
 *
 * Nothing is chosen for the person: an invoice put on the wrong authorization
 * shows the wrong one as billed, and the right one as never billed at all.
 */
function NamedInvoice({ doc, canBill }: { doc: PendingRow; canBill: boolean }) {
  const [state, action, linking] = useActionState(linkNamedDocument, initial);
  const named = namedOf(doc);
  const choices = named.choices ?? [];
  const [which, setWhich] = useState("");

  return (
    <div style={{ marginTop: 8 }}>
      <Message state={state} />
      <p className="sub" style={{ margin: 0 }}>
        An invoice{named.why ? ` — ${named.why}` : ""}. Say which authorization it billed; it shows there
        as billed, and as paid once a payment for that authorization is on file.
      </p>

      {!canBill ? (
        <p className="lock" style={{ margin: "8px 0 0" }}>
          Admin or Billing puts an invoice on its authorization.
        </p>
      ) : choices.length === 0 ? (
        <p className="lock" style={{ margin: "8px 0 0" }}>
          No authorization on file. Add one, or file it against the client.
        </p>
      ) : (
        <form action={action} style={{ marginTop: 8 }}>
          <input type="hidden" name="document_id" value={doc.id} />
          <input type="hidden" name="category" value="Invoice" />
          {choices.map((c) => (
            <label key={c.id} className="row2" style={{ gap: 6, alignItems: "center", marginBottom: 4 }}>
              <input
                type="radio"
                name="auth_id"
                value={c.id}
                checked={which === c.id}
                onChange={() => setWhich(c.id)}
                style={{ width: "auto" }}
              />
              <span>
                <b>{c.number}</b> · {c.service_type} · {c.start_date || "no start date"} →{" "}
                {c.end_date || "no end date"} · {c.status}
              </span>
            </label>
          ))}
          <button className="btn gold" type="submit" disabled={linking || !which}>
            {linking ? "…" : "Put it on this authorization"}
          </button>
        </form>
      )}
    </div>
  );
}

function DocumentRow({
  doc,
  canBill,
  placeholders,
}: {
  doc: PendingRow;
  canBill: boolean;
  placeholders: Placeholder[];
}) {
  const [fileState, fileAction, filing] = useActionState(fileDocument, initial);
  const [ignoreState, ignoreAction] = useActionState(ignoreDocument, initial);
  const [notOursState, notOursAction, saying] = useActionState(notOurs, initial);
  const [setting, setSetting] = useState(false);

  const proposal = (doc.proposal ?? {}) as Record<string, unknown>;
  const parsed = (doc.parsed ?? {}) as Record<string, unknown>;
  const suggested = String(proposal.category ?? "Other");
  const named = namedOf(doc);

  return (
    <div>
      <div className="row2" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <b>{doc.filename}</b>
          <div className="lock">
            {doc.folder_name || "(loose in the top folder)"} ·{" "}
            {doc.client_name ? (
              <Link href={`/clients/${doc.client_id}`}>{doc.client_name}</Link>
            ) : (
              <span style={{ color: "var(--bad)" }}>no client yet</span>
            )}{" "}
            · seen {fmtStamp(doc.first_seen)}
          </div>
        </div>
        <span>
          {parsed.text_source === "OCR" && (
            <span className="chip warn" style={{ marginRight: 6 }}>
              Read by OCR
              {typeof parsed.ocr_confidence === "number" ? ` · ${Math.round(parsed.ocr_confidence)}%` : ""}
            </span>
          )}
          <span className={"chip " + (doc.kind === "Unreadable" ? "bad" : "")}>{doc.kind}</span>
        </span>
      </div>

      {named.pattern && (
        <p className="lock" style={{ margin: "6px 0 0" }}>
          Its name: {named.label || named.pattern}
          {named.v_numbers?.length ? ` · ${named.v_numbers.join(", ")}` : ""}
          {named.services?.length ? ` · ${named.services.join(" / ")}` : ""}
          {!named.named && named.why ? ` — ${named.why}` : ""}
        </p>
      )}

      <Message state={fileState} />
      <Message state={ignoreState} />
      <Message state={notOursState} />

      {(doc.kind === "Authorization" || named.named === "Authorization") && (
        <AuthorizationProposal doc={doc} canBill={canBill} placeholders={placeholders} />
      )}
      {named.named === "Invoice" && <NamedInvoice doc={doc} canBill={canBill} />}

      {doc.kind === "Warrant" && (
        <p className="sub" style={{ margin: "8px 0 0" }}>
          A warrant stub: the agent reads it page by page and anything needing a person waits on{" "}
          <Link href="/billing?tab=authorizations#warrant-review">Billing → Authorizations</Link>.
        </p>
      )}

      {doc.kind !== "Warrant" && (
      <div className="row2" style={{ marginTop: 10, gap: 6 }}>
        {doc.client_id && (
          <form action={fileAction} className="row2" style={{ gap: 6 }}>
            <input type="hidden" name="document_id" value={doc.id} />
            <select name="category" defaultValue={suggested} style={{ maxWidth: 200 }}>
              {CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <button className="btn" type="submit" disabled={filing}>
              {filing ? "…" : "File it against the client"}
            </button>
          </form>
        )}

        {!doc.client_id && !notOursState.ok && (
          <form action={notOursAction}>
            <input type="hidden" name="document_id" value={doc.id} />
            <button className="btn ghost" type="submit" disabled={saying}>
              Not ours
            </button>
          </form>
        )}

        {!setting ? (
          <button className="btn ghost" type="button" onClick={() => setSetting(true)}>
            Set aside
          </button>
        ) : (
          <form action={ignoreAction} className="row2" style={{ gap: 6 }}>
            <input type="hidden" name="document_id" value={doc.id} />
            <input name="reason" placeholder="Why — a duplicate, a template…" required />
            <button className="btn" type="submit">
              Set aside
            </button>
            <button className="btn ghost" type="button" onClick={() => setSetting(false)}>
              Cancel
            </button>
          </form>
        )}
      </div>
      )}
    </div>
  );
}

export function InboxView({
  pending,
  clients,
  counselors,
  offices,
  canBill,
  placeholders,
}: {
  pending: PendingRow[];
  clients: { id: string; name: string }[];
  counselors: Counselor[];
  offices: string[];
  canBill: boolean;
  placeholders: Placeholder[];
}) {
  const unmatched = new Map<string, number>();
  for (const d of pending) {
    if (d.needs_a_client) {
      unmatched.set(d.folder_name, (unmatched.get(d.folder_name) ?? 0) + 1);
    }
  }

  const ready = pending.filter((d) => !d.needs_a_client);
  // Grouped by what the document is: its name, where the name settled that,
  // otherwise what its text was read as.
  const kindOf = (d: PendingRow) => namedOf(d).named ?? d.kind;
  const listed = ready
    .filter((d) => (KIND_ORDER as readonly string[]).includes(kindOf(d)))
    .sort(
      (a, b) =>
        KIND_ORDER.indexOf(kindOf(a) as (typeof KIND_ORDER)[number]) -
          KIND_ORDER.indexOf(kindOf(b) as (typeof KIND_ORDER)[number]) || a.first_seen.localeCompare(b.first_seen),
    );

  // Documents with nobody against them, which is most of the queue: they
  // arrived by email into a folder named after a mailbox rather than a
  // person, so mapping the folder would be mapping every client at once.
  const waiting = pending.filter((d) => d.needs_a_client);

  return (
    <>
      {waiting.length > 0 && (
        <div style={{ marginBottom: 18 }}>
          <h3 style={{ margin: 0 }}>Waiting for a client</h3>
          <p className="sub" style={{ margin: "4px 0 8px" }}>
            {waiting.length} document{waiting.length === 1 ? "" : "s"} with nobody against
            {waiting.length === 1 ? " it" : " them"}. Nothing is filed or confirmed until somebody
            says whose it is.
          </p>
          {waiting.slice(0, 40).map((doc) => (
            <div key={doc.id} className="card" style={{ marginBottom: 10 }}>
              <div className="row2" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
                <div>
                  <b>{doc.filename}</b>
                  <div className="lock">
                    {doc.folder_name || "(loose in the top folder)"} · seen {fmtStamp(doc.first_seen)}
                  </div>
                </div>
                <span className={"chip " + (doc.kind === "Unreadable" ? "bad" : "")}>{doc.kind}</span>
              </div>
              <WhoseDocument
                docId={doc.id}
                parsed={(doc.parsed ?? {}) as Record<string, unknown>}
                clients={clients}
                counselors={counselors}
                offices={offices}
              />
            </div>
          ))}
          {waiting.length > 40 && (
            <p className="lock">The oldest 40 of {waiting.length}, newest first.</p>
          )}
        </div>
      )}

      {unmatched.size > 0 && (
        <div style={{ marginBottom: 18 }}>
          <h3 style={{ margin: 0 }}>Folders without a client</h3>
          <p className="sub" style={{ margin: "4px 0 8px" }}>
            {unmatched.size} folder{unmatched.size === 1 ? "" : "s"} whose name matches nobody in
            the CRM. Nothing from them is filed until somebody says whose they are — a first
            name matched to the nearest client is how one person&apos;s authorization lands on
            another&apos;s record.
          </p>
          <div className="card" style={{ padding: 0 }}>
            <DataTable
              label="folders"
              columns={[
                { key: "folder", label: "Folder" },
                { key: "waiting", label: "Waiting", align: "right" },
                { key: "whose", label: "Whose they are", sortable: false },
              ]}
              rows={[...unmatched.entries()].map(([folder, count]) => ({
                key: folder,
                sort: { folder, waiting: count },
                cells: {
                  folder: <b>{folder}</b>,
                  waiting: count,
                  whose: <UnmatchedFolder folder={folder} clients={clients} />,
                },
              }))}
              empty="Every folder matches a client."
            />
          </div>
        </div>
      )}

      {listed.length > 0 && (
        <>
          {listed.some((d) => kindOf(d) === "Unreadable") && (
            <p className="sub" style={{ margin: "0 0 8px" }}>
              Unreadable means a scan with no text. File it; read it yourself.
            </p>
          )}
          {/*
            One table rather than a list per kind, so the queue can be sorted by
            when a document arrived or whose it is. It starts in the order the
            lists had: by kind, oldest first within each. Each document keeps its
            own filing forms in its row.
          */}
          <div className="card" style={{ padding: 0, marginBottom: 18 }}>
            <DataTable
              label="documents"
              sortBy
              columns={[
                { key: "kind", label: "Kind" },
                { key: "waiting", label: "Waiting on" },
                { key: "client", label: "Client" },
                { key: "seen", label: "Seen" },
                { key: "document", label: "Document and what to do with it", sortLabel: "File name" },
              ]}
              rows={listed.map((d) => ({
                key: d.id,
                sort: {
                  kind: KIND_ORDER.indexOf(kindOf(d) as (typeof KIND_ORDER)[number]),
                  waiting: d.stopped_because ?? "",
                  client: d.client_name ?? "",
                  seen: d.first_seen,
                  document: d.filename,
                },
                text: [d.filename, d.folder_name, d.client_name, kindOf(d)].filter(Boolean).join(" "),
                cells: {
                  kind: <span className="chip">{KIND_LABEL[kindOf(d)] ?? kindOf(d)}</span>,
                  waiting: d.stopped_because ? (
                    <span className="chip bad" title={d.what_to_do ?? undefined}>
                      {d.stopped_because}
                    </span>
                  ) : (
                    <span className="lock">nothing</span>
                  ),
                  client: d.client_name ?? <span style={{ color: "var(--bad)" }}>no client yet</span>,
                  seen: <span style={{ whiteSpace: "nowrap" }}>{fmtStamp(d.first_seen)}</span>,
                  document: <DocumentRow canBill={canBill} doc={d} placeholders={placeholders} />,
                },
              }))}
              empty="Nothing is waiting."
            />
          </div>
        </>
      )}

      {pending.length === 0 && (
        <p className="empty">Nothing is waiting — everything the agent has sent is filed or set aside.</p>
      )}
    </>
  );
}
