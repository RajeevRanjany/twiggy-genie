import { and, lt, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import { rateLimitBuckets } from "@/db/schema";
import { DomainError } from "@/domain/errors";

export interface RateLimitRule {
  name: string;
  limit: number;
  windowSeconds: number;
}

export const RATE_LIMITS = {
  signup: { name: "signup", limit: 10, windowSeconds: 3600 },
  login: { name: "login", limit: 20, windowSeconds: 900 },
  evalToken: { name: "eval-token", limit: 600, windowSeconds: 3600 },
  mcp: { name: "mcp", limit: 300, windowSeconds: 60 },
  chat: { name: "chat", limit: 30, windowSeconds: 60 },
  api: { name: "api", limit: 300, windowSeconds: 60 },
} as const satisfies Record<string, RateLimitRule>;

function windowStart(now: Date, windowSeconds: number): Date {
  const windowMs = windowSeconds * 1000;
  return new Date(Math.floor(now.getTime() / windowMs) * windowMs);
}

export async function consumeRateLimit(db: Database, rule: RateLimitRule, subject: string, now = new Date()): Promise<void> {
  const key = `${rule.name}:${subject}`;
  const start = windowStart(now, rule.windowSeconds);
  const [row] = await db
    .insert(rateLimitBuckets)
    .values({ key, windowStart: start, count: 1 })
    .onConflictDoUpdate({ target: [rateLimitBuckets.key, rateLimitBuckets.windowStart], set: { count: sql`${rateLimitBuckets.count} + 1` } })
    .returning({ count: rateLimitBuckets.count });
  if (Math.random() < 0.01) {
    await db.delete(rateLimitBuckets).where(and(lt(rateLimitBuckets.windowStart, new Date(now.getTime() - 86400000))));
  }
  if ((row?.count ?? 0) > rule.limit) {
    const retryAfter = Math.ceil((start.getTime() + rule.windowSeconds * 1000 - now.getTime()) / 1000);
    throw new DomainError("RATE_LIMITED", `Too many requests. Try again in ${retryAfter} seconds.`, { retry_after_seconds: retryAfter });
  }
}

export function clientAddress(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip") || "unknown";
}
