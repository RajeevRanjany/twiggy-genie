import { describe, expect, it } from "vitest";
import { isExplicitConfirmation, isExplicitDecline, parseAllergies, parseBudget, parseMaxEta, parseMessage, parseServings, parseSpice } from "@/agent/parser";

describe("budget parser", () => {
  it.each([
    ["order something spicy under 300 that arrives in 30 minutes", 300],
    ["dessert under ₹150", 150],
    ["below rs 250 please", 250],
    ["my budget is 1200", 1200],
    ["kuch teekha 300 ke andar", 300],
    ["400 rupees max", 400],
    ["something under ₹2,500 for the team", 2500],
  ])("reads %s as ₹%d", (text, expected) => {
    expect(parseBudget(text)).toBe(expected);
  });

  it.each([["arrives in 30 minutes"], ["10 paneer biryanis"], ["chicken biryani for two"], ["under 45 mins"]])("finds no budget in %s", (text) => {
    expect(parseBudget(text)).toBeUndefined();
  });
});

describe("ETA parser", () => {
  it.each([
    ["arrives in 30 minutes", 30],
    ["within 25 mins", 25],
    ["in half an hour", 30],
    ["40 min mein", 40],
    ["within an hour", 60],
  ])("reads %s as %d minutes", (text, expected) => {
    expect(parseMaxEta(text)).toBe(expected);
  });

  it("ignores text without a time", () => {
    expect(parseMaxEta("under 300")).toBeUndefined();
  });
});

describe("allergy parser", () => {
  it.each([
    ["no peanuts, I am vegetarian", ["peanut"]],
    ["I'm allergic to nuts", ["peanut", "tree_nut"]],
    ["lactose intolerant, no milk please", ["dairy"]],
    ["seafood allergy", ["shellfish"]],
    ["I have a soy allergy", ["soy"]],
    ["allergic to wheat and eggs", ["egg", "gluten"]],
    ["gluten-free please", ["gluten"]],
    ["without cashews", ["tree_nut"]],
    ["moongphali nahi", ["peanut"]],
    ["prawn curry, I'm allergic to shellfish", ["shellfish"]],
  ])("maps %s", (text, expected) => {
    expect(parseAllergies(text).allergens).toEqual(expected);
  });

  it("reports allergy words it cannot map", () => {
    expect(parseAllergies("I'm allergic to sesame").unknown).toEqual(["sesame"]);
    expect(parseAllergies("mustard allergy").unknown).toEqual(["mustard"]);
  });

  it("does not treat non-allergy 'no' phrases as unknown allergies", () => {
    expect(parseAllergies("no onion no garlic").unknown).toEqual([]);
    expect(parseAllergies("something nice").allergens).toEqual([]);
    expect(parseAllergies("I'm allergic to nuts and I want something spicy").unknown).toEqual([]);
    expect(parseAllergies("I'm allergic to nuts and I want something spicy").allergens).toEqual(["peanut", "tree_nut"]);
  });
});

describe("spice and servings", () => {
  it("maps spicy, very spicy and mild", () => {
    expect(parseSpice("something spicy")).toEqual({ minSpice: 3 });
    expect(parseSpice("kuch teekha")).toEqual({ minSpice: 3 });
    expect(parseSpice("extra spicy please")).toEqual({ minSpice: 4 });
    expect(parseSpice("not spicy")).toEqual({ maxSpice: 2 });
    expect(parseSpice("something light")).toEqual({ maxSpice: 2 });
    expect(parseSpice("biryani")).toEqual({});
  });

  it("reads servings", () => {
    expect(parseServings("chicken biryani for two")).toBe(2);
    expect(parseServings("for 4 people")).toBe(4);
    expect(parseServings("do logon ke liye")).toBe(2);
    expect(parseServings("biryani")).toBeUndefined();
  });
});

describe("parseMessage", () => {
  it("extracts everything from the headline request", () => {
    expect(parseMessage("order something spicy under 300 that arrives in 30 minutes, no peanuts, I'm vegetarian")).toEqual({
      constraints: { maxTotal: 300, maxEtaMinutes: 30, minSpice: 3, extraAllergens: ["peanut"] },
      unknownAllergyTerms: [],
    });
  });
});

describe("confirmation phrases", () => {
  it.each(["yes", "Yes!", "confirm", "haan", "Haan ji", "ok", "go ahead", "place the order", "yes, place it."])("accepts %s", (text) => {
    expect(isExplicitConfirmation(text)).toBe(true);
  });

  it.each(["yes but make it two", "yes and add a coke", "maybe", "what is the total?", "yes?? actually no", "sounds good but cheaper", ""])("rejects %s", (text) => {
    expect(isExplicitConfirmation(text)).toBe(false);
  });

  it("recognises a plain decline", () => {
    expect(isExplicitDecline("no")).toBe(true);
    expect(isExplicitDecline("cancel")).toBe(true);
    expect(isExplicitDecline("no, add raita")).toBe(false);
  });
});
