import Link from "next/link";

import { MONEY_WORDS } from "@/lib/money-words";
import { worstFirst, type NextStep } from "@/lib/next-steps";
import { ActionPill } from "../../action-pill";

/**
 * What this client needs, under their name.
 *
 * Worked out by `next_steps` (0405), which is the one answer every screen
 * reads - the board's cell, this strip, the rail counts, Home and the nightly
 * alerts. Before it the strip had its own nine rules and the board had four
 * others, and on 27 November 2026 four records said "Nothing is due" about a
 * client with an overdue task the board was naming in the next column.
 *
 * Each item says what it is, what makes it due, and opens where it is dealt
 * with - one tap, not a hunt through six tabs.
 *
 * Nothing due is worth saying out loud: a record with a clear strip is the
 * answer to "is there anything I should be doing for this person", and an
 * empty space is not an answer.
 */
export function WhatsNext({ items }: { items: NextStep[] }) {
  if (items.length === 0) {
    return (
      <p className="next-clear no-print">
        Nothing is due for this client: nothing unanswered, no task open, no form holding up billing.
      </p>
    );
  }

  return (
    <ul className="next-strip no-print" aria-label="What is next for this client">
      {worstFirst(items).map((item, i) => (
        <li key={`${item.kind}-${i}`} className={item.severity <= 1 ? "soon" : undefined}>
          <Link href={item.action_href}>
            <b>{item.what}</b>
            {item.who && <span className="next-detail">{item.who}</span>}
          </Link>{" "}
          {/* The pill is the fix where the kind names one (C1). */}
          <ActionPill step={item} showWhat={false} />
        </li>
      ))}
    </ul>
  );
}

/**
 * What is owed on this record, beside the actions.
 *
 * This was a line of nine facts - the stage, the two seats, the counselor,
 * the office, the texting state - and the rail says all of those now, once,
 * on every section (B2). What is left is the figure, which cannot move to
 * the rail: the rail is the shape the Clients board reads, and that board
 * carries no money by a rule older than this one.
 */
export function StatusLine({
  billingName,
  unbilled,
  clientId,
}: {
  billingName: string | null;
  unbilled: number;
  clientId: string;
}) {
  const money = (n: number) =>
    `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return (
    <span className="status-line">
      <span>Billing {billingName ?? "nobody"}</span>
      {unbilled > 0 && (
        <>
          {" · "}
          <Link
            href={`/clients/${clientId}?tab=billing`}
            className="chip warn"
            style={{ textDecoration: "none" }}
          >
            {/* The words the figure means, not a word of this screen's own
                (owner, 25 September 2026). */}
            {money(unbilled)} {MONEY_WORDS.unbilled}
          </Link>
        </>
      )}
    </span>
  );
}
