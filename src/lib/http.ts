import { z } from "zod";
import { DomainError, type ErrorCode, isDomainError } from "@/domain/errors";
import { logger } from "./logger";

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  ALLERGEN_BLOCKED: 422,
  DIET_BLOCKED: 422,
  RESTAURANT_CLOSED: 409,
  CART_EMPTY: 409,
  CART_RESTAURANT_CONFLICT: 409,
  BUDGET_EXCEEDED: 422,
  CONFIRMATION_INVALID: 409,
  CONFIRMATION_EXPIRED: 410,
  HIGH_VALUE_CONFIRMATION_REQUIRED: 422,
  CANNOT_CANCEL: 409,
  RATE_LIMITED: 429,
  CONFLICT: 409,
  INTERNAL_ERROR: 500,
};

export function statusForCode(code: ErrorCode): number {
  return STATUS_BY_CODE[code];
}

export function errorBody(code: ErrorCode, message: string, details: Record<string, unknown> = {}) {
  return { error: { code, message, details } };
}

export function errorResponse(error: DomainError, headers?: HeadersInit): Response {
  return Response.json(errorBody(error.code, error.message, error.details), { status: statusForCode(error.code), headers });
}

export function validationError(error: z.ZodError): DomainError {
  return new DomainError("VALIDATION_ERROR", "The request is not valid.", {
    issues: error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
  });
}

export function toDomainError(error: unknown): DomainError {
  if (isDomainError(error)) return error;
  if (error instanceof z.ZodError) return validationError(error);
  return new DomainError("INTERNAL_ERROR", "Something went wrong. Please try again.");
}

export function parseWith<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw validationError(result.error);
  return result.data;
}

export async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.trim().length === 0) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new DomainError("VALIDATION_ERROR", "The request body must be valid JSON.");
  }
}

export function handleRouteError(error: unknown, requestId: string): Response {
  const domainError = toDomainError(error);
  if (domainError.code === "INTERNAL_ERROR") logger.error("request failed", error, { request_id: requestId });
  return errorResponse(domainError, { "x-request-id": requestId });
}

export function searchParamsObject(params: URLSearchParams, numericKeys: readonly string[], booleanKeys: readonly string[]): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of params) {
    if (value === "") continue;
    if (numericKeys.includes(key)) result[key] = Number(value);
    else if (booleanKeys.includes(key)) result[key] = value === "true" || value === "1" ? true : value === "false" || value === "0" ? false : value;
    else result[key] = value;
  }
  return result;
}
