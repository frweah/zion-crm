"use server";

import { createClient } from "@/lib/supabase/server";
import { getCurrentStaff } from "@/lib/session";
import { hrefFor, rankHits, worthAsking, type Hit } from "@/lib/search-kinds";
import { findWarrants } from "./admin/warrants/search";

/**
 * Finding a client from anywhere (Ctrl+K).
 *
 * The matching is the database's (search_clients, 0109) so that what the box
 * finds and what anything else finds are the same thing. With nothing typed
 * it answers with the records this person has had open lately, which is the
 * common case: you are coming back to somebody you were just with.
 */
export type Found = {
  id: string;
  name: string;
  client_no: number | null;
  stage: string | null;
  status: string | null;
  assigned_name: string | null;
  counselor_name: string | null;
  recent: boolean | null;
};

export async function findClients(query: string): Promise<Found[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("search_clients", { p_query: query.slice(0, 80), p_limit: 12 });
  return (data ?? []) as Found[];
}

/**
 * Everything else the box can find (C4).
 *
 * The box has found clients and nothing else since it was built, so somebody
 * holding an authorization number went to Billing and read a list to get to
 * the thing they were already holding. It now answers with the thing.
 *
 * Who may see what is the database's answer, not this function's: every query
 * below runs as the person, so a role that may not read authorizations gets
 * no authorizations and no error worth showing. The one thing decided here is
 * how many of each to ask for, so that one noisy source cannot crowd the
 * others out of a list of eight.
 *
 * Warrants are not here on purpose — lib/search-kinds.ts says why.
 */
const PER_KIND = 4;

export async function findEverything(query: string): Promise<Hit[]> {
  const q = query.trim().slice(0, 80);
  if (!worthAsking(q)) return [];

  const me = await getCurrentStaff();
  if (!me) return [];

  const supabase = await createClient();
  const like = `%${q}%`;

  const [auths, counselors, docs] = await Promise.all([
    supabase
      .from("authorizations")
      .select("id, client_id, number, service_type")
      .ilike("number", like)
      .limit(PER_KIND),
    supabase.from("counselors").select("id, name").ilike("name", like).limit(PER_KIND),
    supabase
      .from("client_documents")
      .select("id, client_id, filename")
      .ilike("filename", like)
      .limit(PER_KIND),
  ]);

  // One read for the names, rather than an embed on each query. Two foreign
  // keys into one table is how a panel comes back empty with PGRST201, and a
  // search that silently loses its labels is worse than one that is slower.
  const clientIds = [
    ...new Set([
      ...(auths.data ?? []).map((a) => a.client_id),
      ...(docs.data ?? []).map((d) => d.client_id),
    ].filter(Boolean) as string[]),
  ];
  const names = new Map<string, string>();
  if (clientIds.length) {
    const { data } = await supabase.from("clients").select("id, name").in("id", clientIds);
    for (const c of data ?? []) names.set(c.id, c.name);
  }

  const hits: Hit[] = [];

  for (const a of auths.data ?? []) {
    const whose = a.client_id ? names.get(a.client_id) : null;
    hits.push({
      kind: "authorization",
      id: a.id,
      title: a.number ?? "",
      detail: [a.service_type, whose].filter(Boolean).join(" · "),
      ident: a.number ?? undefined,
      href: hrefFor("authorization", a.id),
    });
  }

  for (const c of counselors.data ?? []) {
    hits.push({
      kind: "counselor",
      id: c.id,
      title: c.name,
      detail: "counselor",
      href: hrefFor("counselor", c.id),
    });
  }

  for (const d of docs.data ?? []) {
    if (!d.id) continue;
    const whose = d.client_id ? names.get(d.client_id) : null;
    hits.push({
      kind: "document",
      id: d.id,
      title: d.filename ?? "",
      detail: whose ? `document · ${whose}` : "document",
      href: hrefFor("document", d.id, d.client_id ?? undefined),
    });
  }

  /*
   * And the warrants, which only the owner will ever get rows for (owner, 1
   * December 2026).
   *
   * The read is `app/(app)/admin/warrants/search.ts`, because a warrant
   * column may be named there and nowhere else under `app/`. The gate is the
   * database's: the policy on warrant_lines is warrant_hands(), so a Billing
   * seat asking gets nothing back. The role test here saves a query that
   * would return nothing; it is not the rule, and must never become the only
   * thing standing between a voucher and somebody who may not see one.
   */
  if (me.role === "Admin") {
    for (const w of await findWarrants(q)) {
      hits.push({
        kind: "warrant",
        id: w.id,
        title: w.number,
        detail: [w.who, w.amount == null ? null : `$${Number(w.amount).toFixed(2)}`]
          .filter(Boolean)
          .join(" · "),
        ident: w.number,
        // The queue, carrying no number: an address is written to history and
        // to logs, and a voucher does not belong in either.
        href: hrefFor("warrant", w.id),
      });
    }
  }

  return rankHits(hits, q).slice(0, 8);
}
