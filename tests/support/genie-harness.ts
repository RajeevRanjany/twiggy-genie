import type { MockLanguageModelV4 } from "ai/test";
import { genieMcpConnector } from "@/agent/connector";
import type { ChatEvent } from "@/agent/events";
import type { UserAction } from "@/agent/gate";
import { runGenieTurn } from "@/agent/genie";
import type { DatabaseHandle } from "@/db/client";
import { createStore } from "@/db/store";
import { findTokenUser } from "@/lib/auth/tokens";
import { handleMcpRequest } from "@/mcp/handler";
import { evalToken, type EvalProfile } from "./fixtures";
import { MCP_URL } from "./mcp-client";

export interface GenieUser {
  token: string;
  userId: string;
}

export async function genieUser(handle: DatabaseHandle, profile: EvalProfile): Promise<GenieUser> {
  const token = await evalToken(profile);
  const user = await findTokenUser(handle.db, token);
  if (!user) throw new Error("eval user not found");
  return { token, userId: user.userId };
}

function inProcessFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  return handleMcpRequest(input instanceof Request ? input : new Request(input, init));
}

export interface TurnResult {
  events: ChatEvent[];
  sessionId: string;
  text: string;
}

export async function genieTurn(
  handle: DatabaseHandle,
  user: GenieUser,
  model: MockLanguageModelV4 | (() => never),
  message: string,
  options: { sessionId?: string; action?: UserAction; fallback?: MockLanguageModelV4 } = {},
): Promise<TurnResult> {
  const events: ChatEvent[] = [];
  await runGenieTurn(
    {
      db: handle.db,
      store: createStore(handle.db),
      settings: { enforceOpenHours: false, simSpeed: 1 },
      model: () => (typeof model === "function" ? model() : { model, modelId: "mock", inputUsdPerMillion: 0, outputUsdPerMillion: 0 }),
      fallbackModel: () => (options.fallback ? { model: options.fallback, modelId: "fallback", inputUsdPerMillion: 0, outputUsdPerMillion: 0 } : null),
      connectMcp: genieMcpConnector(handle.db, user.userId, new URL(MCP_URL), inProcessFetch),
      emit: (event) => events.push(event),
    },
    { userId: user.userId, plan: "free", sessionId: options.sessionId, message, action: options.action ?? null },
  );
  const session = events.find((event): event is Extract<ChatEvent, { type: "session" }> => event.type === "session");
  const text = events
    .filter((event): event is Extract<ChatEvent, { type: "text" } | { type: "question" }> => event.type === "text" || event.type === "question")
    .map((event) => (event.type === "text" ? event.delta : event.text))
    .join("");
  return { events, sessionId: session?.session_id ?? "", text };
}

export function eventsOf<T extends ChatEvent["type"]>(events: ChatEvent[], type: T): Extract<ChatEvent, { type: T }>[] {
  return events.filter((event): event is Extract<ChatEvent, { type: T }> => event.type === type);
}
