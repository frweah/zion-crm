import Link from "next/link";

import { PRACTICE_TZ } from "@/lib/constants";

/**
 * The client's identity rail (client record brief, B2).
 *
 * Who this person is, how to reach them and who is around them, in the same
 * place on every section of their record. It replaces the four lines that
 * used to run across the top of the page, where the name, the stage, the two
 * seats, the counselor, the office and the texting state were a sentence
 * somebody had to read to the end of to find a phone number.
 *
 * **Nothing here is edited.** Every fact is read-only with a link to the one
 * place it is edited, which is the rule the whole brief turns on. Until B3
 * moves those fields into their sections the links point at Profile, because
 * that is where they are edited today; when the fields move, these links move
 * with them and nothing else has to.
 *
 * The address is deliberately not shown. Reading a restricted detail is
 * written to the access log on purpose - the same reason the intake is opened
 * on request rather than with the tab - and a rail that read it would log it
 * on every section somebody opened, which would turn the log into noise and
 * tell the client, if they ever asked, that six people read their address in
 * an afternoon. So the rail links to where it is read, and the reading is
 * still somebody asking for it.
 */
export type RailContact = {
  name: string;
  relationship: string;
  receives_updates: boolean;
};

export function ClientRail({
  clientId,
  name,
  clientNo,
  agencyId,
  status,
  stage,
  assignedName,
  billingOffice,
  phone,
  noPhoneReason,
  email,
  counselorName,
  onFileSince,
  contacts,
  canText,
  consentState,
}: {
  clientId: string;
  name: string;
  clientNo: number | null;
  agencyId: string;
  status: string;
  stage: string;
  assignedName: string | null;
  billingOffice: string | null;
  phone: string;
  noPhoneReason: string;
  email: string;
  counselorName: string | null;
  onFileSince: string | null;
  contacts: RailContact[];
  canText: boolean;
  consentState: string | null;
}) {
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "?";

  const since = onFileSince
    ? new Date(onFileSince).toLocaleDateString("en-US", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: PRACTICE_TZ,
      })
    : null;

  // Who the practice rings about this person. The others are on the record;
  // these are the ones a text or a report goes to, which is why they are the
  // ones worth carrying on every section.
  const told = contacts.filter((c) => c.receives_updates);

  return (
    <aside className="rail" aria-label={`${name} at a glance`}>
      <div className="rail-who">
        <span className="rail-mark" aria-hidden="true">
          {initials}
        </span>
        <div>
          <h2 className="rail-name">{name}</h2>
          <p className="rail-seat">
            {assignedName ? `Job search ${assignedName}` : "Job search nobody"}
            {billingOffice ? ` · ${billingOffice}` : ""}
          </p>
        </div>
      </div>

      {/* Stage and status are the Board's to change (B2 mapping, approved 28
          Nov 2026), so both read as a link to it rather than as a control. */}
      <p className="rail-chips">
        <Link href="/clients" className={status === "Active" ? "chip ok" : "chip"}>
          {status}
        </Link>
        <Link href="/clients" className="chip gold">
          {stage}
        </Link>
        {canText ? (
          <Link href={`/clients/${clientId}?tab=profile#texting`} className="chip ok">
            Texts: yes
          </Link>
        ) : (
          <Link href={`/clients/${clientId}?tab=profile#texting`} className="chip bad">
            {consentState === "Withdrawn" ? "Replied STOP" : "Texts: not yet"}
          </Link>
        )}
      </p>

      <dl className="rail-facts">
        <div>
          <dt>Phone</dt>
          <dd>
            {phone ? (
              <a href={`tel:${phone}`}>{phone}</a>
            ) : (
              <span className="muted">{noPhoneReason || "None on file"}</span>
            )}
          </dd>
        </div>
        <div>
          <dt>Email</dt>
          <dd>{email ? <a href={`mailto:${email}`}>{email}</a> : <span className="muted">None on file</span>}</dd>
        </div>
        <div>
          <dt>Address</dt>
          <dd>
            {/* Read where somebody asks for it, because reading it is logged. */}
            <Link href={`/clients/${clientId}?tab=profile#restricted`}>Restricted — open on Profile</Link>
          </dd>
        </div>
        <div>
          <dt>Counselor</dt>
          <dd>
            <Link href={`/clients/${clientId}?tab=profile`}>{counselorName || "Not set"}</Link>
          </dd>
        </div>
        <div>
          <dt>On file since</dt>
          <dd>{since ?? "Not recorded"}</dd>
        </div>
        <div>
          <dt>Identifiers</dt>
          <dd>
            {[clientNo ? `Client #${clientNo}` : null, agencyId ? `USOR ID ${agencyId}` : null]
              .filter(Boolean)
              .join(" · ") || "None on file"}
          </dd>
        </div>
      </dl>

      <div className="rail-people">
        <h3 className="rail-head">
          Contacts
          <Link href={`/clients/${clientId}?tab=profile#contacts`}>Edit</Link>
        </h3>
        {told.length === 0 ? (
          <p className="muted">Nobody else is told — add whoever gets the updates</p>
        ) : (
          <ul>
            {told.map((c) => (
              <li key={`${c.name}-${c.relationship}`}>
                {c.name} <span className="muted">({c.relationship})</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rail-do no-print">
        <Link className="btn" href={`/clients/${clientId}?tab=documents#notes`}>
          Add note
        </Link>
        <Link className="btn ghost" href={`/clients/${clientId}?tab=messages`}>
          Send text
        </Link>
      </div>
    </aside>
  );
}
