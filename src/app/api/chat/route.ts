import { z } from "zod";
import { genieMcpConnector } from "@/agent/connector";
import type { ChatEvent } from "@/agent/events";
import { runGenieTurn } from "@/agent/genie";
import { listSessions, loadTranscript } from "@/agent/session-store";
import { DomainError } from "@/domain/errors";
import { configuredFallbackModel, configuredModel } from "@/agent/model";
import { getEnv } from "@/lib/env";
import { parseWith, readJson, toDomainError } from "@/lib/http";
import { logger } from "@/lib/logger";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { authedRoute } from "@/lib/route";
import { getStore } from "@/lib/runtime";
import { handleMcpRequest } from "@/mcp/handler";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const chatInput = z.object({
  session_id: z.string().max(100).optional(),
  message: z.string().max(2000).default(""),
  action: z.enum(["confirm", "cancel", "usual", "preview"]).nullable().default(null),
});

function inProcessMcpFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  return handleMcpRequest(input instanceof Request ? input : new Request(input, init));
}

function mcpUrlFor(request: Request): URL {
  const appUrl = getEnv().APP_URL;
  return new URL("/mcp", appUrl ?? new URL(request.url).origin);
}

export const POST = authedRoute({ rateLimit: RATE_LIMITS.chat }, async ({ request, db, auth }) => {
  const input = parseWith(chatInput, await readJson(request));
  const env = getEnv();
  const encoder = new TextEncoder();
  let clientGone = false;
  const stream = new ReadableStream<Uint8Array>({
    cancel() {
      clientGone = true;
    },
    async start(controller) {
      const emit = (event: ChatEvent) => {
        if (clientGone) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          clientGone = true;
        }
      };
      try {
        await runGenieTurn(
          {
            db,
            store: getStore(),
            settings: { enforceOpenHours: env.ENFORCE_OPEN_HOURS, simSpeed: env.SIM_SPEED },
            model: configuredModel,
            fallbackModel: configuredFallbackModel,
            connectMcp: genieMcpConnector(db, auth.userId, mcpUrlFor(request), inProcessMcpFetch),
            emit,
            abortSignal: request.signal,
          },
          { userId: auth.userId, plan: auth.plan, sessionId: input.session_id, message: input.message, action: input.action },
        );
      } catch (error) {
        const domainError = toDomainError(error);
        if (domainError.code === "INTERNAL_ERROR") logger.error("chat turn failed", error, { user_id: auth.userId });
        emit({ type: "error", code: domainError.code, message: domainError.message });
      } finally {
        emit({ type: "done" });
        if (!clientGone) controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
});

export const GET = authedRoute({}, async ({ request, db, auth }) => {
  const sessionId = new URL(request.url).searchParams.get("session_id");
  if (!sessionId) return { sessions: (await listSessions(db, auth.userId)).map((session) => ({ id: session.id, created_at: session.createdAt.toISOString() })) };
  const transcript = await loadTranscript(db, auth.userId, sessionId);
  if (!transcript) throw new DomainError("NOT_FOUND", "No chat with that id.");
  return {
    session_id: sessionId,
    messages: transcript
      .filter((message) => message.role !== "tool")
      .map((message) => ({ role: message.role, content: message.content, tool_calls: message.toolCalls, created_at: message.createdAt.toISOString() })),
  };
});
