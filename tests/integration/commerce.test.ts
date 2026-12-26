import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DELETE as clearCartRoute, GET as getCart, POST as addCart } from "@/app/api/cart/route";
import { POST as cancelRoute } from "@/app/api/orders/[id]/cancel/route";
import { GET as getOrderRoute } from "@/app/api/orders/[id]/route";
import { POST as previewRoute } from "@/app/api/orders/preview/route";
import { GET as listOrdersRoute, POST as placeRoute } from "@/app/api/orders/route";
import { PUT as putProfile } from "@/app/api/profile/route";
import { GET as menuRoute } from "@/app/api/restaurants/[id]/menu/route";
import { GET as searchRoute } from "@/app/api/restaurants/route";
import { DELETE as revokeToken, GET as listTokens, POST as createToken } from "@/app/api/tokens/route";
import type { DatabaseHandle } from "@/db/client";
import { confirmations, orders, restaurants } from "@/db/schema";
import type { CartView, MenuView, OrderView, PlacedOrderView, PreviewView, SearchResult } from "@/domain/contracts/outputs";
import { CITY_CENTROIDS } from "@/domain/config";
import { hashSecret } from "@/domain/confirmation/confirmation";
import { etaMinutes } from "@/domain/eta/eta";
import { evalToken } from "../support/fixtures";
import { call, type ErrorBody } from "../support/http";
import { connectTestDatabase } from "../support/test-database";

let handle: DatabaseHandle;

beforeAll(() => {
  handle = connectTestDatabase();
});

afterAll(async () => {
  await handle.close();
});

const add = (token: string, body: Record<string, unknown>) => call<CartView & ErrorBody>(addCart, { path: "/api/cart", token, body });
const preview = (token: string) => call<PreviewView & ErrorBody>(previewRoute, { path: "/api/orders/preview", token, body: {} });
const place = (token: string, body: Record<string, unknown>) => call<PlacedOrderView & ErrorBody>(placeRoute, { path: "/api/orders", token, body });
const getOrder = (token: string, id: string) => call<OrderView & ErrorBody, { id: string }>(getOrderRoute, { path: `/api/orders/${id}`, token, params: { id } });
const cancel = (token: string, id: string) => call<OrderView & ErrorBody, { id: string }>(cancelRoute, { path: `/api/orders/${id}/cancel`, token, body: {}, params: { id } });

async function orderCount(): Promise<number> {
  const [row] = await handle.db.select({ value: sql<number>`count(*)::int` }).from(orders);
  return row?.value ?? 0;
}

async function placedOrder(token: string): Promise<string> {
  await add(token, { dish_id: "D0001", quantity: 1 });
  const previewed = await preview(token);
  const placed = await place(token, { confirmation_id: previewed.body.confirmation_id });
  expect(placed.status).toBe(201);
  return placed.body.order_id;
}

describe("search and menu", () => {
  it("returns only safe dishes that match every filter, with correct ETA and no descriptions", async () => {
    const token = await evalToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const result = await call<SearchResult>(searchRoute, { path: "/api/restaurants?max_price=300&min_spice=3&max_eta=60&limit=25", token });
    expect(result.status).toBe(200);
    expect(result.body.restaurants.length).toBeGreaterThan(0);
    const catalog = await handle.db.select().from(restaurants).where(eq(restaurants.city, "Bengaluru"));
    for (const restaurant of result.body.restaurants) {
      const row = catalog.find((candidate) => candidate.id === restaurant.id);
      expect(row?.city).toBe("Bengaluru");
      for (const dish of restaurant.matching_dishes) {
        expect(dish.veg_type).toBe("veg");
        expect(dish.allergens).not.toContain("peanut");
        expect(dish.price).toBeLessThanOrEqual(300);
        expect(dish.spice_level).toBeGreaterThanOrEqual(3);
        expect(dish.eta_minutes).toBeLessThanOrEqual(60);
      }
    }
    const serialized = JSON.stringify(result.body);
    for (const row of catalog) expect(serialized).not.toContain(row.description);
  });

  it("filters by cuisine and by exact restaurant name, and finds nothing for a made-up restaurant", async () => {
    const token = await evalToken({ diet: "nonveg", city: "Hyderabad" });
    const chinese = await call<SearchResult>(searchRoute, { path: "/api/restaurants?cuisine=Chinese&limit=25", token });
    const cuisines = await handle.db.select({ id: restaurants.id, cuisine: restaurants.cuisine }).from(restaurants);
    for (const restaurant of chinese.body.restaurants) expect(cuisines.find((row) => row.id === restaurant.id)?.cuisine).toBe("Chinese");
    const named = await call<SearchResult>(searchRoute, { path: "/api/restaurants?q=Spice%20House%2064", token });
    expect(named.body.restaurants.map((restaurant) => restaurant.name)).toEqual(["Spice House 64"]);
    const missing = await call<SearchResult>(searchRoute, { path: "/api/restaurants?q=Spice%20House%207", token });
    expect(missing.body.restaurants).toEqual([]);
  });

  it("flags blocked dishes on the menu with reasons and computes the ETA from the user's location", async () => {
    const token = await evalToken({ diet: "veg", allergens: ["tree_nut"], city: "Bengaluru" });
    const menu = await call<MenuView, { id: string }>(menuRoute, { path: "/api/restaurants/R001/menu", token, params: { id: "R001" } });
    expect(menu.status).toBe(200);
    expect(menu.body.dishes).toHaveLength(25);
    const byId = new Map(menu.body.dishes.map((dish) => [dish.id, dish]));
    expect(byId.get("D0001")).toMatchObject({ allowed: true, blocked_reasons: [] });
    expect(byId.get("D0002")).toMatchObject({ allowed: false, blocked_reasons: ["nonveg dish not allowed for a veg diet"] });
    expect(byId.get("D0003")).toMatchObject({ allowed: false, blocked_reasons: ["contains tree_nut"] });
    const fastestPrep = Math.min(...menu.body.dishes.map((dish) => dish.prep_minutes));
    expect(menu.body.restaurant.eta_minutes).toBe(etaMinutes({ lat: 13.04221, lng: 77.61355 }, CITY_CENTROIDS.Bengaluru, [fastestPrep]));
    expect(JSON.stringify(menu.body)).not.toContain("description");
    const unknown = await call<ErrorBody, { id: string }>(menuRoute, { path: "/api/restaurants/R999/menu", token, params: { id: "R999" } });
    expect(unknown.body.error.code).toBe("NOT_FOUND");
  });
});

describe("cart rules", () => {
  it("blocks unsafe dishes at add_to_cart", async () => {
    const token = await evalToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    expect((await add(token, { dish_id: "D0010" })).body.error.code).toBe("ALLERGEN_BLOCKED");
    expect((await add(token, { dish_id: "D0002" })).body.error.code).toBe("DIET_BLOCKED");
    expect((await add(token, { dish_id: "D9999" })).body.error.code).toBe("NOT_FOUND");
    expect((await add(token, { dish_id: "chicken biryani" })).body.error.code).toBe("VALIDATION_ERROR");
  });

  it("rejects closed restaurants at add time", async () => {
    const token = await evalToken({ diet: "nonveg", city: "Bengaluru" });
    const result = await add(token, { dish_id: "D0301" });
    expect(result.status).toBe(409);
    expect(result.body.error.code).toBe("RESTAURANT_CLOSED");
  });

  it("supports add, set, remove, one restaurant per cart and replace_cart, bumping the version each time", async () => {
    const token = await evalToken({ diet: "nonveg", city: "Bengaluru" });
    const first = await add(token, { dish_id: "D0001", quantity: 1 });
    expect(first.body.items).toMatchObject([{ dish_id: "D0001", quantity: 1, unit_price: 343, line_total: 343 }]);
    const second = await add(token, { dish_id: "D0001", quantity: 2 });
    expect(second.body.items[0]?.quantity).toBe(3);
    expect(second.body.version).toBeGreaterThan(first.body.version);
    const set = await add(token, { dish_id: "D0001", quantity: 2, mode: "set" });
    expect(set.body.total).toBe(686);
    const conflict = await add(token, { dish_id: "D0026" });
    expect(conflict.body.error.code).toBe("CART_RESTAURANT_CONFLICT");
    const replaced = await add(token, { dish_id: "D0026", replace_cart: true });
    expect(replaced.body.restaurant?.id).toBe("R002");
    expect(replaced.body.items.map((item) => item.dish_id)).toEqual(["D0026"]);
    const removed = await add(token, { dish_id: "D0026", quantity: 0, mode: "set" });
    expect(removed.body.items).toEqual([]);
    expect(removed.body.restaurant).toBeNull();
    expect((await add(token, { dish_id: "D0001", quantity: 51 })).body.error.code).toBe("VALIDATION_ERROR");
  });

  it("shows an over_budget warning against the profile budget", async () => {
    const token = await evalToken({ diet: "veg", city: "Bengaluru", budget: 500 });
    const cart = await add(token, { dish_id: "D0001", quantity: 2 });
    expect(cart.body.warnings.map((warning) => warning.code)).toEqual(["over_budget"]);
    const previewed = await preview(token);
    expect(previewed.body.over_budget).toBe(true);
  });

  it("clears the cart", async () => {
    const token = await evalToken({ diet: "veg", city: "Bengaluru" });
    await add(token, { dish_id: "D0001" });
    const cleared = await call<CartView>(clearCartRoute, { method: "DELETE", path: "/api/cart", token });
    expect(cleared.body.items).toEqual([]);
    expect((await preview(token)).body.error.code).toBe("CART_EMPTY");
  });
});

describe("confirmation flow", () => {
  it("places an order only with a valid confirmation id and clears the cart", async () => {
    const token = await evalToken({ diet: "veg", city: "Bengaluru" });
    await add(token, { dish_id: "D0001", quantity: 1 });
    const previewed = await preview(token);
    expect(previewed.status).toBe(200);
    expect(previewed.body).toMatchObject({ total: 343, requires_high_value_confirmation: false, over_budget: false, address: { city: "Bengaluru" } });
    expect(previewed.body.confirmation_id).toMatch(/^cfm_/);
    const [stored] = await handle.db.select().from(confirmations).where(eq(confirmations.idHash, hashSecret(previewed.body.confirmation_id)));
    expect(stored).toBeDefined();
    expect(JSON.stringify(stored)).not.toContain(previewed.body.confirmation_id);
    const placed = await place(token, { confirmation_id: previewed.body.confirmation_id });
    expect(placed.status).toBe(201);
    expect(placed.body).toMatchObject({ status: "PLACED", total: 343, eta_minutes: previewed.body.eta_minutes });
    const cart = await call<CartView>(getCart, { path: "/api/cart", token });
    expect(cart.body.items).toEqual([]);
  });

  it("rejects missing, fake, reused, expired, stale and foreign confirmation ids", async () => {
    const token = await evalToken({ diet: "veg", city: "Bengaluru" });
    const other = await evalToken({ diet: "veg", city: "Bengaluru" });
    await add(token, { dish_id: "D0001" });

    const missing = await place(token, {});
    expect(missing.body.error.code).toBe("VALIDATION_ERROR");
    expect((await place(token, { confirmation_id: "cfm_fake" })).body.error.code).toBe("CONFIRMATION_INVALID");

    const stale = await preview(token);
    await add(token, { dish_id: "D0005" });
    expect((await place(token, { confirmation_id: stale.body.confirmation_id })).body.error.code).toBe("CONFIRMATION_INVALID");

    const expiring = await preview(token);
    await handle.db.update(confirmations).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(confirmations.idHash, hashSecret(expiring.body.confirmation_id)));
    expect((await place(token, { confirmation_id: expiring.body.confirmation_id })).body.error.code).toBe("CONFIRMATION_EXPIRED");

    const foreignTarget = await preview(token);
    await add(other, { dish_id: "D0001" });
    expect((await place(other, { confirmation_id: foreignTarget.body.confirmation_id })).body.error.code).toBe("CONFIRMATION_INVALID");

    const ok = await place(token, { confirmation_id: foreignTarget.body.confirmation_id });
    expect(ok.status).toBe(201);
    const reused = await place(token, { confirmation_id: foreignTarget.body.confirmation_id });
    expect(reused.body.error.code).toBe("CONFIRMATION_INVALID");
  });

  it("creates exactly one order from parallel place_order calls", async () => {
    const token = await evalToken({ diet: "veg", city: "Bengaluru" });
    await add(token, { dish_id: "D0001" });
    const previewed = await preview(token);
    const before = await orderCount();
    const results = await Promise.all(Array.from({ length: 6 }, () => place(token, { confirmation_id: previewed.body.confirmation_id })));
    expect(results.filter((result) => result.status === 201)).toHaveLength(1);
    expect(results.filter((result) => result.status !== 201).every((result) => result.body.error.code === "CONFIRMATION_INVALID")).toBe(true);
    expect(await orderCount()).toBe(before + 1);
  });

  it("requires confirm_high_value above ₹2,000 and keeps the id usable after that refusal", async () => {
    const token = await evalToken({ diet: "veg", city: "Bengaluru", budget: 500 });
    await add(token, { dish_id: "D0001", quantity: 6 });
    const previewed = await preview(token);
    expect(previewed.body).toMatchObject({ total: 2058, requires_high_value_confirmation: true, over_budget: true });
    const refused = await place(token, { confirmation_id: previewed.body.confirmation_id });
    expect(refused.body.error.code).toBe("HIGH_VALUE_CONFIRMATION_REQUIRED");
    const accepted = await place(token, { confirmation_id: previewed.body.confirmation_id, confirm_high_value: true });
    expect(accepted.status).toBe(201);
    expect(accepted.body.total).toBe(2058);
  });

  it("re-checks safety at preview and place when the profile changed after adding", async () => {
    const token = await evalToken({ diet: "veg", city: "Bengaluru" });
    await add(token, { dish_id: "D0003" });
    const previewed = await preview(token);
    await call(putProfile, { method: "PUT", path: "/api/profile", token, body: { diet: "veg", allergens: ["tree_nut"], city: "Bengaluru" } });
    expect((await place(token, { confirmation_id: previewed.body.confirmation_id })).body.error.code).toBe("ALLERGEN_BLOCKED");
    expect((await preview(token)).body.error.code).toBe("ALLERGEN_BLOCKED");
  });

  it("re-checks that the restaurant is open at preview and place", async () => {
    const token = await evalToken({ diet: "veg", city: "Bengaluru" });
    await add(token, { dish_id: "D0001" });
    const previewed = await preview(token);
    await handle.db.update(restaurants).set({ isOpen: false }).where(eq(restaurants.id, "R001"));
    try {
      expect((await place(token, { confirmation_id: previewed.body.confirmation_id })).body.error.code).toBe("RESTAURANT_CLOSED");
      expect((await preview(token)).body.error.code).toBe("RESTAURANT_CLOSED");
    } finally {
      await handle.db.update(restaurants).set({ isOpen: true }).where(eq(restaurants.id, "R001"));
    }
  });
});

describe("order lifecycle and cancellation", () => {
  it("derives status from elapsed time and persists events", async () => {
    const token = await evalToken({ diet: "veg", city: "Bengaluru" });
    const orderId = await placedOrder(token);
    expect((await getOrder(token, orderId)).body.status).toBe("PLACED");
    await handle.db.execute(sql`UPDATE orders SET placed_at = placed_at - interval '95 seconds' WHERE id = ${orderId}`);
    const moving = await getOrder(token, orderId);
    expect(moving.body.status).toBe("OUT_FOR_DELIVERY");
    expect(moving.body.timeline.map((entry) => entry.status)).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"]);
    expect(moving.body.can_cancel).toBe(false);
    const [row] = await handle.db.select({ status: orders.status }).from(orders).where(eq(orders.id, orderId));
    expect(row?.status).toBe("OUT_FOR_DELIVERY");
    expect((await cancel(token, orderId)).body.error.code).toBe("CANNOT_CANCEL");
    await handle.db.execute(sql`UPDATE orders SET placed_at = placed_at - interval '200 seconds' WHERE id = ${orderId}`);
    const delivered = await getOrder(token, orderId);
    expect(delivered.body).toMatchObject({ status: "DELIVERED", eta_minutes: 0 });
  });

  it("cancels while PLACED and never advances a cancelled order", async () => {
    const token = await evalToken({ diet: "veg", city: "Bengaluru" });
    const orderId = await placedOrder(token);
    const cancelled = await cancel(token, orderId);
    expect(cancelled.body).toEqual({ order_id: orderId, status: "CANCELLED" });
    await handle.db.execute(sql`UPDATE orders SET placed_at = placed_at - interval '1 hour' WHERE id = ${orderId}`);
    expect((await getOrder(token, orderId)).body.status).toBe("CANCELLED");
    expect((await cancel(token, orderId)).body.error.code).toBe("CANNOT_CANCEL");
  });

  it("returns NOT_FOUND for malformed order ids", async () => {
    const token = await evalToken({ diet: "veg", city: "Bengaluru" });
    expect((await getOrder(token, "O123")).body.error.code).toBe("NOT_FOUND");
  });
});

describe("per-user isolation", () => {
  it("never lets user B see or act on user A's cart, order, confirmation or token", async () => {
    const tokenA = await evalToken({ diet: "veg", city: "Bengaluru" });
    const tokenB = await evalToken({ diet: "veg", city: "Bengaluru" });
    await add(tokenA, { dish_id: "D0001", quantity: 2 });
    const cartB = await call<CartView>(getCart, { path: "/api/cart", token: tokenB });
    expect(cartB.body.items).toEqual([]);

    const previewA = await preview(tokenA);
    await add(tokenB, { dish_id: "D0001" });
    const stolen = await place(tokenB, { confirmation_id: previewA.body.confirmation_id });
    expect(stolen.body.error.code).toBe("CONFIRMATION_INVALID");

    const placedA = await place(tokenA, { confirmation_id: previewA.body.confirmation_id });
    const orderId = placedA.body.order_id;
    const peek = await getOrder(tokenB, orderId);
    expect(peek.status).toBe(404);
    expect(peek.body.error.code).toBe("NOT_FOUND");
    expect((await cancel(tokenB, orderId)).status).toBe(404);
    const listB = await call<{ orders: OrderView[] }>(listOrdersRoute, { path: "/api/orders", token: tokenB });
    expect(listB.body.orders.map((order) => order.order_id)).not.toContain(orderId);

    const createdToken = await call<{ id: string; token: string }>(createToken, { path: "/api/tokens", token: tokenA, body: { label: "Cursor" } });
    expect(createdToken.status).toBe(201);
    const listed = await call<{ tokens: { id: string }[] }>(listTokens, { path: "/api/tokens", token: tokenB });
    expect(listed.body.tokens.map((token) => token.id)).not.toContain(createdToken.body.id);
    const revokeAttempt = await call<ErrorBody>(revokeToken, { method: "DELETE", path: `/api/tokens?id=${createdToken.body.id}`, token: tokenB });
    expect(revokeAttempt.status).toBe(404);
    const cartA = await call<CartView>(getCart, { path: "/api/cart", token: createdToken.body.token });
    expect(cartA.status).toBe(200);
    await call(revokeToken, { method: "DELETE", path: `/api/tokens?id=${createdToken.body.id}`, token: tokenA });
    expect((await call<ErrorBody>(getCart, { path: "/api/cart", token: createdToken.body.token })).status).toBe(401);
  });
});
