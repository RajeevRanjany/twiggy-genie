import { and, desc, eq, gt, isNull, lt, or } from "drizzle-orm";
import type { Executor } from "@/db/executor";
import { apiTokens, sessions, users } from "@/db/schema";
import { hashSecret } from "@/domain/confirmation/confirmation";
import { DomainError } from "@/domain/errors";
import type { Plan } from "@/domain/types";
import { randomSecret } from "../ids";

export const SESSION_COOKIE = "tg_session";
export const SESSION_TTL_SECONDS = 30 * 24 * 3600;
export const API_TOKEN_PREFIX = "tg_";
export const SESSION_PREFIX = "tgs_";
const LAST_USED_REFRESH_MS = 60_000;

export interface AuthenticatedUser {
  userId: string;
  plan: Plan;
  isEval: boolean;
}

export interface IssuedToken {
  id: string;
  token: string;
  label: string;
  expiresAt: Date;
}

export async function createSession(db: Executor, userId: string, now = new Date()): Promise<{ token: string; expiresAt: Date }> {
  const token = randomSecret(SESSION_PREFIX);
  const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000);
  await db.insert(sessions).values({ tokenHash: hashSecret(token), userId, expiresAt });
  return { token, expiresAt };
}

export async function deleteSession(db: Executor, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashSecret(token)));
}

export async function findSessionUser(db: Executor, token: string, now = new Date()): Promise<AuthenticatedUser | null> {
  const [row] = await db
    .select({ userId: users.id, plan: users.plan, isEval: users.isEval })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, hashSecret(token)), gt(sessions.expiresAt, now)));
  return row ?? null;
}

export async function issueApiToken(db: Executor, userId: string, label: string, ttlSeconds: number, now = new Date()): Promise<IssuedToken> {
  const token = randomSecret(API_TOKEN_PREFIX);
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);
  const [row] = await db.insert(apiTokens).values({ tokenHash: hashSecret(token), userId, label, expiresAt }).returning({ id: apiTokens.id });
  if (!row) throw new Error("Token insert returned no row");
  return { id: row.id, token, label, expiresAt };
}

export async function findTokenUser(db: Executor, token: string, now = new Date()): Promise<AuthenticatedUser | null> {
  const [row] = await db
    .select({ id: apiTokens.id, userId: users.id, plan: users.plan, isEval: users.isEval, lastUsedAt: apiTokens.lastUsedAt })
    .from(apiTokens)
    .innerJoin(users, eq(users.id, apiTokens.userId))
    .where(and(eq(apiTokens.tokenHash, hashSecret(token)), isNull(apiTokens.revokedAt), gt(apiTokens.expiresAt, now)));
  if (!row) return null;
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > LAST_USED_REFRESH_MS) {
    await db.update(apiTokens).set({ lastUsedAt: now }).where(eq(apiTokens.id, row.id));
  }
  return { userId: row.userId, plan: row.plan, isEval: row.isEval };
}

export async function listApiTokens(db: Executor, userId: string) {
  return db
    .select({ id: apiTokens.id, label: apiTokens.label, expiresAt: apiTokens.expiresAt, revokedAt: apiTokens.revokedAt, lastUsedAt: apiTokens.lastUsedAt, createdAt: apiTokens.createdAt })
    .from(apiTokens)
    .where(eq(apiTokens.userId, userId))
    .orderBy(desc(apiTokens.createdAt));
}

export async function revokeApiToken(db: Executor, userId: string, tokenId: string, now = new Date()): Promise<void> {
  const updated = await db
    .update(apiTokens)
    .set({ revokedAt: now })
    .where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)))
    .returning({ id: apiTokens.id });
  if (updated.length === 0) throw new DomainError("NOT_FOUND", "No active token with that id.", { token_id: tokenId });
}

export async function purgeExpiredCredentials(db: Executor, now = new Date()): Promise<void> {
  await db.delete(sessions).where(lt(sessions.expiresAt, now));
  await db.delete(apiTokens).where(or(lt(apiTokens.expiresAt, new Date(now.getTime() - 30 * 86400000))));
}

export async function deleteApiToken(db: Executor, userId: string, tokenId: string): Promise<void> {
  await db.delete(apiTokens).where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, userId)));
}
