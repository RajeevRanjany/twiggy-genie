import { and, eq, gt, isNull } from "drizzle-orm";
import type { ConfirmationRepository, PreviewSnapshot, StoredConfirmation } from "@/domain/ports";
import type { Executor } from "../executor";
import { confirmations } from "../schema";

type ConfirmationRow = typeof confirmations.$inferSelect;

function toStoredConfirmation(row: ConfirmationRow): StoredConfirmation {
  return {
    idHash: row.idHash,
    userId: row.userId,
    cartId: row.cartId,
    cartVersion: row.cartVersion,
    snapshot: row.snapshot as PreviewSnapshot,
    total: row.total,
    requiresHighValueAck: row.requiresHighValueAck,
    expiresAt: row.expiresAt,
    consumedAt: row.consumedAt,
  };
}

export function createConfirmationRepository(db: Executor): ConfirmationRepository {
  return {
    async create(confirmation) {
      await db.insert(confirmations).values(confirmation);
    },
    async consume(userId, idHash, now) {
      const [row] = await db
        .update(confirmations)
        .set({ consumedAt: now })
        .where(and(eq(confirmations.idHash, idHash), eq(confirmations.userId, userId), isNull(confirmations.consumedAt), gt(confirmations.expiresAt, now)))
        .returning();
      return row ? toStoredConfirmation(row) : null;
    },
    async find(idHash) {
      const [row] = await db.select().from(confirmations).where(eq(confirmations.idHash, idHash));
      return row ? toStoredConfirmation(row) : null;
    },
  };
}
