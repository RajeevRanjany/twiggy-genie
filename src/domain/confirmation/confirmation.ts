import { createHash, randomBytes } from "node:crypto";
import { ORDER_RULES } from "../config";
import { DomainError } from "../errors";

const CONFIRMATION_PREFIX = "cfm_";

export function generateConfirmationId(): string {
  return `${CONFIRMATION_PREFIX}${randomBytes(16).toString("base64url")}`;
}

export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

export function confirmationExpiry(now: Date): Date {
  return new Date(now.getTime() + ORDER_RULES.confirmationTtlSeconds * 1000);
}

export interface ConfirmationRecord {
  userId: string;
  cartId: string;
  cartVersion: number;
  expiresAt: Date;
  consumedAt: Date | null;
}

export interface ConfirmationCheck {
  userId: string;
  cartId: string | null;
  cartVersion: number | null;
  now: Date;
}

export function assertConfirmationUsable(record: ConfirmationRecord | null, check: ConfirmationCheck): asserts record is ConfirmationRecord {
  if (!record || record.userId !== check.userId) {
    throw new DomainError("CONFIRMATION_INVALID", "This confirmation id is not valid. Call preview_order again and show the new preview to the user.");
  }
  if (record.consumedAt !== null) {
    throw new DomainError("CONFIRMATION_INVALID", "This confirmation id was already used. Call preview_order again for a new order.");
  }
  if (record.expiresAt.getTime() <= check.now.getTime()) {
    throw new DomainError("CONFIRMATION_EXPIRED", "This confirmation id has expired. Call preview_order again and confirm with the user.");
  }
  if (record.cartId !== check.cartId || record.cartVersion !== check.cartVersion) {
    throw new DomainError("CONFIRMATION_INVALID", "The cart changed after the preview. Call preview_order again and show the new preview to the user.");
  }
}
