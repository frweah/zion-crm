"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useActionState } from "react";
import { CLIENT_STATUSES, PRACTICE_TZ, STAGES, stageLabel, stageNote, stageToken } from "@/lib/constants";
import {
  CHANNEL,
  LONG_IN_STAGE,
  has,
  tilesFor,
  tilesSplit,
  averageDays,
  daysSince,
  groupFooter,
  reportOverdue,
  type ClientBoardRow,
} from "@/lib/clients-board-shape";
import { ActionLine } from "../action-pill";
import {
  GROUPINGS,
  GROUPING_LABELS,
  SORT_WITHOUT_GROUPS,
  type Grouping,
} from "@/lib/board-grouping";
import { setGrouping } from "./column-actions";
import {
  BoardHead,
  BoardToolbar,
  ColumnsPanel,
  nextSort,
  useColumns,
  type BoardColumn,
  type Sort,
} from "../board-chrome";
import {
  decideStageRequest,
  moveClient,
  requestStageChange,
  setAssignedStaff,
  type BoardState,
} from "./board-actions";
import { setTaskDue } from "../tasks/actions";
import { updateClient } from "./[id]/actions";

/** What the status control writes, and nothing else (B3, B5). */
const STATUS_FIELDS = ["status"].join(" ");

/**
 * Clients › Board, as a stage board (owner, 17 November 2026).
 *
 * The seven stage columns became seven groups of one list, for the reason the
 * billing board became one: a column of cards cannot be searched, sorted or
 * compared, and the question people actually bring to this screen - who has
 * nobody looking after them, who has not been contacted, whose authorization
 * is about to run out - is a question about a column of a table.
 *
 * The tiles along the top are filters rather than counts. Each one is a
 * sentence about a row (`lib/clients-board-shape.ts`), so the number on a
 * tile and the rows it filters to are the same arithmetic run twice, and
 * cannot disagree.
 *
 * Two cells take input: who the client is assigned to, and when the next task
 * is due. Both go through the paths that already exist - a write to the
 * client, which the directory log records, and `setTaskDue`, which is the
 * same function the task list calls. Everything else on the row is read.
 *
 * No money, no warrant, no Personal note, no transcript: this screen is the
 * whole team's.
 */

const COLUMNS: BoardColumn[] = [
  { key: "client", label: "Client" },
  { key: "counselor", label: "Counselor" },
  { key: "office", label: "Office" },
  { key: "assigned", label: "Assigned staff" },
  { key: "job", label: "Job status" },
  { key: "contact", label: "Last contact" },
  { key: "next", label: "Next step" },
  { key: "days", label: "Days in stage", num: true },
  { key: "report", label: "This month's report" },
  { key: "stage", label: "Stage" },
  // On the Clients list, and here when somebody asks for them.
  { key: "goal", label: "Goal" },
  { key: "services", label: "Services" },
  { key: "billingOffice", label: "Billing office" },
  { key: "funding", label: "Funding source" },
  { key: "availability", label: "Availability" },
  { key: "applied", label: "Applied (7d)", num: true },
  { key: "interview", label: "Next interview" },
  { key: "note", label: "Last note" },
];

const HIDDEN_BY_DEFAULT = [
  "goal",
  "services",
  "billingOffice",
  "funding",
  "availability",
  "applied",
  "interview",
  "note",
];

const day = (iso: string | null) =>
  iso
    ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString("en-US", {
        timeZone: PRACTICE_TZ,
        month: "short",
        day: "numeric",
      })
    : "";

const initial: BoardState = { error: null, ok: null };

/**
 * A form inside a cell of the board.
 *
 * The table sets `white-space: nowrap` so a row stays one line, and a form
 * inherits it: the first time this was rendered, the stage picker, the reason
 * and both buttons were laid out along a single line running off the right of
 * the table, and all that could be seen of the move was the picker. Each
 * control gets its own line, and the cell is allowed to wrap.
 */
const CELL_FORM: React.CSSProperties = {
  display: "grid",
  gap: 4,
  justifyItems: "start",
  whiteSpace: "normal",
  marginTop: 4,
  minWidth: 160,
};

/** Who the client is assigned to, changed on the row. */
function AssignedCell({
  row,
  staff,
  canEdit,
}: {
  row: ClientBoardRow;
  staff: { id: string; name: string }[];
  canEdit: boolean;
}) {
  const [state, act] = useActionState(setAssignedStaff, initial);
  if (!canEdit) {
    return <>{row.assigned_to ?? <span className="chip warn">nobody</span>}</>;
  }
  return (
    <form action={act}>
      <input type="hidden" name="client_id" value={row.client_id} />
      <select
        name="assigned_staff_id"
        aria-label={`Who is assigned to ${row.name}`}
        defaultValue={row.assigned_staff_id ?? ""}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
      >
        <option value="">nobody</option>
        {staff.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
      {state.error && <div className="late">{state.error}</div>}
    </form>
  );
}

/**
 * The one cell: the worst thing this client needs, and where it is done.
 *
 * Two columns before - the next open task, with its date editable here, and
 * the authorization sentence - and those were two of the six answers to the
 * same question. The engine answers once; this shows the worst of it and says
 * how much else is waiting.
 *
 * The date is no longer changed from the board. A task is edited where tasks
 * are edited, which is what the one-place rule says and what this link opens.
 */
function NextStepCell({ row }: { row: ClientBoardRow }) {
  if (!row.next_step) return <span className="lock">nothing waiting</span>;
  /*
   * One line (item 5), drawn by the one component the three screens share.
   * The cell's job is to turn a board row into a next step and say how much
   * else is behind it; what that looks like is `ActionLine`'s, because a
   * screen that colours a kind itself is how the pill drifted apart before.
   */
  return (
    <ActionLine
      step={{
        client_id: row.client_id,
        when: null,
        what: row.next_step,
        who: null,
        kind: row.next_kinds[0] ?? "",
        action_href: row.next_step_href ?? `/clients/${row.client_id}`,
        severity: Number(row.next_step_severity ?? 9),
      }}
      rest={row.next_kinds.length - 1}
    />
  );
}

/**
 * The Stage cell: where they are, what has been asked, and the one control
 * the person looking at it has (brief, Part 3).
 *
 * Admin moves. Everybody else who may edit a client asks, and the ask becomes
 * a task for Admin. This cell decides what to offer; what is allowed is the
 * database's (0372), which is why a Case Manager who reached the move some
 * other way is still refused in a sentence rather than quietly obeyed.
 *
 * The waiting request is drawn for everybody, with the reason, because a
 * request nobody can see is a request somebody makes twice.
 *
 * **The status is here too, and it is Admin's** (owner, 30 November 2026).
 * Closing or holding a case was on the client record's Details card, which
 * went with Profile in B5; stage and status are one question asked twice -
 * where is this client, and are they still with us - so they are answered in
 * the same place. It writes through `updateClient`, declaring the one field
 * it carries, which is what keeps it the only door (`check-one-place`).
 */
function StageCell({
  row,
  status,
  isAdmin,
  canEdit,
}: {
  row: ClientBoardRow;
  /** Active, On hold or Closed, which only Admin may change. */
  status: string;
  isAdmin: boolean;
  canEdit: boolean;
}) {
  const [statusSaid, saveStatus] = useActionState(updateClient, { error: null, ok: null });
  const [moved, move] = useActionState(moveClient, initial);
  const [asked, ask] = useActionState(requestStageChange, initial);
  const [decided, decide] = useActionState(decideStageRequest, initial);
  const [open, setOpen] = useState<"" | "move" | "ask" | "decline" | "approve" | "status">("");
  const [stage, setStage] = useState("");
  const waiting = row.stage_request_id;
  /*
   * The client is already where the request asked for.
   *
   * `decide_stage_request` closes such a request as approved and logs it
   * "already moved" without moving anybody and without reading the employer
   * or the start date - it never reaches the move. So the two questions were
   * being asked about a placement that had already happened, and the answers
   * were thrown away (owner, 19 November 2026). It is one click.
   */
  const alreadyThere = Boolean(row.stage_request_to) && row.stage === row.stage_request_to;
  // An approval into Job Placement starts the placement clock, so it asks the
  // two questions Move asks rather than going through in one click (owner,
  // 18 Nov 2026). Every other approval is still one click.
  const placing = row.stage_request_to === "Job Placement" && !alreadyThere;
  const said = moved.error ?? asked.error ?? decided.error;
  const elsewhere = STAGES.filter((s) => s !== row.stage);

  const picker = (label: string) => (
    <select
      name="stage"
      aria-label={label}
      value={stage}
      onChange={(e) => setStage(e.target.value)}
      required
    >
      <option value="">which stage</option>
      {elsewhere.map((s) => (
        <option key={s} value={s}>
          {stageLabel(s)}
        </option>
      ))}
    </select>
  );

  return (
    <>
      <div>{stageLabel(row.stage)}</div>

      {waiting && (
        <div className="lock">
          <span className="chip warn">to {stageLabel(row.stage_request_to ?? "")}</span>{" "}
          {row.stage_request_by ?? "somebody"} asked {day(row.stage_request_at)}
          {row.stage_request_reason && <div>{row.stage_request_reason}</div>}
          {/* Why Approve is one click here, and that it moves nobody. */}
          {alreadyThere && <div>Already there — approving closes the request</div>}
        </div>
      )}

      {isAdmin && waiting && open !== "decline" && open !== "approve" && (
        <div className="row2" style={{ gap: 6, marginTop: 4 }}>
          {placing ? (
            <button type="button" className="btn" onClick={() => setOpen("approve")}>
              Approve
            </button>
          ) : (
            <form action={decide}>
              <input type="hidden" name="request_id" value={waiting} />
              <input type="hidden" name="client_id" value={row.client_id} />
              <input type="hidden" name="decision" value="approve" />
              <input type="hidden" name="reason" value="" />
              <button className="btn" type="submit">
                Approve
              </button>
            </form>
          )}
          <button type="button" className="btn ghost" onClick={() => setOpen("decline")}>
            Decline
          </button>
        </div>
      )}

      {/*
        The same two fields the Move form asks for, in the same words, and
        required for the same reason: Job Placement is a job at an employer on
        a day, and `move_client` refuses a move that cannot name both (0374).
        The browser asks first so that nobody makes the round trip to be told.
      */}
      {isAdmin && waiting && open === "approve" && (
        <form action={decide} style={CELL_FORM}>
          <input type="hidden" name="request_id" value={waiting} />
          <input type="hidden" name="client_id" value={row.client_id} />
          <input type="hidden" name="decision" value="approve" />
          <input type="hidden" name="reason" value="" />
          <input
            name="employer"
            aria-label={`Who is employing ${row.name}`}
            placeholder="Employer"
            required
          />
          <input type="date" name="hire_date" aria-label={`The day ${row.name} started`} required />
          <button className="btn" type="submit">
            Approve
          </button>
          <button type="button" className="btn ghost" onClick={() => setOpen("")}>
            Leave it waiting
          </button>
        </form>
      )}

      {isAdmin && waiting && open === "decline" && (
        <form action={decide} style={CELL_FORM}>
          <input type="hidden" name="request_id" value={waiting} />
          <input type="hidden" name="client_id" value={row.client_id} />
          <input type="hidden" name="decision" value="decline" />
          <input
            name="reason"
            aria-label={`Why the move for ${row.name} is declined`}
            placeholder="Why it is not moving"
            required
          />
          <button className="btn" type="submit">
            Decline
          </button>
          <button type="button" className="btn ghost" onClick={() => setOpen("")}>
            Leave it waiting
          </button>
        </form>
      )}

      {isAdmin && !waiting && open !== "move" && (
        <button type="button" className="btn ghost" onClick={() => setOpen("move")}>
          Move
        </button>
      )}

      {isAdmin && !waiting && open === "move" && (
        <form action={move} style={CELL_FORM}>
          <input type="hidden" name="client_id" value={row.client_id} />
          <input type="hidden" name="name" value={row.name} />
          {picker(`Which stage ${row.name} moves to`)}
          <input
            name="note"
            aria-label={`Why ${row.name} is moving`}
            placeholder="Why they are moving"
            required
          />
          {/*
            Job Placement starts the placement clock, which the retention
            checks and the placement fee both hang off - so the employer and
            the start date are asked for with the move rather than a week
            later. The kanban card asked the same two questions, and since
            0374 the database refuses the move without both answers.
          */}
          {stage === "Job Placement" && (
            <>
              <input
                name="employer"
                aria-label={`Who is employing ${row.name}`}
                placeholder="Employer"
                required
              />
              <input type="date" name="hire_date" aria-label={`The day ${row.name} started`} required />
            </>
          )}
          <button className="btn" type="submit">
            Move
          </button>
          <button type="button" className="btn ghost" onClick={() => setOpen("")}>
            Leave them here
          </button>
        </form>
      )}

      {/* Said for everybody, changed by Admin. A closed client still shows
          on this board because a closed client who texts is still a person
          waiting for an answer. */}
      {status !== "Active" && <div className="lock">{status}</div>}

      {isAdmin && open !== "status" && (
        <button type="button" className="btn ghost" onClick={() => setOpen("status")}>
          Status
        </button>
      )}

      {isAdmin && open === "status" && (
        <form action={saveStatus} style={CELL_FORM}>
          <input type="hidden" name="id" value={row.client_id} />
          <input type="hidden" name="fields" value={STATUS_FIELDS} />
          <select name="status" defaultValue={status} aria-label={`Status for ${row.name}`}>
            {CLIENT_STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <button className="btn" type="submit">
            Save
          </button>
          <button type="button" className="btn ghost" onClick={() => setOpen("")}>
            Leave it
          </button>
          {statusSaid.error && <div style={{ color: "var(--bad)" }}>{statusSaid.error}</div>}
        </form>
      )}

      {!isAdmin && canEdit && !waiting && open !== "ask" && (
        <button type="button" className="btn ghost" onClick={() => setOpen("ask")}>
          Request change
        </button>
      )}

      {!isAdmin && canEdit && !waiting && open === "ask" && (
        <form action={ask} style={CELL_FORM}>
          <input type="hidden" name="client_id" value={row.client_id} />
          {picker(`Which stage ${row.name} should move to`)}
          <input
            name="reason"
            aria-label={`Why ${row.name} should move`}
            placeholder="Why it should move"
            required
          />
          <button className="btn" type="submit">
            Ask Admin
          </button>
          <button type="button" className="btn ghost" onClick={() => setOpen("")}>
            Leave it
          </button>
        </form>
      )}

      {said && <div className="late">{said}</div>}
    </>
  );
}

function ReportPill({ row, today }: { row: ClientBoardRow; today: string }) {
  if (!row.report_status) return <span className="lock">none yet</span>;
  const late = reportOverdue(row, today);
  const cls = row.report_status === "Sent" ? "chip ok" : late ? "chip bad" : "chip warn";
  return (
    <>
      <span className={cls}>{row.report_status}</span>
      {row.report_due_on && row.report_status !== "Sent" && (
        <span className="lock"> due {day(row.report_due_on)}</span>
      )}
    </>
  );
}

export function StageBoard({
  rows,
  statusOf,
  staff,
  today,
  canEdit,
  isAdmin,
  grouping,
}: {
  rows: ClientBoardRow[];
  /** Each client's Active / On hold / Closed, by id. */
  statusOf: Record<string, string>;
  staff: { id: string; name: string }[];
  today: string;
  canEdit: boolean;
  /** Admin moves a client; everybody else asks (brief, Part 3). */
  isAdmin: boolean;
  /**
   * Stage bands or one table, decided by `lib/board-grouping.ts` from this
   * person's own choice and their role's default (item 5). Read on the server,
   * because a choice that arrives after the first paint is a board that
   * regroups itself under the person reading it.
   */
  grouping: Grouping;
}) {
  // Five tiles, and Admin's sixth. Asked once, in the shape file, so the
  // number on a tile and the rows it filters to stay the same arithmetic.
  const tiles = tilesFor(isAdmin);
  const [q, setQ] = useState("");
  const [office, setOffice] = useState("");
  const [assigned, setAssigned] = useState("");
  const [counselor, setCounselor] = useState("");
  const [tile, setTile] = useState<string | null>(null);
  /*
   * A board with bands starts unsorted, so the rows come out in the order the
   * function returned them inside each stage. A board without them starts on
   * Next step, which is the other half of the owner's ruling: fourteen clients
   * in no order is worse than four bands, not better.
   */
  const [sort, setSort] = useState<Sort>(
    grouping === "stage" ? { key: "", dir: 1 } : { key: SORT_WITHOUT_GROUPS, dir: 1 },
  );
  const [shut, setShut] = useState<Set<string>>(new Set());
  const { hidden, toggle, showColumns, setShowColumns, shown } = useColumns(COLUMNS, HIDDEN_BY_DEFAULT);

  const offices = useMemo(
    () => [...new Set(rows.map((r) => r.office).filter(Boolean) as string[])].sort(),
    [rows],
  );
  const counselors = useMemo(
    () => [...new Set(rows.map((r) => r.counselor).filter(Boolean) as string[])].sort(),
    [rows],
  );
  const assignees = useMemo(
    () => [...new Set(rows.map((r) => r.assigned_to).filter(Boolean) as string[])].sort(),
    [rows],
  );

  /*
   * Which tiles are worth pressing. Counted over every row rather than the
   * filtered ones, so pressing a tile does not change the strip under the
   * hand that pressed it - and the pressed one is kept whatever it holds, so
   * a tile somebody else empties while the board is filtered to it does not
   * vanish with the board still filtered.
   */
  const { worth, clear } = useMemo(
    () => tilesSplit(tiles, rows, today, tile),
    [tiles, rows, today, tile],
  );

  const matching = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const chosen = tiles.find((t) => t.key === tile);
    return rows.filter((r) => {
      if (office && r.office !== office) return false;
      if (counselor && r.counselor !== counselor) return false;
      if (assigned && r.assigned_to !== assigned) return false;
      if (chosen && !chosen.holds(r, today)) return false;
      if (!needle) return true;
      return (
        r.name.toLowerCase().includes(needle) ||
        (r.goal ?? "").toLowerCase().includes(needle) ||
        (r.assigned_to ?? "").toLowerCase().includes(needle)
      );
    });
  }, [rows, q, office, counselor, assigned, tile, today, tiles]);

  const sorted = useMemo(() => {
    if (!sort.key) return matching;
    const value = (r: ClientBoardRow): string | number => {
      switch (sort.key) {
        case "client": return r.name;
        case "counselor": return r.counselor ?? "";
        case "office": return r.office ?? "";
        case "assigned": return r.assigned_to ?? "";
        case "job": return r.job_status ?? "";
        case "contact": return r.last_contact_at ?? "";
        case "next": return r.next_step_severity ?? 99;
        case "days": return r.days_in_stage;
        case "report": return r.report_status ?? "";
        case "stage": return r.stage;
        case "goal": return r.goal ?? "";
        case "services": return r.services.join(", ");
        case "billingOffice": return r.billing_office;
        case "funding": return r.funding_source ?? "";
        case "availability": return r.availability ?? "";
        case "applied": return r.applied_7d;
        case "interview": return r.next_interview ?? "";
        case "note": return r.last_note ?? "";
        default: return "";
      }
    };
    return [...matching].sort((a, b) => {
      const x = value(a);
      const y = value(b);
      const n = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return n * sort.dir;
    });
  }, [matching, sort]);

  const toggleGroup = (stage: string) =>
    setShut((s) => {
      const n = new Set(s);
      if (n.has(stage)) n.delete(stage);
      else n.add(stage);
      return n;
    });

  let rowNumber = 0;

  const cell = (r: ClientBoardRow, key: string) => {
    switch (key) {
      case "client":
        return (
          <Link href={`/clients/${r.client_id}?tab=dashboard`} style={{ fontWeight: 600 }}>
            {r.name}
          </Link>
        );
      case "counselor": return r.counselor ?? <span className="lock">not set</span>;
      case "office": return r.office ?? "";
      case "assigned": return <AssignedCell row={r} staff={staff} canEdit={canEdit} />;
      case "job":
        return r.job_status ? (
          <>
            {r.job_status}
            {r.job_status_on && <div className="lock">since {day(r.job_status_on)}</div>}
          </>
        ) : (
          <span className="lock">not started</span>
        );
      case "contact": {
        const n = daysSince(r.last_contact_at, today);
        if (n === null) return <span className="chip bad">never</span>;
        return (
          <span className={has(r, "quiet") ? "late" : undefined}>
            {day(r.last_contact_at)}
            <span className="lock"> {CHANNEL[r.last_contact_kind ?? ""] ?? ""}</span>
          </span>
        );
      }
      case "next": return <NextStepCell row={r} />;
      case "days":
        return (
          <span className={r.days_in_stage >= LONG_IN_STAGE ? "late" : undefined}>{r.days_in_stage}</span>
        );
      case "report": return <ReportPill row={r} today={today} />;
      case "stage": return <StageCell row={r} status={statusOf[r.client_id] ?? "Active"} isAdmin={isAdmin} canEdit={canEdit} />;
      case "goal": return r.goal ?? "";
      case "services": return r.services.join(", ");
      case "billingOffice": return r.billing_office;
      case "funding": return r.funding_source ?? "";
      case "availability": return r.availability ?? "";
      case "applied": return r.applied_7d || "";
      case "interview": return r.next_interview ? day(r.next_interview) : "";
      case "note":
        return r.last_note ? (
          <>
            {r.last_note.length > 120 ? r.last_note.slice(0, 120) + "…" : r.last_note}
            {r.last_note_on && <div className="lock">{day(r.last_note_on)}</div>}
          </>
        ) : (
          ""
        );
      default: return "";
    }
  };

  return (
    <>
      {/* The tiles: things somebody has to do something about. Clicking one
          filters every stage to it; clicking it again clears. Only the ones
          holding something are tiles (item 5) - six zeros across the top of
          the busiest screen in the practice were six things to read and
          nothing to do. The rest are the line under them. */}
      {worth.length > 0 && (
        <div className="tiles no-print">
          {worth.map(({ tile: t, n }) => {
            const on = tile === t.key;
            return (
              <button
                key={t.key}
                type="button"
                className={`tile${on ? " tile-lead" : ""}${n > 0 && !on ? " tile-bad" : ""}`}
                aria-pressed={on}
                onClick={() => setTile(on ? null : t.key)}
                style={{ textAlign: "left", cursor: "pointer" }}
              >
                <span className="tile-label">{t.label}</span>
                <span className="tile-value">{n}</span>
                <span className="tile-note">
                  {on ? "showing these — press to clear" : "press to show these"}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {clear.length > 0 && (
        <p className="tiles-clear no-print">
          <span className="lock">Clear</span>
          {clear.map((t) => (
            <span key={t.key}>{t.label}</span>
          ))}
        </p>
      )}

      <BoardToolbar
        q={q}
        onQ={setQ}
        label="Search a client"
        placeholder="Client, goal or staff"
        right={
          <>
            <button type="button" className="btn ghost" onClick={() => setShowColumns((v) => !v)}>
              Columns
            </button>
            {canEdit && (
              <Link className="btn" href="#new-client" style={{ textDecoration: "none" }}>
                + Client
              </Link>
            )}
          </>
        }
      >
        <select aria-label="Office" value={office} onChange={(e) => setOffice(e.target.value)}>
          <option value="">Every office</option>
          {offices.map((o) => (
            <option key={o} value={o}>{o}</option>
          ))}
        </select>
        <select aria-label="Assigned staff" value={assigned} onChange={(e) => setAssigned(e.target.value)}>
          <option value="">Anybody assigned</option>
          {assignees.map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </select>
        <select aria-label="Counselor" value={counselor} onChange={(e) => setCounselor(e.target.value)}>
          <option value="">Every counselor</option>
          {counselors.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <span className="lock">
          {grouping === "stage" ? "Grouped by stage" : "Not grouped"}
        </span>
      </BoardToolbar>

      {showColumns && (
        <>
          <ColumnsPanel columns={COLUMNS} hidden={hidden} toggle={toggle} />
          {/*
            Group by, beside the other thing somebody decides about this table
            (item 5). A form rather than a piece of state: the choice is kept
            in `staff_prefs` the way the columns on the list are kept, so it
            is still there tomorrow and on the next machine, and the board is
            drawn grouped or not by the server rather than regrouping itself
            after the first paint.
          */}
          <form action={setGrouping} className="board-grouping no-print">
            <span className="lock">Group by</span>
            {GROUPINGS.map((g) => (
              <button
                key={g}
                type="submit"
                name="group"
                value={g}
                className={g === grouping ? "btn" : "btn ghost"}
                aria-pressed={g === grouping}
              >
                {GROUPING_LABELS[g]}
              </button>
            ))}
          </form>
        </>
      )}

      <div className="board-wrap">
        {/* The reason stays one sentence rather than two by the grouping:
            `check-screens` wants a literal, and a table whose reason is worked
            out at run time is a table whose reason nothing can read. What the
            table lays out has not changed - the bands have. */}
        <table className="board" data-layout="every active client, grouped by stage or in one list">
          <BoardHead columns={shown} sort={sort} onSort={(k) => setSort((s) => nextSort(s, k))} />

          {/*
            One list, for the seats whose question is "what do I do next"
            (item 5). The same rows, the same cells and the same sort - the
            bands are what is left out, not a second table.
          */}
          {grouping === "none" && (
            <tbody>
              {sorted.map((r, i) => (
                <tr key={r.client_id}>
                  <td className="pin-n">{i + 1}</td>
                  {shown.map((c, j) => (
                    <td
                      key={c.key}
                      className={[j === 0 ? "pin-client" : "", c.num ? "num" : ""]
                        .filter(Boolean)
                        .join(" ")}
                    >
                      {cell(r, c.key)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          )}

          {grouping === "stage" &&
            STAGES.map((stage) => {
            const inGroup = sorted.filter((r) => r.stage === stage);
            const foot = groupFooter(inGroup, today);
            const isShut = shut.has(stage);
            return (
              <tbody key={stage}>
                <tr className="group">
                  <th colSpan={shown.length + 1} scope="colgroup">
                    <div
                      className="group-bar"
                      style={{ borderLeft: `3px solid var(${stageToken(stage)})` }}
                    >
                      <button
                        type="button"
                        className="toggle"
                        aria-expanded={!isShut}
                        onClick={() => toggleGroup(stage)}
                      >
                        {isShut ? "▸" : "▾"} <span className="name">{stageLabel(stage)}</span>
                      </button>
                      <span>
                        {inGroup.length} {inGroup.length === 1 ? "client" : "clients"}
                        {inGroup.length > 0 && <> · {averageDays(inGroup)} days in stage on average</>}
                      </span>
                      <span className="lock">{stageNote(stage)}</span>
                      <span className="totals">
                        {foot.dueToday} wanting doing today · {foot.quiet} quiet a fortnight ·{" "}
                        {foot.reportsOverdue} reports overdue
                      </span>
                    </div>
                  </th>
                </tr>

                {!isShut && inGroup.length === 0 && (
                  <tr>
                    <td className="pin-n" />
                    <td className="pin-client lock" colSpan={shown.length}>
                      Nobody at this stage
                    </td>
                  </tr>
                )}

                {!isShut &&
                  inGroup.map((r) => {
                    rowNumber += 1;
                    return (
                      <tr key={r.client_id}>
                        <td className="pin-n">{rowNumber}</td>
                        {shown.map((c, i) => (
                          <td
                            key={c.key}
                            className={[i === 0 ? "pin-client" : "", c.num ? "num" : ""]
                              .filter(Boolean)
                              .join(" ")}
                          >
                            {cell(r, c.key)}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
              </tbody>
              );
            })}
        </table>
      </div>

      {sorted.length === 0 && (
        <p className="empty">
          {rows.length === 0
            ? "Nobody is on the board — add the first client."
            : "Nothing matches — clear the search, the filters or the tile."}
        </p>
      )}
    </>
  );
}
