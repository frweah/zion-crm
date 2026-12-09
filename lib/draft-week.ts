import "server-only";

import { assembleClientPeriod } from "./client-period.ts";
import { createAdminClient } from "./supabase/admin.ts";
import { mayDraft, weeklyText } from "./weekly-text.ts";

/**
 * Drafting the week's texts, for the Friday sweep and for the button.
 *
 * This was `draft_weekly_updates(date)` in the database, and the loop it ran
 * is the loop below: every active client, then every contact flagged to
 * receive updates. What has moved is where the words come from. The function
 * called `weekly_update_facts`, which reads `lead_matches` and nothing else,
 * so a week holding a meeting, a coaching session and a start date read as a
 * week with nothing in it. The words now come from `lib/weekly-text.ts`,
 * which reads the assembly layer, which reads the classifier - one answer to
 * "what may be said to a client", shared with the counselor report.
 *
 * Two things carry over unchanged, because both were right:
 *
 *   It is safe to run twice. A draft that exists is left alone, edits and
 *   all, by the unique index the insert conflicts on.
 *
 *   A contact with no number gets a draft too: the screen says it cannot be
 *   sent and why, which is how somebody finds out that a number is missing.
 *
 * It runs as the service role. The function was SECURITY DEFINER and drafted
 * for the whole practice on behalf of any active staff member, and the two
 * tables refuse an insert from every session but a bypassing one - both
 * INSERT policies on `weekly_update_items` are restrictive and one of them is
 * `false`. So the privilege is the same as it was; the caller is what checks
 * that somebody is staff before asking for it.
 */
export type DraftWeekResult = {
  drafted: number;
  /** How many of the drafts are the week with nothing in it. */
  fallbacks: number;
  /** Clients the gate held back, counted rather than named. */
  held: number;
};

type ClientRow = {
  id: string;
  name: string | null;
  language: string | null;
  status: string | null;
  phone: string | null;
};

export async function draftWeeklyUpdates(weekStart: string): Promise<DraftWeekResult> {
  /*
   * The service role, reached for here rather than taken as a parameter.
   *
   * Both of these tables refuse an insert from every session but a bypassing
   * one, and an RLS refusal on an insert is silent - it matches no rows and
   * reports success. A function that took its client from the caller would
   * draft nothing, say it drafted nothing, and look like a quiet Friday.
   * `check-writes` asks this question of every file that writes, and it asked
   * it of this one.
   */
  const admin = createAdminClient();

  const from = weekStart;
  const to = (() => {
    const d = new Date(`${weekStart}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 6);
    return d.toISOString().slice(0, 10);
  })();

  const [clients, contacts, closures, appointments, interviews] = await Promise.all([
    admin
      .from("clients")
      .select("id, name, language, status, phone")
      .eq("status", "Active")
      .is("merged_into", null),
    admin
      .from("client_contacts")
      .select("id, client_id, name, phone, active, receives_updates")
      .eq("active", true)
      .eq("receives_updates", true),
    // The closure signal, over the whole history rather than the week: a case
    // closed in October is not reopened by the week rolling over. Ordered so
    // the first line seen for a client is its latest.
    admin
      .from("contact_log")
      .select("client_id, date, method")
      .in("method", ["Closed", "Reactivated"])
      .order("date", { ascending: false }),
    admin
      .from("calendar_events")
      .select("client_id, starts_at")
      .gt("starts_at", new Date().toISOString())
      .lt("starts_at", new Date(Date.now() + 14 * 864e5).toISOString())
      .order("starts_at"),
    admin
      .from("lead_matches")
      .select("client_id, interview_on")
      .is("in_error_at", null)
      .gt("interview_on", to)
      .lte("interview_on", new Date(new Date(`${to}T00:00:00Z`).getTime() + 14 * 864e5).toISOString().slice(0, 10))
      .order("interview_on"),
  ]);

  for (const q of [clients, contacts, closures, appointments, interviews]) {
    if (q.error) throw new Error(q.error.message);
  }

  // The latest closure-or-reactivation line per client decides. Both methods
  // are in one read and the newest wins, so a reactivated client is not held.
  const closed = new Map<string, boolean>();
  for (const c of closures.data ?? []) {
    if (!c.client_id || closed.has(c.client_id)) continue;
    closed.set(c.client_id, c.method === "Closed");
  }

  const firstOf = <T extends { client_id: string | null }>(rows: T[] | null) => {
    const m = new Map<string, T>();
    for (const r of rows ?? []) if (r.client_id && !m.has(r.client_id)) m.set(r.client_id, r);
    return m;
  };
  const nextAppointment = firstOf(appointments.data);
  const nextInterview = firstOf(interviews.data);

  const forClient = new Map<string, { id: string; name: string | null; phone: string | null }[]>();
  for (const t of contacts.data ?? []) {
    if (!t.client_id) continue;
    const list = forClient.get(t.client_id) ?? [];
    list.push({ id: t.id, name: t.name, phone: t.phone });
    forClient.set(t.client_id, list);
  }

  let drafted = 0;
  let fallbacks = 0;
  let held = 0;

  for (const client of (clients.data ?? []) as ClientRow[]) {
    if (!mayDraft({ status: client.status ?? "", closed: closed.get(client.id) === true })) {
      held += 1;
      continue;
    }

    const period = await assembleClientPeriod(admin, client.id, from, to);
    const number = await admin.rpc("client_texting_number", { p_client: client.id });
    if (number.error) throw new Error(number.error.message);

    const who = {
      clientFirst: client.name ?? "",
      nextAppointment: nextAppointment.get(client.id)?.starts_at ?? null,
      nextInterview: nextInterview.get(client.id)?.interview_on ?? null,
    };

    // The client's own copy.
    const own = weeklyText(period, who);
    const made = await admin
      .from("weekly_updates")
      .insert({
        week_start: weekStart,
        client_id: client.id,
        contact_id: null,
        phone: (number.data as string | null) ?? null,
        language: client.language ?? undefined,
        body: own.body,
        facts: { from, to, fallback: own.fallback, items: own.items.length },
      })
      .select("id")
      .maybeSingle();
    // A draft that already exists is the conflict, and it is left alone.
    if (made.error && !/duplicate key|unique/i.test(made.error.message)) {
      throw new Error(made.error.message);
    }
    if (made.data?.id) {
      drafted += 1;
      if (own.fallback) fallbacks += 1;
      if (own.items.length) {
        /**
         * The list as sent, so a reply of "3 NO" is answerable next week.
         *
         * Written from the same render that produced the body, in the same
         * order. Recomputed when the reply arrived, one more application
         * logged on the Saturday would renumber everything and the client's
         * answer would land on an employer they never rated.
         */
        const items = await admin.from("weekly_update_items").insert(
          own.items.map((i) => ({
            update_id: made.data!.id,
            item_no: i.item_no,
            match_id: i.match_id as string,
            label: i.label,
          })),
        );
        if (items.error) throw new Error(items.error.message);
      }
    }

    // And each contact who receives them.
    for (const contact of forClient.get(client.id) ?? []) {
      const theirs = weeklyText(period, { ...who, contactFirst: contact.name ?? "" });
      const copy = await admin.from("weekly_updates").insert({
        week_start: weekStart,
        client_id: client.id,
        contact_id: contact.id,
        phone: contact.phone,
        language: client.language ?? undefined,
        body: theirs.body,
        facts: { from, to, fallback: theirs.fallback, items: 0 },
      });
      if (copy.error && !/duplicate key|unique/i.test(copy.error.message)) {
        throw new Error(copy.error.message);
      }
      if (!copy.error) {
        drafted += 1;
        if (theirs.fallback) fallbacks += 1;
      }
    }
  }

  return { drafted, fallbacks, held };
}
