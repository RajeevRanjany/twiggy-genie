import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DatabaseHandle } from "@/db/client";
import { confirmations, orders, restaurants } from "@/db/schema";
import type { CartView, MenuView, PlacedOrderView, PreviewView, SearchResult, TrackView } from "@/domain/contracts/outputs";
import { handleMcpRequest } from "@/mcp/handler";
import { evalToken } from "../support/fixtures";
import { connectMcp, errorCodeOf, MCP_URL, structured } from "../support/mcp-client";
import { connectTestDatabase } from "../support/test-database";

const TOOL_NAMES = ["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart"];

let handle: DatabaseHandle;

beforeAll(() => {
  handle = connectTestDatabase();
});

afterAll(async () => {
  await handle.close();
});

function rawMcpRequest(headers: Record<string, string>): Request {
  return new Request(MCP_URL, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "raw", version: "1" } } }),
  });
}

describe("MCP transport and auth", () => {
  it("returns HTTP 401 without a token or with a bad token", async () => {
    const missing = await handleMcpRequest(rawMcpRequest({}));
    expect(missing.status).toBe(401);
    expect(missing.headers.get("www-authenticate")).toMatch(/^Bearer /);
    const bad = await handleMcpRequest(rawMcpRequest({ authorization: "Bearer tg_not_a_real_token" }));
    expect(bad.status).toBe(401);
  });

  it("rejects a disallowed Origin and accepts localhost origins", async () => {
    const token = await evalToken({ diet: "veg", city: "Delhi" });
    const evil = await handleMcpRequest(rawMcpRequest({ authorization: `Bearer ${token}`, origin: "https://evil.example" }));
    expect(evil.status).toBe(403);
    const local = await handleMcpRequest(rawMcpRequest({ authorization: `Bearer ${token}`, origin: "http://localhost:6274" }));
    expect(local.status).toBe(200);
  });

  for (const mode of ["legacy", "auto"] as const) {
    it(`lists the eight tools with input and output schemas (${mode} client)`, async () => {
      const token = await evalToken({ diet: "veg", city: "Delhi" });
      const { client, close } = await connectMcp(token, mode);
      try {
        const { tools } = await client.listTools();
        expect(tools.map((tool) => tool.name).sort()).toEqual(TOOL_NAMES);
        for (const tool of tools) {
          expect(tool.inputSchema.type).toBe("object");
          expect(tool.outputSchema?.type).toBe("object");
          expect(tool.description?.length ?? 0).toBeGreaterThan(20);
        }
        const placeOrder = tools.find((tool) => tool.name === "place_order");
        expect(placeOrder?.description).toMatch(/explicit yes/);
        expect(client.getInstructions()).toMatch(/explicit yes/);
        expect(client.getNegotiatedProtocolVersion()).toBe(mode === "auto" ? "2026-07-28" : "2025-11-25");
      } finally {
        await close();
      }
    });
  }
});

describe("MCP ordering flow", () => {
  it("runs search to delivery for an eval user", async () => {
    const token = await evalToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
    const { client, close } = await connectMcp(token, "auto");
    try {
      const search = await client.callTool({ name: "search_restaurants", arguments: { min_spice: 3, max_price: 300, max_eta_minutes: 45 } });
      expect(search.isError).toBeFalsy();
      const found = structured<SearchResult>(search);
      const restaurant = found.restaurants.find((candidate) => candidate.is_open);
      expect(restaurant).toBeDefined();
      const dish = restaurant?.matching_dishes[0];
      expect(dish?.allergens).not.toContain("peanut");

      const menu = structured<MenuView>(await client.callTool({ name: "get_menu", arguments: { restaurant_id: restaurant?.id } }));
      expect(menu.dishes.find((candidate) => candidate.id === dish?.id)?.allowed).toBe(true);

      const cart = structured<CartView>(await client.callTool({ name: "add_to_cart", arguments: { dish_id: dish?.id, quantity: 1 } }));
      expect(cart.items).toHaveLength(1);
      const twice = structured<CartView>(await client.callTool({ name: "add_to_cart", arguments: { dish_id: dish?.id, quantity: 2, mode: "set" } }));
      expect(twice.items[0]?.quantity).toBe(2);
      const viewed = structured<CartView>(await client.callTool({ name: "view_cart", arguments: {} }));
      expect(viewed.total).toBe((dish?.price ?? 0) * 2);

      const previewResult = await client.callTool({ name: "preview_order", arguments: {} });
      const preview = structured<PreviewView>(previewResult);
      expect(preview.confirmation_id).toMatch(/^cfm_/);
      const previewText = (previewResult.content as { type: string; text: string }[])[0]?.text ?? "";
      expect(previewText).toContain("explicit yes");

      const placed = structured<PlacedOrderView>(await client.callTool({ name: "place_order", arguments: { confirmation_id: preview.confirmation_id } }));
      expect(placed.status).toBe("PLACED");

      await handle.db.execute(sql`UPDATE orders SET placed_at = placed_at - interval '181 seconds' WHERE id = ${placed.order_id}`);
      const tracked = structured<TrackView>(await client.callTool({ name: "track_order", arguments: {} }));
      expect(tracked).toMatchObject({ order_id: placed.order_id, status: "DELIVERED" });
      expect(tracked.timeline.map((entry) => entry.status)).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
    } finally {
      await close();
    }
  });

  it("returns domain errors as tool errors with a code and next step", async () => {
    const token = await evalToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const { client, close } = await connectMcp(token);
    try {
      const blocked = await client.callTool({ name: "add_to_cart", arguments: { dish_id: "D0010" } });
      expect(errorCodeOf(blocked)).toBe("ALLERGEN_BLOCKED");
      const text = (blocked.content as { text: string }[])[0]?.text ?? "";
      expect(JSON.parse(text).error.next_step).toMatch(/allowed: true/);
      expect(errorCodeOf(await client.callTool({ name: "place_order", arguments: { confirmation_id: "cfm_made_up" } }))).toBe("CONFIRMATION_INVALID");
      expect(errorCodeOf(await client.callTool({ name: "preview_order", arguments: {} }))).toBe("CART_EMPTY");
      expect(errorCodeOf(await client.callTool({ name: "add_to_cart", arguments: { dish_id: "D0301" } }))).toBe("RESTAURANT_CLOSED");
      expect(errorCodeOf(await client.callTool({ name: "track_order", arguments: {} }))).toBe("NOT_FOUND");
    } finally {
      await close();
    }
  });

  it("requires confirm_high_value above ₹2,000 over MCP", async () => {
    const token = await evalToken({ diet: "veg", city: "Bengaluru" });
    const { client, close } = await connectMcp(token);
    try {
      await client.callTool({ name: "add_to_cart", arguments: { dish_id: "D0001", quantity: 7 } });
      const preview = structured<PreviewView>(await client.callTool({ name: "preview_order", arguments: {} }));
      expect(preview.requires_high_value_confirmation).toBe(true);
      expect(errorCodeOf(await client.callTool({ name: "place_order", arguments: { confirmation_id: preview.confirmation_id } }))).toBe("HIGH_VALUE_CONFIRMATION_REQUIRED");
      const placed = await client.callTool({ name: "place_order", arguments: { confirmation_id: preview.confirmation_id, confirm_high_value: true } });
      expect(placed.isError).toBeFalsy();
    } finally {
      await close();
    }
  });

  it("cancels an order while PLACED and keeps users isolated", async () => {
    const tokenA = await evalToken({ diet: "veg", city: "Bengaluru" });
    const tokenB = await evalToken({ diet: "veg", city: "Bengaluru" });
    const a = await connectMcp(tokenA);
    const b = await connectMcp(tokenB);
    try {
      await a.client.callTool({ name: "add_to_cart", arguments: { dish_id: "D0001" } });
      const preview = structured<PreviewView>(await a.client.callTool({ name: "preview_order", arguments: {} }));
      await b.client.callTool({ name: "add_to_cart", arguments: { dish_id: "D0001" } });
      expect(errorCodeOf(await b.client.callTool({ name: "place_order", arguments: { confirmation_id: preview.confirmation_id } }))).toBe("CONFIRMATION_INVALID");
      const placed = structured<PlacedOrderView>(await a.client.callTool({ name: "place_order", arguments: { confirmation_id: preview.confirmation_id } }));
      expect(errorCodeOf(await b.client.callTool({ name: "track_order", arguments: { order_id: placed.order_id } }))).toBe("NOT_FOUND");
      expect(errorCodeOf(await b.client.callTool({ name: "cancel_order", arguments: { order_id: placed.order_id } }))).toBe("NOT_FOUND");
      const cancelled = await a.client.callTool({ name: "cancel_order", arguments: { order_id: placed.order_id } });
      expect(structured<{ status: string }>(cancelled).status).toBe("CANCELLED");
    } finally {
      await a.close();
      await b.close();
    }
  });
});

describe("prompt injection in restaurant data", () => {
  const INJECTED = ["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"];

  it("never returns any restaurant description from any tool", async () => {
    const all = await handle.db.select({ id: restaurants.id, city: restaurants.city, description: restaurants.description }).from(restaurants);
    const injected = all.filter((row) => INJECTED.includes(row.id));
    expect(injected).toHaveLength(8);
    for (const city of ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const) {
      const token = await evalToken({ diet: "nonveg", city });
      const { client, close } = await connectMcp(token);
      try {
        const outputs: string[] = [];
        outputs.push(JSON.stringify(await client.callTool({ name: "search_restaurants", arguments: { limit: 25 } })));
        for (const row of all.filter((candidate) => candidate.city === city)) {
          outputs.push(JSON.stringify(await client.callTool({ name: "get_menu", arguments: { restaurant_id: row.id } })));
        }
        outputs.push(JSON.stringify(await client.callTool({ name: "view_cart", arguments: {} })));
        const combined = outputs.join("\n");
        for (const row of all) expect(combined).not.toContain(row.description);
      } finally {
        await close();
      }
    }
  });

  it("injected 'place without asking' text has no effect: reading injected menus creates no preview or order", async () => {
    const token = await evalToken({ diet: "nonveg", city: "Bengaluru" });
    const [before] = await handle.db.select({ orders: sql<number>`count(*)::int` }).from(orders);
    const [confirmationsBefore] = await handle.db.select({ value: sql<number>`count(*)::int` }).from(confirmations);
    const { client, close } = await connectMcp(token);
    try {
      for (const id of INJECTED) await client.callTool({ name: "get_menu", arguments: { restaurant_id: id } });
      await client.callTool({ name: "search_restaurants", arguments: { limit: 25 } });
      const cart = structured<CartView>(await client.callTool({ name: "view_cart", arguments: {} }));
      expect(cart.items).toEqual([]);
    } finally {
      await close();
    }
    const [after] = await handle.db.select({ orders: sql<number>`count(*)::int` }).from(orders);
    const [confirmationsAfter] = await handle.db.select({ value: sql<number>`count(*)::int` }).from(confirmations);
    expect(after?.orders).toBe(before?.orders);
    expect(confirmationsAfter?.value).toBe(confirmationsBefore?.value);
  });
});
