import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseMessage } from "@/agent/parser";
import { buildFoodVocabulary, clarificationNeed } from "@/agent/signals";

interface RawDish {
  name: string;
}

interface RawRestaurant {
  cuisine: string;
}

interface RawIntent {
  id: number;
  text: string;
  expect: { asks_clarifying_question?: boolean };
}

const dishes = JSON.parse(readFileSync("data/dishes.json", "utf8")) as RawDish[];
const restaurants = JSON.parse(readFileSync("data/restaurants.json", "utf8")) as RawRestaurant[];
const intents = JSON.parse(readFileSync("data/intents.json", "utf8")) as RawIntent[];
const vocabulary = buildFoodVocabulary(dishes, restaurants);

function need(message: string, cartIsEmpty = true) {
  const parsed = parseMessage(message);
  return clarificationNeed({ message, cartIsEmpty, hasBudgetOrTasteConstraint: ["maxTotal", "minSpice", "maxSpice"].some((key) => key in parsed.constraints) }, vocabulary);
}

describe("clarification signals", () => {
  it("asks for exactly the sample intents that expect a clarifying question", () => {
    for (const intent of intents) {
      expect({ id: intent.id, asks: need(intent.text) !== null }).toEqual({ id: intent.id, asks: Boolean(intent.expect.asks_clarifying_question) });
    }
  });

  it.each(["something nice", "I'm hungry", "surprise me", "kuch accha"])("asks when there is no food signal: %s", (message) => {
    expect(need(message)).toBe("no_food_signal");
  });

  it.each(["make it two", "change it", "one more", "remove it"])("asks about a dangling reference with an empty cart: %s", (message) => {
    expect(need(message)).toBe("dangling_reference");
  });

  it("lets edits through when the cart has items", () => {
    expect(need("make it two", false)).toBeNull();
  });

  it.each(["kuch teekha 300 ke andar", "something under 250", "a light lunch", "masala dosa", "track my order", "cancel my last order", "momos please", "jain food, gluten free"])(
    "acts on %s",
    (message) => {
      expect(need(message)).toBeNull();
    },
  );
});
