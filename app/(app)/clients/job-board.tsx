import Link from "next/link";
import { HomeTiles } from "../dashboard/home-tiles";
import { DataTable } from "../data-table";
import { ActionPill } from "../action-pill";
import { appliedSaid, jobTiles, lookingFor, preferencesMissing, ratingSaid, type JobCounts } from "@/lib/job-board";
import type { NextStep } from "@/lib/next-steps";

export type JobRow = {
  id: string;
  name: string;
  /** On their way in rather than in the search: Intake or Assessment. */
  arriving: boolean;
  schedule: string | null;
  preferred_locations: string | null;
  appliedThisWeek: number;
  rating: { employer: string | null; answer: string | null } | null;
  next: NextStep | null;
};

/**
 * The job search board (C7).
 *
 * Five columns, and every one of them is a thing somebody acts on: who they
 * are, what they are looking for, what has gone out this week, what the last
 * employer said, and the one next step. The next step is `ActionPill`, the
 * same component the record's strip and the Clients board draw, so the three
 * cannot say different things about the same client.
 *
 * What each cell says is `lib/job-board.ts`, where check-job-board runs it
 * over made-up clients. Nothing is worked out here.
 */
export function JobBoard({
  rows,
  counts,
  weekOf,
}: {
  rows: JobRow[];
  counts: JobCounts;
  weekOf: string;
}) {
  const columns = [
    { key: "name", label: "Client" },
    { key: "looking", label: "Looking for" },
    { key: "week", label: "This week" },
    { key: "rating", label: "Last rating" },
    { key: "next", label: "Next step", sortable: false },
  ];

  const tableRows = rows.map((r) => ({
    key: r.id,
    text: [r.name, lookingFor(r), ratingSaid(r.rating)].join(" "),
    sort: {
      name: r.name.toLowerCase(),
      looking: lookingFor(r),
      week: r.arriving ? -1 : r.appliedThisWeek,
      rating: r.arriving ? "—" : ratingSaid(r.rating),
    },
    cells: {
      name: (
        <Link href={`/clients/${r.id}`} style={{ color: "inherit", fontWeight: 600 }}>
          {r.name}
        </Link>
      ),
      looking: preferencesMissing(r) ? (
        <>
          <span className="lock">Not set</span>{" "}
          <Link href={`/clients/${r.id}?tab=jobs`}>ask at intake</Link>
        </>
      ) : (
        lookingFor(r)
      ),
      week: appliedSaid(r.appliedThisWeek, r.arriving),
      rating: ratingSaid(r.rating),
      next: r.next ? <ActionPill step={r.next} /> : <span className="lock">—</span>,
    },
  }));

  return (
    <>
      <HomeTiles tiles={jobTiles(counts, weekOf)} />
      <div className="card" style={{ padding: 0, marginTop: 12 }}>
        <DataTable
          label="job search"
          filter={false}
          pageSize={50}
          columns={columns}
          rows={tableRows}
          empty="Nobody is in the job search yet — put a client on the board from Clients"
        />
      </div>
    </>
  );
}
