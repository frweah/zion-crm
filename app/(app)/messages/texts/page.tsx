import Link from "next/link";
import { requireStaff } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { fmtStamp, CAN_EDIT_CLIENTS } from "@/lib/constants";
import { lastLine } from "@/lib/text-rows";
import { PageHead } from "../../page-head";
import { DataTable } from "../../data-table";
import { AssignForm, UnmatchedActions, NotSpam } from "./inbox-forms";
import { WebThread, type WebMessage } from "./web-thread";
import { ClientCard, StrangerCard } from "./client-card";

/**
 * The inbox (Messaging brief, A and C).
 *
 * Every conversation the practice has with somebody outside it: texts both
 * ways, and chats started on the website. Who it is with, what was last said,
 * who is looking after it, and how much of it you have not read.
 *
 * A message from somebody nobody knows - a number or a name off the website -
 * sits at the top until somebody says whose it is, starts a referral, or
 * marks it spam. None of them is ever dropped.
 *
 * A text is answered on the client's record, where consent and the sending
 * hours are checked. A website chat is answered here, because the person on
 * the other end may not be anybody the practice knows yet.
 */
const VIEWS = [
  { key: "open", label: "All open" },
  { key: "mine", label: "Mine" },
  { key: "web", label: "Website" },
  { key: "texts", label: "Texts" },
  { key: "portal", label: "Portal" },
  { key: "unmatched", label: "Unmatched" },
  { key: "spam", label: "Spam" },
] as const;

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ show?: string; c?: string; tab?: string }> }) {
  const me = await requireStaff();
  const { show: rawShow, c: openId, tab } = await searchParams;
  // Inbox → Texts and Inbox → Website chat are this screen, shown two ways
  // (21 Sept 2026). The finer views below still narrow either.
  const asked = rawShow ?? (tab === "web" ? "web" : tab === "texts" ? "texts" : undefined);
  const show = VIEWS.some((v) => v.key === asked) ? asked! : "open";
  const canWork = CAN_EDIT_CLIENTS.includes(me.role);

  const supabase = await createClient();
  const [{ data: rows }, { data: staff }, { data: clients }] = await Promise.all([
    supabase.rpc("message_inbox", { p_show: show }),
    supabase.from("staff").select("id, name").eq("active", true).eq("is_system", false).order("name"),
    supabase.from("clients").select("id, name").neq("status", "Closed").order("name"),
  ]);

  const inbox = rows ?? [];
  const unmatched = inbox.filter((r) => r.unmatched).length;
  const staffList = staff ?? [];
  const clientList = clients ?? [];

  // The one open website chat, if a row was clicked into.
  const open = openId
    ? inbox.find((r) => r.conversation_id === openId && (r.kind === "web" || r.kind === "portal"))
    : undefined;
  const isPortal = open?.kind === "portal";
  const [{ data: thread }, { data: visitorRow }] = open
    ? await Promise.all([
        supabase
          .from("messages")
          .select("id, seq, sender_kind, sender_label, body, created_at")
          .eq("conversation_id", openId!)
          .order("seq", { ascending: true })
          .limit(200),
        isPortal
          ? Promise.resolve({ data: null })
          : supabase.from("web_chats").select("visitor_name, contact, consent_text, consent_at").eq("conversation_id", openId!).maybeSingle(),
      ])
    : [{ data: null }, { data: null }];

  return (
    <>
      <PageHead
        title="Texts &amp; web"
        context="Every conversation with somebody outside the practice, and what has not been answered"
        actions={
          <Link className="btn ghost" href="/messages" style={{ textDecoration: "none" }}>
            Staff messages
          </Link>
        }
      />

      <div className="row2 no-print" style={{ justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
        <div className="segmented" role="group" aria-label="Which conversations">
          {VIEWS.map((v) => (
            <Link key={v.key} href={`/messages/texts?show=${v.key}`} className={v.key === show ? "on" : undefined}>
              {v.label}
              {v.key === "unmatched" && unmatched > 0 && show !== "unmatched" ? ` (${unmatched})` : ""}
            </Link>
          ))}
        </div>
      </div>

      {open && (
        <section
          className="card"
          style={{ marginBottom: 14 }}
          aria-label={isPortal ? `Portal messages with ${open.who}` : `Website chat with ${visitorRow?.visitor_name ?? "a visitor"}`}
        >
          <div className="row2" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
            <div>
              <h2 className="h2" style={{ margin: 0 }}>
                {isPortal ? open.who : (visitorRow?.visitor_name ?? "A visitor")}{" "}
                <span className="chip">{isPortal ? "portal" : "website"}</span>
              </h2>
              <p className="lock" style={{ margin: "2px 0 0" }}>
                {isPortal ? "Client portal" : visitorRow?.contact}
                {open.client_id && (
                  <>
                    {" · "}
                    <Link href={`/clients/${open.client_id}`}>{open.client_name}</Link>
                  </>
                )}
              </p>
            </div>
            <Link className="btn ghost" href={`/messages/texts?show=${show}`} style={{ textDecoration: "none", padding: "2px 10px" }}>
              Close
            </Link>
          </div>

          {/* Two panes on a desk (Design language, §2): the thread, and who
              is asking. Answering means knowing who that is, and the thing
              lost on a trip to their record and back is the half-written
              reply. One column on a phone, thread first. */}
          <div className="two-pane">
            <div>
              <WebThread
                kind={isPortal ? "portal" : "web"}
                conversationId={openId!}
                visitor={isPortal ? (open.who ?? "The client") : (visitorRow?.visitor_name ?? "The visitor")}
                messages={(thread ?? []) as WebMessage[]}
                canAnswer={canWork}
              />
            </div>
            {open.client_id ? (
              <ClientCard clientId={open.client_id} />
            ) : (
              <StrangerCard
                who={visitorRow?.visitor_name ?? open.who ?? "Unknown number"}
                conversationId={openId!}
              />
            )}
          </div>

          <p className="lock" style={{ marginTop: 10, marginBottom: 0 }}>
            {isPortal
              ? "They are told something is waiting, never what. One alert an hour at most."
              : visitorRow?.consent_at
              ? `They agreed on ${fmtStamp(visitorRow.consent_at)}: “${visitorRow.consent_text}”`
              : "No consent recorded with this conversation."}{" "}
            {!isPortal && "Agreeing to be contacted here is not agreeing to be texted - that is still recorded on their record."}
          </p>
        </section>
      )}

      <div className="card" style={{ padding: 0 }}>
        <DataTable
          label="conversations"
          sortBy
          pageSize={50}
          columns={[
            { key: "who", label: "Who" },
            { key: "last", label: "Last message" },
            { key: "when", label: "When" },
            { key: "assigned", label: "Assigned", sortable: false },
            { key: "do", label: "", sortable: false },
          ]}
          rows={inbox.map((r) => ({
            key: r.conversation_id!,
            cells: {
              who: (
                <>
                  {r.client_id ? (
                    <Link href={`/clients/${r.client_id}?tab=messages`} style={{ color: "var(--teal)" }}>
                      <b>{r.client_name}</b>
                    </Link>
                  ) : (
                    <b>{r.who || "(no contact)"}</b>
                  )}
                  <div className="lock">
                    <span className="chip">{r.kind === "web" ? "Website" : r.kind === "portal" ? "Portal" : "Text"}</span>{" "}
                    {r.client_id ? r.who : "Not matched to anybody"}
                    {(r.unread ?? 0) > 0 && (
                      <>
                        {" "}
                        <span className="chip gold">{r.unread} unread</span>
                      </>
                    )}
                    {r.kind === "sms" && r.client_id && !r.can_text && (
                      <>
                        {" "}
                        <span className="chip bad">Cannot text</span>
                      </>
                    )}
                    {r.spam && (
                      <>
                        {" "}
                        <span className="chip">Spam</span>
                      </>
                    )}
                  </div>
                </>
              ),
              last: <LastSaid row={r} them={r.client_name ?? r.who ?? ""} />,
              when: <span style={{ whiteSpace: "nowrap" }}>{r.last_message_at ? fmtStamp(r.last_message_at) : ""}</span>,
              assigned: canWork ? (
                <AssignForm conversationId={r.conversation_id!} assignedTo={r.assigned_staff_id} staff={staffList} />
              ) : (
                (r.assigned_name ?? "—")
              ),
              do: (
                <div className="row2" style={{ gap: 6, flexWrap: "wrap" }}>
                  {(r.kind === "web" || r.kind === "portal") && (
                    <Link
                      className="btn ghost"
                      href={`/messages/texts?show=${show}&c=${r.conversation_id}`}
                      style={{ textDecoration: "none", padding: "2px 10px" }}
                    >
                      {r.conversation_id === openId ? "Open" : "Answer"}
                    </Link>
                  )}
                  {!canWork ? null : r.spam ? (
                    <NotSpam conversationId={r.conversation_id!} />
                  ) : r.unmatched ? (
                    <UnmatchedActions conversationId={r.conversation_id!} clients={clientList} />
                  ) : r.kind === "sms" ? (
                    <Link
                      className="btn ghost"
                      href={`/clients/${r.client_id}?tab=messages`}
                      style={{ textDecoration: "none", padding: "2px 10px" }}
                    >
                      Open thread
                    </Link>
                  ) : null}
                </div>
              ),
            },
            sort: {
              who: r.client_name ?? r.who ?? "",
              last: r.last_body ?? "",
              when: r.last_message_at ?? "",
            },
            text: `${r.client_name ?? ""} ${r.who ?? ""} ${r.last_body ?? ""} ${r.last_sender ?? ""} ${
              r.last_sender_kind === "client" || r.last_sender_kind === "visitor" ? "in incoming" : "out outgoing"
            } ${r.assigned_name ?? ""} ${r.kind === "web" ? "website chat" : r.kind === "portal" ? "portal" : "text"}`,
          }))}
          empty={
            show === "unmatched"
              ? "Everybody who has written in is somebody's."
              : show === "spam"
                ? "Nothing marked spam."
                : show === "mine"
                  ? "No conversation is assigned to you."
                  : show === "web"
                    ? "Nobody has chatted on the website yet."
                    : show === "portal"
                      ? "No portal messages yet."
                    : "Nothing yet."
          }
        />
      </div>

      <p className="lock" style={{ marginTop: 12 }}>
        Texts go out between 8am and 9pm, to clients who agreed.
      </p>
    </>
  );
}

/**
 * What was last said, and who said it (1a, 1b, 1c).
 *
 * A row used to carry the words alone, so "can you send that again" read the
 * same whether the client had asked for it or the practice had offered. The
 * direction and the name come from `lastLine`, which the client's Communication
 * uses as well.
 */
function LastSaid({
  row,
  them,
}: {
  row: {
    last_sender_kind: string | null;
    last_sender: string | null;
    last_body: string | null;
    last_status: string | null;
    last_media_url: string | null;
    last_media_type: string | null;
  };
  them: string;
}) {
  const { direction, who, words } = lastLine(
    {
      sender_kind: row.last_sender_kind,
      sender: row.last_sender,
      body: row.last_body,
      media_url: row.last_media_url,
    },
    them,
  );
  const picture = row.last_media_url && (row.last_media_type ?? "").startsWith("image/");

  return (
    <div className="row2" style={{ gap: 8, alignItems: "flex-start" }}>
      {picture && (
        // The provider's copy, not ours (0281). A thumbnail that does not load
        // leaves the words, which is why the words say "a picture".
        <a href={row.last_media_url!} target="_blank" rel="noopener noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={row.last_media_url!}
            alt="Picture sent with the text"
            style={{ width: 38, height: 38, objectFit: "cover", borderRadius: 4, display: "block" }}
          />
        </a>
      )}
      <div>
        <span className="chip">{direction}</span> <span className="lock">{who}</span>
        <div className="lock">{words}</div>
        {row.last_status === "failed" && <span className="chip bad">Not delivered</span>}
      </div>
    </div>
  );
}
