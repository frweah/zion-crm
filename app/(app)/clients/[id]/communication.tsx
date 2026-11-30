import Link from "next/link";

import { PRACTICE_TZ } from "@/lib/constants";
import { DataTable } from "../../data-table";
import { RetryText } from "./texting-panel";
import { senderOf, statusOf } from "@/lib/text-rows";

/**
 * The client's Communication section (client record brief, B3, and the shape
 * drawn in `docs/design/client-record/02-communication.png`).
 *
 * **One timeline, every channel.** A text, a call, a voicemail, an email and
 * a Friday update are the same conversation with the same person, and they
 * were four places: the texts in a thread here, the calls in notes, the mail
 * on Overview, the voicemails among the documents. Somebody asking "when did
 * we last get hold of them, and what was said" had to read four screens and
 * hold the order in their head.
 *
 * What is **not** here, deliberately: staff notes. A note is what we wrote
 * about a client, not what we said to them, and it lives in Notes &
 * documents. The exception is a note marked as shared with the family, which
 * becomes a message and appears here as one.
 *
 * And **nothing here decides whether a reply is owed**. That question has one
 * answer and it is `client_threads_board`'s - the rule CLAUDE.md records,
 * written after three screens gave three different numbers for it. The tile
 * above the timeline reads the board; the rows say what happened and let the
 * reader judge.
 */

export type TimelineRow = {
  at: string;
  kind: string;
  title: string;
  detail: string | null;
  who: string | null;
  ref_id: string | null;
};

/**
 * What a text turned out to be, beside what it said.
 *
 * The consent panel used to draw the last eight texts with their delivery,
 * their pictures and the button that sends a refused one again. Those belong
 * with the message rather than with the setting, and leaving them there would
 * have meant the same texts on two screens - so they are here, on the rows
 * they are about, and Preferences is about consent alone.
 */
export type TextFacts = {
  id: string;
  direction: string;
  created_by: string | null;
  status: string;
  error: string | null;
  sent_at: string | null;
  created_at: string;
  media_url: string | null;
  provider_message_id: string | null;
  kind: string | null;
};

/** What each kind is called where a person reads it. */
const CHANNEL: Record<string, string> = {
  Text: "Text",
  Call: "Call",
  Mail: "Email",
  Recording: "Voicemail",
};

/** The filter, and the kinds each choice admits. */
export const CHANNELS: { key: string; label: string; kinds: string[] }[] = [
  { key: "all", label: "All", kinds: ["Text", "Call", "Mail", "Recording"] },
  { key: "texts", label: "Texts", kinds: ["Text"] },
  { key: "calls", label: "Calls", kinds: ["Call"] },
  { key: "email", label: "Email", kinds: ["Mail"] },
  { key: "voicemail", label: "Voicemail", kinds: ["Recording"] },
];

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: PRACTICE_TZ,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

export function CommunicationTiles({
  clientId,
  preferencesHref,
  identityHref,
  needsReply,
  waitingHours,
  nextUpdate,
  drafts,
  canText,
  consentNumber,
  consentState,
  told,
}: {
  clientId: string;
  preferencesHref: string;
  identityHref: string;
  needsReply: boolean;
  waitingHours: number | null;
  nextUpdate: string | null;
  drafts: number;
  canText: boolean;
  consentNumber: string;
  consentState: string | null;
  told: number;
}) {
  return (
    <div className="tiles">
      <Link className={`tile${needsReply ? " tile-bad" : ""}`} href={`/communication/threads?c=${clientId}`}>
        <span className="tile-label">Needing a reply</span>
        <span className="tile-value">{needsReply ? "Yes" : "No"}</span>
        <span className="tile-note">
          {needsReply
            ? waitingHours != null
              ? `waiting ${Math.round(waitingHours)} hours`
              : "they spoke last"
            : "nothing waiting"}
        </span>
      </Link>

      <Link className="tile" href={`/communication/threads?c=${clientId}`}>
        <span className="tile-label">Next Friday update</span>
        <span className="tile-value" style={{ fontSize: "var(--text-lg)" }}>
          {nextUpdate
            ? new Date(nextUpdate).toLocaleDateString("en-US", { timeZone: PRACTICE_TZ, weekday: "short" })
            : "—"}
        </span>
        <span className="tile-note">{drafts > 0 ? `${drafts} waiting to be sent` : "nothing drafted"}</span>
      </Link>

      {/* Read-only on purpose: consent is a setting with a legal record
          behind it, and it is changed in one place. */}
      <Link className="tile" href={`${preferencesHref}#texting`}>
        <span className="tile-label">Texting consent</span>
        <span className="tile-value" style={{ fontSize: "var(--text-lg)" }}>
          {canText ? "Yes" : consentState === "Withdrawn" ? "Replied STOP" : "Not yet"}
        </span>
        <span className="tile-note">
          {consentNumber ? `${consentNumber} · ` : ""}change in Preferences
        </span>
      </Link>

      <Link className="tile" href={`${identityHref}#contacts`}>
        <span className="tile-label">Getting updates</span>
        <span className="tile-value">{told}</span>
        <span className="tile-note">
          {told === 0 ? "nobody else is told" : told === 1 ? "contact, besides the client" : "contacts, besides the client"}
        </span>
      </Link>
    </div>
  );
}

export function ChannelTimeline({
  rows,
  texts,
  senders,
  channel,
  clientId,
  clientName,
  canRetry,
}: {
  rows: TimelineRow[];
  texts: TextFacts[];
  /** Who each staff sender is, by id, so a text says who wrote it (1a). */
  senders: Record<string, string>;
  channel: string;
  clientId: string;
  clientName: string;
  canRetry: boolean;
}) {
  const factsOf = new Map(texts.map((t) => [t.id, t]));

  /**
   * Who said it. For a text this is `senderOf`, which is the one rule the
   * Inbox and this record both use: incoming is the client by name, outgoing
   * is whoever wrote it, and a reminder nobody typed is the practice. Two
   * screens deciding that separately is how the same text ends up described
   * two ways. For everything else the activity feed already says.
   */
  const said = (r: TimelineRow) => {
    const facts = r.ref_id ? factsOf.get(r.ref_id) : undefined;
    if (r.kind === "Text" && facts) return senderOf({ ...facts, kind: facts.kind ?? "" }, clientName, senders);
    return r.who || "—";
  };
  const chosen = CHANNELS.find((c) => c.key === channel) ?? CHANNELS[0];
  const showing = rows.filter((r) => chosen.kinds.includes(r.kind));

  return (
    <section style={{ marginBottom: 14 }}>
      <div className="row2" style={{ justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
        <h2 className="h2" style={{ margin: 0 }}>
          One timeline, every channel
        </h2>
        <div className="segmented">
          {CHANNELS.map((c) => (
            <Link
              key={c.key}
              href={`/clients/${clientId}?tab=messages${c.key === "all" ? "" : `&channel=${c.key}`}`}
              className={c.key === chosen.key ? "on" : ""}
            >
              {c.label}
            </Link>
          ))}
        </div>
      </div>

      <div className="card" style={{ padding: 0, marginTop: 8 }}>
        <DataTable
          label="messages"
          columns={[
            { key: "when", label: "When", width: 150 },
            { key: "channel", label: "Channel", width: 110 },
            { key: "what", label: "What was said" },
            { key: "who", label: "By", width: 140 },
          ]}
          rows={showing.map((r, i) => ({
            key: `${r.ref_id ?? r.kind}-${i}`,
            sort: { when: r.at, channel: CHANNEL[r.kind] ?? r.kind, what: r.detail ?? r.title, who: said(r) },
            text: `${r.title} ${r.detail ?? ""} ${r.who ?? ""}`,
            cells: {
              when: <span className="lock">{when(r.at)}</span>,
              channel: (
                <>
                  {CHANNEL[r.kind] ?? r.kind}
                  <div className="lock">{r.title}</div>
                </>
              ),
              what: <Said row={r} facts={r.ref_id ? factsOf.get(r.ref_id) : undefined} clientId={clientId} canRetry={canRetry} />,
              who: <span className="lock">{said(r)}</span>,
            },
          }))}
          empty={`Nothing said to ${clientName.split(" ")[0] || "this client"} on this channel yet.`}
        />
      </div>
    </section>
  );
}

/** What was said, and what became of it. */
function Said({
  row,
  facts,
  clientId,
  canRetry,
}: {
  row: TimelineRow;
  facts: TextFacts | undefined;
  clientId: string;
  canRetry: boolean;
}) {
  const state = facts ? statusOf({ ...facts, kind: facts.kind ?? "" }) : null;
  return (
    <>
      {row.detail ? row.detail : <span className="lock">nothing written down</span>}
      {/* The provider's own URL, so the picture keeps their retention and
          there is not a second copy of a client's photograph here. */}
      {facts?.media_url && (
        <div style={{ marginTop: 4 }}>
          <a href={facts.media_url} target="_blank" rel="noopener noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={facts.media_url}
              alt="Picture sent with this text"
              style={{ maxWidth: 180, maxHeight: 180, borderRadius: "var(--radius)" }}
            />
          </a>
        </div>
      )}
      {(state === "Failed" || state === "Not delivered") && (
        <div style={{ fontSize: "var(--text-sm)", color: "var(--bad)" }}>
          {state === "Failed" ? "refused" : "not delivered"} — {facts?.error || "no status received from GHL"}
          {canRetry && facts && !facts.provider_message_id && <RetryText id={facts.id} clientId={clientId} />}
        </div>
      )}
      {state === "Queued" && <span className="lock"> · sending…</span>}
      {/* The provider says the phone has it, which is a stronger thing than
          the provider accepting it (0286). */}
      {state === "Delivered" && <span className="lock"> · delivered</span>}
      {facts?.kind === "Reminder" && <span className="lock"> · appointment reminder</span>}
    </>
  );
}
