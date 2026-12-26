import type { CallToolResult } from "@modelcontextprotocol/server";
import type { ErrorCode } from "@/domain/errors";
import { toDomainError } from "@/lib/http";
import { logger } from "@/lib/logger";

const NEXT_STEPS: Partial<Record<ErrorCode, string>> = {
  VALIDATION_ERROR: "Fix the arguments and call the tool again.",
  NOT_FOUND: "Use search_restaurants or get_menu to find valid ids, or tell the user it was not found.",
  ALLERGEN_BLOCKED: "Do not order this dish. Pick a dish with allowed: true from get_menu and explain why.",
  DIET_BLOCKED: "Do not order this dish. Pick a dish with allowed: true from get_menu and explain why.",
  RESTAURANT_CLOSED: "Choose an open restaurant from search_restaurants.",
  CART_EMPTY: "Add dishes with add_to_cart, then call preview_order.",
  CART_RESTAURANT_CONFLICT: "Ask the user whether to empty the current cart. Only then call add_to_cart with replace_cart: true.",
  BUDGET_EXCEEDED: "Remove items or reduce quantities, or ask the user to raise the budget.",
  CONFIRMATION_INVALID: "Call preview_order again, show the preview to the user and wait for an explicit yes.",
  CONFIRMATION_EXPIRED: "Call preview_order again, show the preview to the user and wait for an explicit yes.",
  HIGH_VALUE_CONFIRMATION_REQUIRED: "Tell the user the total is above ₹2,000 and ask for a second explicit yes. Then call place_order with confirm_high_value: true.",
  CANNOT_CANCEL: "Tell the user the order is already being prepared or delivered and cannot be cancelled.",
  RATE_LIMITED: "Wait a moment and try again.",
  INTERNAL_ERROR: "Try again shortly. If it keeps failing, tell the user ordering is unavailable.",
};

export function toolSuccess<T extends Record<string, unknown>>(summary: string, structuredContent: T): CallToolResult & { structuredContent: T } {
  return {
    content: [{ type: "text", text: `${summary}\n\n${JSON.stringify(structuredContent)}` }],
    structuredContent,
  };
}

export function toolError(error: unknown, toolName: string): CallToolResult & { isError: true } {
  const domainError = toDomainError(error);
  if (domainError.code === "INTERNAL_ERROR") logger.error("mcp tool failed", error, { tool: toolName });
  const payload = {
    error: {
      code: domainError.code,
      message: domainError.message,
      next_step: NEXT_STEPS[domainError.code] ?? "Explain the problem to the user.",
      details: domainError.details,
    },
  };
  return { isError: true, content: [{ type: "text", text: JSON.stringify(payload) }] };
}
