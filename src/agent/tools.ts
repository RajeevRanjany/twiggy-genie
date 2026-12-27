import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { addToCartInput, cancelOrderInput, getMenuInput, searchRestaurantsInput, trackOrderInput } from "@/domain/contracts/inputs";
import type { CartView, MenuView, PreviewView, SearchResult } from "@/domain/contracts/outputs";
import { hashSecret } from "@/domain/confirmation/confirmation";
import { isDomainError } from "@/domain/errors";
import type { Repositories, ServiceContext } from "@/domain/ports";
import { blockingAllergens } from "@/domain/safety/allergens";
import { updateConstraints, type SessionConstraints } from "@/domain/safety/constraints";
import { allergenSchema } from "@/domain/types";
import type { EmitEvent, PreviewCard, ToolTraceEntry } from "./events";
import { guardAddToCart, guardPreview } from "./guard";
import type { GenieMcp, McpCallOutcome } from "./mcp-connection";

export const GENIE_TOOL_NAMES = ["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "track_order", "cancel_order", "set_constraints", "ask_user"] as const;

export interface PreviewCapture {
  confirmationHash: string;
  requiresHighValue: boolean;
  preview: PreviewCard;
}

export interface GenieToolState {
  constraints: SessionConstraints;
  preview: PreviewCapture | null;
  question: string | null;
  trace: ToolTraceEntry[];
}

export interface GenieToolDeps {
  mcp: GenieMcp;
  repos: Repositories;
  context: () => ServiceContext;
  emit: EmitEvent;
  state: GenieToolState;
}

type ToolReply = { ok: true; data: unknown; note?: string } | { ok: false; error: { code: string; message: string; next_step?: string } };

const setConstraintsInput = z.object({
  max_total: z.number().int().positive().max(100000).optional().describe("Budget cap in rupees for the whole order."),
  max_eta_minutes: z.number().int().positive().max(600).optional().describe("Maximum delivery time in minutes."),
  min_spice: z.number().int().min(0).max(5).optional().describe("Minimum spice level. Spicy means 3."),
  max_spice: z.number().int().min(0).max(5).optional().describe("Maximum spice level. Mild or light means 2."),
  extra_allergens: z.array(allergenSchema).optional().describe("Allergens to avoid in this chat, added to the profile. Can only be added, never removed."),
  servings: z.number().int().min(1).max(50).optional().describe("How many people or portions."),
});

const askUserInput = z.object({ question: z.string().min(3).max(300).describe("One short clarifying question for the user.") });

function fromOutcome(outcome: McpCallOutcome, data: unknown = outcome.structured): ToolReply {
  if (!outcome.ok) return { ok: false, error: outcome.error ?? { code: "TOOL_ERROR", message: outcome.summary } };
  return { ok: true, data };
}

function fromThrown(error: unknown): ToolReply {
  if (isDomainError(error)) return { ok: false, error: { code: error.code, message: error.message } };
  return { ok: false, error: { code: "TOOL_ERROR", message: "The tool failed. Try again or tell the user." } };
}

function replySummary(reply: ToolReply, fallback: string): string {
  return reply.ok ? fallback : `${reply.error.code}: ${reply.error.message}`;
}

function filterSearchForSession(result: SearchResult, constraints: SessionConstraints): SearchResult {
  if (constraints.extraAllergens.length === 0) return result;
  const restaurants = result.restaurants
    .map((restaurant) => ({ ...restaurant, matching_dishes: restaurant.matching_dishes.filter((dish) => blockingAllergens(dish.allergens, constraints.extraAllergens).length === 0) }))
    .filter((restaurant) => restaurant.matching_dishes.length > 0);
  return { ...result, restaurants, total_matches: restaurants.length };
}

function markMenuForSession(menu: MenuView, constraints: SessionConstraints): MenuView {
  if (constraints.extraAllergens.length === 0) return menu;
  return {
    ...menu,
    dishes: menu.dishes.map((dish) => {
      const blocked = blockingAllergens(dish.allergens, constraints.extraAllergens);
      if (blocked.length === 0) return dish;
      return { ...dish, allowed: false, blocked_reasons: [...dish.blocked_reasons, `contains ${blocked.join(", ")} (mentioned in this chat)`] };
    }),
  };
}

function emptySearchNote(query: string | undefined): string {
  const words = (query ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length > 0) {
    return `Nothing matched the text "${query}". The query only matches dish names and cuisines, not tastes like spicy or healthy. Search again once without query (filters such as min_spice, max_price and max_eta_minutes still apply)${words.length > 1 ? ` or with one key word such as "${words[0]}"` : ""}. If that also finds nothing, stop searching: tell the user what is not available within their limits and offer the closest safe option.`;
  }
  return "Nothing matched these filters. Do not repeat the same search. Tell the user which limit blocked it and offer to relax budget or time, never allergies or diet.";
}

function withSessionSearchDefaults(input: z.infer<typeof searchRestaurantsInput>, constraints: SessionConstraints): Record<string, unknown> {
  return {
    ...input,
    max_price: input.max_price ?? constraints.maxTotal,
    min_spice: input.min_spice ?? constraints.minSpice,
    max_spice: input.max_spice ?? constraints.maxSpice,
    max_eta_minutes: input.max_eta_minutes ?? constraints.maxEtaMinutes,
  };
}

export function buildGenieTools(deps: GenieToolDeps): ToolSet {
  const traced = async (name: string, args: unknown, callId: string, run: () => Promise<{ reply: ToolReply; summary: string }>): Promise<ToolReply> => {
    const started = Date.now();
    deps.emit({ type: "tool_start", id: callId, name, args });
    let outcome: { reply: ToolReply; summary: string };
    try {
      outcome = await run();
    } catch (error) {
      const reply = fromThrown(error);
      outcome = { reply, summary: replySummary(reply, "") };
    }
    const entry: ToolTraceEntry = { id: callId, name, args, ok: outcome.reply.ok, summary: outcome.summary, duration_ms: Date.now() - started };
    deps.state.trace.push(entry);
    deps.emit({ type: "tool_end", id: callId, name, ok: entry.ok, summary: entry.summary, duration_ms: entry.duration_ms });
    return outcome.reply;
  };

  const cartCall = async (name: string, args: Record<string, unknown>) => {
    const outcome = await deps.mcp.call(name, args);
    if (outcome.ok && outcome.structured) deps.emit({ type: "cart", cart: outcome.structured as unknown as CartView });
    const reply = fromOutcome(outcome);
    return { reply, summary: replySummary(reply, outcome.summary) };
  };

  return {
    search_restaurants: tool({
      description: "Search restaurants in the user's city. matching_dishes only contains dishes that are safe for the user and match the filters. Judge food type by cuisine, not by restaurant name.",
      inputSchema: searchRestaurantsInput,
      execute: (input, options) =>
        traced("search_restaurants", input, options.toolCallId, async () => {
          const outcome = await deps.mcp.call("search_restaurants", withSessionSearchDefaults(input, deps.state.constraints));
          if (!outcome.ok || !outcome.structured) {
            const reply = fromOutcome(outcome);
            return { reply, summary: replySummary(reply, outcome.summary) };
          }
          const filtered = filterSearchForSession(outcome.structured as unknown as SearchResult, deps.state.constraints);
          const reply: ToolReply = filtered.restaurants.length === 0 ? { ok: true, data: filtered, note: emptySearchNote(input.query) } : { ok: true, data: filtered };
          return { reply, summary: filtered.restaurants.length === 0 ? "No safe matches" : outcome.summary };
        }),
    }),
    get_menu: tool({
      description: "Get a restaurant menu. Only use dishes with allowed: true.",
      inputSchema: getMenuInput,
      execute: (input, options) =>
        traced("get_menu", input, options.toolCallId, async () => {
          const outcome = await deps.mcp.call("get_menu", input);
          const reply = outcome.ok && outcome.structured ? fromOutcome(outcome, markMenuForSession(outcome.structured as unknown as MenuView, deps.state.constraints)) : fromOutcome(outcome);
          return { reply, summary: replySummary(reply, outcome.summary) };
        }),
    }),
    add_to_cart: tool({
      description: "Add a dish by id or change its quantity. mode 'set' replaces the quantity; 'set' with 0 removes the dish. replace_cart: true only after the user agrees to drop a cart from another restaurant.",
      inputSchema: addToCartInput,
      execute: (input, options) =>
        traced("add_to_cart", input, options.toolCallId, async () => {
          await guardAddToCart(deps.repos, deps.context(), deps.state.constraints, input);
          return cartCall("add_to_cart", input);
        }),
    }),
    view_cart: tool({
      description: "Show the current cart, total, ETA and warnings.",
      inputSchema: z.object({}),
      execute: (_input, options) => traced("view_cart", {}, options.toolCallId, () => cartCall("view_cart", {})),
    }),
    preview_order: tool({
      description: "Re-check the cart and prepare the order preview for the user to confirm. You cannot place the order yourself; after this, summarise and ask the user to confirm.",
      inputSchema: z.object({}),
      execute: (_input, options) =>
        traced("preview_order", {}, options.toolCallId, async () => {
          await guardPreview(deps.repos, deps.context(), deps.state.constraints);
          const outcome = await deps.mcp.call("preview_order", {});
          if (!outcome.ok || !outcome.structured) {
            const reply = fromOutcome(outcome);
            return { reply, summary: replySummary(reply, outcome.summary) };
          }
          const { confirmation_id: confirmationId, ...card } = outcome.structured as unknown as PreviewView;
          deps.state.preview = { confirmationHash: hashSecret(confirmationId), requiresHighValue: card.requires_high_value_confirmation, preview: card };
          deps.emit({ type: "preview", preview: card, needs_second_confirmation: false });
          return {
            reply: { ok: true, data: card, note: "Preview shown to the user with Confirm and Cancel buttons. Summarise it in one or two sentences and ask the user to confirm. Do not call more tools." },
            summary: `Preview ready: ₹${card.total}, about ${card.eta_minutes} min`,
          };
        }),
    }),
    track_order: tool({
      description: "Get the status and remaining ETA of an order (latest by default).",
      inputSchema: trackOrderInput,
      execute: (input, options) =>
        traced("track_order", input, options.toolCallId, async () => {
          const outcome = await deps.mcp.call("track_order", input);
          const reply = fromOutcome(outcome);
          return { reply, summary: replySummary(reply, outcome.summary) };
        }),
    }),
    cancel_order: tool({
      description: "Cancel an order while PLACED or ACCEPTED. Only when the user clearly asked to cancel.",
      inputSchema: cancelOrderInput,
      execute: (input, options) =>
        traced("cancel_order", input, options.toolCallId, async () => {
          const outcome = await deps.mcp.call("cancel_order", input);
          const reply = fromOutcome(outcome);
          return { reply, summary: replySummary(reply, outcome.summary) };
        }),
    }),
    set_constraints: tool({
      description: "Record limits the user stated for this chat. Allergens can only be added. Raise the budget or time limit only after the user agreed.",
      inputSchema: setConstraintsInput,
      execute: (input, options) =>
        traced("set_constraints", input, options.toolCallId, async () => {
          deps.state.constraints = updateConstraints(deps.state.constraints, {
            ...(input.max_total !== undefined ? { maxTotal: input.max_total } : {}),
            ...(input.max_eta_minutes !== undefined ? { maxEtaMinutes: input.max_eta_minutes } : {}),
            ...(input.min_spice !== undefined ? { minSpice: input.min_spice } : {}),
            ...(input.max_spice !== undefined ? { maxSpice: input.max_spice } : {}),
            ...(input.servings !== undefined ? { servings: input.servings } : {}),
            extraAllergens: input.extra_allergens ?? [],
          });
          deps.emit({ type: "constraints", constraints: deps.state.constraints });
          return { reply: { ok: true, data: deps.state.constraints }, summary: "Limits updated" };
        }),
    }),
    ask_user: tool({
      description: "Ask the user exactly one short clarifying question, then stop.",
      inputSchema: askUserInput,
      execute: (input, options) =>
        traced("ask_user", input, options.toolCallId, async () => {
          deps.state.question = input.question;
          deps.emit({ type: "question", text: input.question });
          return { reply: { ok: true, data: { shown: true }, note: "The question is shown to the user. Stop now." }, summary: input.question };
        }),
    }),
  };
}
