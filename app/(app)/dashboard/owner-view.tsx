import Link from "next/link";
import { HomeTiles } from "./home-tiles";
import { ownerTiles, whereEveryoneLands, type Lands, type OwnerCounts } from "@/lib/owner-view";
import { ROLE_LABEL, type Role } from "@/lib/roles";

/**
 * Home, for the owner (C6).
 *
 * Three things, in the order he reads them: the business as five numbers,
 * what the month has brought in, and where each person starts their day.
 *
 * The numbers are handed in rather than read here, because every one of them
 * belongs to a board that already shows it — this component's only job is to
 * lay them out, and `check-owner-view` holds the rule that none of them is
 * written into the markup.
 */
export function OwnerView({
  counts,
  month,
  staff,
}: {
  counts: OwnerCounts;
  /** This month's money, from billing_overview — what the Billing board shows. */
  month: { invoiced: number; paid: number };
  staff: { name: string; role: Role }[];
}) {
  const lands = whereEveryoneLands(staff, "Admin");
  const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

  return (
    <>
      <HomeTiles tiles={ownerTiles(counts)} />

      {/*
        A link, not a tile (owner, 1 December 2026).

        The mock-up draws "Warrant lines to match" as a fifth tile with a
        count on it, and a count is a read: check-warrants-stay refuses a
        warrant read from any file outside app/(app)/admin/warrants/, which
        is the half of the 14 November ruling no column grant can hold. The
        owner's answer was a link instead. A link names the screen and reads
        nothing, so the rule is untouched and the one place warrants live is
        still the one place they live.
      */}
      <p className="lock" style={{ marginTop: 8 }}>
        Warrant lines are matched on <Link href="/admin/warrants">Admin → Warrants</Link>
      </p>

      <div className="row2" style={{ alignItems: "flex-start", gap: 16, flexWrap: "wrap" }}>
        <section className="card" style={{ flex: "1 1 280px", minWidth: 0 }} aria-labelledby="owner-month">
          <h2 className="h2" id="owner-month">
            This month
          </h2>
          {/* Two rows, laid out with what the rest of the application already
              has rather than a stylesheet of their own. */}
          {[
            { label: "Invoiced", value: money(month.invoiced) },
            { label: "Paid", value: money(month.paid) },
          ].map((r) => (
            <div
              key={r.label}
              className="row2"
              style={{ justifyContent: "space-between", alignItems: "baseline", gap: 12, marginTop: 8 }}
            >
              <span>{r.label}</span>
              <span style={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{r.value}</span>
            </div>
          ))}
        </section>

        <section className="card" style={{ flex: "1 1 280px", minWidth: 0 }} aria-labelledby="owner-lands">
          <h2 className="h2" id="owner-lands">
            Where everyone lands
          </h2>
          {lands.length === 0 ? (
            <p className="empty">Nobody else is on the staff list yet — add them under Admin → People</p>
          ) : (
            <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0 }}>
              {lands.map((l: Lands) => (
                <li
                  key={l.name}
                  className="row2"
                  style={{ justifyContent: "space-between", alignItems: "baseline", gap: 12, marginTop: 6 }}
                >
                  <span>
                    {l.name} · {ROLE_LABEL[l.role]}
                  </span>
                  {l.isMine ? (
                    <span className="lock">Home (this)</span>
                  ) : (
                    <Link href={l.where}>{l.where}</Link>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
