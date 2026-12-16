# AI assistant

Briefed 15 December 2026. No client data here, no colleague named: each
example is named by the rule that finds it. The API key is a Vercel secret,
not a value in this file.

## What this builds

Three surfaces on the same underlying setup.

**Phase A — Staff assistant.** A chat panel on the existing Assistant screen,
backed by a streaming route at `POST /api/assistant/chat`. The model reads
the staff member's question, calls tools to look things up in the CRM, and
streams an answer back. Tools run under the signed-in staff member's JWT, so
RLS applies — the assistant can only see what that seat can see. No Admin-only
data crosses the wire; no automated account is involved.

**Phase B — Background automation.** The existing pg_cron scheduler calls
routes via `net.http_post`. A new route at `POST /api/jobs/assistant-review`
reads the state of the board, decides what needs attention, and writes a
contact-log line or a flag. It uses the service role for Supabase reads and
never acts as Admin (migration 0295 holds that rule).

**Phase C — Client chatbot.** The client portal branch is parked, so this is
text-only via Twilio. An inbound text arrives at `POST /api/twilio/inbound`,
the route identifies the client by phone number, loads context, calls the
model, and replies. This is the most complex piece and builds last.

## What already exists

- The Assistant screen is at `app/(app)/assistant/page.tsx` (or similar) —
  the route exists; the chat panel is what is new.
- The pg_cron scheduler is live with eight jobs using `net.http_post`. Adding
  a ninth follows the same pattern.
- Twilio is wired for outbound text. An inbound webhook route may already
  exist; the survey in step 7 will say.
- `@anthropic-ai/sdk` is not yet installed.
- `ANTHROPIC_API_KEY` is not yet in the Vercel project environment.

## Steps

- [x] **1. Add `ANTHROPIC_API_KEY` to Vercel.** Done by hand in the Vercel
  dashboard — Project → Settings → Environment Variables, all three
  environments (Production, Preview, Development). The key comes from the
  Anthropic Console. No push needed; this step gates every step after it.
  Done outside the repository: the Vercel dashboard.

- [x] **2. Install `@anthropic-ai/sdk`.** `npm install @anthropic-ai/sdk`.
  The SDK goes in `package.json` as a production dependency. This is the only
  dependency change Phase A needs.
  Commit: `71edae6e690bb520cd6d001fccd1f94d03c25e4a`

- [x] **3. Create the streaming chat route.** `app/api/assistant/chat/route.ts`
  — a Next.js Route Handler that accepts `POST` with `{ messages, context }`,
  calls `claude-opus-5-5` with `thinking: { type: "adaptive" }` and
  `stream: true`, and pipes the stream back as a readable response. The route
  reads the signed-in staff member's identity from the session and passes it
  to each tool call so RLS applies. No migration; no Admin contact.
  Commit: `71edae6e690bb520cd6d001fccd1f94d03c25e4a`

- [x] **4. Define the CRM tools.** Five tools for Phase A, each a thin wrapper
  around a Supabase RPC or query:
  - `search_clients` — full-text search on name and DOB; returns id, name,
    stage, job coach.
  - `get_client` — one client's record by id: demographics, stage, notes
    count, open tasks count.
  - `get_client_notes` — most recent N contact-log lines for a client.
  - `get_client_tasks` — open tasks for a client.
  - `get_threads_needing_reply` — the same query that drives the threads board:
    clients whose last contact was inbound and no outbound has happened since.
  Each tool uses the staff member's JWT, not the service role. The tool
  definitions live in `lib/assistant/tools.ts`.
  Commit: `71edae6e690bb520cd6d001fccd1f94d03c25e4a`

- [x] **5. Build the chat panel on the Assistant screen.** A React component
  that calls `POST /api/assistant/chat`, streams the response, and renders
  it beside the existing screen content. The chat history lives in component
  state; nothing is persisted. The panel follows the existing design system
  — `--text-*` scale, no new typeface, no emoji, no decoration. The send
  button says "Send" and the input placeholder says something a colleague
  would say, not a sales line.
  Commit: `71edae6e690bb520cd6d001fccd1f94d03c25e4a`

- [x] **6. Phase B: flag unreplied threads.** A route at
  `POST /api/jobs/assistant-review` that the pg_cron scheduler calls nightly.
  It reads the threads board (service role, same query as step 4's tool),
  asks the model which clients have waited longest without a reply, and writes
  a contact-log line of method `'Note'` for each one that has waited more than
  seven days. The line says what it found and who was asked about it. No Admin
  action; no money; no warrant. A verify script checks that the route exists
  and that the contact-log lines it writes satisfy the existing method check.
  Commit: `abc78621c9ed0b720b18fee256179349b876e989`

- [ ] **7. Phase C: survey Twilio inbound.** Read the existing Twilio webhook
  handling — `app/api/twilio/` — and the memory entry "No Twilio keys live
  here" (keys are in Vercel only). Write up what exists and what is missing
  before writing any new code. The client chatbot cannot start until the
  survey says the inbound path is clean. This step produces notes only, not
  a push.

- [ ] **8. Phase C: client chatbot.** `POST /api/twilio/inbound` identifies the
  sender by phone number against `clients.phone` (or the contacts table —
  the survey in step 7 will say which), loads a short context window (name,
  stage, last contact), calls the model with a tightly scoped system prompt,
  and replies via Twilio. The model is told what it can and cannot say: it
  can tell a client their job coach's name and the next appointment; it cannot
  quote authorization numbers, warrant numbers, or amounts. If the question
  is outside that scope it says so and gives the office phone number. Rate
  limiting: one reply per inbound message, no loop. The scope of the system
  prompt is the owner's to decide before this step runs; the brief says so
  and the step waits for it.

## The window

Steps 2 and 3 are code only — no migration, 5pm window.
Steps 4 and 5 are code only — no migration, 5pm window.
Step 6 may or may not carry a migration depending on what the contact-log
line needs; if it does, 7pm window.
Steps 7 and 8 are assessed when the survey comes back.
