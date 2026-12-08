import Link from "next/link";
import { can, ROLE_LABEL, tilesThatLand, BILLING_AUTHORIZATIONS } from "@/lib/roles";
import { requireStaff } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { refreshAlertsIfStale, getAlerts } from "@/lib/alerts";
import { today, CAN_LOG_HOURS, money , PRACTICE_TZ } from "@/lib/constants";
import { myMailAccess } from "@/lib/mail-access";
import { isLive } from "@/lib/billing";
import { listCalendar, type CalendarItem } from "@/lib/calendar-view";
import { clientNoFromSubject } from "@/lib/graph";
import { practiceWallToDate, dateToPracticeWall } from "@/lib/practice-time";
import { DashboardTask } from "./dashboard-task";
import { HomeTiles } from "./home-tiles";
import { OwnerView } from "./owner-view";
import type { OwnerCounts } from "@/lib/owner-view";
import type { Role } from "@/lib/roles";
import { MicrosoftCard } from "./microsoft-card";
import { hasScope, ONLINE_MEETING_SCOPE } from "@/lib/microsoft";
import { WorkTimer } from "../hours/work-timer";
import { byKind, kindCount, kindWord, worstFirst, type NextStep } from "@/lib/next-steps";
import { PageHead } from "../page-head";
import { mailWaiting } from "../inbox-mail";
import { markConversationRead, snoozeAlert } from "./day-actions";
import { loadCaseload } from "@/lib/caseload";
import { CaseloadSummary } from "../caseload-summary";
import { lastLine } from "@/lib/text-rows";

/**
 * The dashboard: the person's day, top to bottom (owner, 21 Sept 2026).
 *
 *   The work session, started and ended here, with today's total.
 *   What is waiting for their reply - texts, chat and mail - oldest first.
 *   Their tasks due today and overdue.
 *   Today's appointments.
 *   Their clients with something due today.
 *   The alerts.
 *   And for Admin, below the day, the business counters.
 *
 * Every line carries its action beside it, so most of a morning's small
 * things are done from here without opening the screen behind them. Each list
 * says so, quietly, when it has nothing in it.
 */


/** A date as a line wants it, in the practice's own time zone. */
const fmtDay = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: PRACTICE_TZ,
    day: "numeric",
    month: "short",
  });

const hm = (wall: string) => {
  const [h, m] = wall.slice(11, 16).split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};
const ago = (iso: string) => {
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (mins < 60) return `${mins} min`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.round(hours / 24)} days`;
};

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ microsoft?: string; detail?: string }>;
}) {
  const me = await requireStaff();
  const supabase = await createClient();
  const day = today();
  const logsHours = CAN_LOG_HOURS.includes(me.role) || can(me, "billing", "edit");
  const hasCaseload = ["Admin", "Job Search", "Reports"].includes(me.role);
  const isAdmin = me.role === "Admin";
  const canBill = can(me, "billing", "edit");

  const dayStart = practiceWallToDate(`${day}T00:00`)!;
  const dayEnd = new Date(dayStart.getTime() + 86400000);

  const [
    alerts,
    runResult,
    clientsResult,
    categoriesResult,
    checklistResult,
    msConnectionResult,
    msStateResult,
    timerResult,
    summaryResult,
    chatUnread,
    outside,
    mail,
    tasksResult,
    eventsResult,
    snoozesResult,
    access,
  ] = await Promise.all([
    getAlerts(),
    supabase.from("job_runs").select("last_run_at").eq("job", "notifications").maybeSingle(),
    supabase.from("clients").select("id, name, client_no, status, assigned_staff_id, billing_staff_id, stage").order("name"),
    supabase.rpc("work_categories_for", { p_role: me.role }),
    supabase
      .from("staff_checklist")
      .select("task_id, label, detail, auto_key, auto_done, done_on, required, phase")
      .eq("staff_id", me.id)
      .eq("phase", "Onboarding")
      .eq("required", true)
      .order("sort_order"),
    supabase
      .from("microsoft_connections")
      .select("microsoft_email, display_name, connected_at, last_error, scopes")
      .eq("staff_id", me.id)
      .maybeSingle(),
    supabase.from("microsoft_sync_state").select("last_run_at, mail_logged, events_pulled, last_error").eq("staff_id", me.id).maybeSingle(),
    supabase.from("work_session_timers").select("started_at").maybeSingle(),
    supabase.from("my_hours_summary").select("today_hours").eq("staff_id", me.id).maybeSingle(),
    supabase.rpc("my_unread"),
    supabase.rpc("message_inbox", { p_show: "open" }),
    mailWaiting(5),
    // My tasks: due today or before, open. Everybody's are on My work → Tasks.
    supabase
      .from("tasks")
      .select("id, title, due, client_id")
      .eq("assigned_staff_id", me.id)
      .eq("status", "Open")
      .lte("due", day)
      .order("due"),
    supabase
      .from("calendar_events")
      .select("id, client_id, kind, title, starts_at, ends_at, location, outlook_event_id")
      .eq("staff_id", me.id)
      .gte("starts_at", dayStart.toISOString())
      .lt("starts_at", dayEnd.toISOString()),
    supabase.from("staff_alert_snoozes").select("notification_id, until").gte("until", day),
    myMailAccess(),
  ]);
  const caseload = await loadCaseload(supabase, me);

  // Who a task can be handed to. Only Admin is offered the list, so only
  // Admin's dashboard pays for the query.
  const { data: colleaguesRows } = isAdmin
    ? await supabase.from("staff").select("id, name").eq("active", true).eq("is_system", false).order("name")
    : { data: [] as { id: string; name: string }[] };
  const colleagues = colleaguesRows ?? [];

  /**
   * Work reported at the end of a day and never written to the record.
   *
   * The reporting rebuild stops reading end-of-day contact-log entries as
   * narrative - four fifths of that log is one staff member's end-of-day
   * report, and reading it is how November's monthly reports came to tell
   * counselors about document uploads and invoice submissions. 238 of
   * November's 272 entries have a note for the same client within two days,
   * so dropping them loses nothing.
   *
   * The other 34 are a logging gap, and they are here rather than nowhere:
   * something was reported at the end of a day and never reached the client's
   * record. Discarding them quietly is how real work disappears.
   *
   * Somebody's own, unless they are Admin. The point of the line is that the
   * person who wrote the entry can write the note, and a list of everybody's
   * is a list nobody owns.
   */
  const gapsFrom = (() => {
    const d = new Date(`${day}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 45);
    return d.toISOString().slice(0, 10);
  })();
  const gapQuery = supabase
    .from("end_of_day_without_note")
    .select("client_id, client_name, date, entries")
    .gte("date", gapsFrom)
    .order("date", { ascending: false })
    .limit(40);
  const { data: gapRows } = await (isAdmin ? gapQuery : gapQuery.eq("staff_id", me.id));
  const noteGaps = gapRows ?? [];

  refreshAlertsIfStale(runResult.data?.last_run_at);

  const clients = clientsResult.data ?? [];
  const clientById = new Map(clients.map((c) => [c.id, c]));
  const clientByNo = new Map(clients.filter((c) => c.client_no !== null).map((c) => [Number(c.client_no), c]));

  // ── waiting for a reply ─────────────────────────────────────
  const isId = (v: string | null | undefined): v is string => typeof v === "string" && v.length > 0;
  const chatIds = (chatUnread.data ?? []).filter((r) => (r.unread ?? 0) > 0).map((r) => r.conversation_id).filter(isId);
  // A message about somebody else's client is not this person's to answer,
  // and a list of them is a list somebody scrolls past (owner, 30 Sept 2026).
  // Mine is: a client I work or bill, a conversation assigned to me, or one
  // assigned to nobody - which includes every unknown number, because those
  // belong to whoever picks them up.
  const myClientIds = new Set(
    clients.filter((c) => c.assigned_staff_id === me.id || c.billing_staff_id === me.id).map((c) => c.id),
  );
  const isMine = (r: { client_id?: string | null; assigned_staff_id?: string | null }) =>
    r.assigned_staff_id === me.id || (isId(r.client_id) ? myClientIds.has(r.client_id) : !r.assigned_staff_id);

  const allOutside = (outside.data ?? [])
    .filter((r) => (r.unread ?? 0) > 0 && (isAdmin || !r.assigned_staff_id || r.assigned_staff_id === me.id))
    .flatMap((r) => (isId(r.conversation_id) ? [{ ...r, conversation_id: r.conversation_id }] : []));
  const outsideRows = allOutside.filter(isMine);
  // Admin can see everybody's, and is told how many rather than shown them:
  // the practice's whole unanswered pile on one person's morning screen is
  // how a dashboard stops being read.
  const elsewhere = allOutside.length - outsideRows.length;
  const convIds = [...chatIds, ...outsideRows.map((r) => r.conversation_id)];
  const { data: convs } = convIds.length
    ? await supabase.from("conversations").select("id, title, last_seq, last_message_at").in("id", convIds)
    : { data: [] as { id: string; title: string; last_seq: number; last_message_at: string | null }[] };
  const convById = new Map((convs ?? []).map((c) => [c.id, c]));
  const { data: lastChat } = chatIds.length
    ? await supabase
        .from("messages")
        .select("conversation_id, seq, sender_label, body")
        .in("conversation_id", chatIds)
        .is("removed_at", null)
        .order("seq", { ascending: false })
        .limit(chatIds.length * 3)
    : { data: [] as { conversation_id: string; seq: number; sender_label: string; body: string }[] };
  const latestChat = new Map<string, { sender_label: string; body: string }>();
  for (const m of lastChat ?? []) if (!latestChat.has(m.conversation_id)) latestChat.set(m.conversation_id, m);

  type Waiting = {
    key: string;
    kind: "Text" | "Website" | "Chat" | "Mail";
    who: string;
    what: string;
    since: string;
    open: string;
    openLabel: string;
    read?: { conversationId: string; seq: number };
    /** A text from a number on nobody's record: there is nobody to reply to yet. */
    unknown?: { conversationId: string };
  };
  const waiting: Waiting[] = [
    ...chatIds.map((id) => {
      const c = convById.get(id);
      const last = latestChat.get(id);
      return {
        key: `chat-${id}`,
        kind: "Chat" as const,
        who: last?.sender_label || c?.title || "A colleague",
        what: (last?.body ?? "").slice(0, 120),
        since: c?.last_message_at ?? new Date().toISOString(),
        open: `/messages?c=${id}`,
        openLabel: "Reply",
        read: c ? { conversationId: id, seq: c.last_seq } : undefined,
      };
    }),
    ...outsideRows.map((r) => {
      const c = convById.get(r.conversation_id);
      const web = r.kind === "web";
      // Nobody knows whose this is yet, so "Reply" is the wrong thing to
      // offer: the work is to find out who is texting (owner, 30 Sept 2026).
      const unknownNumber = !web && !isId(r.client_id);
      return {
        key: `${r.kind}-${r.conversation_id}`,
        kind: web ? ("Website" as const) : ("Text" as const),
        who: r.client_name || r.who || (web ? "A visitor" : "Unknown number"),
        unknown: unknownNumber ? { conversationId: r.conversation_id } : undefined,
        // Which way the last message went, and who said it (1a). The unread
        // count is of messages from them, and the last word in the thread can
        // still be the practice's - so "unanswered" does not say which this
        // is, and a picture with no words in it showed as an empty line.
        what: (() => {
          const { direction, who, words } = lastLine(
            {
              sender_kind: r.last_sender_kind,
              sender: r.last_sender,
              body: r.last_body,
              media_url: r.last_media_url,
            },
            r.client_name || r.who || (web ? "a visitor" : "an unknown number"),
          );
          return `${direction === "In" ? "In" : `Out, ${who}`} · ${words}`.slice(0, 160);
        })(),
        since: r.last_message_at ?? new Date().toISOString(),
        // A text is answered on the client's record, where consent and the
        // sending hours are checked; a website chat where it arrives.
        open: web || !r.client_id ? `/messages/texts?tab=${web ? "web" : "texts"}&c=${r.conversation_id}` : `/clients/${r.client_id}?tab=messages`,
        openLabel: "Reply",
        read: c ? { conversationId: r.conversation_id, seq: c.last_seq } : undefined,
      };
    }),
    ...(mail.connected
      ? mail.oldest.map((m) => ({
          key: `mail-${m.id}`,
          kind: "Mail" as const,
          who: m.from || "(no sender)",
          what: m.subject,
          since: m.receivedAt,
          open: `/mail?id=${encodeURIComponent(m.id)}`,
          openLabel: "Open",
        }))
      : []),
  ].sort((a, b) => a.since.localeCompare(b.since));
  const mailMore = mail.connected ? Math.max(0, mail.count - mail.oldest.length) : 0;

  // ── today's appointments ────────────────────────────────────
  const rows = eventsResult.data ?? [];
  const outlook: CalendarItem[] = access.ok
    ? await listCalendar(access.token, dayStart, dayEnd).catch(() => [] as CalendarItem[])
    : [];
  const rowByOutlook = new Map(rows.filter((r) => r.outlook_event_id).map((r) => [r.outlook_event_id!, r]));
  const seen = new Set<string>();
  const appointments = outlook
    .filter((e) => !e.isCancelled)
    .map((e) => {
      const row = rowByOutlook.get(e.id);
      if (row) seen.add(row.id);
      const tagged = clientNoFromSubject(e.subject);
      const clientId = row?.client_id ?? (tagged !== null ? (clientByNo.get(tagged)?.id ?? null) : null);
      return { key: e.id, title: e.subject, start: e.start, end: e.end, allDay: e.isAllDay, location: e.location, clientId, webLink: e.webLink };
    });
  for (const r of rows) {
    if (seen.has(r.id) || (r.outlook_event_id && outlook.length > 0)) continue;
    appointments.push({
      key: r.id,
      title: r.title,
      start: dateToPracticeWall(new Date(r.starts_at)) + ":00",
      end: dateToPracticeWall(new Date(r.ends_at)) + ":00",
      allDay: false,
      location: r.location,
      clientId: r.client_id,
      webLink: "",
    });
  }
  appointments.sort((a, b) => a.start.localeCompare(b.start));
  const nowWall = dateToPracticeWall(new Date());

  // ── my clients today ────────────────────────────────────────
  // Either assignment makes a client theirs (0121).
  const mine = hasCaseload
    ? clients.filter((c) => c.status === "Active" && (c.assigned_staff_id === me.id || c.billing_staff_id === me.id))
    : [];
  // One call for the whole caseload, not one per client.
  //
  // This was `Promise.all(mine.map(... rpc("client_next_actions") ...))`, which
  // opened a connection per client: sixty clients meant sixty concurrent
  // questions from a single page load. On 14 Oct 2026 that path was asked
  // 1,278 times in five minutes and took the database's p95 from 800ms to 58
  // seconds, and the site answered 504s. The engine answers for a whole
  // caseload in one call, which is what the per-client version was replaced
  // by in 0189 and what scope 'person' is for (0405).
  const { data: dueRows } = await supabase.rpc("next_steps", {
    p_scope: "person",
    p_person: me.id,
    p_client: null,
  });
  const byClient = new Map<string, NextStep[]>();
  /**
   * The person's own work that is nobody's client.
   *
   * The engine has answered with these since 0405 - an open task with no
   * client on it, and since 0430 the document queue - and this page threw
   * every one of them away on the next line, because it was written to group
   * rows by client and a row with no client has no group. Margaret's queue
   * item would have been dropped the day it was added.
   */
  const notAboutAClient: NextStep[] = [];
  for (const row of (dueRows ?? []) as NextStep[]) {
    if (!row.client_id) {
      notAboutAClient.push(row);
      continue;
    }
    const list = byClient.get(row.client_id);
    if (list) list.push(row);
    else byClient.set(row.client_id, [row]);
  }
  const due = mine.map((c) => ({ client: c, items: byClient.get(c.id) ?? [] }));
  const clientsDue = due
    .filter((d) => d.items.length > 0)
    .map((d) => ({ ...d, items: worstFirst(d.items) }))
    .sort((a, b) => (a.items[0]?.severity ?? 9) - (b.items[0]?.severity ?? 9));

  // ── alerts, less the ones put aside ─────────────────────────
  const snoozed = new Set((snoozesResult.data ?? []).map((s) => s.notification_id));
  const shownAlerts = alerts.filter((a) => !snoozed.has(a.id));

  /**
   * The billing tile: one number (§13.15).
   *
   * "Authorizations needing action today, opening the working list." One
   * number, not four, and not money - money figures are Admin's (§13.16), and
   * a count of work is not a money figure.
   *
   * From billing_overview since 9 November 2026, which is the function the
   * Billing landing page reads. The same answer as before - the overview asks
   * billing_needs_action for this figure - but the owner's rule that the tile
   * and the screen it opens read one view is now true of the code rather than
   * of two functions that happen to agree.
   */
  const billingOverview = canBill ? (await supabase.rpc("billing_overview")).data : null;
  const billingRow = (Array.isArray(billingOverview) ? billingOverview[0] : billingOverview) as
    | { needs_attention: number | null; to_bill: number | null; to_bill_count: number | null; overdue_count: number | null }
    | null;
  const billingNeedsAction = canBill ? Number(billingRow?.needs_attention ?? 0) : null;

  // ── Admin's business counters ───────────────────────────────
  let business: {
    needs: { kind: string; n: number; worst: number }[];
    unbilled: number;
    outstanding: number;
    receivedMonth: number;
    // The invoice ledger's own figures (0306). What was sent this month, and
    // what is unanswered past thirty days.
    invoicedMonth: number;
    overdue: number;
    overdueCount: number;
    // What the practice owes, from the other side of the books (E3).
    dueThisWeek: number;
    dueThisWeekLate: number;
    owed: number;
  } | null = null;
  if (isAdmin) {
    const week = new Date(day + "T00:00:00Z");
    week.setUTCDate(week.getUTCDate() + 7);
    const [needs, { data: econ }, { data: paid }, { data: due }, { data: aging }, { data: ledger }] = await Promise.all([
      supabase.rpc("next_steps", { p_scope: "owner", p_person: null, p_client: null }),
      supabase.from("authorization_economics").select("status, unbilled, outstanding"),
      supabase.from("billed_work").select("paid_amount").eq("paid", true).gte("paid_on", `${day.slice(0, 7)}-01`),
      supabase.rpc("bills_due_by", { p_by: week.toISOString().slice(0, 10) }),
      supabase.rpc("ledger_ap_aging", { p_as_of: day }),
      supabase
        .from("invoice_month")
        .select("invoiced_this_month, paid_this_month, outstanding, overdue, overdue_invoices")
        .maybeSingle(),
    ]);
    const n = (v: unknown) => Number(v ?? 0);
    const bills = (due ?? []) as { amount: number; late: boolean }[];
    business = {
      needs: byKind((needs.data ?? []) as NextStep[]),
      unbilled: (econ ?? []).filter((e) => isLive(e.status ?? "")).reduce((s, e) => s + n(e.unbilled), 0),
      /**
       * Outstanding, from the ledger rather than from the rates.
       *
       * This used to be the sum of authorization_economics.outstanding, which
       * values an hourly authorization at the hours logged against it. On 6
       * November that was $810 short of the invoices, because two
       * authorizations were invoiced for hours that exist on the USOR forms
       * and were never logged here. The invoice says what was sent; a rate
       * only says what it would have come to.
       */
      outstanding: n(ledger?.outstanding),
      invoicedMonth: n(ledger?.invoiced_this_month),
      overdue: n(ledger?.overdue),
      overdueCount: n(ledger?.overdue_invoices),
      receivedMonth: (paid ?? []).reduce((s, i) => s + n(i.paid_amount), 0),
      dueThisWeek: bills.reduce((s, b) => s + n(b.amount), 0),
      dueThisWeekLate: bills.filter((b) => b.late).length,
      owed: ((aging ?? []) as { amount: number }[]).reduce((s, a) => s + n(a.amount), 0),
    };
  }

  const msParams = await searchParams;
  const outstandingSetup = (checklistResult.data ?? []).filter((r) => !(r.auto_key ? r.auto_done === true : r.done_on !== null));
  const connection = msConnectionResult.data;
  const msState = msStateResult.data;
  const microsoft = (
    <MicrosoftCard
      teamsReady={hasScope(connection?.scopes ?? "", ONLINE_MEETING_SCOPE)}
      connection={connection}
      notice={msParams.microsoft ?? null}
      detail={msParams.detail ?? null}
      lastRun={msState?.last_run_at ?? null}
      lastResult={msState ? { mail_logged: msState.mail_logged, events_pulled: msState.events_pulled, last_error: msState.last_error } : null}
    />
  );
  // Outlook that needs somebody's hand goes to the top; one that is working
  // sits at the foot of the page, out of the day's way.
  const microsoftNeedsAction = !connection || Boolean(connection.last_error) || Boolean(msParams.microsoft);
  const tasks = tasksResult.data ?? [];

  /*
   * Home as the owner's view (C6), read only for the owner.
   *
   * A second round trip rather than six more entries in the big Promise.all
   * above, because five of the six are no use to anybody but Admin and the
   * sixth is a count. Each number comes from the function the board it links
   * to already uses, so Home and that board cannot give different answers —
   * which is the whole point of the screen.
   */
  const isOwner = me.role === "Admin";
  let ownerCounts: OwnerCounts | null = null;
  let ownerMonth = { invoiced: 0, paid: 0 };
  let ownerStaff: { name: string; role: Role }[] = [];
  if (isOwner) {
    // No warrant read here: warrants live on Admin → Warrants and nowhere
    // else (14 November 2026), which check-warrants-stay enforces by path.
    const [overview, reportRowsResult, threadsResult, stageResult, staffList] =
      await Promise.all([
        supabase.rpc("billing_overview"),
        supabase.rpc("report_board_rows", { p_period: null }),
        supabase.rpc("client_threads_board", {}),
        supabase
          .from("client_stage_requests")
          .select("id", { count: "exact", head: true })
          .eq("outcome", "Waiting"),
        supabase.from("staff").select("name, role").eq("active", true).eq("is_system", false).order("name"),
      ]);

    const o = ((overview.data ?? []) as Record<string, unknown>[])[0] ?? {};
    const reportRows = (reportRowsResult.data ?? []) as { status: string | null; period: string | null }[];
    const period = reportRows.find((r) => r.period)?.period ?? null;

    ownerCounts = {
      toBill: Number(o.to_bill ?? 0),
      overdue: Number(o.overdue_count ?? 0),
      // Not 'Sent' is the board's own reading of unsent: written, signed or
      // never started, it has not gone to the counselor.
      reportsNotSent: reportRows.filter((r) => r.status !== "Sent").length,
      reportsPeriod: period
        ? new Date(`${period}T12:00:00`).toLocaleDateString("en-US", { timeZone: PRACTICE_TZ, month: "long" })
        : "This month",
      quiet: ((threadsResult.data ?? []) as { grp: string | null }[]).filter((r) => r.grp === "quiet").length,
      stageRequests: stageResult.count ?? 0,
    };
    ownerMonth = {
      invoiced: Number(o.submitted_this_month ?? 0),
      paid: Number(o.paid_this_month ?? 0),
    };
    ownerStaff = (staffList.data ?? []) as { name: string; role: Role }[];
  }

  return (
    <>
      {/* The date, because "Today" on a screen somebody left open yesterday
          is not a heading, it is a claim (owner, 30 Sept 2026). */}
      <PageHead
        title={`Today · ${new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { timeZone: PRACTICE_TZ,
          weekday: "long",
          month: "long",
          day: "numeric",
        })}`}
        context={`${ROLE_LABEL[me.role]} · ${me.name}`}
      />

      {microsoftNeedsAction && microsoft}

      {outstandingSetup.length > 0 && (
        <div className="card day-section">
          <h3>Still to do</h3>
          <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>
            {outstandingSetup.map((r) => (
              <li key={r.task_id} style={{ fontSize: "var(--text-md)", marginBottom: 4 }}>
                {r.label}
                {r.detail && <div className="lock">{r.detail}</div>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* ── the tiles (Design language, §1) ──────────────────── */}
      {/* One number each, and a tap to the thing itself. What cannot be
          counted without being read is in the sections below, which is the
          "needs your attention" feed. */}
      {/* No tile sends anybody back to Home (inventory, 11 Nov 2026): one
          whose screen this person cannot open is not drawn, rather than drawn
          and bounced by the layout's gate. check-nav holds both halves. */}
      {isOwner && ownerCounts ? (
        <OwnerView counts={ownerCounts} month={ownerMonth} staff={ownerStaff} />
      ) : (
      <HomeTiles
        tiles={tilesThatLand(me, [
          {
            key: "clock",
            label: timerResult.data ? "Clocked in" : "Work session",
            value: timerResult.data ? "running" : `${Number(summaryResult.data?.today_hours ?? 0).toFixed(2)} h`,
            note: timerResult.data ? "since you started" : "logged today",
            href: "/hours",
            lead: true,
          },
          {
            key: "inbox",
            label: "Waiting for your reply",
            value: String(waiting.length + mailMore),
            note: "texts, chat and mail",
            href: "/mail",
            bad: waiting.length + mailMore > 0,
          },
          {
            key: "tasks",
            label: "Your tasks",
            value: String(tasks.length),
            note: "due today or overdue",
            href: "/tasks",
            bad: tasks.some((t) => t.due && t.due < day),
          },
          {
            key: "appointments",
            label: "Today's appointments",
            value: String(appointments.length),
            note: appointments.length === 1 ? "on your calendar" : "on your calendar",
            href: "/calendar",
          },
          {
            key: "clients",
            label: "My clients",
            value: String(caseload?.active ?? 0),
            note: caseload?.mineLabel ?? "active clients",
            href: "/my-clients",
          },
          {
            key: "alerts",
            label: "Notifications",
            value: String(shownAlerts.length),
            note: "raised by the practice",
            href: "/dashboard#day-alerts",
            bad: shownAlerts.some((a) => a.level === "bad"),
          },
        ])}
      />
      )}

      {/* ── the work session ─────────────────────────────────── */}
      {logsHours && (
        <section className="day-section" aria-labelledby="day-work">
          {/* One line: what it is, and today's figure. What it is *for*
              is said once, in the hint, and then never again - a sentence of
              explanation on a card somebody reads every morning is a sentence
              they stop seeing by the second week (owner, 30 Sept 2026). */}
          <h2 className="h2" id="day-work">
            Work session <span className="day-total">{Number(summaryResult.data?.today_hours ?? 0).toFixed(2)} h today</span>
          </h2>
          <WorkTimer running={timerResult.data ?? null} clients={clients.filter((c) => c.status === "Active")} categories={(categoriesResult.data ?? []).map((c) => ({ key: c.key!, label: c.label! }))} today={day} />
        </section>
      )}

      {/* ── today's appointments ─────────────────────────────── */}
      <section className="day-section" aria-labelledby="day-appts">
        <h2 className="h2" id="day-appts">
          Today&apos;s appointments
          <Link className="day-total" href="/calendar">
            The calendar
          </Link>
        </h2>
        {appointments.length === 0 ? (
          <p className="empty">
            Nothing on your calendar today{access.ok ? "" : " in the CRM - connect Outlook to see your whole day"}.
          </p>
        ) : (
          <ul className="day-list">
            {appointments.map((a) => {
              const client = a.clientId ? clientById.get(a.clientId) : null;
              const over = a.end <= nowWall;
              return (
                <li key={a.key} className={over ? "day-past" : undefined}>
                  <span className="day-when" style={{ minWidth: 72 }}>
                    {a.allDay ? "All day" : hm(a.start)}
                  </span>
                  <span className="day-main">
                    <b>{a.title}</b>
                    {a.location && <span className="lock"> · {a.location}</span>}
                  </span>
                  <span className="day-actions">
                    {client && (
                      <Link className="btn ghost" href={`/clients/${client.id}`}>
                        {client.name}
                      </Link>
                    )}
                    {client && over && (
                      <Link className="btn ghost" href={`/clients/${client.id}?tab=billing`}>
                        Log hours
                      </Link>
                    )}
                    {a.webLink && (
                      <a className="btn ghost" href={a.webLink} target="_blank" rel="noopener noreferrer">
                        Outlook
                      </a>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* ── notifications ────────────────────────────────────── */}
      <section className="day-section" aria-labelledby="day-alerts">
        <h2 className="h2" id="day-alerts">
          Notifications
        </h2>
        {shownAlerts.length === 0 ? (
          <p className="empty">
            No alerts{snoozed.size > 0 ? ` - ${snoozed.size} put aside until tomorrow` : ""}: no authorization short of hours or expiring, no
            invoice overdue, no counselor follow-up due.
          </p>
        ) : (
          <ul className="day-list">
            {shownAlerts.map((a) => (
              <li key={a.id}>
                <span className={"chip " + (a.level === "bad" ? "bad" : "warn")}>{a.level === "bad" ? "Now" : "Soon"}</span>
                <span className="day-main">{a.text}</span>
                <span className="day-actions">
                  {a.href && (
                    <Link className="btn ghost" href={a.href}>
                      Open
                    </Link>
                  )}
                  <form action={snoozeAlert}>
                    <input type="hidden" name="notification_id" value={a.id} />
                    <button className="btn ghost" type="submit" title="Out of your way until tomorrow. Nobody else's dashboard changes.">
                      Hide until tomorrow
                    </button>
                  </form>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ── waiting for a reply ──────────────────────────────── */}
      <section className="day-section" aria-labelledby="day-replies">
        <h2 className="h2" id="day-replies">
          Waiting for your reply{" "}
          {waiting.length + mailMore > 0 && <span className="chip warn">{waiting.length + mailMore}</span>}
          <span className="day-total">the number on Inbox</span>
        </h2>
        {isAdmin && elsewhere > 0 && (
          <p className="lock" style={{ margin: "0 0 10px" }}>
            {elsewhere} more {elsewhere === 1 ? "conversation is" : "conversations are"} waiting on other people.{" "}
            <Link className="row-link" href="/messages/texts?tab=texts">
              See all
            </Link>
          </p>
        )}
        {waiting.length === 0 ? (
          <p className="empty">
            Nothing is waiting for you: no unread text, chat or website message about your clients
            {mail.connected ? ", and no unread mail" : ""}.
            {!mail.connected && " Connect Outlook to see your mail here too."}
          </p>
        ) : (
          <ul className="day-list">
            {waiting.map((w) => (
              <li key={w.key}>
                <span className="chip">{w.kind}</span>
                <span className="day-main">
                  <b>{w.who}</b>
                  {w.unknown && <span className="lock"> · not on any record</span>}
                  {w.what && <span className="lock"> {w.what}</span>}
                </span>
                <span className="lock day-when">{ago(w.since)}</span>
                {/* One thing to do, and it looks like it; everything else
                    is a link. Identical grey buttons on a row make the person
                    choose before they can act (owner, 30 Sept 2026). */}
                <span className="day-actions">
                  {w.unknown ? (
                    <>
                      <Link className="btn gold" href={`/messages/texts?tab=texts&c=${w.unknown.conversationId}&do=match`}>
                        Match to client
                      </Link>
                      <Link className="row-link" href={`/messages/texts?tab=texts&c=${w.unknown.conversationId}&do=referral`}>
                        Create referral
                      </Link>
                      <Link className="row-link" href={`/messages/texts?tab=texts&c=${w.unknown.conversationId}&do=spam`}>
                        Spam
                      </Link>
                    </>
                  ) : (
                    <Link className="btn gold" href={w.open}>
                      {w.openLabel}
                    </Link>
                  )}
                  {w.read && (
                    <form action={markConversationRead}>
                      <input type="hidden" name="conversation_id" value={w.read.conversationId} />
                      <input type="hidden" name="seq" value={w.read.seq} />
                      <button className="row-link" type="submit">
                        Mark read
                      </button>
                    </form>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        {mailMore > 0 && (
          <p className="lock" style={{ margin: "8px 0 0" }}>
            And {mailMore} more unread in <Link href="/mail">Communication → Mail</Link>.
          </p>
        )}
      </section>

      {/* ── tasks ────────────────────────────────────────────── */}
      <section className="day-section" aria-labelledby="day-tasks">
        <h2 className="h2" id="day-tasks">
          Your tasks due today or overdue
        </h2>
        {tasks.length === 0 ? (
          <p className="empty">
            Nothing due today and nothing overdue — everything later is on{" "}
            {hasCaseload ? <Link href="/tasks">My work → Tasks</Link> : "your clients' records"}.
          </p>
        ) : (
          tasks.slice(0, 12).map((t) => (
            <DashboardTask
              key={t.id}
              id={t.id}
              title={t.title}
              due={t.due}
              clientId={t.client_id}
              overdue={Boolean(t.due && t.due < day)}
              assignedStaffId={me.id}
              // Reassigning somebody else's work is Admin's; everybody else
              // sees the date and not the name.
              staff={isAdmin ? colleagues : []}
            />
          ))
        )}
        {tasks.length > 12 && (
          <p className="lock" style={{ margin: "8px 0 0" }}>
            <Link href="/dashboard/needs?list=task">{tasks.length - 12} more</Link>
          </p>
        )}
      </section>

      {/* ── reported, never written down ─────────────────────── */}
      <section className="day-section" aria-labelledby="day-note-gaps">
        <h2 className="h2" id="day-note-gaps">
          Work with no note{" "}
          {noteGaps.length > 0 && <span className="chip warn">{noteGaps.length}</span>}
        </h2>
        {noteGaps.length === 0 ? (
          <p className="empty">
            Every end-of-day entry in the last six weeks has a note on the client record.
          </p>
        ) : (
          <ul className="day-list">
            {noteGaps.slice(0, 10).map((g) => (
              <li key={`${g.client_id}-${g.date}`}>
                <span className="day-main">
                  <Link href={`/clients/${g.client_id}?tab=documents#notes`}>
                    <b>{g.client_name}</b>
                  </Link>
                  <span className="lock">
                    {" "}
                    {g.date ? fmtDay(g.date) : ""}
                    {Number(g.entries ?? 0) > 1 ? ` — ${g.entries} entries` : ""}
                  </span>
                </span>
                <span className="day-actions">
                  <Link className="btn ghost" href={`/clients/${g.client_id}?tab=documents#notes`}>
                    Write the note
                  </Link>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ── theirs, and about no one client ──────────────────── */}
      {notAboutAClient.length > 0 && (
        <section className="day-section" aria-labelledby="day-mine">
          <h2 className="h2" id="day-mine">
            Waiting on you
          </h2>
          <ul className="day-list">
            {worstFirst(notAboutAClient)
              .slice(0, 6)
              .map((item, i) => (
                <li key={`${item.kind}-${i}`}>
                  <span className="day-main">
                    <b>{kindWord(item.kind)}</b>
                  </span>
                  <span className="day-actions">
                    <Link
                      className={"btn ghost" + (item.severity <= 1 ? " day-soon" : "")}
                      href={item.action_href}
                    >
                      {item.what}
                    </Link>
                  </span>
                </li>
              ))}
          </ul>
        </section>
      )}

      {/* ── my clients today ─────────────────────────────────── */}
      {hasCaseload && (
        <section className="day-section" aria-labelledby="day-clients">
          <h2 className="h2" id="day-clients">
            Your clients today
          </h2>
          {clientsDue.length === 0 ? (
            <p className="empty">
              {mine.length === 0
                ? "No active clients are assigned to you."
                : `None of your ${mine.length} clients has anything due: no appointment booked, no form holding up billing, nothing unanswered.`}
            </p>
          ) : (
            <ul className="day-list">
              {clientsDue.slice(0, 10).map(({ client, items }) => (
                <li key={client.id}>
                  <span className="day-main">
                    <Link href={`/clients/${client.id}`}>
                      <b>{client.name}</b>
                    </Link>
                    <span className="lock"> {client.stage}</span>
                  </span>
                  <span className="day-actions">
                    {items.slice(0, 2).map((item, i) => (
                      <Link key={`${item.kind}-${i}`} className={"btn ghost" + (item.severity <= 1 ? " day-soon" : "")} href={item.action_href} title={item.who ?? undefined}>
                        {item.what}
                      </Link>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {clientsDue.length > 10 && (
            <p className="lock" style={{ margin: "8px 0 0" }}>
              <Link href="/my-clients">All of them on My work → My clients — what is next</Link>
            </p>
          )}
        </section>
      )}

      {/* ── the caseload, for everyone, in their own scope ───── */}
      <CaseloadSummary caseload={caseload} />

      {/* ── whoever bills: one number, opening the working list ─ */}
      {billingNeedsAction !== null && (
        <section className="day-section" aria-labelledby="day-billing">
          <h2 className="h2" id="day-billing">
            Billing
          </h2>
          <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))" }}>
            <Link href={BILLING_AUTHORIZATIONS} className="card" style={{ textDecoration: "none", color: "inherit" }}>
              <div className="stat" style={billingNeedsAction > 0 ? { color: "var(--bad)" } : undefined}>
                {billingNeedsAction}
                <small>
                  {billingNeedsAction === 1 ? "authorization needs" : "authorizations need"} something
                  today
                </small>
              </div>
            </Link>
          </div>
        </section>
      )}

      {/* ── Admin: the business ──────────────────────────────── */}
      {business && (
        <section className="day-section" aria-labelledby="day-business">
          <h2 className="h2" id="day-business">
            The business
          </h2>
          <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))" }}>
            {business!.needs.map((n) => (
              <Link key={n.kind} href={`/dashboard/needs?list=${n.kind}`} className="card" style={{ textDecoration: "none", color: "inherit" }}>
                <div className="stat" style={n.worst <= 2 ? { color: "var(--bad)" } : undefined}>
                  {n.n}
                  {/* Everybody's, where the day above is this person's own. */}
                  <small>{kindCount(n.kind, n.n).replace(String(n.n) + " ", "")}, everybody</small>
                </div>
              </Link>
            ))}
            <Link href="/insights/money#not-invoiced" className="card" style={{ textDecoration: "none", color: "inherit" }}>
              <div className="stat" style={business.unbilled > 0 ? { color: "var(--bad)" } : undefined}>
                {money(business.unbilled)}
                <small>earned, not invoiced</small>
              </div>
            </Link>
            <Link href="/billing/invoices" className="card" style={{ textDecoration: "none", color: "inherit" }}>
              <div className="stat">
                {money(business.invoicedMonth)}
                <small>invoiced this month</small>
              </div>
            </Link>
            <Link href="/billing/invoices?status=Submitted" className="card" style={{ textDecoration: "none", color: "inherit" }}>
              <div className="stat">
                {money(business.outstanding)}
                <small>invoiced, not paid</small>
              </div>
            </Link>
            <Link href="/billing/invoices?status=Submitted" className="card" style={{ textDecoration: "none", color: "inherit" }}>
              <div className="stat" style={business.overdue > 0 ? { color: "var(--bad)" } : undefined}>
                {money(business.overdue)}
                <small>
                  unpaid over 30 days
                  {business.overdueCount > 0 ? `, ${business.overdueCount} ${business.overdueCount === 1 ? "invoice" : "invoices"}` : ""}
                </small>
              </div>
            </Link>
            <Link href="/insights/money" className="card" style={{ textDecoration: "none", color: "inherit" }}>
              <div className="stat">
                {money(business.receivedMonth)}
                <small>received this month</small>
              </div>
            </Link>
            {/* The other side of the books (E3): what the practice owes. */}
            <Link href="/books/bills" className="card" style={{ textDecoration: "none", color: "inherit" }}>
              <div className="stat" style={business.dueThisWeekLate > 0 ? { color: "var(--bad)" } : undefined}>
                {money(business.dueThisWeek)}
                <small>
                  bills due this week
                  {business.dueThisWeekLate > 0 ? `, ${business.dueThisWeekLate} late` : ""}
                </small>
              </div>
            </Link>
            <Link href="/books/reports?report=payables" className="card" style={{ textDecoration: "none", color: "inherit" }}>
              <div className="stat">
                {money(business.owed)}
                <small>owed to contractors and vendors</small>
              </div>
            </Link>
          </div>
        </section>
      )}

      {!microsoftNeedsAction && microsoft}
    </>
  );
}
