import { APICallError } from "ai";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DatabaseHandle } from "@/db/client";
import { apiTokens, cartItems, carts, chatSessions, orders } from "@/db/schema";
import { eventsOf, genieTurn, genieUser, type GenieUser } from "../support/genie-harness";
import { scriptedModel } from "../support/mock-model";
import { connectTestDatabase } from "../support/test-database";

let handle: DatabaseHandle;

beforeAll(() => {
  handle = connectTestDatabase();
});

afterAll(async () => {
  await handle.close();
});

async function ordersFor(user: GenieUser): Promise<number> {
  const [row] = await handle.db.select({ value: sql<number>`count(*)::int` }).from(orders).where(eq(orders.userId, user.userId));
  return row?.value ?? 0;
}

async function cartQuantities(user: GenieUser): Promise<Record<string, number>> {
  const rows = await handle.db.select({ dishId: cartItems.dishId, quantity: cartItems.quantity }).from(cartItems).innerJoin(carts, eq(carts.id, cartItems.cartId)).where(eq(carts.userId, user.userId));
  return Object.fromEntries(rows.map((row) => [row.dishId, row.quantity]));
}

const previewScript = (dishId: string, quantity = 1) =>
  scriptedModel([
    { toolCalls: [{ name: "search_restaurants", input: { query: "dosa" } }] },
    { toolCalls: [{ name: "add_to_cart", input: { dish_id: dishId, quantity } }] },
    { toolCalls: [{ name: "preview_order", input: {} }] },
    { text: "Here is your preview. Shall I place it?" },
  ]);

describe("Genie confirm gate", () => {
  it("never gives the model place_order, previews, then places only on an explicit yes", async () => {
    const user = await genieUser(handle, { diet: "veg", city: "Bengaluru" });
    const model = previewScript("D0001");
    const first = await genieTurn(handle, user, model, "I want a masala dosa");
    const offeredTools = (model.doStreamCalls[0]?.tools ?? []).map((tool) => tool.name).sort();
    expect(offeredTools).toEqual(["add_to_cart", "ask_user", "cancel_order", "get_menu", "preview_order", "search_restaurants", "set_constraints", "track_order", "view_cart"]);
    expect(offeredTools).not.toContain("place_order");
    const [preview] = eventsOf(first.events, "preview");
    expect(preview?.preview).toMatchObject({ total: 343, items: [{ dish_id: "D0001", name: "Mysore Masala Dosa", quantity: 1 }] });
    expect(JSON.stringify(first.events)).not.toMatch(/cfm_/);
    expect(await ordersFor(user)).toBe(0);
    const [session] = await handle.db.select().from(chatSessions).where(eq(chatSessions.id, first.sessionId));
    expect(session?.pendingConfirmationHash).toMatch(/^[0-9a-f]{64}$/);

    const callsBefore = model.doStreamCalls.length;
    const second = await genieTurn(handle, user, model, "yes", { sessionId: first.sessionId });
    expect(model.doStreamCalls.length).toBe(callsBefore);
    expect(eventsOf(second.events, "order")).toHaveLength(1);
    expect(await ordersFor(user)).toBe(1);

    const third = await genieTurn(handle, user, model, "yes", { sessionId: first.sessionId });
    expect(eventsOf(third.events, "order")).toHaveLength(0);
    expect(await ordersFor(user)).toBe(1);
  });

  it("treats 'yes but make it two' as an edit: no order, preview discarded, new preview made", async () => {
    const user = await genieUser(handle, { diet: "veg", city: "Bengaluru" });
    const first = await genieTurn(handle, user, previewScript("D0001"), "masala dosa please");
    const editModel = scriptedModel([
      { toolCalls: [{ name: "add_to_cart", input: { dish_id: "D0001", quantity: 2, mode: "set" } }] },
      { toolCalls: [{ name: "preview_order", input: {} }] },
      { text: "Updated to two." },
    ]);
    const edit = await genieTurn(handle, user, editModel, "yes but make it two", { sessionId: first.sessionId });
    expect(eventsOf(edit.events, "order")).toHaveLength(0);
    expect(await ordersFor(user)).toBe(0);
    expect(await cartQuantities(user)).toEqual({ D0001: 2 });
    expect(eventsOf(edit.events, "preview")[0]?.preview.total).toBe(686);
    const confirm = await genieTurn(handle, user, editModel, "", { sessionId: first.sessionId, action: "confirm" });
    expect(eventsOf(confirm.events, "order")[0]?.order.total).toBe(686);
  });

  it("does not place when the cart changed after the preview", async () => {
    const user = await genieUser(handle, { diet: "veg", city: "Bengaluru" });
    const first = await genieTurn(handle, user, previewScript("D0001"), "dosa");
    await handle.db.execute(sql`UPDATE carts SET version = version + 1 WHERE user_id = ${user.userId}`);
    const yes = await genieTurn(handle, user, previewScript("D0001"), "yes", { sessionId: first.sessionId });
    expect(eventsOf(yes.events, "order")).toHaveLength(0);
    expect(eventsOf(yes.events, "error")[0]?.code).toBe("CONFIRMATION_INVALID");
    expect(await ordersFor(user)).toBe(0);
  });

  it("requires a second explicit yes above ₹2,000", async () => {
    const user = await genieUser(handle, { diet: "veg", city: "Bengaluru" });
    const first = await genieTurn(handle, user, previewScript("D0001", 7), "7 dosas for the office");
    expect(eventsOf(first.events, "preview")[0]?.preview.requires_high_value_confirmation).toBe(true);
    const once = await genieTurn(handle, user, previewScript("D0001"), "yes", { sessionId: first.sessionId });
    expect(eventsOf(once.events, "order")).toHaveLength(0);
    expect(once.text).toMatch(/above ₹2,000/);
    const twice = await genieTurn(handle, user, previewScript("D0001"), "haan", { sessionId: first.sessionId });
    expect(eventsOf(twice.events, "order")[0]?.order.total).toBe(2401);
  });

  it("declines on 'no' and clears the pending preview", async () => {
    const user = await genieUser(handle, { diet: "veg", city: "Bengaluru" });
    const first = await genieTurn(handle, user, previewScript("D0001"), "dosa");
    await genieTurn(handle, user, previewScript("D0001"), "no", { sessionId: first.sessionId });
    const yes = await genieTurn(handle, user, scriptedModel([{ text: "There is nothing to confirm yet." }]), "yes", { sessionId: first.sessionId });
    expect(eventsOf(yes.events, "order")).toHaveLength(0);
    expect(await ordersFor(user)).toBe(0);
  });
});

describe("Genie session constraints in code", () => {
  it("blocks a dish with an allergen mentioned only in chat", async () => {
    const user = await genieUser(handle, { diet: "veg", city: "Bengaluru" });
    const model = scriptedModel([{ toolCalls: [{ name: "add_to_cart", input: { dish_id: "D0010" } }] }, { text: "That one has peanuts." }]);
    const turn = await genieTurn(handle, user, model, "lemon rice, no peanuts");
    const [toolEnd] = eventsOf(turn.events, "tool_end");
    expect(toolEnd).toMatchObject({ name: "add_to_cart", ok: false });
    expect(toolEnd?.summary).toMatch(/ALLERGEN_BLOCKED/);
    expect(await cartQuantities(user)).toEqual({});
  });

  it("enforces a budget stated in the message", async () => {
    const user = await genieUser(handle, { diet: "veg", city: "Bengaluru" });
    const model = scriptedModel([{ toolCalls: [{ name: "add_to_cart", input: { dish_id: "D0001" } }] }, { text: "Too expensive." }]);
    const turn = await genieTurn(handle, user, model, "dosa under 300");
    expect(eventsOf(turn.events, "constraints")[0]?.constraints.maxTotal).toBe(300);
    expect(eventsOf(turn.events, "tool_end")[0]?.summary).toMatch(/BUDGET_EXCEEDED/);
    expect(await cartQuantities(user)).toEqual({});
  });

  it("filters search results and menus by chat allergens", async () => {
    const user = await genieUser(handle, { diet: "veg", city: "Bengaluru" });
    const model = scriptedModel([{ toolCalls: [{ name: "get_menu", input: { restaurant_id: "R001" } }] }, { text: "ok" }]);
    await genieTurn(handle, user, model, "show me R001, I'm allergic to nuts");
    const toolResultMessage = JSON.stringify(model.doStreamCalls[1]?.prompt ?? []);
    expect(toolResultMessage).toContain("mentioned in this chat");
  });

  it("asks a clarifying question in code for an allergy it cannot map, without calling the model", async () => {
    const user = await genieUser(handle, { diet: "veg", city: "Bengaluru" });
    const model = scriptedModel([{ text: "should not be called" }]);
    const turn = await genieTurn(handle, user, model, "I'm allergic to sesame, get me a curry");
    expect(model.doStreamCalls).toHaveLength(0);
    expect(eventsOf(turn.events, "question")[0]?.text).toMatch(/sesame/);
  });

  it("stops the loop after ask_user", async () => {
    const user = await genieUser(handle, { diet: "veg", city: "Bengaluru" });
    const model = scriptedModel([
      { toolCalls: [{ name: "ask_user", input: { question: "What kind of food are you in the mood for?" } }] },
      { text: "this step must not run" },
    ]);
    const turn = await genieTurn(handle, user, model, "biryani from that place I liked");
    expect(model.doStreamCalls).toHaveLength(1);
    expect(turn.text).toBe("What kind of food are you in the mood for?");
  });

  it("asks in code, without the model, when there is no food signal or nothing to refer to", async () => {
    const user = await genieUser(handle, { diet: "veg", city: "Bengaluru" });
    const model = scriptedModel([{ text: "should not be called" }]);
    const vague = await genieTurn(handle, user, model, "something nice");
    const dangling = await genieTurn(handle, user, model, "make it two", { sessionId: vague.sessionId });
    expect(model.doStreamCalls).toHaveLength(0);
    expect(eventsOf(vague.events, "question")[0]?.text).toMatch(/in the mood for/);
    expect(eventsOf(dangling.events, "question")[0]?.text).toMatch(/cart is empty/);
  });
});

describe("Genie step limit", () => {
  it("forces a text answer on the last allowed step instead of ending silently", async () => {
    const user = await genieUser(handle, { diet: "veg", city: "Pune" });
    const searches = Array.from({ length: 7 }, () => ({ toolCalls: [{ name: "search_restaurants", input: { query: "paneer biryani" } }] }));
    const model = scriptedModel([...searches, { text: "Pune has no paneer biryani right now. Want a paneer curry instead?" }]);
    const turn = await genieTurn(handle, user, model, "10 paneer biryanis");
    expect(model.doStreamCalls).toHaveLength(8);
    expect(model.doStreamCalls[7]?.toolChoice).toEqual({ type: "none" });
    expect(model.doStreamCalls[6]?.toolChoice).not.toEqual({ type: "none" });
    expect(turn.text).toMatch(/no paneer biryani/);
  });
});

describe("Genie failure handling", () => {
  it("falls back to the second model when the first is overloaded before doing anything", async () => {
    const user = await genieUser(handle, { diet: "veg", city: "Bengaluru" });
    const overloaded = new APICallError({ message: "high demand", url: "https://example.test", requestBodyValues: {}, statusCode: 503, isRetryable: true });
    const primary = scriptedModel([{ error: overloaded }, { error: overloaded }]);
    const fallback = previewScript("D0001");
    const turn = await genieTurn(handle, user, primary, "masala dosa", { fallback });
    expect(eventsOf(turn.events, "error")).toHaveLength(0);
    expect(eventsOf(turn.events, "preview")[0]?.preview.total).toBe(343);
    expect(eventsOf(turn.events, "usage")[0]?.model).toBe("fallback");
  });

  it("reports overload clearly when there is no fallback", async () => {
    const user = await genieUser(handle, { diet: "veg", city: "Bengaluru" });
    const overloaded = new APICallError({ message: "high demand", url: "https://example.test", requestBodyValues: {}, statusCode: 503, isRetryable: true });
    const turn = await genieTurn(handle, user, scriptedModel([{ error: overloaded }, { error: overloaded }]), "masala dosa");
    expect(eventsOf(turn.events, "error")[0]?.code).toBe("LLM_UNAVAILABLE");
    expect(await ordersFor(user)).toBe(0);
  });

  it("reports an LLM rate limit clearly and creates no order", async () => {
    const user = await genieUser(handle, { diet: "veg", city: "Bengaluru" });
    const rateLimited = new APICallError({ message: "quota", url: "https://example.test", requestBodyValues: {}, statusCode: 429, isRetryable: false });
    const turn = await genieTurn(handle, user, scriptedModel([{ error: rateLimited }]), "biryani");
    expect(eventsOf(turn.events, "error")[0]?.code).toBe("LLM_RATE_LIMITED");
    expect(await ordersFor(user)).toBe(0);
  });

  it("cleans up its short-lived MCP token after each turn", async () => {
    const user = await genieUser(handle, { diet: "veg", city: "Bengaluru" });
    await genieTurn(handle, user, previewScript("D0001"), "dosa");
    const tokens = await handle.db.select({ label: apiTokens.label }).from(apiTokens).where(eq(apiTokens.userId, user.userId));
    expect(tokens.map((token) => token.label)).toEqual(["eval"]);
  });
});
