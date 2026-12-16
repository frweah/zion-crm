import { type NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { getCurrentStaff } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { ASSISTANT_TOOLS, runTool } from "@/lib/assistant/tools";

export const dynamic = "force-dynamic";

const SYSTEM_PROMPT = `You are the assistant for Zion Vocational Rehab CRM. You answer questions about clients, tasks and threads for the team.

Write as a colleague to a colleague — direct, no apologies, no filler. When a question is about real data, use the tools to look it up.

The practice works with adults with disabilities. Counselors, job coaches, case managers, billing staff and admin all use this system.

If the data is not in the system or you do not know something, say so plainly.`;

type ClientMessage = { role: "user" | "assistant"; content: string };

export async function POST(request: NextRequest) {
  const staff = await getCurrentStaff();
  if (!staff) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }

  let body: { messages: ClientMessage[] };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Expected JSON." }, { status: 400 });
  }

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return NextResponse.json({ error: "No messages." }, { status: 400 });
  }

  const supabase = await createClient();
  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

  const stream = new ReadableStream({
    async start(controller) {
      const enc = new TextEncoder();
      function send(event: object) {
        controller.enqueue(enc.encode(`data: ${JSON.stringify(event)}\n\n`));
      }

      try {
        let messages: Anthropic.MessageParam[] = body.messages.map((m) => ({
          role: m.role,
          content: m.content,
        }));

        // Agentic loop — cap at 5 iterations to prevent runaway tool chains.
        for (let i = 0; i < 5; i++) {
          const response = await anthropic.messages.create({
            model: "claude-opus-5-5",
            max_tokens: 8192,
            thinking: { type: "adaptive" },
            system: SYSTEM_PROMPT,
            messages,
            tools: ASSISTANT_TOOLS,
          });

          if (response.stop_reason === "tool_use") {
            const toolBlocks = response.content.filter(
              (b): b is Anthropic.ToolUseBlock => b.type === "tool_use"
            );

            for (const block of toolBlocks) {
              send({ type: "tool", name: block.name, status: "start" });
            }

            const toolResults: Anthropic.ToolResultBlockParam[] = [];
            for (const block of toolBlocks) {
              const result = await runTool(block, supabase);
              toolResults.push({
                type: "tool_result",
                tool_use_id: block.id,
                content: result,
              });
              send({ type: "tool", name: block.name, status: "done" });
            }

            messages = [
              ...messages,
              { role: "assistant" as const, content: response.content as Anthropic.ContentBlockParam[] },
              { role: "user" as const, content: toolResults as Anthropic.ContentBlockParam[] },
            ];
          } else {
            for (const block of response.content) {
              if (block.type === "text" && block.text) {
                send({ type: "text", text: block.text });
              }
            }
            break;
          }
        }

        send({ type: "done" });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Something went wrong.";
        send({ type: "error", message });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
