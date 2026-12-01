/**
 * Home as the owner's view (C6).
 *
 * Home showed the same six personal tiles to everybody: what you have clocked,
 * what is waiting for your reply, your tasks, your appointments, your clients,
 * your notifications. For five of the six roles that is the right screen. For
 * the owner it was a seventh copy of a view he already had on five other
 * screens, and the things only he can act on — a stage change to approve, a
 * warrant line nobody has matched, a month's reports still unsent — were
 * spread across as many screens as there were things.
 *
 * So for Admin the tiles are the business and the decisions that are his
 * alone. The mock-up's own rule is the important one: *nothing here is typed
 * in*. Every number comes from the function the board it links to already
 * uses, so a figure on Home and the figure on the screen it opens cannot
 * disagree — which is the failure the client threads board was built to end.
 */

import { ROLE_NAMES, canReach, landingFor, type Role } from "./roles.ts";

/**
 * What the owner's tiles count, read from the boards' own functions.
 *
 * Every field is a number somebody else's screen already shows. Where this
 * file is the only place a figure exists, that figure does not belong here.
 */
export type OwnerCounts = {
  /** billing_overview.to_bill — delivered, not invoiced. */
  toBill: number;
  /** billing_overview.overdue_count — how many of those are late. */
  overdue: number;
  /** report_board_rows for the period, not yet sent. */
  reportsNotSent: number;
  /** The month those reports are for, said as a word: "October". */
  reportsPeriod: string;
  /** client_threads_board, the 'quiet' group — nobody has reached them in 14 days. */
  quiet: number;
  /** client_stage_requests still waiting on a decision (0372). */
  stageRequests: number;
};

export type OwnerTile = {
  key: string;
  label: string;
  value: string;
  note: string;
  href: string;
  bad?: boolean;
};

const money = (n: number) =>
  `$${Math.round(n).toLocaleString("en-US")}`;

/**
 * The five tiles, in the order the owner reads them: money first, then the
 * work that is late, then the two decisions nobody else may take.
 *
 * A tile is marked `bad` only when its own number is not zero. A tile that
 * draws the eye while saying nothing is how somebody learns to stop looking.
 */
export function ownerTiles(c: OwnerCounts): OwnerTile[] {
  return [
    {
      key: "to-bill",
      label: "Delivered, not invoiced",
      value: money(c.toBill),
      note: c.overdue > 0 ? `${c.overdue} overdue` : "nothing overdue",
      href: "/billing",
      bad: c.overdue > 0,
    },
    {
      key: "reports",
      label: `${c.reportsPeriod} reports not sent`,
      value: String(c.reportsNotSent),
      note: "written or not, still unsent",
      href: "/client-reports",
      bad: c.reportsNotSent > 0,
    },
    {
      key: "quiet",
      label: "No contact in 14 days",
      value: String(c.quiet),
      note: "on any channel",
      href: "/communication/threads",
      bad: c.quiet > 0,
    },
    /*
     * The mock-up's fifth tile is "Warrant lines to match", and it is not
     * here. Everything warrant-related lives on Admin → Warrants and nowhere
     * else (owner, 14 November 2026), and `check-warrants-stay` holds the
     * half no column grant can: it refuses a warrant read from any file
     * outside app/(app)/admin/warrants/, which is where this screen tried to
     * put one. A count is not a voucher number and Home-for-Admin is Admin's
     * screen, so the tile may well be fine — but relaxing a warrant rule is
     * the owner's to do, not a thing to do unattended to fit a tile in.
     */
    {
      key: "stage",
      label: "Stage-change requests",
      value: String(c.stageRequests),
      note: "waiting on you",
      href: "/clients?tab=board",
      bad: c.stageRequests > 0,
    },
  ];
}

/**
 * Where everybody lands, read from the same rule the front door uses.
 *
 * On the mock-up this is a panel of five rows, and its only job is to let the
 * owner see at a glance that each person starts the day on their own work. It
 * asks `landingFor`, so it cannot say one thing while the door does another —
 * which is exactly what had happened to Job Coach and Case Manager before C5.
 */
export type Lands = { name: string; role: Role; where: string; isMine: boolean };

export function whereEveryoneLands(
  staff: readonly { name: string; role: Role }[],
  me: Role,
): Lands[] {
  return staff.map((s) => ({
    name: s.name,
    role: s.role,
    where: landingFor(s.role),
    isMine: s.role === me,
  }));
}

/** Every role's landing, for the check: nobody may be shown a screen they cannot open. */
export function everyLanding(): { role: Role; where: string; reachable: boolean }[] {
  return ROLE_NAMES.map((role) => ({
    role,
    where: landingFor(role),
    // On the path alone: a landing may carry a tab — the job search lands on
    // the Clients screen's job board (C7) — and canReach has always matched
    // on the path, because refusing somebody a tab they can reach by
    // clicking would be a gate that only annoys.
    reachable: canReach(role, landingFor(role).split("?")[0]),
  }));
}
