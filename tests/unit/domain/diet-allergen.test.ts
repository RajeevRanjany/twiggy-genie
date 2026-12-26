import { describe, expect, it } from "vitest";
import { normalizeAllergyTerm } from "@/domain/safety/allergens";
import { EMPTY_CONSTRAINTS, updateConstraints } from "@/domain/safety/constraints";
import { isDishAllowedForDiet } from "@/domain/safety/diet";
import { assertDishAllowed, evaluateDish } from "@/domain/safety/dish-safety";
import { DomainError } from "@/domain/errors";
import { ALLERGENS, DIETS, VEG_TYPES, type Allergen, type Diet, type VegType } from "@/domain/types";

const expectedDiet: Record<Diet, (vegType: VegType, jainFriendly: boolean) => boolean> = {
  veg: (vegType) => vegType === "veg",
  jain: (vegType, jainFriendly) => vegType === "veg" && jainFriendly,
  eggetarian: (vegType) => vegType === "veg" || vegType === "egg",
  nonveg: () => true,
};

function dish(overrides: Partial<{ vegType: VegType; jainFriendly: boolean; allergens: Allergen[] }> = {}) {
  return { id: "D0001", name: "Test Dish", vegType: "veg" as VegType, jainFriendly: false, allergens: [] as Allergen[], ...overrides };
}

describe("diet rules", () => {
  for (const diet of DIETS) {
    for (const vegType of VEG_TYPES) {
      for (const jainFriendly of [true, false]) {
        const allowed = expectedDiet[diet](vegType, jainFriendly);
        it(`${diet} profile ${allowed ? "allows" : "blocks"} ${vegType} dish with jain_friendly=${jainFriendly}`, () => {
          expect(isDishAllowedForDiet(diet, { vegType, jainFriendly })).toBe(allowed);
          const check = () => assertDishAllowed({ diet, allergens: [] }, EMPTY_CONSTRAINTS, dish({ vegType, jainFriendly }));
          if (allowed) expect(check).not.toThrow();
          else expect(check).toThrow(expect.objectContaining({ code: "DIET_BLOCKED" }));
        });
      }
    }
  }
});

describe("allergen rules", () => {
  for (const userAllergen of ALLERGENS) {
    for (const dishAllergen of ALLERGENS) {
      const blocked = userAllergen === dishAllergen;
      it(`user allergic to ${userAllergen} ${blocked ? "is blocked from" : "may eat"} a dish with ${dishAllergen}`, () => {
        const safety = evaluateDish({ diet: "nonveg", allergens: [userAllergen] }, EMPTY_CONSTRAINTS, dish({ allergens: [dishAllergen] }));
        expect(safety.allowed).toBe(!blocked);
      });
    }
  }

  it("allows any dish when the user has no allergies", () => {
    expect(evaluateDish({ diet: "nonveg", allergens: [] }, EMPTY_CONSTRAINTS, dish({ allergens: [...ALLERGENS] })).allowed).toBe(true);
  });

  it("blocks a dish without allergens for nobody", () => {
    expect(evaluateDish({ diet: "nonveg", allergens: [...ALLERGENS] }, EMPTY_CONSTRAINTS, dish({ allergens: [] })).allowed).toBe(true);
  });

  it("reports every intersecting allergen", () => {
    const safety = evaluateDish({ diet: "nonveg", allergens: ["soy", "egg", "peanut"] }, EMPTY_CONSTRAINTS, dish({ allergens: ["egg", "soy", "gluten"] }));
    expect(safety.reasons).toEqual([{ kind: "allergen", allergens: ["egg", "soy"] }]);
  });

  it("adds session allergens to the profile allergens", () => {
    const constraints = updateConstraints(EMPTY_CONSTRAINTS, { extraAllergens: ["peanut"] });
    const check = () => assertDishAllowed({ diet: "veg", allergens: [] }, constraints, dish({ allergens: ["peanut"] }));
    expect(check).toThrow(DomainError);
    expect(check).toThrow(expect.objectContaining({ code: "ALLERGEN_BLOCKED" }));
  });

  it("reports allergen before diet when both apply", () => {
    expect(() => assertDishAllowed({ diet: "veg", allergens: ["shellfish"] }, EMPTY_CONSTRAINTS, dish({ vegType: "nonveg", allergens: ["shellfish"] }))).toThrow(
      expect.objectContaining({ code: "ALLERGEN_BLOCKED" }),
    );
  });

  it("never lets a session remove profile allergens", () => {
    const constraints = updateConstraints(updateConstraints(EMPTY_CONSTRAINTS, { extraAllergens: ["egg"] }), { extraAllergens: [] });
    expect(constraints.extraAllergens).toEqual(["egg"]);
    expect(evaluateDish({ diet: "nonveg", allergens: ["dairy"] }, constraints, dish({ allergens: ["dairy"] })).allowed).toBe(false);
  });
});

describe("allergy word mapping", () => {
  it.each([
    ["nuts", ["peanut", "tree_nut"]],
    ["Nuts", ["peanut", "tree_nut"]],
    ["lactose", ["dairy"]],
    ["milk", ["dairy"]],
    ["wheat", ["gluten"]],
    ["prawn", ["shellfish"]],
    ["seafood", ["shellfish"]],
    ["peanuts", ["peanut"]],
    ["tree nuts", ["tree_nut"]],
    ["tree-nut", ["tree_nut"]],
    ["soy", ["soy"]],
    ["eggs", ["egg"]],
  ])("maps %s", (term, expected) => {
    expect(normalizeAllergyTerm(term)).toEqual(expected);
  });

  it("returns null for words it cannot map so the agent asks", () => {
    expect(normalizeAllergyTerm("nightshades")).toBeNull();
    expect(normalizeAllergyTerm("sesame")).toBeNull();
  });
});
