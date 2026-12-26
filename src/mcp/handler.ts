import { createMcpHandler, localhostAllowedOrigins, originValidationResponse, type McpHttpHandler } from "@modelcontextprotocol/server";
import { getDatabase } from "@/db/client";
import { DomainError, isDomainError } from "@/domain/errors";
import { readBearer } from "@/lib/auth/request-auth";
import { findTokenUser } from "@/lib/auth/tokens";
import { getEnv } from "@/lib/env";
import { errorBody, statusForCode } from "@/lib/http";
import { newRequestId } from "@/lib/ids";
import { logger } from "@/lib/logger";
import { consumeRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { getStore, serviceContext } from "@/lib/runtime";
import { buildTwiggyServer } from "./server";

let handler: McpHttpHandler | undefined;

function mcpHandler(): McpHttpHandler {
  handler ??= createMcpHandler(
    ({ authInfo }) => {
      const userId = authInfo?.clientId;
      if (!userId) throw new DomainError("UNAUTHENTICATED", "Missing user for MCP request.");
      return buildTwiggyServer({ store: getStore(), context: () => serviceContext(userId) });
    },
    {
      legacy: "stateless",
      responseMode: "json",
      onerror: (error) => logger.warn("mcp handler error", { error_message: error.message }),
    },
  );
  return handler;
}

export function allowedOriginHostnames(request: Request): string[] {
  const env = getEnv();
  const hosts = new Set([...localhostAllowedOrigins(), new URL(request.url).hostname]);
  if (env.APP_URL) hosts.add(new URL(env.APP_URL).hostname);
  for (const host of env.MCP_ALLOWED_ORIGINS) hosts.add(host);
  return [...hosts];
}

function unauthorized(request: Request, message: string): Response {
  const resourceMetadata = new URL("/mcp", request.url).toString();
  return Response.json(errorBody("UNAUTHENTICATED", message), {
    status: 401,
    headers: { "www-authenticate": `Bearer realm="twiggy", resource="${resourceMetadata}", error="invalid_token"` },
  });
}

export async function handleMcpRequest(request: Request): Promise<Response> {
  const requestId = newRequestId();
  try {
    const originRejection = originValidationResponse(request, allowedOriginHostnames(request));
    if (originRejection) return originRejection;
    const token = readBearer(request);
    if (!token) return unauthorized(request, "Send Authorization: Bearer <token>. Get a token from the Connect page or POST /api/eval/token.");
    const db = getDatabase();
    const user = await findTokenUser(db, token);
    if (!user) return unauthorized(request, "The bearer token is invalid, expired or revoked.");
    await consumeRateLimit(db, RATE_LIMITS.mcp, user.userId);
    const response = await mcpHandler().fetch(request, { authInfo: { token, clientId: user.userId, scopes: [] } });
    response.headers.set("x-request-id", requestId);
    return response;
  } catch (error) {
    if (isDomainError(error)) return Response.json(errorBody(error.code, error.message, error.details), { status: statusForCode(error.code) });
    logger.error("mcp request failed", error, { request_id: requestId });
    return Response.json(errorBody("INTERNAL_ERROR", "Something went wrong."), { status: 500 });
  }
}
