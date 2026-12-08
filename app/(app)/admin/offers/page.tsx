import Link from "next/link";
import { PRACTICE_TZ } from "@/lib/constants";
import { requireStaff } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { PageHead } from "../../page-head";
import { DataTable } from "../../data-table";
import { Answer } from "./answer";

/**
 * Offers from USOR (0427).
 *
 * USOR sends an Invitation to Submit Offers to every provider on a service
 * list: a person, a county, the services wanted, and a question. Until 7
 * December 2026 these arrived in the document queue labelled "No client
 * match" — 139 of them, the oldest 59 days old — alongside the authorizations
 * and forms the practice actually had to act on, because the queue had no way
 * to say that an offer is not a client's document and never had a folder to
 * match.
 *
 * They are a decision, so they get a list with the decision on it.
 */
export const dynamic = "force-dynamic";

type Row = {
  id: string;
  came_in: string;
  what: string;
  said: string | null;
  who_sent_it: string | null;
  answer: string;
  answered_by: string | null;
  answered_at: string | null;
  working_days_waiting: number;
  late: boolean;
};

const day = (at: string | null) =>
  at
    ? new Date(at).toLocaleDateString("en-US", {
        timeZone: PRACTICE_TZ,
        month: "short",
        day: "numeric",
      })
    : "";

export default async function OffersPage({
  searchParams,
}: {
  searchParams: Promise<{ show?: string }>;
}) {
  const me = await requireStaff();
  const { show } = await searchParams;
  const all = show === "all";

  if (me.role !== "Admin" && me.role !== "Reports") {
    return (
      <>
        <PageHead title="Offers from USOR" context="What the practice has been asked to take on" />
        <div className="alert">Offers are Admin&apos;s and Reports&apos;.</div>
      </>
    );
  }

  const supabase = await createClient();
  const { data } = await supabase
    .from("offers_from_usor")
    .select("id, came_in, what, said, who_sent_it, answer, answered_by, answered_at, working_days_waiting, late")
    .order("came_in", { ascending: true });

  const offers = (data ?? []) as Row[];
  const waiting = offers.filter((o) => o.answer === "Waiting");
  const late = waiting.filter((o) => o.late).length;
  const shown = all ? offers : waiting;

  return (
    <>
      <PageHead
        title="Offers from USOR"
        context="What the practice has been asked to take on, oldest first"
      />

      <div className="segmented" role="group" aria-label="Which offers" style={{ marginBottom: 12 }}>
        <Link href="/admin/offers" className={!all ? "on" : undefined}>
          Unanswered ({waiting.length})
        </Link>
        <Link href="/admin/offers?show=all" className={all ? "on" : undefined}>
          Every offer ({offers.length})
        </Link>
      </div>

      {late > 0 && (
        <p className="alert warn">
          {late} {late === 1 ? "offer has" : "offers have"} been waiting more than a working day.
        </p>
      )}

      <div className="card" style={{ padding: 0 }}>
        <DataTable
          label="offers"
          sortBy
          pageSize={50}
          empty="No offers waiting — USOR sends one when it wants a provider for somebody."
          columns={[
            { key: "came", label: "Came in" },
            { key: "about", label: "What it says" },
            { key: "waiting", label: "Waiting" },
            { key: "answer", label: "Answer" },
          ]}
          rows={shown.map((o) => ({
            key: o.id,
            text: [o.what, o.said, o.who_sent_it, o.answer].filter(Boolean).join(" "),
            sort: {
              came: o.came_in,
              about: o.said ?? o.what,
              waiting: o.working_days_waiting,
              answer: o.answer,
            },
            cells: {
              came: day(o.came_in),
              about: (
                <>
                  <div>{o.said ?? o.what}</div>
                  <div className="muted small">{o.what}</div>
                </>
              ),
              waiting:
                o.answer === "Waiting" ? (
                  <span className={o.late ? "chip bad" : undefined}>
                    {o.working_days_waiting} working {o.working_days_waiting === 1 ? "day" : "days"}
                  </span>
                ) : (
                  ""
                ),
              answer:
                o.answer === "Waiting" ? (
                  <Answer documentId={o.id} />
                ) : (
                  <>
                    <div>{o.answer}</div>
                    <div className="muted small">
                      {[o.answered_by, day(o.answered_at)].filter(Boolean).join(", ")}
                    </div>
                  </>
                ),
            },
          }))}
        />
      </div>
    </>
  );
}
