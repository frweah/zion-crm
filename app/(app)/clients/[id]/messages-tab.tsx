"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { sendText, cancelScheduledText, saveTemplate, type TextState } from "./text-actions";
import { markRead } from "../../messages/actions";

const initial: TextState = { error: null, ok: null };

export type Template = { id: string; label: string; body: string };
export type ThreadMessage = {
  id: string;
  seq: number;
  sender_kind: string;
  sender_label: string;
  body: string;
  status: string;
  created_at: string;
};
export type Scheduled = { id: string; body: string; send_after: string | null };

/**
 * The box a text is answered from (Messaging brief, A; client record brief,
 * B3). Whether a text may go at all is the database's call - this only says
 * why not.
 *
 * It drew the thread as well until B3, in bubbles above this box. The
 * timeline above it now carries every channel, texts among them, so the
 * bubbles would have been the same words twice on the same screen. What
 * cannot move off this component moved nowhere: the consent gate, the
 * templates, the 8am-9pm window and the texts waiting for it are all about
 * sending rather than about what was said.
 *
 * It is still handed the thread, because reading it is what marks it read.
 */
export function TextReply({
  clientId,
  clientName,
  conversationId,
  messages,
  scheduled,
  templates,
  canText,
  consentState,
  phone,
  canSend,
  insideHours,
  nextWindow,
}: {
  clientId: string;
  clientName: string;
  conversationId: string | null;
  messages: ThreadMessage[];
  scheduled: Scheduled[];
  templates: Template[];
  canText: boolean;
  consentState: string | null;
  phone: string;
  canSend: boolean;
  insideHours: boolean;
  nextWindow: string;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState(sendText, initial);
  const [cancelState, cancelAction] = useActionState(cancelScheduledText, initial);
  const [body, setBody] = useState("");
  const [addingTemplate, setAddingTemplate] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const first = clientName.split(" ")[0] ?? "";

  useEffect(() => {
    if (state.ok) {
      setBody("");
      form.current?.reset();
    }
  }, [state]);

  // A reply arriving redraws the thread (the foundation's live delivery).
  useEffect(() => {
    const onMessage = (e: Event) => {
      const row = (e as CustomEvent<{ conversation_id: string }>).detail;
      if (conversationId && row.conversation_id === conversationId) router.refresh();
    };
    window.addEventListener("zion:message", onMessage);
    return () => window.removeEventListener("zion:message", onMessage);
  }, [conversationId, router]);

  useEffect(() => {
    if (conversationId && messages.length > 0) void markRead(conversationId, Number(messages[messages.length - 1].seq));
  }, [conversationId, messages]);

  return (
    <div className="texting">
      <p className="sub" style={{ margin: 0 }}>
        {phone ? `Texting ${phone}` : "No number on this record"}
      </p>

      {scheduled.length > 0 && (
        <div className="alert" style={{ marginTop: 10 }}>
          {scheduled.map((s) => (
            <form key={s.id} action={cancelAction} className="row2" style={{ gap: 8, alignItems: "center" }}>
              <input type="hidden" name="text_id" value={s.id} />
              <input type="hidden" name="client_id" value={clientId} />
              <span style={{ flex: 1 }}>
                Waiting for{" "}
                {s.send_after
                  ? new Date(s.send_after).toLocaleString("en-US", { timeZone: "America/Denver", weekday: "short", hour: "numeric", minute: "2-digit" })
                  : "the next window"}
                : “{s.body}”
              </span>
              <button className="btn ghost" type="submit" style={{ padding: "2px 10px" }}>
                Do not send
              </button>
            </form>
          ))}
          {cancelState.error && <div style={{ color: "var(--bad)" }}>{cancelState.error}</div>}
        </div>
      )}

      {!canSend ? (
        /**
         * The roles the policy on `sms_messages` admits are Admin, Job Search
         * and Reports (ruling 6c, 23 November 2026). Everybody else was shown
         * this box, allowed to type into it, and refused by a row-level
         * policy on the way out - so the sentence says what they can do
         * instead, and a job coach who rings a client all day has somewhere
         * to put the call.
         */
        <p className="lock" style={{ marginTop: 10 }}>
          Your role does not send texts.{" "}
          <Link href={`/communication/threads?c=${clientId}`}>Log a call</Link> instead.
        </p>
      ) : !canText ? (
        <p className="lock" style={{ marginTop: 10 }}>
          Nothing can be sent until {first || "this client"} has agreed to be texted at the number on their record.
          Record it in <Link href={`/clients/${clientId}?tab=messages&edit=preferences#texting`}>Preferences</Link>.
        </p>
      ) : (
        <>
          {templates.length > 0 && (
            <div className="row2 templates" style={{ gap: 6, marginTop: 10 }}>
              {templates.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className="btn ghost"
                  style={{ padding: "2px 10px" }}
                  onClick={() => setBody(t.body.replaceAll("{first}", first))}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}

          <form ref={form} action={action} className="composer" style={{ marginTop: 8 }}>
            {state.error && <div className="alert bad">{state.error}</div>}
            {state.ok && <div className="alert ok">{state.ok}</div>}
            <input type="hidden" name="client_id" value={clientId} />
            <label className="field" style={{ margin: 0, flex: 1 }}>
              <span className="sr-only">Text to send</span>
              <textarea
                id="text-body"
                name="body"
                rows={3}
                required
                maxLength={600}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={insideHours ? "Write a text" : "Texts go out 8am to 9pm"}
              />
              <span className="lock">{600 - body.length} characters left</span>
            </label>
            <div className="row2" style={{ gap: 6 }}>
              {insideHours ? (
                <button className="btn gold" type="submit" disabled={pending}>
                  {pending ? "Sending…" : "Send"}
                </button>
              ) : (
                <button className="btn gold" type="submit" name="later" value="yes" disabled={pending}>
                  {pending
                    ? "Saving…"
                    : `Send at ${new Date(nextWindow).toLocaleString("en-US", { timeZone: "America/Denver", hour: "numeric", minute: "2-digit" })}`}
                </button>
              )}
            </div>
          </form>

          {!addingTemplate ? (
            <button className="lock" type="button" onClick={() => setAddingTemplate(true)} style={{ background: "none", border: 0, padding: 0, textDecoration: "underline" }}>
              Save something you send often as a template
            </button>
          ) : (
            <TemplateForm clientId={clientId} body={body} onDone={() => setAddingTemplate(false)} />
          )}
        </>
      )}
    </div>
  );
}

function TemplateForm({ clientId, body, onDone }: { clientId: string; body: string; onDone: () => void }) {
  const [state, action, pending] = useActionState(saveTemplate, initial);
  useEffect(() => {
    if (state.ok) onDone();
  }, [state, onDone]);
  return (
    <form action={action} style={{ marginTop: 10 }}>
      {state.error && <div className="alert bad">{state.error}</div>}
      <input type="hidden" name="client_id" value={clientId} />
      <div className="row2">
        <label className="field">
          Name it
          <input id="template-label" name="label" required placeholder="Appointment change" />
        </label>
        <label className="field" style={{ flex: 2 }}>
          The words
          <input id="template-body" name="body" required defaultValue={body} />
        </label>
        <button className="btn" type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save template"}
        </button>
        <button className="btn ghost" type="button" onClick={onDone}>
          Cancel
        </button>
      </div>
      <p className="lock" style={{ margin: "6px 0 0" }}>
        Write {"{first}"} where the client&apos;s first name goes.
      </p>
    </form>
  );
}
