import type { Executor } from "@/db/executor";
import { DomainError } from "@/domain/errors";
import { findSessionUser, findTokenUser, SESSION_COOKIE, type AuthenticatedUser } from "./tokens";

export type AuthMethod = "session" | "bearer";

export interface RequestAuth extends AuthenticatedUser {
  method: AuthMethod;
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (rawKey === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export function readBearer(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}

function expectedOrigins(request: Request): Set<string> {
  const url = new URL(request.url);
  const origins = new Set([url.origin]);
  const forwardedHost = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const forwardedProto = request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  if (forwardedHost) origins.add(`${forwardedProto}://${forwardedHost}`);
  if (process.env.APP_URL) origins.add(new URL(process.env.APP_URL).origin);
  return origins;
}

export function assertSameOrigin(request: Request): void {
  if (SAFE_METHODS.has(request.method)) return;
  const origin = request.headers.get("origin") ?? (request.headers.get("referer") ? new URL(request.headers.get("referer") ?? "").origin : null);
  if (!origin || !expectedOrigins(request).has(origin)) {
    throw new DomainError("UNAUTHENTICATED", "Cross-site request rejected.", { reason: "csrf" });
  }
}

export async function authenticateRequest(db: Executor, request: Request): Promise<RequestAuth | null> {
  const bearer = readBearer(request);
  if (bearer) {
    const user = await findTokenUser(db, bearer);
    return user ? { ...user, method: "bearer" } : null;
  }
  const sessionToken = readCookie(request, SESSION_COOKIE);
  if (!sessionToken) return null;
  const user = await findSessionUser(db, sessionToken);
  if (!user) return null;
  assertSameOrigin(request);
  return { ...user, method: "session" };
}

export async function requireAuth(db: Executor, request: Request): Promise<RequestAuth> {
  const auth = await authenticateRequest(db, request);
  if (!auth) throw new DomainError("UNAUTHENTICATED", "Sign in or send a valid bearer token.");
  return auth;
}

export function sessionCookie(token: string, expiresAt: Date): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Expires=${expiresAt.toUTCString()}${secure}`;
}

export function clearedSessionCookie(): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}
