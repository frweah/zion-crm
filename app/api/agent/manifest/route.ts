import { NextResponse, type NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * What the agent found, and what of it we want.
 *
 * The agent lists the folder and sends hashes; this answers with the ones it
 * has never seen. A backfill of two thousand files is then one small request
 * and however many uploads are actually new — rather than two thousand
 * uploads to find out.
 *
 * It also records that a run happened, so "is it still running?" is a
 * question the CRM can answer without going to the machine. A run that finds
 * nothing new still says it ran, which is the run you most want to see.
 *
 * And it is where a file that cannot be sent at all stops being invisible. An
 * empty PDF — a save that never finished — has nothing to upload and nothing
 * to read, so the agent used to leave it out of this list and write a line in
 * its own log. That log is on the machine in the back office. One such file
 * was an authorization, it sat there for weeks, and the only sign of it
 * anywhere was a run that said it had seen 838 files when the folder held
 * 839. It is listed now, and this records it as waiting on a person rather
 * than asking for bytes that are not there.
 */
export const dynamic = "force-dynamic";

type Entry = { hash: string; path: string; folder: string; size?: number; modified?: string };

export async function POST(request: NextRequest) {
  const secret = process.env.AGENT_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "AGENT_SECRET is not set" }, { status: 500 });
  }
  if (request.headers.get("x-zion-agent") !== secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: {
    files?: Entry[];
    machine?: string;
    version?: string;
    error?: string;
    /** The extra passes this run is answering (0382). */
    scanRequests?: string[];
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Expected JSON." }, { status: 400 });
  }

  const files = Array.isArray(body.files) ? body.files : [];

  /**
   * A file with nothing in it. There are no bytes to hash, so which document
   * it is cannot be said the way it is said for every other one — and two
   * empty files are not the same document just because they are both empty,
   * which is what a content hash of nothing would make them. So these are
   * known by their path, and the hash column holds the digest of the path.
   * The same empty file on the next pass finds the row that is already there
   * instead of making a second one.
   */
  const nothingToSend = (f: Entry) => Number(f.size) === 0;
  const pathIdentity = (path: string) =>
    createHash("sha256").update(`no bytes at ${path}`).digest("hex");

  const hashes = [
    ...new Set(
      files
        .filter((f) => !nothingToSend(f))
        .map((f) => f.hash)
        .filter(Boolean),
    ),
  ];

  const supabase = createAdminClient();

  /**
   * Written down before the answer goes back, because the answer is what the
   * agent acts on and it is not being asked for these. A row already here is
   * left exactly as it is: somebody may have set it aside, or replaced the
   * file and filed the real one, and neither decision is for this to undo.
   */
  const cannotBeSent = files.filter(nothingToSend);
  for (const f of cannotBeSent) {
    const path = String(f.path ?? "").trim();
    if (!path) continue;
    const folder = String(f.folder ?? "").trim();
    const { data: matched } = await supabase.rpc("match_inbox_folder", { p_folder: folder });
    await supabase.from("inbox_documents").upsert(
      {
        sha256: pathIdentity(path),
        folder_name: folder,
        relative_path: path,
        filename: path.split(/[\\/]/).pop() || path,
        size_bytes: 0,
        file_modified: String(f.modified ?? "").trim() || null,
        client_id: (matched as string | null) ?? null,
        kind: "Unread",
        storage_path: null,
        stopped_because: "No file stored",
      },
      { onConflict: "sha256", ignoreDuplicates: true },
    );
  }

  const { data, error } = await supabase.rpc("inbox_seen", {
    p_hashes: hashes as never,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const known = new Set(
    (data ?? []).filter((r) => r.known).map((r) => r.sha256 as string),
  );
  const wanted = hashes.filter((h) => !known.has(h));

  const { data: run } = await supabase
    .from("inbox_runs")
    .insert({
    machine: (body.machine ?? "").slice(0, 80),
    agent_version: (body.version ?? "").slice(0, 20),
    files_seen: files.length,
    files_new: wanted.length,
    folders_seen: new Set(files.map((f) => f.folder)).size,
    error: (body.error ?? "").slice(0, 300),
    })
    .select("id")
    .maybeSingle();

  /**
   * And the extra passes this run has just done (0382).
   *
   * Marked done with the run that did them, so "somebody asked and nothing
   * happened" is a state the screen can show rather than a thing nobody can
   * tell. Only the ones the agent says it answered: a request that arrives
   * while a run is already walking the folder is left for the next one.
   */
  const answered = (Array.isArray(body.scanRequests) ? body.scanRequests : [])
    .filter((id) => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id))
    .slice(0, 50);
  if (answered.length) {
    await supabase
      .from("inbox_scan_requests")
      .update({ done_at: new Date().toISOString(), done_run: run?.id ?? null })
      .in("id", answered)
      .is("done_at", null);
  }

  // The count of files with nothing in them goes back too, so the fault is
  // in the agent's own log as well as in the queue.
  return NextResponse.json({ wanted, noFile: cannotBeSent.length });
}
