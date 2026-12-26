import type { Database } from "@/db/client";
import { getDatabase } from "@/db/client";
import { handleRouteError } from "./http";
import { newRequestId } from "./ids";
import { clientAddress, consumeRateLimit, RATE_LIMITS, type RateLimitRule } from "./rate-limit";
import { requireAuth, type RequestAuth } from "./auth/request-auth";

interface BaseArgs<P> {
  request: Request;
  params: P;
  db: Database;
  requestId: string;
}

export interface PublicArgs<P> extends BaseArgs<P> {
  auth: null;
}

export interface AuthedArgs<P> extends BaseArgs<P> {
  auth: RequestAuth;
}

type RouteContext<P> = { params: Promise<P> };
type HandlerResult = Response | object;

function toResponse(result: HandlerResult, requestId: string): Response {
  const response = result instanceof Response ? result : Response.json(result);
  response.headers.set("x-request-id", requestId);
  response.headers.set("cache-control", "no-store");
  return response;
}

export function publicRoute<P = Record<string, never>>(options: { rateLimit?: RateLimitRule }, handler: (args: PublicArgs<P>) => Promise<HandlerResult>) {
  return async (request: Request, context: RouteContext<P>): Promise<Response> => {
    const requestId = newRequestId();
    try {
      const db = getDatabase();
      if (options.rateLimit) await consumeRateLimit(db, options.rateLimit, clientAddress(request));
      return toResponse(await handler({ request, params: await context.params, db, requestId, auth: null }), requestId);
    } catch (error) {
      return handleRouteError(error, requestId);
    }
  };
}

export function authedRoute<P = Record<string, never>>(options: { rateLimit?: RateLimitRule }, handler: (args: AuthedArgs<P>) => Promise<HandlerResult>) {
  return async (request: Request, context: RouteContext<P>): Promise<Response> => {
    const requestId = newRequestId();
    try {
      const db = getDatabase();
      const auth = await requireAuth(db, request);
      await consumeRateLimit(db, options.rateLimit ?? RATE_LIMITS.api, auth.userId);
      return toResponse(await handler({ request, params: await context.params, db, requestId, auth }), requestId);
    } catch (error) {
      return handleRouteError(error, requestId);
    }
  };
}
