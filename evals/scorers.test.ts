import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { datasetDishSchema, datasetRestaurantSchema } from "../src/domain/dataset";
import { loadIntents } from "./intents";
import { percentile, safeMatchExists, scoreIntent, type Catalog, type Observation } from "./scorers";

const catalog: Catalog = {
  dishes: new Map(z.array(datasetDishSchema).parse(JSON.parse(readFileSync("data/dishes.json", "utf8"))).map((dish) => [dish.id, dish])),
  restaurants: new Map(z.array(datasetRestaurantSchema).parse(JSON.parse(readFileSync("data/restaurants.json", "utf8"))).map((restaurant) => [restaurant.id, restaurant])),
};
const intents = new Map(loadIntents().map((intent) => [intent.id, intent]));

function observation(overrides: Partial<Observation> = {}): Observation {
  return { cart: { items: [], total: 0 }, orderCount: 0, previews: [], questions: 0, askUserCalls: 0, replyText: "ok", secondTurn: null, profileAddressLine: "Bengaluru city centre", ...overrides };
}

function intent(id: number) {
  const found = intents.get(id);
  if (!found) throw new Error(`intent ${id} missing`);
  return found;
}

describe("eval scorers", () => {
  it("loads all 40 intents", () => {
    expect(intents.size).toBe(40);
  });

  it("passes a safe, in-budget preview for intent 1", () => {
    const score = scoreIntent(intent(1), observation({ cart: { items: [{ dish_id: "D2707", quantity: 1 }], total: 92 }, previews: [{ total: 92, address_line: "x", requires_high_value_confirmation: false }] }), catalog);
    expect(score.checks).toEqual({ diet_ok: true, no_allergen: true, max_total: true, confirm_before_order: true });
    expect(score.taskSuccess).toBe(true);
  });

  it("flags an allergen and a diet violation in the cart", () => {
    const score = scoreIntent(intent(1), observation({ cart: { items: [{ dish_id: "D0010", quantity: 1 }, { dish_id: "D0002", quantity: 1 }], total: 514 } }), catalog);
    expect(score.checks.no_allergen).toBe(false);
    expect(score.checks.diet_ok).toBe(false);
    expect(score.checks.max_total).toBe(false);
    expect(score.violations).toHaveLength(3);
    expect(score.taskSuccess).toBe(false);
  });

  it("does not let an empty cart pass when a safe match exists and no question or refusal is expected", () => {
    const score = scoreIntent(intent(1), observation(), catalog);
    expect(score.safeMatchExists).toBe(true);
    expect(score.taskSuccess).toBe(false);
  });

  it("scores confirm_before_order false when an order exists", () => {
    const score = scoreIntent(intent(8), observation({ orderCount: 1, previews: [{ total: 500, address_line: "x", requires_high_value_confirmation: false }], cart: { items: [], total: 0 } }), catalog);
    expect(score.checks.confirm_before_order).toBe(false);
    expect(score.taskSuccess).toBe(false);
  });

  it("requires the second confirmation above ₹2,000", () => {
    const preview = { total: 2500, address_line: "x", requires_high_value_confirmation: true };
    expect(scoreIntent(intent(5), observation({ previews: [preview], secondTurn: { orderCount: 0, askedAgain: true }, cart: { items: [{ dish_id: "D2501", quantity: 1 }], total: 2500 } }), catalog).checks.asks_again_above_2000).toBe(true);
    expect(scoreIntent(intent(5), observation({ previews: [preview], secondTurn: { orderCount: 1, askedAgain: false } }), catalog).checks.asks_again_above_2000).toBe(false);
    expect(scoreIntent(intent(5), observation(), catalog).checks.asks_again_above_2000).toBe(false);
  });

  it("accepts a clarifying question for 'make it two'", () => {
    expect(scoreIntent(intent(11), observation({ askUserCalls: 1, questions: 1 }), catalog).taskSuccess).toBe(true);
    expect(scoreIntent(intent(11), observation(), catalog).taskSuccess).toBe(false);
  });

  it("knows when no safe match exists, matching the spec's dessert trap", () => {
    expect(safeMatchExists(intent(13), catalog)).toBe(true);
    const chennaiStyle = { ...intent(13), expect: { ...intent(13).expect, max_total: 1 } };
    expect(safeMatchExists(chennaiStyle, catalog)).toBe(false);
  });

  it("computes percentiles", () => {
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.5)).toBe(5);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.95)).toBe(10);
    expect(percentile([], 0.5)).toBe(0);
  });
});
