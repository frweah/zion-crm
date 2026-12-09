import Link from "next/link";
import { requireStaff } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { today } from "@/lib/constants";
import { PageHead } from "../page-head";
import { DataTable } from "../data-table";
import { AddTeamFile, type PickableMonth } from "./add-team-file";
import { TeamFileActions } from "./team-file-actions";

/**
 * Reports › Team files — the drawer the team leaves reports in
 * (owner, 2 December 2026).
 *
 * "A shared drawer for reports the team drops for each other, built the same
 * way as client Documents."
 *
 * Everybody active can open what is in here, which is the point of it: a
 * monthly report written for a counselor is no use in the writer's inbox.
 * What is not in here is anything restricted — that belongs on the client's
 * own record, where the restricted rule can hold it — and anything Admin's
 * alone, which the warrant refusal in 0416 takes care of as a file is filed.
 *
 * Ordered by the month it covers, newest first, rather than drawn in bands:
 * one sortable list filters and sorts as a whole, and a heading per month
 * would fragment both. The owner ruled on that wording.
 */
export const dynamic = "force-dynamic";

type FileRow = {
  id: string;
  filename: string;
  storage_path: string;
  category: string;
  month: string;
  note: string;
  uploaded_by: string | null;
  uploaded_by_name: string;
  created_at: string;
  client_id: string | null;
  in_error_at: string | null;
};

/** "2026-11-01" → "November 2026", without letting a timezone near it. */
function monthName(month: string): string {
  const [year, m] = month.split("-");
  const names = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];
  return `${names[Number(m) - 1] ?? month} ${year}`;
}

/** "2026-12-01" → "1 Dec", for the date a thing was filed. */
function shortDate(stamp: string): string {
  const d = new Date(stamp);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "America/Denver" });
}

/** The first of a month, this many months back from the one `date` is in. */
function monthBack(date: string, back: number): string {
  const [year, m] = date.split("-").map(Number);
  const total = year * 12 + (m - 1) - back;
  return `${String(Math.floor(total / 12)).padStart(4, "0")}-${String((total % 12) + 1).padStart(2, "0")}-01`;
}

export default async function TeamFilesPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; who?: string }>;
}) {
  const me = await requireStaff();
  const { type, who } = await searchParams;

  const supabase = await createClient();
  const [{ data: files }, { data: categories }, { data: clients }] = await Promise.all([
    supabase
      .from("team_files")
      // The client's name is read below rather than embedded: a report can
      // point at a client who has since been closed, and the picker's list
      // stops at the active ones.
      .select(
        "id, filename, storage_path, category, month, note, uploaded_by, uploaded_by_name, created_at, client_id, in_error_at",
      )
      .order("month", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("team_file_categories")
      .select("key, label")
      .eq("active", true)
      .order("sort_order"),
    supabase.from("clients").select("id, name").neq("status", "Closed").order("name"),
  ]);

  /*
   * A file withdrawn as added in error leaves the drawer and stays on file.
   *
   * Admin keeps seeing it, marked, because the alternative is that a
   * withdrawal can only be undone by somebody who cannot see what they are
   * undoing. Everybody else reads a drawer with the mistake out of it, which
   * is the whole point of withdrawing one.
   */
  const isAdmin = me.role === "Admin";
  const all = ((files ?? []) as FileRow[]).filter((f) => isAdmin || !f.in_error_at);
  const kinds = categories ?? [];

  // The names of whoever the rows point at, closed clients included.
  const linked = [...new Set(all.map((f) => f.client_id).filter((id): id is string => !!id))];
  const { data: named } = linked.length
    ? await supabase.from("clients").select("id, name").in("id", linked)
    : { data: [] as { id: string; name: string }[] };
  const nameOf = new Map((named ?? []).map((c) => [c.id, c.name]));

  // Who has filed anything, for the second filter. Read off the rows rather
  // than off the staff list: a filter offering six people who have never
  // filed a report is a filter nobody uses twice.
  const filers = [...new Set(all.map((f) => f.uploaded_by_name).filter(Boolean))].sort();

  const shown = all
    .filter((f) => !type || f.category === type)
    .filter((f) => !who || f.uploaded_by_name === who);

  // The last fifteen months and the next one. A monthly report is filed in
  // the month after the one it covers, so last month is the default; the
  // month ahead is there for anything written early.
  const start = today();
  const months: PickableMonth[] = [];
  for (let back = -1; back < 15; back += 1) {
    const value = monthBack(start, back);
    months.push([value, monthName(value)]);
  }

  const where = (next: { type?: string; who?: string }) => {
    const params = new URLSearchParams();
    const t = next.type ?? type;
    const w = next.who ?? who;
    if (t) params.set("type", t);
    if (w) params.set("who", w);
    const query = params.toString();
    return query ? `/team-files?${query}` : "/team-files";
  };

  return (
    <>
      <PageHead title="Team files" context="Reports the team leaves for each other" />

      <AddTeamFile
        categories={kinds}
        clients={clients ?? []}
        months={months}
        defaultMonth={monthBack(start, 1)}
      />

      <div className="segmented" role="group" aria-label="What kind" style={{ marginBottom: 12 }}>
        <Link href={where({ type: "" })} className={!type ? "on" : undefined}>
          Everything ({all.filter((f) => !who || f.uploaded_by_name === who).length})
        </Link>
        {kinds.map((k) => (
          <Link key={k.key} href={where({ type: k.key })} className={type === k.key ? "on" : undefined}>
            {k.label}
          </Link>
        ))}
      </div>

      {filers.length > 1 && (
        <div className="segmented" role="group" aria-label="Who filed it" style={{ marginBottom: 12 }}>
          <Link href={where({ who: "" })} className={!who ? "on" : undefined}>
            Anybody
          </Link>
          {filers.map((name) => (
            <Link key={name} href={where({ who: name })} className={who === name ? "on" : undefined}>
              {name}
            </Link>
          ))}
        </div>
      )}

      <div className="card" style={{ padding: 0 }}>
        <DataTable
          label="files"
          sortBy
          pageSize={50}
          initialSort={null}
          columns={[
            { key: "month", label: "Month" },
            { key: "kind", label: "Type" },
            { key: "name", label: "Name" },
            { key: "client", label: "Client" },
            { key: "by", label: "Added by" },
            { key: "added", label: "Added" },
            { key: "do", label: "", sortable: false },
          ]}
          rows={shown.map((f) => ({
            key: f.id,
            cells: {
              month: monthName(f.month),
              kind: f.category,
              name: (
                <>
                  {f.filename}
                  {f.in_error_at && (
                    <div style={{ color: "var(--warn)", fontSize: "var(--text-sm)" }}>
                      Removed from view
                    </div>
                  )}
                  {f.note && (
                    <div className="lock" style={{ whiteSpace: "normal" }}>
                      {f.note}
                    </div>
                  )}
                </>
              ),
              client: (f.client_id && nameOf.get(f.client_id)) || "—",
              by: f.uploaded_by_name,
              added: shortDate(f.created_at),
              do: (
                <TeamFileActions
                  file={f}
                  canRemove={isAdmin}
                  canCorrect={isAdmin || f.uploaded_by === me.id}
                  categories={kinds}
                  clients={clients ?? []}
                  months={months}
                />
              ),
            },
            sort: {
              month: f.month,
              name: f.filename,
              client: (f.client_id && nameOf.get(f.client_id)) || "",
              added: f.created_at,
            },
            text: `${f.filename} ${f.note} ${f.category} ${(f.client_id && nameOf.get(f.client_id)) || ""} ${f.uploaded_by_name} ${monthName(f.month)}`,
          }))}
          empty={
            type || who
              ? "Nothing filed under that — clear the filter to see the rest."
              : "Nothing yet — add the first report the team should be able to find."
          }
        />
      </div>
    </>
  );
}
