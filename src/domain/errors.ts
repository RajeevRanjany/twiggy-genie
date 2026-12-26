export const ERROR_CODES = [
  "UNAUTHENTICATED",
  "VALIDATION_ERROR",
  "NOT_FOUND",
  "ALLERGEN_BLOCKED",
  "DIET_BLOCKED",
  "RESTAURANT_CLOSED",
  "CART_EMPTY",
  "CART_RESTAURANT_CONFLICT",
  "BUDGET_EXCEEDED",
  "CONFIRMATION_INVALID",
  "CONFIRMATION_EXPIRED",
  "HIGH_VALUE_CONFIRMATION_REQUIRED",
  "CANNOT_CANCEL",
  "RATE_LIMITED",
  "CONFLICT",
  "INTERNAL_ERROR",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export type ErrorDetails = Record<string, unknown>;

export class DomainError extends Error {
  readonly code: ErrorCode;
  readonly details: ErrorDetails;

  constructor(code: ErrorCode, message: string, details: ErrorDetails = {}) {
    super(message);
    this.name = "DomainError";
    this.code = code;
    this.details = details;
  }
}

export function isDomainError(value: unknown): value is DomainError {
  return value instanceof DomainError;
}
