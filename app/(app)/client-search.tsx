"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { findClients, findEverything, type Found } from "./search-actions";
import { KIND_BADGE, rankHits, type Hit } from "@/lib/search-kinds";

/**
 * A client row as a result like any other (C4).
 *
 * Everything the old list showed is still here: the client number after the
 * name, the status chip when they are not active, the stage and whose they
 * are. What changes is that a client is no longer the only thing the box can
 * answer with, so it has to be the same shape as the rest.
 */
function asHit(row: Found): Hit {
  return {
    kind: "client",
    id: row.id,
    title: row.name,
    ident: row.client_no == null ? undefined : String(row.client_no),
    note: row.status && row.status !== "Active" ? row.status : undefined,
    detail: [row.stage, row.assigned_name, row.counselor_name, row.recent ? "open lately" : null]
      .filter(Boolean)
      .join(" · "),
    href: `/clients/${row.id}`,
  };
}

/**
 * Get to a client from anywhere.
 *
 * Ctrl+K, or the button in the header. It opens on the records this person
 * has had open lately, so the commonest journey - back to the person you were
 * just with - is two keys and Enter. Typing searches name, client number,
 * USOR id, phone and email.
 *
 * Arrow keys move, Enter opens, Escape closes and puts the focus back. No
 * result is ever a dead end: it says so and offers the full list.
 */
export function ClientSearch() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<Hit[]>([]);
  const [at, setAt] = useState(0);
  const [loading, setLoading] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const opener = useRef<Element | null>(null);
  const router = useRouter();

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
    setRows([]);
    setAt(0);
    if (opener.current instanceof HTMLElement) opener.current.focus();
  }, []);

  // Ctrl+K anywhere, except while somebody is typing into something else.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        opener.current = document.activeElement;
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    box.current?.focus();
  }, [open]);

  // The typing settles before anybody is asked: a search on every keystroke
  // is a round trip per letter for a list that is about to change anyway.
  useEffect(() => {
    if (!open) return;
    let live = true;
    setLoading(true);
    const timer = window.setTimeout(async () => {
      /*
       * Both sources at once, and one list out of them (C4). The clients come
       * from the database's own matcher, which knows about client numbers,
       * USOR ids, email and phone; the rest come from findEverything. They
       * are ranked together, so what Enter opens is the closest thing to what
       * was typed rather than whichever table answered first.
       *
       * With nothing typed there is nothing to rank: the box shows the
       * records this person had open lately, in the order the database put
       * them.
       */
      const [clients, others] = await Promise.all([findClients(query), findEverything(query)]);
      if (!live) return;
      const all = [...clients.map(asHit), ...others];
      setRows(query.trim() ? rankHits(all, query) : all);
      setAt(0);
      setLoading(false);
    }, query ? 160 : 0);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [query, open]);

  const go = useCallback(
    (row: Hit | undefined) => {
      if (!row) return;
      close();
      router.push(row.href);
    },
    [close, router],
  );

  return (
    <>
      <button
        type="button"
        className="client-search-open"
        onClick={(e) => {
          opener.current = e.currentTarget;
          setOpen(true);
        }}
        aria-haspopup="dialog"
      >
        <span aria-hidden="true">⌕</span> Find a client
        <kbd>Ctrl K</kbd>
      </button>

      {open && (
        <div className="record-dialog-scrim" onClick={close}>
          <div
            className="card client-search"
            role="dialog"
            aria-label="Find a client"
            onClick={(e) => e.stopPropagation()}
          >
            <label className="field" style={{ margin: 0 }}>
              <span className="sr-only">Find a client by name, number, phone or email</span>
              <input
                ref={box}
                type="search"
                value={query}
                placeholder="Name, client number, phone or email"
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") close();
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setAt((i) => Math.min(i + 1, rows.length - 1));
                  }
                  if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setAt((i) => Math.max(i - 1, 0));
                  }
                  if (e.key === "Enter") {
                    e.preventDefault();
                    go(rows[at]);
                  }
                }}
              />
            </label>

            <ul className="client-search-list" aria-label="Clients found">
              {rows.map((row, i) => (
                <li key={row.id}>
                  <button
                    type="button"
                    className={i === at ? "on" : undefined}
                    onMouseEnter={() => setAt(i)}
                    onClick={() => go(row)}
                  >
                    <span className="who">
                      <b>{row.title}</b>
                      {row.kind === "client" && row.ident ? <span className="lock"> #{row.ident}</span> : null}
                      {row.note && <span className="chip"> {row.note}</span>}
                    </span>
                    <span className="lock">
                      {row.detail}
                      {row.kind !== "client" ? ` · ${KIND_BADGE[row.kind]}` : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>

            {rows.length === 0 && (
              <p className="empty" style={{ margin: "10px 0 0" }}>
                {loading
                  ? "Looking…"
                  : query
                    ? "Nobody matches that. Try a surname, a client number or the last four digits of a phone number."
                    : "Records you open will appear here. Type to search everybody."}
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
