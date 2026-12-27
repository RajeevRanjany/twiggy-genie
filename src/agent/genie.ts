import { APICallError, hasToolCall, isStepCount, RetryError, streamText, type LanguageModel, type ModelMessage } from "ai";
import { eq } from "drizzle-orm";
import type { Database } from "@/db/client";
import { confirmations } from "@/db/schema";
import { viewCart } from "@/domain/cart/cart-service";
import type { PlacedOrderView } from "@/domain/contracts/outputs";
import { DomainError, isDomainError } from "@/domain/errors";
import { placeOrderByHash, previewOrder } from "@/domain/order/order-service";
import { findUsual } from "@/domain/order/usual";
import { addToCart } from "@/domain/cart/cart-service";
import { hashSecret } from "@/domain/confirmation/confirmation";
import type { ServiceContext, ServiceSettings, Store } from "@/domain/ports";
import { requireProfile } from "@/domain/profile";
import { ALLERGENS, type Plan } from "@/domain/types";
import { updateConstraints } from "@/domain/safety/constraints";
import { logger } from "@/lib/logger";
import { withTimeout } from "@/lib/timeout";
import { PLAN_LIMITS } from "@/lib/plans";
import type { EmitEvent } from "./events";
import { decideGate, type UserAction } from "./gate";
import type { GenieMcp } from "./mcp-connection";
import { estimateCostUsd, type ProviderOptions } from "./model";
import { parseMessage } from "./parser";
import { buildSystemPrompt } from "./prompt";
import { appendMessage, countUsageSince, loadHistory, loadOrCreateSession, pendingFrom, recordUsage, saveSession, type ChatSessionState } from "./session-store";
import { guardPreview } from "./guard";
import { stripProviderMarkup } from "./sanitize";
import { buildFoodVocabulary, CLARIFYING_QUESTIONS, clarificationNeed } from "./signals";
import { buildGenieTools, type GenieToolState } from "./tools";

export const MAX_TOOL_STEPS = 8;
const TURN_TIMEOUT_MS = 50_000;
const TOOL_TIMEOUT_MS = 15_000;
const HISTORY_LIMIT = 20;

export interface GenieModel {
  model: LanguageModel;
  modelId: string;
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
  providerOptions?: ProviderOptions;
}

export interface GenieDeps {
  db: Database;
  store: Store;
  settings: ServiceSettings;
  model: () => GenieModel;
  fallbackModel?: () => GenieModel | null;
  connectMcp: () => Promise<GenieMcp>;
  emit: EmitEvent;
  abortSignal?: AbortSignal;
}

export interface GenieTurnInput {
  userId: string;
  plan: Plan;
  sessionId?: string | undefined;
  message: string;
  action: UserAction;
}

function contextFor(deps: GenieDeps, state: ChatSessionState): ServiceContext {
  return { userId: state.userId, now: new Date(), settings: deps.settings, constraints: state.constraints };
}

function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function orderMessage(order: PlacedOrderView, restaurantName: string): string {
  return `Order placed with ${restaurantName}: ₹${order.total}, arriving in about ${order.eta_minutes} minutes. I'll show live updates below.`;
}

async function finishWithText(deps: GenieDeps, state: ChatSessionState, text: string, kind: "text" | "question" = "text"): Promise<void> {
  if (kind === "question") deps.emit({ type: "question", text });
  else deps.emit({ type: "text", delta: text });
  await appendMessage(deps.db, state, "assistant", text);
  await saveSession(deps.db, state);
}

async function requiresHighValue(db: Database, hash: string): Promise<boolean> {
  const [row] = await db.select({ requiresHighValueAck: confirmations.requiresHighValueAck }).from(confirmations).where(eq(confirmations.idHash, hash));
  return row?.requiresHighValueAck ?? false;
}

interface ModelFailure {
  code: string;
  message: string;
}

function statusCodeOf(error: unknown): number | undefined {
  if (APICallError.isInstance(error)) return error.statusCode;
  if (typeof error === "object" && error !== null && "statusCode" in error && typeof error.statusCode === "number") return error.statusCode;
  return undefined;
}

export function friendlyModelError(error: unknown): ModelFailure {
  const root = RetryError.isInstance(error) ? error.lastError : error;
  const status = statusCodeOf(root);
  if (status === 429) return { code: "LLM_RATE_LIMITED", message: "Genie is getting too many requests right now. Please try again in a minute. Nothing was ordered." };
  if (status === 503 || status === 529) return { code: "LLM_UNAVAILABLE", message: "Genie's language model is overloaded right now. Please try again in a minute. Nothing was ordered." };
  if (isDomainError(root)) return { code: root.code, message: root.message };
  if (root instanceof Error && /timeout|timed out|abort/i.test(`${root.name} ${root.message}`)) {
    return { code: "LLM_TIMEOUT", message: "Genie took too long to answer. Please try again. Nothing was ordered." };
  }
  return { code: "LLM_ERROR", message: "Genie could not reach its language model. Please try again. Nothing was ordered." };
}

function historyToMessages(history: Awaited<ReturnType<typeof loadHistory>>): ModelMessage[] {
  return history
    .filter((message) => message.role === "user" || message.role === "assistant")
    .filter((message) => message.content.trim().length > 0)
    .map((message): ModelMessage => (message.role === "user" ? { role: "user", content: message.content } : { role: "assistant", content: message.content }));
}

async function cartLine(deps: GenieDeps, state: ChatSessionState): Promise<string> {
  const cart = await viewCart(deps.store.repos, contextFor(deps, state));
  if (cart.items.length === 0) return "Current cart: empty.";
  const items = cart.items.map((item) => `${item.quantity} x ${item.name} (${item.dish_id}, spice ${item.spice_level}, ₹${item.unit_price})`).join("; ");
  return `Current cart from ${cart.restaurant?.name} (${cart.restaurant?.id}): ${items}. Total ₹${cart.total}.`;
}

async function enforceDailyCap(deps: GenieDeps, input: GenieTurnInput): Promise<void> {
  const used = await countUsageSince(deps.db, input.userId, "chat", startOfUtcDay(new Date()));
  if (used >= PLAN_LIMITS[input.plan].chatMessagesPerDay) {
    throw new DomainError("RATE_LIMITED", "You have reached today's Genie message limit for your plan. It resets at midnight UTC.");
  }
}

async function placePending(deps: GenieDeps, state: ChatSessionState, confirmHighValue: boolean): Promise<void> {
  const hash = state.pendingConfirmationHash;
  state.pendingConfirmationHash = null;
  state.highValueAcknowledged = false;
  if (!hash) return;
  try {
    const order = await placeOrderByHash(deps.store, contextFor(deps, state), hash, confirmHighValue);
    const tracked = await deps.store.repos.orders.find(state.userId, order.order_id);
    deps.emit({ type: "order", order });
    await finishWithText(deps, state, orderMessage(order, tracked?.restaurantName ?? "the restaurant"));
  } catch (error) {
    const detail = isDomainError(error) ? error.message : "The order could not be placed.";
    deps.emit({ type: "error", code: isDomainError(error) ? error.code : "INTERNAL_ERROR", message: detail });
    await finishWithText(deps, state, `I couldn't place that order: ${detail} Nothing was charged. Want me to prepare a fresh preview?`);
  }
}

async function createPendingPreview(deps: GenieDeps, state: ChatSessionState): Promise<void> {
  const context = contextFor(deps, state);
  await guardPreview(deps.store.repos, context, state.constraints);
  const { confirmation_id: confirmationId, ...card } = await previewOrder(deps.store, context);
  state.pendingConfirmationHash = hashSecret(confirmationId);
  state.highValueAcknowledged = false;
  deps.emit({ type: "preview", preview: card, needs_second_confirmation: false });
}

async function previewCart(deps: GenieDeps, state: ChatSessionState): Promise<void> {
  try {
    await createPendingPreview(deps, state);
    return finishWithText(deps, state, "Here's your order, checked against your profile. Confirm to place it.");
  } catch (error) {
    const detail = isDomainError(error) ? error.message : "Something went wrong.";
    return finishWithText(deps, state, `I can't prepare this order yet: ${detail}`);
  }
}

async function previewUsual(deps: GenieDeps, state: ChatSessionState): Promise<void> {
  const context = contextFor(deps, state);
  const usual = await findUsual(deps.store.repos, context);
  if (!usual) return finishWithText(deps, state, "I couldn't find a usual order that is still safe for you and open right now. What would you like instead?", "question");
  try {
    let replace = true;
    for (const item of usual.items) {
      const cart = await addToCart(deps.store, context, { dish_id: item.dish_id, quantity: item.quantity, mode: "set", replace_cart: replace });
      replace = false;
      deps.emit({ type: "cart", cart });
    }
    const keep = new Set(usual.items.map((item) => item.dish_id));
    const current = await viewCart(deps.store.repos, context);
    for (const item of current.items.filter((line) => !keep.has(line.dish_id))) {
      deps.emit({ type: "cart", cart: await addToCart(deps.store, context, { dish_id: item.dish_id, quantity: 0, mode: "set", replace_cart: false }) });
    }
    await createPendingPreview(deps, state);
    const skipped = usual.skipped.length > 0 ? ` I left out ${usual.skipped.map((item) => item.name).join(", ")} because it no longer matches your profile.` : "";
    return finishWithText(deps, state, `Your usual from ${usual.restaurant.name}, checked against your profile.${skipped} Confirm to place it.`);
  } catch (error) {
    const detail = isDomainError(error) ? error.message : "Something went wrong.";
    return finishWithText(deps, state, `I couldn't prepare your usual: ${detail}`);
  }
}

const STEP_TIMEOUT_MS = 10_000;
let foodVocabulary: Set<string> | undefined;

async function vocabularyFor(deps: GenieDeps): Promise<Set<string>> {
  if (foodVocabulary) return foodVocabulary;
  try {
    const restaurants = await withTimeout(deps.store.repos.catalog.listRestaurants({}), STEP_TIMEOUT_MS, "load restaurants");
    const dishes = await withTimeout(deps.store.repos.catalog.listDishesForRestaurants(restaurants.map((restaurant) => restaurant.id)), STEP_TIMEOUT_MS, "load dishes");
    foodVocabulary = buildFoodVocabulary(dishes, restaurants);
    return foodVocabulary;
  } catch (error) {
    logger.warn("food vocabulary unavailable, using built-in words", { error_message: error instanceof Error ? error.message : String(error) });
    return buildFoodVocabulary([], []);
  }
}

interface ModelAttempt {
  text: string;
  failure: ModelFailure | null;
  inputTokens: number;
  outputTokens: number;
}

async function attemptModel(deps: GenieDeps, state: ChatSessionState, choice: GenieModel, toolState: GenieToolState, instructions: string, history: ModelMessage[], mcp: GenieMcp): Promise<ModelAttempt> {
  const attempt: ModelAttempt = { text: "", failure: null, inputTokens: 0, outputTokens: 0 };
  try {
    const result = streamText({
      model: choice.model,
      instructions,
      messages: history,
      tools: buildGenieTools({ mcp, repos: deps.store.repos, context: () => ({ ...contextFor(deps, state), constraints: toolState.constraints }), emit: deps.emit, state: toolState }),
      stopWhen: [isStepCount(MAX_TOOL_STEPS), hasToolCall("ask_user")],
      prepareStep: ({ stepNumber }) => (stepNumber >= MAX_TOOL_STEPS - 1 ? { toolChoice: "none" } : {}),
      timeout: { totalMs: TURN_TIMEOUT_MS, toolMs: TOOL_TIMEOUT_MS },
      ...(choice.providerOptions ? { providerOptions: choice.providerOptions } : {}),
      maxRetries: 1,
      ...(deps.abortSignal ? { abortSignal: deps.abortSignal } : {}),
    });
    for await (const part of result.stream) {
      if (part.type === "text-delta" && !toolState.question) {
        const before = stripProviderMarkup(attempt.text);
        attempt.text += part.text;
        const after = stripProviderMarkup(attempt.text);
        const delta = after.startsWith(before) ? after.slice(before.length) : "";
        if (delta) deps.emit({ type: "text", delta });
      } else if (part.type === "error") {
        attempt.failure = friendlyModelError(part.error);
      }
    }
    const usage = await result.usage;
    attempt.inputTokens = usage.inputTokens ?? 0;
    attempt.outputTokens = usage.outputTokens ?? 0;
  } catch (error) {
    attempt.failure = friendlyModelError(error);
  }
  return attempt;
}

function canRetryWithFallback(attempt: ModelAttempt, toolState: GenieToolState): boolean {
  const transient = attempt.failure?.code === "LLM_UNAVAILABLE" || attempt.failure?.code === "LLM_RATE_LIMITED";
  return transient && toolState.trace.length === 0 && attempt.text.length === 0;
}

async function runModel(deps: GenieDeps, state: ChatSessionState): Promise<void> {
  let choice = deps.model();
  const profile = await withTimeout(requireProfile(deps.store.repos.profiles, state.userId), STEP_TIMEOUT_MS, "load profile");
  const history = historyToMessages(await withTimeout(loadHistory(deps.db, state, HISTORY_LIMIT), STEP_TIMEOUT_MS, "load history"));
  const instructions = `${buildSystemPrompt(profile, state.constraints)}\n${await withTimeout(cartLine(deps, state), STEP_TIMEOUT_MS, "read cart for prompt")}`;
  const mcp = await withTimeout(deps.connectMcp(), STEP_TIMEOUT_MS, "connect to MCP");
  deps.emit({ type: "status", text: "Thinking…" });
  const toolState: GenieToolState = { constraints: state.constraints, preview: null, question: null, trace: [] };
  const started = Date.now();
  let attempt: ModelAttempt;
  try {
    attempt = await attemptModel(deps, state, choice, toolState, instructions, history, mcp);
    const fallback = deps.fallbackModel?.() ?? null;
    if (fallback && canRetryWithFallback(attempt, toolState)) {
      logger.warn("genie model fallback", { from: choice.modelId, to: fallback.modelId, code: attempt.failure?.code });
      choice = fallback;
      attempt = await attemptModel(deps, state, choice, toolState, instructions, history, mcp);
    }
  } finally {
    await mcp.close().catch(() => undefined);
  }
  const { failure, inputTokens, outputTokens } = attempt;
  const text = stripProviderMarkup(attempt.text);
  state.constraints = toolState.constraints;
  if (toolState.preview && !failure) {
    state.pendingConfirmationHash = toolState.preview.confirmationHash;
    state.highValueAcknowledged = false;
  }
  if (failure) {
    logger.warn("genie model failure", { code: failure.code, user_id: state.userId });
    deps.emit({ type: "error", code: failure.code, message: failure.message });
  }
  const finalText = toolState.question ?? (text.trim() || (failure ? failure.message : toolState.preview ? "Here's your order preview. Press Confirm or reply yes to place it." : "Done."));
  if (!text.trim() && !toolState.question && !failure) deps.emit({ type: "text", delta: finalText });
  await appendMessage(deps.db, state, "assistant", finalText, toolState.trace);
  await saveSession(deps.db, state);
  const costUsd = estimateCostUsd(choice, inputTokens, outputTokens);
  const latencyMs = Date.now() - started;
  await recordUsage(deps.db, state.userId, { kind: "chat", model: choice.modelId, inputTokens, outputTokens, costUsd, latencyMs });
  deps.emit({ type: "usage", model: choice.modelId, input_tokens: inputTokens, output_tokens: outputTokens, cost_usd: costUsd, latency_ms: latencyMs });
}

function progress(deps: GenieDeps, text: string, startedAt: number): void {
  deps.emit({ type: "status", text });
  logger.info("genie step", { step: text, elapsed_ms: Date.now() - startedAt });
}

export async function runGenieTurn(deps: GenieDeps, input: GenieTurnInput): Promise<void> {
  const turnStartedAt = Date.now();
  const state = await loadOrCreateSession(deps.db, input.userId, input.sessionId);
  deps.emit({ type: "session", session_id: state.id });
  progress(deps, "Reading your message…", turnStartedAt);
  await withTimeout(enforceDailyCap(deps, input), STEP_TIMEOUT_MS, "check daily limit");
  const message = input.message.trim();
  const actionLabel = { confirm: "[Confirm]", cancel: "[Cancel]", usual: "[Order my usual]", preview: "[Review order]" } as const;
  await appendMessage(deps.db, state, "user", message || (input.action ? actionLabel[input.action] : ""));

  const parsed = parseMessage(message);
  state.constraints = updateConstraints(state.constraints, parsed.constraints);
  if (Object.keys(parsed.constraints).length > 0) deps.emit({ type: "constraints", constraints: state.constraints });

  const pending = state.pendingConfirmationHash ? pendingFrom(state, await requiresHighValue(deps.db, state.pendingConfirmationHash)) : null;
  const decision = decideGate(pending, message, input.action);
  if (decision.kind === "place") return placePending(deps, state, decision.confirmHighValue);
  if (decision.kind === "ask_high_value_again") {
    state.highValueAcknowledged = true;
    return finishWithText(deps, state, "This order is above ₹2,000. Please confirm once more (reply yes or press Confirm) and I'll place it.", "question");
  }
  if (decision.kind === "decline") {
    state.pendingConfirmationHash = null;
    state.highValueAcknowledged = false;
    return finishWithText(deps, state, "Okay, I won't place it. Want to change anything?");
  }
  if (input.action === "usual") return previewUsual(deps, state);
  if (input.action === "preview") return previewCart(deps, state);
  if (decision.discardPending) {
    state.pendingConfirmationHash = null;
    state.highValueAcknowledged = false;
  }
  if (parsed.unknownAllergyTerms.length > 0) {
    const terms = parsed.unknownAllergyTerms.map((term) => `"${term}"`).join(", ");
    return finishWithText(
      deps,
      state,
      `I can't check ${terms} against our menus. I can avoid ${ALLERGENS.join(", ").replace("tree_nut", "tree nuts")}. Which of these should I avoid?`,
      "question",
    );
  }
  if (!message) return finishWithText(deps, state, "What would you like to eat?", "question");
  progress(deps, "Checking your cart…", turnStartedAt);
  const cart = await withTimeout(viewCart(deps.store.repos, contextFor(deps, state)), STEP_TIMEOUT_MS, "read cart");
  progress(deps, "Understanding your request…", turnStartedAt);
  const vocabulary = await vocabularyFor(deps);
  const need = clarificationNeed(
    {
      message,
      hasBudgetOrTasteConstraint: ["maxTotal", "minSpice", "maxSpice"].some((key) => key in parsed.constraints),
      cartIsEmpty: cart.items.length === 0,
    },
    vocabulary,
  );
  if (need) return finishWithText(deps, state, CLARIFYING_QUESTIONS[need], "question");
  progress(deps, "Thinking…", turnStartedAt);
  await runModel(deps, state);
}
