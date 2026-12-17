import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { createAdminClient } from "@/lib/supabase/admin";
import { today } from "@/lib/constants";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type ThreadRow = {
  client_id: string | null;
  client_name: string | null;
  waiting_hours: number | null;
};

async function handle(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const provided =
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    request.nextUrl.searchParams.get("secret");
  if (!secret || provided !== secret) {
    return NextResponse.json({ error: "Not authorised." }, { status: 401 });
  }

  const admin = createAdminClient();
  /*
   * `client_threads_board` is a function, not a view (0379), so it is called
   * rather than selected from - the same way both screens that read it do.
   * There is no `needs_reply` column either: which group a thread is in is the
   * `grp` column, one of "Waiting on approval", "Needs a reply" and "Quiet",
   * and "needs a reply" is the rule CLAUDE.md records rather than a flag on a
   * row. Asked of the database rather than guessed: nothing in `pg_class` is
   * called client_threads_board at all.
   */
  const { data: threads, error } = await admin
    .rpc("client_threads_board", {})
    .select("client_id, client_name, waiting_hours")
    .eq("grp", "Needs a reply")
    .order("waiting_hours", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const all = (threads ?? []) as ThreadRow[];
  const overdue = all.filter((t) => (t.waiting_hours ?? 0) > 7 * 24);

  if (!overdue.length) {
    return NextResponse.json({ logged: 0, skipped: all.length });
  }

  const anthropic = new Anthropic();
  const dateStr = today();

  const list = overdue
    .map(
      (t) =>
        `${t.client_id}: ${Math.round((t.waiting_hours ?? 0) / 24)} days without a reply`,
    )
    .join("\n");

  const response = await anthropic.messages.create({
    model: "claude-opus-5-5",
    max_tokens: 2048,
    thinking: { type: "adaptive" },
    system:
      "You write brief internal contact-log notes for a vocational rehabilitation CRM. Each note is one sentence saying how long a client has been waiting for a reply. No names, no markdown.",
    messages: [
      {
        role: "user",
        content: `Write a contact-log note for each client below. Reply with only a JSON array and nothing else:\n[\n  {"client_id": "<id>", "note": "<one sentence>"}\n]\n\nClients:\n${list}`,
      },
    ],
  });

  const textBlock = response.content.find((b) => b.type === "text");
  const rawText = textBlock ? (textBlock as Anthropic.TextBlock).text : "";

  let notes: { client_id: string; note: string }[] = [];
  try {
    const match = rawText.match(/\[[\s\S]*\]/);
    if (match) notes = JSON.parse(match[0]);
  } catch {
    notes = overdue.map((t) => ({
      client_id: t.client_id ?? "",
      note: `Unreplied message — ${Math.round((t.waiting_hours ?? 0) / 24)} days without a reply. Flagged by nightly assistant review.`,
    }));
  }

  let logged = 0;
  for (const { client_id, note } of notes) {
    if (!client_id) continue;
    const { error: insertError } = await admin.from("contact_log").insert({
      client_id,
      date: dateStr,
      method: "Note",
      topic: "Unreplied message",
      outcome: note,
      staff_id: null,
      source: "assistant-review",
      source_key: dateStr,
    });
    if (!insertError) logged++;
  }

  return NextResponse.json({
    logged,
    skipped: all.length - overdue.length,
    today: dateStr,
  });
}

export async function POST(request: NextRequest) {
  return handle(request);
}

export async function GET(request: NextRequest) {
  return handle(request);
}
