import { and, asc, desc, eq, gte, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import type { Executor } from "@/db/executor";
import { isUuid } from "@/db/executor";
import { chatMessages, chatSessions, usageEvents } from "@/db/schema";
import { EMPTY_CONSTRAINTS, sessionConstraintsSchema, type SessionConstraints } from "@/domain/safety/constraints";
import type { PendingPreview } from "./gate";

export interface ChatSessionState {
  id: string;
  userId: string;
  constraints: SessionConstraints;
  pendingConfirmationHash: string | null;
  highValueAcknowledged: boolean;
}

export interface StoredChatMessage {
  role: "user" | "assistant" | "tool";
  content: string;
  toolCalls: unknown;
  createdAt: Date;
}

function toState(row: typeof chatSessions.$inferSelect): ChatSessionState {
  const parsed = sessionConstraintsSchema.safeParse(row.constraints);
  return {
    id: row.id,
    userId: row.userId,
    constraints: parsed.success ? parsed.data : EMPTY_CONSTRAINTS,
    pendingConfirmationHash: row.pendingConfirmationHash,
    highValueAcknowledged: row.highValueAcknowledged,
  };
}

export async function loadOrCreateSession(db: Database, userId: string, sessionId: string | undefined): Promise<ChatSessionState> {
  if (sessionId && isUuid(sessionId)) {
    const [row] = await db.select().from(chatSessions).where(and(eq(chatSessions.id, sessionId), eq(chatSessions.userId, userId)));
    if (row) return toState(row);
  }
  const [created] = await db.insert(chatSessions).values({ userId, constraints: EMPTY_CONSTRAINTS }).returning();
  if (!created) throw new Error("Chat session insert returned no row");
  return toState(created);
}

export async function saveSession(db: Executor, state: ChatSessionState): Promise<void> {
  await db
    .update(chatSessions)
    .set({ constraints: state.constraints, pendingConfirmationHash: state.pendingConfirmationHash, highValueAcknowledged: state.highValueAcknowledged })
    .where(and(eq(chatSessions.id, state.id), eq(chatSessions.userId, state.userId)));
}

export async function appendMessage(db: Executor, state: ChatSessionState, role: StoredChatMessage["role"], content: string, toolCalls: unknown = null): Promise<void> {
  await db.insert(chatMessages).values({ sessionId: state.id, userId: state.userId, role, content, toolCalls });
}

export async function loadHistory(db: Executor, state: ChatSessionState, limit: number): Promise<StoredChatMessage[]> {
  const rows = await db
    .select({ role: chatMessages.role, content: chatMessages.content, toolCalls: chatMessages.toolCalls, createdAt: chatMessages.createdAt })
    .from(chatMessages)
    .where(and(eq(chatMessages.sessionId, state.id), eq(chatMessages.userId, state.userId)))
    .orderBy(desc(chatMessages.createdAt))
    .limit(limit);
  return rows.reverse();
}

export async function listSessions(db: Executor, userId: string, limit = 20) {
  return db
    .select({ id: chatSessions.id, createdAt: chatSessions.createdAt })
    .from(chatSessions)
    .where(eq(chatSessions.userId, userId))
    .orderBy(desc(chatSessions.createdAt))
    .limit(limit);
}

export async function loadTranscript(db: Executor, userId: string, sessionId: string): Promise<StoredChatMessage[] | null> {
  if (!isUuid(sessionId)) return null;
  const [session] = await db.select({ id: chatSessions.id }).from(chatSessions).where(and(eq(chatSessions.id, sessionId), eq(chatSessions.userId, userId)));
  if (!session) return null;
  return db
    .select({ role: chatMessages.role, content: chatMessages.content, toolCalls: chatMessages.toolCalls, createdAt: chatMessages.createdAt })
    .from(chatMessages)
    .where(and(eq(chatMessages.sessionId, sessionId), eq(chatMessages.userId, userId)))
    .orderBy(asc(chatMessages.createdAt));
}

export interface UsageRecord {
  kind: string;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
}

export async function recordUsage(db: Executor, userId: string, usage: UsageRecord): Promise<void> {
  await db.insert(usageEvents).values({
    userId,
    kind: usage.kind,
    model: usage.model,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    costUsd: usage.costUsd.toFixed(6),
    latencyMs: usage.latencyMs,
  });
}

export async function countUsageSince(db: Executor, userId: string, kind: string, since: Date): Promise<number> {
  const [row] = await db
    .select({ value: sql<number>`count(*)::int` })
    .from(usageEvents)
    .where(and(eq(usageEvents.userId, userId), eq(usageEvents.kind, kind), gte(usageEvents.createdAt, since)));
  return row?.value ?? 0;
}

export function pendingFrom(state: ChatSessionState, requiresHighValue: boolean): PendingPreview | null {
  if (!state.pendingConfirmationHash) return null;
  return { confirmationHash: state.pendingConfirmationHash, requiresHighValue, highValueAcknowledged: state.highValueAcknowledged };
}
