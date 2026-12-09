import Link from "next/link";

import { Dial } from "../../dial";
import { RailTasks } from "./rail-tasks";
import type { TaskRow } from "./tasks-tab";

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
  section,
  tasks,
}: {
  clientId: string;
  name: string;
  /** The client's tasks, open and finished: the rail shows the open ones. */
  tasks: TaskRow[];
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
  /** The section this is drawn beside, so the sheet closes back onto it. */
  section?: string;
}) {
  // Where the facts on this rail are edited (B3). It carries the section
  // somebody was on, because correcting a phone number on the way to writing
  // a note should put them back at the note.
  const at = section && section !== "reports" ? `/clients/${clientId}?tab=${section}&` : `/clients/${clientId}?`;
  const sheet = `${at}edit=identity`;
  // The gear holds the preferences, as the brief draws it: texting consent is
  // a setting with a legal record behind it, not a message.
  const preferences = `${at}edit=preferences`;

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
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 className="rail-name">{name}</h2>
          <p className="rail-seat">
            {/* Who runs the search is edited in Job search, where the person
                doing it works; the office is Billing's and says so there. */}
            <Link href={`/clients/${clientId}?tab=jobs`}>
              {assignedName ? `Job search ${assignedName}` : "Job search nobody"}
            </Link>
            {billingOffice ? ` · ${billingOffice}` : ""}
          </p>
        </div>
        <Link className="rail-gear" href={preferences} aria-label={`Preferences for ${name}`}>
          <span aria-hidden="true">⚙</span>
        </Link>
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
          <Link href={`${preferences}#texting`} className="chip ok">
            Texts: yes
          </Link>
        ) : (
          <Link href={`${preferences}#texting`} className="chip bad">
            {consentState === "Withdrawn" ? "Replied STOP" : "Texts: not yet"}
          </Link>
        )}
      </p>

      <h3 className="rail-head" style={{ marginTop: 14 }}>
        Details
        <Link href={sheet}>Edit</Link>
      </h3>

      <dl className="rail-facts" style={{ marginTop: 0 }}>
        <div>
          <dt>Phone</dt>
          <dd>
            {phone ? (
              <>
                {phone}{" "}
                {/*
                  One control, two shapes (owner, 29 November 2026). On a
                  desktop the number opens the softphone, where the call is
                  placed through the practice line and logged against this
                  record; on a phone there is no softphone to open, so it is
                  the telephone already in the person's hand. The number
                  itself stays plain text either way, because reading it out
                  and copying it are the commonest things done with it.
                */}
                <span className="only-wide">
                  <Dial phone={phone} label={name} />
                </span>
                <a className="only-narrow" href={`tel:${phone}`}>
                  Call
                </a>
              </>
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
            <Link href={`${sheet}#restricted`}>Restricted — open to read</Link>
          </dd>
        </div>
        <div>
          <dt>Counselor</dt>
          <dd>
            <Link href={`/clients/${clientId}?tab=billing`}>{counselorName || "Not set"}</Link>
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
          <Link href={`${sheet}#contacts`}>Edit</Link>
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

      {/*
        The tasks, under the contacts (client record brief, item 3). They were
        a card at the top of Overview and are beside every section now.
      */}
      <RailTasks tasks={tasks} />

      {/*
        And the rail's own two buttons are gone with the action row above it.
        Each section carries its own actions at the top of its panel and
        nothing else offers them, which a pair of buttons standing beside
        every section is the clearest case of: "Add note" here and "Add note"
        on Overview are two controls for one thing, and the rail's one was
        a link to another section rather than the note itself.
      */}
    </aside>
  );
}
