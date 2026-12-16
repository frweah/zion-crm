"use client";

import { useState, useRef, useEffect } from "react";
import { toolLabel } from "@/lib/assistant/tools";

type Message = { role: "user" | "assistant"; content: string };

type StreamEvent =
  | { type: "tool"; name: string; status: "start" | "done" }
  | { type: "text"; text: string }
  | { type: "done" }
  | { type: "error"; message: string };

export default function AssistantView() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, status]);

  async function send() {
    const text = input.trim();
    if (!text || busy) return;

    const next: Message[] = [...messages, { role: "user", content: text }];
    setMessages(next);
    setInput("");
    setBusy(true);
    setStatus(null);

    let assistantText = "";

    try {
      const res = await fetch("/api/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "Something went wrong." }));
        setMessages((m) => [
          ...m,
          { role: "assistant", content: (err as { error?: string }).error ?? "Something went wrong." },
        ]);
        return;
      }

      const reader = res.body?.getReader();
      if (!reader) return;

      const decoder = new TextDecoder();
      let buf = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });

        const lines = buf.split("\n");
        buf = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          let event: StreamEvent;
          try {
            event = JSON.parse(line.slice(6)) as StreamEvent;
          } catch {
            continue;
          }

          if (event.type === "tool") {
            setStatus(
              event.status === "start" ? `Looking up ${toolLabel(event.name)}…` : null
            );
          } else if (event.type === "text") {
            assistantText += event.text;
            const captured = assistantText;
            setMessages((m) => {
              const last = m[m.length - 1];
              if (last?.role === "assistant") {
                return [...m.slice(0, -1), { role: "assistant", content: captured }];
              }
              return [...m, { role: "assistant", content: captured }];
            });
          } else if (event.type === "error") {
            setMessages((m) => [
              ...m,
              { role: "assistant", content: event.message },
            ]);
          }
        }
      }
    } finally {
      setBusy(false);
      setStatus(null);
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      void send();
    }
  }

  return (
    <div
      className="card"
      style={{
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div
        ref={listRef}
        style={{
          minHeight: 240,
          maxHeight: "calc(100vh - 320px)",
          overflowY: "auto",
          padding: "12px 16px",
        }}
      >
        {messages.length === 0 ? (
          <p style={{ color: "var(--muted, #6b7280)", margin: 0 }}>
            Ask about a client, task or message.
          </p>
        ) : (
          messages.map((m, i) => (
            <div
              key={i}
              style={{
                marginBottom: 12,
                display: "flex",
                justifyContent: m.role === "user" ? "flex-end" : "flex-start",
              }}
            >
              <div
                style={{
                  maxWidth: "80%",
                  padding: "8px 12px",
                  borderRadius: 6,
                  background:
                    m.role === "user"
                      ? "var(--accent, #4f46e5)"
                      : "var(--surface-raised, #f9fafb)",
                  color:
                    m.role === "user"
                      ? "var(--on-accent, #fff)"
                      : "inherit",
                  border:
                    m.role === "assistant"
                      ? "1px solid var(--border, #e5e7eb)"
                      : "none",
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                }}
              >
                {m.content}
              </div>
            </div>
          ))
        )}
        {status && (
          <p
            style={{
              color: "var(--muted, #6b7280)",
              margin: "0 0 8px",
              fontSize: "0.8em",
              fontStyle: "italic",
            }}
          >
            {status}
          </p>
        )}
        {busy && !status && messages[messages.length - 1]?.role !== "assistant" && (
          <p
            style={{
              color: "var(--muted, #6b7280)",
              margin: 0,
              fontStyle: "italic",
            }}
          >
            …
          </p>
        )}
      </div>
      <div
        style={{
          borderTop: "1px solid var(--border, #e5e7eb)",
          padding: "12px 16px",
          display: "flex",
          gap: 8,
          alignItems: "flex-end",
        }}
      >
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          disabled={busy}
          placeholder="Ask about a client, task or message"
          rows={2}
          style={{
            flex: 1,
            resize: "vertical",
            fontFamily: "inherit",
            fontSize: "inherit",
          }}
        />
        <button
          type="button"
          onClick={() => void send()}
          disabled={busy || !input.trim()}
        >
          Send
        </button>
      </div>
    </div>
  );
}
