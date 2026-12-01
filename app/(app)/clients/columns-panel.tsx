import { setColumns } from "./column-actions";
import { ALWAYS, DEFAULT_COLUMNS, differenceSaid, isDefault } from "@/lib/list-columns";
import { CLIENT_SORTS, CLIENT_SORT_LABELS, type ClientSort } from "@/lib/list-filters";
import type { Role } from "@/lib/roles";

/**
 * The line above the table, and the panel behind it (C2).
 *
 * The mock-up puts the standing of the columns on one line - whose set this
 * is, what is put away, and the way to change it - rather than a toolbar of
 * controls over a table that is already the point of the screen.
 *
 * Server-rendered on purpose: it is a form of tick boxes and a button, and a
 * client component would ship a bundle to redraw ticks the browser already
 * knows how to draw.
 */
export function ColumnsPanel({
  role,
  firstName,
  shown,
}: {
  role: Role;
  firstName: string;
  shown: ClientSort[];
}) {
  const whose = isDefault(role, shown) ? `${role} default` : `${firstName}'s view`;
  const difference = differenceSaid(DEFAULT_COLUMNS[role], shown);

  return (
    <div className="row2 no-print" style={{ alignItems: "center", gap: 8, marginBottom: 8 }}>
      <span className="lock">Columns</span>
      <span style={{ fontWeight: 600 }}>{whose}</span>
      {difference && (
        <>
          <span aria-hidden="true">·</span>
          <span style={{ color: "var(--ink-dim)" }}>{difference}</span>
        </>
      )}
      <details>
        <summary style={{ cursor: "pointer" }}>change</summary>
        <form action={setColumns} style={{ marginTop: 8 }}>
          <div className="row2" style={{ flexWrap: "wrap", gap: 12 }}>
            {CLIENT_SORTS.map((c) => (
              <label key={c} style={{ fontSize: "var(--text-md)", color: "var(--ink)" }}>
                <input
                  type="checkbox"
                  name="col"
                  value={c}
                  defaultChecked={shown.includes(c)}
                  disabled={c === ALWAYS}
                  style={{ width: "auto", marginRight: 6 }}
                />
                {CLIENT_SORT_LABELS[c]}
              </label>
            ))}
          </div>
          <div className="row2" style={{ gap: 8, marginTop: 8 }}>
            <button className="btn" type="submit">
              Save columns
            </button>
            <button className="btn ghost" type="submit" name="reset" value="1">
              Back to the {role} default
            </button>
          </div>
        </form>
      </details>
    </div>
  );
}
