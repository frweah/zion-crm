"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { addNote, type DetailState } from "./actions";
import { NOTE_TYPES, fmtStamp } from "@/lib/constants";
import { VISIT_ROWS, VISIT_NOTE_TYPE, columnFor, LOWEST, HIGHEST } from "@/lib/worksite-visits";
import { CONTACT_METHODS, NEEDS_METHOD, SHOWS_METHOD } from "@/lib/contact-methods";
import { NOTE_CATEGORIES, categoryForStage, type NoteCategory } from "@/lib/report-shape";
import { ROLE_NAMES, ROLE_LABEL, type Role } from "@/lib/roles";
import { onTypeChange } from "@/lib/note-template";
import { OpenFile } from "./authorization-files";
import { NoteCorrections, type NoteEvent } from "./note-corrections";

const initial: DetailState = { error: null, ok: null };

export type NoteRow = {
  id: string;
  text: string;
  type: string;
  ts: string;
  at: string;
  staff_name: string;
  visible_roles: string[];
  /** For a note made from a document: where its date came from. */
  dated_from: string;
  /** Its text was read by OCR from a scan. */
  from_ocr: boolean;
  /** The document it was made from, when this person may open it. */
  file: { storage_path: string; filename: string } | null;
  /** What the note was about, and how the contact happened. */
  category: string;
  method: string | null;
  /** Set when it was entered in error: kept, and off every report. */
  in_error_at: string | null;
  /** Whether this person wrote it, which is who may correct it. */
  mine: boolean;
  /** Every correction and withdrawal, newest first. */
  history: NoteEvent[];
};

export function NotesTab({
  clientId,
  notes,
  myName,
  templates,
  stage,
  isAdmin,
}: {
  clientId: string;
  notes: NoteRow[];
  myName: string;
  /** Admin corrects any note, and is the seat that sees a withdrawn one. */
  isAdmin: boolean;
  /** The skeleton each activity type starts with. A type with none is blank. */
  templates: Record<string, string>;
  /** The stage the client is on, which is the category's opening guess. */
  stage: string | null;
}) {
  const [state, action, pending] = useActionState(addNote, initial);

  // The timeline is the live notes. A withdrawn one is still here - only its
  // author and Admin can read it at all - and sits behind a count below.
  const live = notes.filter((n) => !n.in_error_at);
  const withdrawn = notes.filter((n) => n.in_error_at);
  const [showingErrors, setShowingErrors] = useState(false);

  const [type, setType] = useState("General");
  // Guessed from the stage and changeable. The guess is the point: a picker
  // that opens blank is a column full of whatever is first in the list.
  const [category, setCategory] = useState<NoteCategory>(() => categoryForStage(stage));
  const [text, setText] = useState("");
  // The skeleton last written into the box, so "has this been touched?" is a
  // comparison rather than a guess. Null the moment they type.
  const [applied, setApplied] = useState<string | null>(null);
  // Set when a type changed but the box already held somebody's writing.
  const [offer, setOffer] = useState("");

  const box = useRef<HTMLTextAreaElement>(null);

  // A saved note leaves an empty box, not the skeleton of whatever was just
  // written — otherwise the next note looks half-written before it is begun.
  useEffect(() => {
    if (state.ok) {
      setText("");
      setApplied(null);
      setOffer("");
    }
  }, [state.ok]);

  function chooseType(next: string) {
    setType(next);
    const result = onTypeChange(text, applied, templates[next] ?? "");

    if (result.action === "keep") {
      setOffer(result.offer);
      return;
    }
    setOffer("");
    setText(result.body);
    setApplied(result.applied);
    // Land the cursor after the first heading rather than at the top, so the
    // first thing typed is an answer.
    queueMicrotask(() => {
      const el = box.current;
      if (!el) return;
      const at = result.body.indexOf("\n");
      el.focus();
      el.setSelectionRange(at < 0 ? el.value.length : at + 1, at < 0 ? el.value.length : at + 1);
    });
  }

  function useHeadings() {
    setText(offer);
    setApplied(offer);
    setOffer("");
    box.current?.focus();
  }

  const hasTemplate = Boolean(templates[type]);

  return (
    <>
      <div className="card" style={{ marginBottom: 12 }}>
        {state.error && <div className="alert bad">{state.error}</div>}
        {state.ok && <div className="alert ok">{state.ok}</div>}

        <form action={action}>
          <input type="hidden" name="id" value={clientId} />

          <div className="row2" style={{ marginBottom: 8 }}>
            <label className="field" style={{ maxWidth: 240 }}>
              Activity type
              <select name="type" value={type} onChange={(e) => chooseType(e.target.value)}>
                {NOTE_TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <label className="field" style={{ maxWidth: 240 }}>
              About
              <select
                name="category"
                value={category}
                onChange={(e) => setCategory(e.target.value as NoteCategory)}
              >
                {NOTE_CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            {/* How it happened, where the note is a record of talking to
                somebody (Part 3, 23 November 2026). A phone call says it
                itself, so it is not asked twice - the database fills that one
                in and would refuse the others with no answer. */}
            {SHOWS_METHOD.includes(type) && (
              <label className="field" style={{ maxWidth: 200 }}>
                How we reached them
                <select
                  name="method"
                  defaultValue={NEEDS_METHOD.includes(type) ? "In person" : ""}
                  required={NEEDS_METHOD.includes(type)}
                >
                  {/* Offered on five types and compulsory on three of them.
                      The database asks for a method on a meeting, a coaching
                      session and a no-show, and asks for none on an employer
                      or counselor contact - so those two keep a blank, and a
                      required field is not invented for them. */}
                  {!NEEDS_METHOD.includes(type) && <option value="">Not said</option>}
                  {CONTACT_METHODS.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
            )}
            <span className="lock">Stamped with the time and your name — {myName}</span>
          </div>

          {/* The six rows USOR 93 asks about, where the note is a visit.
              Read from the form's own list, so a seventh row added there
              appears here without this file being touched. A row left blank
              is one the coach did not see. */}
          {type === VISIT_NOTE_TYPE && (
            <div className="card" style={{ marginBottom: 8 }}>
              {/* Six rows of one question each, not a list of records - so it
                  says so, which is what check-copy asks of a table. */}
              <table className="table" data-layout="why">
                <thead>
                  <tr>
                    <th>What was watched</th>
                    <th style={{ width: 120 }}>
                      {LOWEST} never – {HIGHEST} always
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {VISIT_ROWS.map(([key, label]) => (
                    <tr key={key}>
                      <td>{label}</td>
                      <td>
                        <input
                          name={columnFor(key)}
                          type="number"
                          min={LOWEST}
                          max={HIGHEST}
                          step={1}
                          inputMode="numeric"
                          style={{ width: 80 }}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {category === "Personal" && (
            <div className="alert" style={{ marginBottom: 8 }}>
              Personal stays inside the practice — Admin and Case Manager, and no report
            </div>
          )}

          {offer && (
            <div className="alert" style={{ marginBottom: 8 }}>
              You have already written something, so it has been left alone.{" "}
              <button type="button" className="btn" onClick={useHeadings}>
                Replace it with the {type.toLowerCase()} headings
              </button>
            </div>
          )}

          <textarea
            ref={box}
            name="text"
            rows={hasTemplate ? 10 : 3}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              // From here on the text is theirs, whatever it started as.
              if (applied !== null && e.target.value !== applied) setApplied(null);
            }}
            placeholder="What happened, what was done, what's next"
            required
          />

          <div className="row2" style={{ marginTop: 8, alignItems: "center" }}>
            <span style={{ fontSize: "var(--text-sm)", color: "var(--muted)" }}>Visible to:</span>
            {ROLE_NAMES.map((r: Role) => (
              <label key={r} style={{ fontSize: "var(--text-sm)" }}>
                <input
                  type="checkbox"
                  name="visible_roles"
                  value={r}
                  style={{ width: "auto", marginRight: 4 }}
                  defaultChecked={r === "Admin" || r === "Job Search"}
                  disabled={r === "Admin"}
                />
                {ROLE_LABEL[r]}
              </label>
            ))}
            <button className="btn gold" type="submit" disabled={pending}>
              {pending ? "Saving…" : "Add note"}
            </button>
          </div>
          <p className="lock" style={{ margin: "8px 0 0" }}>
            Admin always sees every note.
            {hasTemplate && " The headings are a starting point — change or delete any of them."}
          </p>
        </form>
      </div>

      {live.length === 0 && <div className="empty">No notes visible to your role yet.</div>}

      {live.map((n) => (
        <OneNote key={n.id} n={n} clientId={clientId} isAdmin={isAdmin} />
      ))}

      {/*
        A note entered in error is off the timeline and behind a count.

        The read policy cannot be the thing that hides it: a row cannot be
        updated into invisibility, so a policy excluding a withdrawn note from
        its own author refuses the withdrawal itself. The author and Admin keep
        the row and this keeps it out of the way, which is the same outcome
        with the undo left in the hands of whoever made the mistake.
      */}
      {withdrawn.length > 0 && (
        <>
          <button
            className="btn ghost"
            type="button"
            style={{ marginTop: 12 }}
            onClick={() => setShowingErrors(!showingErrors)}
          >
            {showingErrors
              ? "Hide the ones entered in error"
              : withdrawn.length === 1
                ? "1 entered in error"
                : `${withdrawn.length} entered in error`}
          </button>
          {showingErrors &&
            withdrawn.map((n) => (
              <OneNote key={n.id} n={n} clientId={clientId} isAdmin={isAdmin} />
            ))}
        </>
      )}
    </>
  );
}

/** One note on the timeline, live or withdrawn. */
function OneNote({
  n,
  clientId,
  isAdmin,
}: {
  n: NoteRow;
  clientId: string;
  isAdmin: boolean;
}) {
  return (
    <div className="noteitem">
      <div className="meta">
        {/* A note made from a document is dated by the document, not a time of day. */}
        <b style={{ color: "var(--ink)" }}>{n.dated_from ? n.at : n.ts ? fmtStamp(n.ts) : n.at}</b> ·{" "}
        {n.staff_name || "—"}
        {n.type && n.type !== "General" && (
          <>
            {" "}
            · <span className="chip" style={{ padding: "0 6px" }}>{n.type}</span>
          </>
        )}{" "}
        · visible to{" "}
        {n.visible_roles.map((r) => ROLE_LABEL[r as Role] ?? r).join(", ")}
      </div>
      <div className="note-body">{n.text}</div>
      {(n.file || n.from_ocr || n.dated_from === "File date (fallback)") && (
        <div className="row2" style={{ gap: 6, alignItems: "center", marginTop: 4 }}>
          {n.file && (
            <>
              <span className="lock">{n.file.filename}</span>
              <OpenFile file={n.file} />
            </>
          )}
          {n.dated_from === "File date (fallback)" && (
            <span className="chip warn">Dated by the file&rsquo;s saved date</span>
          )}
          {n.from_ocr && <span className="chip warn">Read by OCR — check it against the file</span>}
        </div>
      )}
      <NoteCorrections
        note={n}
        clientId={clientId}
        mine={n.mine}
        isAdmin={isAdmin}
        history={n.history}
      />
    </div>
  );
}
