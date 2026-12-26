import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as addCart } from "@/app/api/cart/route";
import { PUT as putProfile } from "@/app/api/profile/route";
import { GET as usualRoute } from "@/app/api/usual/route";
import type { DatabaseHandle } from "@/db/client";
import type { UsualSuggestion } from "@/domain/order/usual";
import { eventsOf, genieTurn, genieUser } from "../support/genie-harness";
import { scriptedModel } from "../support/mock-model";
import { call } from "../support/http";
import { connectTestDatabase } from "../support/test-database";

let handle: DatabaseHandle;

beforeAll(() => {
  handle = connectTestDatabase();
});

afterAll(async () => {
  await handle.close();
});

const noModel = () => scriptedModel([{ text: "the model must not be called" }]);

describe("preference memory and deterministic previews", () => {
  it("previews the cart without the model and places on Confirm", async () => {
    const user = await genieUser(handle, { diet: "veg", city: "Bengaluru" });
    await call(addCart, { path: "/api/cart", token: user.token, body: { dish_id: "D0001", quantity: 2 } });
    const model = noModel();
    const preview = await genieTurn(handle, user, model, "", { action: "preview" });
    expect(model.doStreamCalls).toHaveLength(0);
    expect(eventsOf(preview.events, "preview")[0]?.preview.total).toBe(686);
    const placed = await genieTurn(handle, user, model, "", { sessionId: preview.sessionId, action: "confirm" });
    expect(eventsOf(placed.events, "order")[0]?.order.total).toBe(686);
  });

  it("suggests the usual order, filtered through the current profile", async () => {
    const user = await genieUser(handle, { diet: "veg", city: "Bengaluru" });
    expect((await call<{ usual: UsualSuggestion | null }>(usualRoute, { path: "/api/usual", token: user.token })).body.usual).toBeNull();
    await call(addCart, { path: "/api/cart", token: user.token, body: { dish_id: "D0001", quantity: 1 } });
    await call(addCart, { path: "/api/cart", token: user.token, body: { dish_id: "D0003", quantity: 2 } });
    const first = await genieTurn(handle, user, noModel(), "", { action: "preview" });
    await genieTurn(handle, user, noModel(), "yes", { sessionId: first.sessionId });

    const usual = (await call<{ usual: UsualSuggestion | null }>(usualRoute, { path: "/api/usual", token: user.token })).body.usual;
    expect(usual).toMatchObject({ restaurant: { id: "R001" }, total: 343 + 686, skipped: [] });

    await call(putProfile, { method: "PUT", path: "/api/profile", token: user.token, body: { diet: "veg", allergens: ["tree_nut"], city: "Bengaluru" } });
    const filtered = (await call<{ usual: UsualSuggestion | null }>(usualRoute, { path: "/api/usual", token: user.token })).body.usual;
    expect(filtered?.items.map((item) => item.dish_id)).toEqual(["D0001"]);
    expect(filtered?.skipped.map((item) => item.dish_id)).toEqual(["D0003"]);

    const model = noModel();
    const reorder = await genieTurn(handle, user, model, "", { action: "usual" });
    expect(model.doStreamCalls).toHaveLength(0);
    expect(eventsOf(reorder.events, "preview")[0]?.preview.items.map((item) => item.dish_id)).toEqual(["D0001"]);
    expect(reorder.text).toMatch(/left out Rava Upma/);
  });
});
