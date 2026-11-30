import Link from "next/link";

import { sectionsFor, sectionHref, type ClientSection } from "@/lib/client-tabs";

/**
 * The record's section strip.
 *
 * One component rather than markup on each screen, because the record is a
 * `?tab=` for five of its sections and a page of its own for Reports, and a
 * strip written twice is a strip that lists six places on one screen and five
 * on the other. It is the only tab strip on the record: a filter or a period
 * inside a section is `.segmented`.
 */
export function RecordSections({
  clientId,
  current,
  isAdmin,
}: {
  clientId: string;
  current: ClientSection;
  /** Admin is shown a seventh section; everybody else is shown six. */
  isAdmin: boolean;
}) {
  return (
    <nav className="tabs">
      {sectionsFor(isAdmin).map((t) => (
        <Link
          key={t.key}
          href={sectionHref(clientId, t)}
          className={t.key === current ? "on" : ""}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
