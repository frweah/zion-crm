"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { recordTeamFile, type TeamFileState } from "./actions";

const initial: TeamFileState = { error: null, ok: null };

/**
 * 25 MB, the bucket's own limit.
 *
 * In the client component rather than a server action, because the bytes go
 * straight to storage and never reach a server action — check-upload-limits
 * reads MAX_* constants in files carrying "use server" against what a server
 * action could actually accept, and a 25 MB promise in one of those would be
 * a promise the platform breaks at 4.5 MB.
 */
const MAX_BYTES = 26214400;

/** A kind of report, as team_file_categories has it (0416). */
export type TeamFileCategory = { key: string; label: string };

/** A client a report can point at. Optional, and a pointer for finding only. */
export type PickableClient = { id: string; name: string };

/** A month to file it under, as the list has it: ["2026-11-01", "November 2026"]. */
export type PickableMonth = [string, string];

function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Put a report in Team files.
 *
 * Deliberately the same form as a client document, in the same order, with
 * the same words: the practice has one upload form and this is it wearing a
 * different set of fields. Two differences only. The month is asked for,
 * because the month a report is about is not the month it was filed in. And
 * the client is optional — a report pointed at a client is pointed there so
 * somebody can find it, which is why nothing here restricts anything.
 */
export function AddTeamFile({
  categories,
  clients,
  months,
  defaultMonth,
}: {
  categories: TeamFileCategory[];
  clients: PickableClient[];
  months: PickableMonth[];
  /** Last month, which is what a monthly report is almost always about. */
  defaultMonth: string;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<{ error?: string; ok?: string } | null>(null);

  async function upload(formData: FormData) {
    const file = formData.get("file") as File | null;
    if (!file || file.size === 0) {
      setMessage({ error: "Choose a file first." });
      return;
    }
    if (file.size > MAX_BYTES) {
      setMessage({
        error: `${file.name} is ${fileSize(file.size)}. The limit is 25 MB — put it on the client's record and link to it from a note.`,
      });
      return;
    }

    // The typed client name back to an id. A name nobody has is left empty
    // rather than guessed at: the link is optional, and a report filed
    // against the wrong client is worse than one filed against none.
    const typed = String(formData.get("client") ?? "").trim().toLowerCase();
    const match = clients.find((c) => c.name.toLowerCase() === typed);
    if (typed && !match) {
      setMessage({ error: `No active client is called ${formData.get("client")}. Leave it blank, or pick one from the list.` });
      return;
    }

    setUploading(true);
    setMessage(null);

    try {
      const supabase = createClient();
      const ext = file.name.includes(".") ? file.name.split(".").pop() : "";
      const month = String(formData.get("month") ?? defaultMonth);
      const path = `${month.slice(0, 7)}/${crypto.randomUUID()}${ext ? `.${ext}` : ""}`;

      const { error } = await supabase.storage
        .from("team-files")
        .upload(path, file, { contentType: file.type || "application/octet-stream" });

      if (error) {
        setMessage({
          error:
            error.message.toLowerCase().includes("mime") ||
            error.message.toLowerCase().includes("type")
              ? `${file.name} is not a file Team files takes — PDFs, Word and Excel are.`
              : `Upload failed: ${error.message}`,
        });
        setUploading(false);
        return;
      }

      const meta = new FormData();
      meta.set("storage_path", path);
      meta.set("mime_type", file.type);
      meta.set("size_bytes", String(file.size));
      meta.set("category", String(formData.get("category") ?? "Other"));
      meta.set("month", month);
      meta.set("note", String(formData.get("note") ?? ""));
      // The name somebody typed, falling back to what their machine called it.
      meta.set("filename", String(formData.get("name") ?? "").trim() || file.name);
      if (match) meta.set("client_id", match.id);

      const result = await recordTeamFile(initial, meta);
      if (result.error) {
        setMessage({ error: result.error });
      } else {
        setMessage({ ok: result.ok ?? "Filed." });
        formRef.current?.reset();
        router.refresh();
      }
    } catch (err) {
      setMessage({
        error: `Upload failed: ${err instanceof Error ? err.message : "unknown error"}`,
      });
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <h3>Add a file</h3>
      {message?.error && <div className="alert bad">{message.error}</div>}
      {message?.ok && <div className="alert ok">{message.ok}</div>}

      <form ref={formRef} action={upload}>
        <div className="row2">
          <label className="field" style={{ flex: 2 }}>
            File
            <input name="file" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx" required />
          </label>
          <label className="field" style={{ flex: 2 }}>
            Name
            <input name="name" placeholder="Left blank, the file keeps its own name" />
          </label>
          <label className="field">
            Month it covers
            <select name="month" defaultValue={defaultMonth}>
              {months.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            What it is
            <select name="category" defaultValue={categories[0]?.key ?? "Other"}>
              {categories.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Client (optional)
            <input name="client" list="team-file-clients" placeholder="Start typing a name" />
            <datalist id="team-file-clients">
              {clients.map((c) => (
                <option key={c.id} value={c.name} />
              ))}
            </datalist>
          </label>
          <label className="field" style={{ flex: 2 }}>
            Note (optional)
            <input name="note" placeholder="e.g. sent to USOR 10 December" />
          </label>
        </div>

        <div className="row2" style={{ marginTop: 10, alignItems: "center" }}>
          <button className="btn gold" type="submit" disabled={uploading}>
            {uploading ? "Uploading…" : "Add it"}
          </button>
        </div>

        {/* Twelve words, which is the house limit and the whole of what
            changes what somebody does next: the size, the three kinds, and
            that this drawer is not the place for anything restricted. */}
        <p className="lock" style={{ margin: "10px 0 0" }}>
          Up to 25 MB. PDFs, Word and Excel. Everybody can open it.
        </p>
      </form>
    </div>
  );
}
