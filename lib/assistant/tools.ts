import type { SupabaseClient } from "@supabase/supabase-js";
import Anthropic from "@anthropic-ai/sdk";

const TOOL_LABELS: Record<string, string> = {
  search_clients: "clients",
  get_client: "client details",
  get_client_notes: "client notes",
  get_client_tasks: "client tasks",
  get_threads_needing_reply: "threads",
};

export function toolLabel(name: string): string {
  return TOOL_LABELS[name] ?? name.replace(/_/g, " ");
}

export const ASSISTANT_TOOLS: Anthropic.Tool[] = [
  {
    name: "search_clients",
    description:
      "Search for clients by name or agency ID. Returns matching clients with id, name, status and stage.",
    input_schema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Name or agency ID to search for.",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "get_client",
    description: "Get full details for a client by their UUID.",
    input_schema: {
      type: "object",
      properties: {
        client_id: { type: "string", description: "The client UUID." },
      },
      required: ["client_id"],
    },
  },
  {
    name: "get_client_notes",
    description: "Get the most recent contact notes for a client.",
    input_schema: {
      type: "object",
      properties: {
        client_id: { type: "string", description: "The client UUID." },
        limit: {
          type: "number",
          description: "How many notes to return (default 10, max 25).",
        },
      },
      required: ["client_id"],
    },
  },
  {
    name: "get_client_tasks",
    description: "Get open tasks for a client.",
    input_schema: {
      type: "object",
      properties: {
        client_id: { type: "string", description: "The client UUID." },
      },
      required: ["client_id"],
    },
  },
  {
    name: "get_threads_needing_reply",
    description:
      "Get client threads that need a reply — where the client spoke last and nothing outbound has happened since.",
    input_schema: {
      type: "object",
      properties: {},
    },
  },
];

export async function runTool(
  block: Anthropic.ToolUseBlock,
  supabase: SupabaseClient
): Promise<string> {
  const input = block.input as Record<string, unknown>;

  if (block.name === "search_clients") {
    const q = String(input.query ?? "");
    const { data, error } = await supabase
      .from("clients")
      .select("id, name, status, stage, agency_id")
      .or(`name.ilike.%${q}%,agency_id.ilike.%${q}%`)
      .limit(10);
    if (error) return `Error: ${error.message}`;
    if (!data?.length) return "No clients matched that query.";
    return JSON.stringify(data);
  }

  if (block.name === "get_client") {
    const { data, error } = await supabase
      .from("clients")
      .select("*")
      .eq("id", String(input.client_id))
      .single();
    if (error) return `Error: ${error.message}`;
    return JSON.stringify(data);
  }

  if (block.name === "get_client_notes") {
    const limit = Math.min(Number(input.limit ?? 10), 25);
    const { data, error } = await supabase
      .from("notes")
      .select("id, body, created_at, method, is_key_milestone")
      .eq("client_id", String(input.client_id))
      .is("in_error_at", null)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) return `Error: ${error.message}`;
    if (!data?.length) return "No notes found for that client.";
    return JSON.stringify(data);
  }

  if (block.name === "get_client_tasks") {
    const { data, error } = await supabase
      .from("tasks")
      .select("id, title, due_at, completed_at, body")
      .eq("client_id", String(input.client_id))
      .is("completed_at", null)
      .order("due_at", { ascending: true })
      .limit(20);
    if (error) return `Error: ${error.message}`;
    if (!data?.length) return "No open tasks for that client.";
    return JSON.stringify(data);
  }

  if (block.name === "get_threads_needing_reply") {
    const { data, error } = await supabase
      .from("client_threads_board")
      .select("*")
      .eq("needs_reply", true)
      .order("last_inbound_at", { ascending: true })
      .limit(20);
    if (error) return `Error: ${error.message}`;
    if (!data?.length) return "No threads need a reply right now.";
    return JSON.stringify(data);
  }

  return `Unknown tool: ${block.name}`;
}
