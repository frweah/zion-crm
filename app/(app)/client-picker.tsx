"use client";

import { useId, useState } from "react";
import { PICKER_LIMIT, matchClients } from "@/lib/quick-add";

/**
 * Choosing a client by typing their name (C3).
 *
 * The matching itself is `matchClients` in lib, where check-quick-add can run
 * it over made-up names. What is here is the part a rule cannot hold: a box,
 * the matches under it, and the chosen name once there is one.
 *
 * The chosen client is submitted as a hidden field, so the form around this
 * sends exactly what the `<select>` used to send and nothing downstream needs
 * to know the picker changed. Whoever uses it disables their own submit while
 * nothing is chosen - a hidden field cannot be `required`, and a form that
 * posts an empty client to be refused by the server is a form that wasted the
 * typing.
 */
export function ClientPicker({
  clients,
  value,
  onChange,
  name = "client_id",
  label = "Client",
  noneLabel,
}: {
  clients: { id: string; name: string }[];
  value: string;
  onChange: (id: string) => void;
  name?: string;
  label?: string;
  /** Given when no client is a real answer — a work session need not be about one. */
  noneLabel?: string;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const id = useId();

  const chosen = clients.find((c) => c.id === value) ?? null;
  const matches = matchClients(clients, query);

  if (chosen) {
    return (
      <label className="field" htmlFor={id}>
        {label}
        <div className="row2" style={{ alignItems: "center", gap: 8 }}>
          <input type="hidden" name={name} value={chosen.id} />
          <span id={id} style={{ fontWeight: 600 }}>
            {chosen.name}
          </span>
          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              onChange("");
              setQuery("");
              setOpen(true);
            }}
          >
            Choose another
          </button>
        </div>
      </label>
    );
  }

  return (
    <label className="field" htmlFor={id}>
      {label}
      <input type="hidden" name={name} value="" />
      <input
        id={id}
        type="text"
        autoComplete="off"
        placeholder="Type a name"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
      />
      {open && (
        <div style={{ marginTop: 4, display: "flex", flexDirection: "column", gap: 2 }}>
          {noneLabel && (
            <button
              type="button"
              className="btn ghost"
              style={{ justifyContent: "flex-start" }}
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
            >
              {noneLabel}
            </button>
          )}
          {matches.map((c) => (
            <button
              key={c.id}
              type="button"
              className="btn ghost"
              style={{ justifyContent: "flex-start" }}
              onClick={() => {
                onChange(c.id);
                setOpen(false);
              }}
            >
              {c.name}
            </button>
          ))}
          {!matches.length && <span className="lock">No client by that name</span>}
          {matches.length === PICKER_LIMIT && (
            <span className="lock">Keep typing to narrow it down</span>
          )}
        </div>
      )}
    </label>
  );
}
