import Link from "next/link";
import { requireStaff } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { CAN_EDIT_CLIENTS, daysBetween, today } from "@/lib/constants";
import {
  parseFilters,
  toQuery,
  sortLink,
  isFiltered,
  CLIENT_SORTS,
  CLIENT_SORT_LABELS,
  type ClientSort,
} from "@/lib/list-filters";
import { PageHead } from "../page-head";
import { DataTable } from "../data-table";
import { AddClientPanel } from "./clients-view";
import { FilterBar } from "./filter-bar";
import { readBillingOffices, matchesBo } from "@/lib/billing-offices";
import { SavedViews, type SavedView } from "./saved-views";
import { loadCaseload } from "@/lib/caseload";
import { CaseloadSummary } from "../caseload-summary";
import { LIVE_STATUSES } from "@/lib/billing";
import { readRateSchedule } from "@/lib/rate-schedule";
import { can } from "@/lib/roles";
import { StageBoard } from "./stage-board";
import { toClientBoardRows } from "@/lib/clients-board-shape";
import { ClientRowActions } from "./row-actions";
import { ColumnsPanel } from "./columns-panel";
import { COLUMNS_KEY, columnsFor } from "@/lib/list-columns";
import { GROUPING_KEY, groupingFor } from "@/lib/board-grouping";
import { JobBoard, type JobRow } from "./job-board";
import { JOB_TAB, arrivingFirst, boardWeek, inJobSearch, isArriving, onJobBoard, toApplyCount, type JobCounts } from "@/lib/job-board";
import { addDays } from "@/lib/report-weeks";

type Row = {
  id: string;
  name: string;
  client_no: number | null;
  stage: string;
  status: string;
  agency_id: string;
  referring_office: string;
  billing_office: string;
  import_review: string;
  funding_source: string;
  created_at: string;
  counselor_name: string;
  assigned_name: string;
  last_activity: string | null;
  schedule: string;
  preferred_locations: string;
  applied7: number;
  next_interview: string | null;
  searching: boolean;
  billing_name: string;
};

export default async function ClientsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const me = await requireStaff();
  const raw = await searchParams;
  const filters = parseFilters(raw);
  const activeViewId = typeof raw.view === "string" ? raw.view : null;
  // A deleted client has no record left to say what happened on, so the list
  // they have just been sent back to says it instead.
  const deleted = typeof raw.deleted === "string" ? raw.deleted : null;

  const supabase = await createClient();

  /**
   * The board, and the list a click away (owner, 22 Oct 2026).
   *
   * Clients opens on the board of the active caseload. "All clients" is the
   * list this screen has always been, which is where somebody goes to find
   * an inactive client, to search, or to put one back. The parameter is
   * `tab` rather than `view`, which the saved views already own.
   */
  const tab =
    typeof raw.tab === "string" && (raw.tab === "all" || raw.tab === JOB_TAB) ? raw.tab : "board";

  // Filters that the database can apply are applied there. The rest — name
  // sorting by counselor, quiet-since — need joined values, and at this
  // caseload it is cheaper and far clearer to finish the job in memory than to
  // build a view for every combination.
  let query = supabase
    .from("clients")
    .select(
      "id, name, client_no, stage, status, agency_id, referring_office, import_review, funding_source, created_at, counselor_id, assigned_staff_id, billing_staff_id, schedule, preferred_locations",
    );

  if (filters.status.length) query = query.in("status", filters.status);
  if (filters.stage.length) query = query.in("stage", filters.stage);
  if (filters.counselorId.length) query = query.in("counselor_id", filters.counselorId);
  if (filters.assignedStaffId.length)
    query = query.in("assigned_staff_id", filters.assignedStaffId);
  // Theirs under either assignment (0121), which is what the caseload counts.
  if (filters.mineStaffId) {
    query = query.or(`assigned_staff_id.eq.${filters.mineStaffId},billing_staff_id.eq.${filters.mineStaffId}`);
  }
  if (filters.fundingSource.length) query = query.in("funding_source", filters.fundingSource);
  if (filters.office.length) query = query.in("referring_office", filters.office);
  if (filters.hasImportReview) query = query.neq("import_review", "");
  if (filters.since) query = query.gte("created_at", filters.since);

  const [billing, clientsResult, counselorsResult, staffResult, officesResult, viewsResult, totalResult, prefResult, columnsResult, groupingResult, boardResult, rates] =
    await Promise.all([
      readBillingOffices(supabase),
      query,
      supabase.from("counselors").select("id, name").order("name"),
      supabase.from("staff").select("id, name").eq("active", true).eq("is_system", false).order("name"),
      supabase.from("offices").select("name").order("name"),
      supabase
        .from("saved_views")
        .select("id, name, owner_staff_id")
        .eq("screen", "clients")
        .order("sort_order")
        .order("name"),
      supabase.from("clients").select("*", { count: "exact", head: true }),
      supabase
        .from("staff_prefs")
        .select("value")
        .eq("staff_id", me.id)
        .eq("key", "last_view:clients")
        .maybeSingle(),
      // Which columns this person keeps (C2). No row means their role's
      // default, which is why nothing is written when they choose it.
      supabase
        .from("staff_prefs")
        .select("value")
        .eq("staff_id", me.id)
        .eq("key", COLUMNS_KEY)
        .maybeSingle(),
      // And whether their board is grouped by stage (item 5). The same store,
      // the same "no row means my role's default", and read here rather than
      // in the board because a board that regroups itself after the first
      // paint moves the row somebody was reading.
      supabase
        .from("staff_prefs")
        .select("value")
        .eq("staff_id", me.id)
        .eq("key", GROUPING_KEY)
        .maybeSingle(),
      // The whole board in one call (0223, 0371): every active client with
      // the stage and the days in it, who it is assigned to, where the job
      // search is, when somebody last reached them and how, the next open
      // task, this month's report, the one alert, and the four things the
      // tiles count.
      supabase.rpc("clients_board_rows", { p_today: null }),
      // The rate schedule, for the authorization half of the referral form.
      // Read here rather than priced in the component (§13.13).
      readRateSchedule(supabase),
    ]);

  const boardRows = toClientBoardRows(
    boardResult.data,
    (id) => billing.forClient(id)?.name ?? "",
  );
  /*
   * Each client's status, for the board's own control (B5).
   *
   * `clients_board_rows` does not carry it and does not need to - the board
   * groups by stage - so it is read from the list this page already has
   * rather than by changing a function's return type, which would mean
   * dropping and regranting it for one column.
   */
  const statusOf = Object.fromEntries(
    (clientsResult.data ?? []).map((c) => [c.id, c.status as string]),
  ) as Record<string, string>;
  // Who may take a client off the board (owner, 22 Oct). Everybody who can
  // see Clients may move a card; this is the narrower one.
  const canClose = ["Admin", "Reports", "Billing"].includes(me.role);

  /**
   * The two per-client lookups, asked only about the clients this list is
   * showing — which the query above has already narrowed by every filter the
   * database can apply.
   *
   * Measured at ten times the practice's size: the activity view asked for
   * every client took 309 ms, and asking it for fifty took 299, because the
   * twelve unions behind it are built in full and then filtered.
   * client_last_activity_for (0207) puts the client ids inside each branch
   * instead and answers in 9.8 ms. The client rows themselves cost 0.5 ms,
   * so this — not the number of clients — was the time on this screen.
   */
  const shownIds = (clientsResult.data ?? []).map((c) => c.id);
  const [activityResult, jobsResult] = await Promise.all([
    shownIds.length
      ? supabase.rpc("client_last_activity_for", { p_clients: shownIds })
      : Promise.resolve({ data: [] as { client_id: string | null; last_activity_at: string | null }[] }),
    // The job search, per client: applications and interviews (0117).
    shownIds.length
      ? supabase
          .from("lead_matches")
          .select("client_id, status, applied_on, interview_on, interview_result")
          .in("client_id", shownIds)
          // Not the ones entered in error (0421).
          .is("in_error_at", null)
      : Promise.resolve({ data: [] as never[] }),
  ]);

  // What the job-search board showed, worked out from the applications.
  const todayIso = today();
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
  const monthAgo = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const search = new Map<string, { applied7: number; next: string | null; searching: boolean }>();
  for (const m of jobsResult.data ?? []) {
    const s = search.get(m.client_id) ?? { applied7: 0, next: null, searching: false };
    if (m.applied_on && m.applied_on >= weekAgo) s.applied7++;
    const live = !["Hired", "Not selected", "Withdrawn"].includes(m.status);
    if (live || (m.applied_on && m.applied_on >= monthAgo)) s.searching = true;
    if (m.interview_on && m.interview_on >= todayIso && !["Cancelled", "Backed out", "Unscheduled"].includes(m.interview_result) && (!s.next || m.interview_on < s.next)) {
      s.next = m.interview_on;
    }
    search.set(m.client_id, s);
  }

  const counselors = counselorsResult.data ?? [];
  const staff = staffResult.data ?? [];
  const counselorName = new Map(counselors.map((c) => [c.id, c.name]));
  const staffName = new Map(staff.map((s) => [s.id, s.name]));
  const activity = new Map(
    (activityResult.data ?? []).map((a) => [a.client_id, a.last_activity_at]),
  );

  let rows: Row[] = (clientsResult.data ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    client_no: c.client_no,
    stage: c.stage,
    status: c.status,
    agency_id: c.agency_id,
    referring_office: c.referring_office,
    billing_office: billing.forClient(c.id)?.name ?? "",
    import_review: c.import_review,
    funding_source: c.funding_source,
    created_at: c.created_at,
    counselor_name: c.counselor_id ? (counselorName.get(c.counselor_id) ?? "") : "",
    assigned_name: c.assigned_staff_id ? (staffName.get(c.assigned_staff_id) ?? "") : "",
    billing_name: c.billing_staff_id ? (staffName.get(c.billing_staff_id) ?? "") : "",
    last_activity: activity.get(c.id) ?? null,
    schedule: c.schedule ?? "",
    preferred_locations: c.preferred_locations ?? "",
    applied7: search.get(c.id)?.applied7 ?? 0,
    next_interview: search.get(c.id)?.next ?? null,
    searching: search.get(c.id)?.searching ?? false,
  }));

  if (filters.jobSearch) rows = rows.filter((r) => r.searching);
  if (filters.openAuth) {
    const { data: open } = await supabase
      .from("authorizations")
      .select("client_id")
      .in("status", [...LIVE_STATUSES]);
    const withOpen = new Set((open ?? []).map((a) => a.client_id));
    rows = rows.filter((r) => withOpen.has(r.id));
  }

  // Free-text search spans the fields someone would actually search by.
  if (filters.q) {
    const needle = filters.q.toLowerCase();
    rows = rows.filter(
      (r) =>
        r.name.toLowerCase().includes(needle) ||
        r.agency_id.toLowerCase().includes(needle) ||
        String(r.client_no ?? "").includes(needle) ||
        r.counselor_name.toLowerCase().includes(needle),
    );
  }

  if (filters.inactiveDays) {
    const cutoff = filters.inactiveDays;
    rows = rows.filter((r) => {
      if (!r.last_activity) return true;
      return daysBetween(r.last_activity.slice(0, 10), today()) >= cutoff;
    });
  }

  // Through the counselor's office, else the referring office (0091).
  if (filters.billingOffice.length) {
    rows = rows.filter((r) => filters.billingOffice.some((b) => matchesBo(b, billing.forClient(r.id))));
  }

  const dir = filters.dir === "desc" ? -1 : 1;
  const key = (r: Row): string | number => {
    switch (filters.sort) {
      case "clientNo": return r.client_no ?? Number.MAX_SAFE_INTEGER;
      case "counselor": return r.counselor_name.toLowerCase();
      case "office": return r.referring_office.toLowerCase();
      case "billingOffice": return r.billing_office.toLowerCase();
      case "stage": return r.stage.toLowerCase();
      case "assigned": return r.assigned_name.toLowerCase();
      case "createdAt": return r.created_at;
      case "lastActivity": return r.last_activity ?? "";
      case "availability": return r.schedule.toLowerCase();
      case "applied": return r.applied7;
      case "nextInterview": return r.next_interview ?? "9999";
      default: return r.name.toLowerCase();
    }
  };
  rows.sort((a, b) => {
    const ka = key(a), kb = key(b);
    if (ka === kb) return a.name.localeCompare(b.name);
    return (typeof ka === "number" && typeof kb === "number"
      ? ka - kb
      : String(ka).localeCompare(String(kb))) * dir;
  });

  const savedViews: SavedView[] = (viewsResult.data ?? []).map((v) => ({
    id: v.id,
    name: v.name,
    shared: v.owner_staff_id === null,
    mine: v.owner_staff_id === me.id,
  }));

  // The view someone had open last, when they have not asked for anything else.
  const remembered = prefResult.data?.value;
  const rememberedId = typeof remembered === "string" ? remembered : null;
  const currentView = activeViewId ?? (isFiltered(filters) ? null : rememberedId);

  const canEdit = CAN_EDIT_CLIENTS.includes(me.role);
  const query_ = toQuery(filters);
  const flagged = rows.filter((r) => r.import_review).length;

  /*
   * The sort in the address is the one a saved view remembers, so it stays a
   * choice of its own above the list. The table's headings sort what is on the
   * screen without touching the address.
   */
  const sortChoice = (col: ClientSort) => {
    const active = filters.sort === col;
    return (
      <Link key={col} href={sortLink(filters, col)} className={active ? "on" : ""}>
        {CLIENT_SORT_LABELS[col]}
        {active && (filters.dir === "asc" ? " ↑" : " ↓")}
      </Link>
    );
  };

  const lastActivityDays = (r: Row) =>
    r.last_activity ? daysBetween(r.last_activity.slice(0, 10), today()) : null;

  /*
   * Columns default per role and are saved per person (C2). The set lives in
   * lib/list-columns.ts so that check-list-columns can run every role's
   * default over made-up input before the build, rather than this screen
   * being the only place that knows.
   */
  const shownColumns = columnsFor(me.role, columnsResult.data?.value);
  const grouping = groupingFor(me.role, groupingResult.data?.value);

  /*
   * The job search board (C7), read only when that tab is open.
   *
   * The rows are the board's own rows filtered to the job-search stages, so
   * the client's name, stage and next step are the same values the Board tab
   * shows — the three screens that draw a next step draw the same one. What
   * is read here is only what the Board does not carry: the preferences, the
   * applications since Monday, the interviews booked, the last employer's
   * answer and this week's updates.
   */
  const jobWeek = boardWeek(today());
  // Everybody the board draws, those arriving first (owner, 1 December).
  const jobSource = arrivingFirst(boardRows.filter((r) => onJobBoard(r)));
  // And the ones the tiles count: nobody is applying for an intake yet.
  const jobSearching = jobSource.filter((r) => inJobSearch(r));
  let jobRows: JobRow[] = [];
  let jobCounts: JobCounts | null = null;

  if (tab === JOB_TAB) {
    const ids = jobSource.map((r) => r.client_id);
    const weekEnd = addDays(today(), 7);

    const [prefsRes, appliedRes, interviewRes, feedbackRes, updatesRes] = await Promise.all([
      ids.length
        ? supabase.from("clients").select("id, schedule, preferred_locations").in("id", ids)
        : { data: [] },
      ids.length
        ? supabase
            .from("lead_matches")
            .select("client_id")
            .in("client_id", ids)
            .is("in_error_at", null)
            .gte("applied_on", jobWeek)
        : { data: [] },
      ids.length
        ? supabase
            .from("lead_matches")
            .select("id")
            .in("client_id", ids)
            .is("in_error_at", null)
            .gte("interview_on", today())
            .lte("interview_on", weekEnd)
        : { data: [] },
      ids.length
        ? supabase
            .from("application_feedback")
            .select("client_id, answer, at, match_id")
            .in("client_id", ids)
            .order("at", { ascending: false })
        : { data: [] },
      ids.length
        ? supabase.from("weekly_updates").select("client_id").eq("week_start", jobWeek).in("client_id", ids)
        : { data: [] },
    ]);

    const prefs = new Map(
      ((prefsRes.data ?? []) as { id: string; schedule: string | null; preferred_locations: string | null }[]).map(
        (p) => [p.id, p],
      ),
    );

    const appliedCount = new Map<string, number>();
    for (const row of (appliedRes.data ?? []) as { client_id: string }[]) {
      appliedCount.set(row.client_id, (appliedCount.get(row.client_id) ?? 0) + 1);
    }

    // The newest answer per client, and the employer behind it. Three small
    // reads rather than an embed three tables deep: a self-joining embed is
    // how a panel comes back empty with PGRST200 and nobody finds out.
    const latest = new Map<string, { answer: string | null; match_id: string }>();
    for (const row of (feedbackRes.data ?? []) as { client_id: string; answer: string | null; match_id: string }[]) {
      if (!latest.has(row.client_id)) latest.set(row.client_id, { answer: row.answer, match_id: row.match_id });
    }
    const employerOf = new Map<string, string>();
    if (latest.size) {
      const matchIds = [...latest.values()].map((v) => v.match_id);
      // Not the ones entered in error (0421). The client's answer stays on
      // their record either way — they said it, and a line typed by mistake
      // does not unsay it — but it stops being a signal on this board, which
      // is a board of what is live.
      const { data: matches } = await supabase
        .from("lead_matches")
        .select("id, lead_id")
        .in("id", matchIds)
        .is("in_error_at", null);
      const leadIds = [...new Set(((matches ?? []) as { lead_id: string }[]).map((m) => m.lead_id))];
      const { data: leads } = leadIds.length
        ? await supabase.from("job_leads").select("id, employer_id").in("id", leadIds)
        : { data: [] };
      const employerIds = [...new Set(((leads ?? []) as { employer_id: string }[]).map((l) => l.employer_id))];
      const { data: employers } = employerIds.length
        ? await supabase.from("employers").select("id, name").in("id", employerIds)
        : { data: [] };
      const nameOf = new Map(((employers ?? []) as { id: string; name: string }[]).map((e) => [e.id, e.name]));
      const leadEmployer = new Map(
        ((leads ?? []) as { id: string; employer_id: string }[]).map((l) => [l.id, nameOf.get(l.employer_id) ?? ""]),
      );
      for (const m of (matches ?? []) as { id: string; lead_id: string }[]) {
        employerOf.set(m.id, leadEmployer.get(m.lead_id) ?? "");
      }
    }

    const drafted = new Set(((updatesRes.data ?? []) as { client_id: string }[]).map((u) => u.client_id));

    jobRows = jobSource.map((r) => {
      const p = prefs.get(r.client_id);
      const answer = latest.get(r.client_id);
      return {
        id: r.client_id,
        name: r.name,
        arriving: isArriving(r),
        schedule: p?.schedule ?? null,
        preferred_locations: p?.preferred_locations ?? null,
        appliedThisWeek: appliedCount.get(r.client_id) ?? 0,
        // `employerOf` holds every application the read above came back with,
        // so an answer whose application is not in it is an answer about one
        // that was entered in error.
        rating: answer && employerOf.has(answer.match_id)
          ? { employer: employerOf.get(answer.match_id) ?? null, answer: answer.answer }
          : null,
        next: r.next_step
          ? {
              client_id: r.client_id,
              when: null,
              what: r.next_step,
              who: null,
              kind: r.next_kinds[0] ?? "",
              action_href: r.next_step_href ?? `/clients/${r.client_id}`,
              severity: Number(r.next_step_severity ?? 9),
            }
          : null,
      };
    });

    jobCounts = {
      toApply: toApplyCount(jobRows),
      interviews: ((interviewRes.data ?? []) as unknown[]).length,
      drafted: drafted.size,
      missing: jobSearching.length - drafted.size,
    };
  }

  const columns = [
    ...shownColumns.map((col) => ({ key: col, label: CLIENT_SORT_LABELS[col] })),
    // Putting somebody back on the board, or taking them off (0223). Not
    // sortable: it is a control, not a fact about the client.
    { key: "onBoard", label: "", sortable: false },
  ];

  const tableRows = rows.map((c) => {
    const d = lastActivityDays(c);
    return {
      key: c.id,
      text: [c.name, c.client_no, c.agency_id, c.counselor_name, c.referring_office, c.billing_office, c.stage, c.assigned_name]
        .filter(Boolean)
        .join(" "),
      sort: {
        name: c.name.toLowerCase(),
        clientNo: c.client_no,
        counselor: c.counselor_name,
        office: c.referring_office,
        billingOffice: c.billing_office,
        stage: c.stage,
        assigned: c.assigned_name,
        createdAt: c.created_at,
        lastActivity: c.last_activity,
        availability: c.schedule,
        applied: c.applied7,
        nextInterview: c.next_interview,
      },
      cells: {
        name: (
          <>
            <Link href={`/clients/${c.id}`} style={{ color: "inherit", fontWeight: 600 }}>
              {c.name}
            </Link>
            {c.status !== "Active" && (
              <span className="chip" style={{ marginLeft: 6 }}>
                {c.status}
              </span>
            )}
            {c.import_review && (
              <span className="chip warn" style={{ marginLeft: 6 }} title={c.import_review}>
                review
              </span>
            )}
          </>
        ),
        clientNo: c.client_no ?? "",
        counselor: c.counselor_name,
        office: c.referring_office,
        billingOffice: c.billing_office || <span className="lock">None</span>,
        stage: <span className="chip gold">{c.stage}</span>,
        assigned: (
          <>
            {c.assigned_name || "—"}
            {c.billing_name && <div className="lock">billing {c.billing_name}</div>}
          </>
        ),
        createdAt: <span style={{ whiteSpace: "nowrap" }}>{c.created_at}</span>,
        lastActivity:
          d === null ? (
            "—"
          ) : (
            <span className={"chip " + (d >= 60 ? "warn" : "")} style={{ whiteSpace: "nowrap" }}>
              {d === 0 ? "today" : `${d}d ago`}
            </span>
          ),
        onBoard: (
          <ClientRowActions
            id={c.id}
            name={c.name}
            status={c.status}
            stage={c.stage}
            canDeactivate={canClose}
            isAdmin={me.role === "Admin"}
          />
        ),
        availability: (
          <>
            {c.schedule || "—"}
            {c.preferred_locations && <div className="lock">{c.preferred_locations}</div>}
          </>
        ),
        applied: c.applied7 || <span className="lock">0</span>,
        nextInterview: c.next_interview ? (
          <span className="chip warn" style={{ whiteSpace: "nowrap" }}>{c.next_interview}</span>
        ) : (
          <span className="lock">—</span>
        ),
      },
    };
  });

  return (
    <>
      <PageHead
        title="Clients"
        context={
          <>
            {me.role === "Reports"
              ? "All clients — complete intake from the client record"
              : "All clients"}
            {flagged > 0 && ` · ${flagged} flagged for review in this list`}
          </>
        }
      />

      <div className="row2 no-print" style={{ marginBottom: 10 }}>
        <div className="segmented">
          <Link href="/clients" className={tab === "board" ? "on" : undefined}>
            Board ({boardRows.length})
          </Link>
          <Link href={`/clients?tab=${JOB_TAB}`} className={tab === JOB_TAB ? "on" : undefined}>
            Job search ({jobRows.length})
          </Link>
          <Link href="/clients?tab=all" className={tab === "all" ? "on" : undefined}>
            All clients ({totalResult.count ?? 0})
          </Link>
        </div>
      </div>

      {tab === JOB_TAB && jobCounts && (
        <JobBoard rows={jobRows} counts={jobCounts} weekOf={jobWeek} />
      )}

      {tab === "board" && (
        <>
          <StageBoard
            rows={boardRows}
            statusOf={statusOf}
            staff={(staffResult.data ?? []) as { id: string; name: string }[]}
            today={today()}
            canEdit={canEdit}
            isAdmin={me.role === "Admin"}
            grouping={grouping}
          />
          {canEdit && (
            <div id="new-client" style={{ marginTop: 14 }}>
              <AddClientPanel
                counselors={counselors}
                staff={staff}
                offices={(officesResult.data ?? []).map((o) => o.name)}
                rates={rates}
                canBill={can(me, "billing", "edit")}
              />
            </div>
          )}
        </>
      )}

      {tab === "all" && (
      <>
      {deleted && (
        <div className="alert ok">
          {deleted} was deleted, with your reason on the record.
        </div>
      )}

      {/* The counts in sight while moving through the list (21 Sept 2026). */}
      <CaseloadSummary caseload={await loadCaseload(supabase, me)} slim />

      <SavedViews
        screen="clients"
        views={savedViews}
        activeId={currentView}
        query={query_}
        isAdmin={me.role === "Admin"}
        canSave={isFiltered(filters)}
      />

      <FilterBar
        filters={filters}
        counselors={counselors}
        staff={staff}
        offices={(officesResult.data ?? []).map((o) => o.name)}
        billingOffices={billing.billingOffices.map((b) => ({ id: b.id, name: b.name }))}
        fundingSources={[...new Set(rows.map((r) => r.funding_source).filter(Boolean))]}
        resultCount={rows.length}
        totalCount={totalResult.count ?? 0}
      />

      {canEdit && (
        <AddClientPanel
          counselors={counselors}
          staff={staff}
          offices={(officesResult.data ?? []).map((o) => o.name)}
          rates={rates}
          canBill={can(me, "billing", "edit")}
        />
      )}

      <div className="row2 no-print" style={{ alignItems: "center", gap: 8, marginBottom: 8 }}>
        <span className="lock">Sort by</span>
        <div className="segmented">{CLIENT_SORTS.map(sortChoice)}</div>
      </div>

      <ColumnsPanel role={me.role} firstName={me.name.split(" ")[0]} shown={shownColumns} />

      {/* The filter bar above already searches this list, so the table does not add a second box. */}
      <div className="card" style={{ padding: 0 }}>
        <DataTable
          label="clients"
          filter={false}
          pageSize={50}
          columns={columns}
          rows={tableRows}
          empty={isFiltered(filters) ? "No clients match these filters." : "No clients yet."}
        />
      </div>
      </>
      )}
    </>
  );
}
