import type { Dish } from "../catalog";
import type { Diet, VegType } from "../types";

const ALLOWED_VEG_TYPES: Record<Diet, readonly VegType[]> = {
  veg: ["veg"],
  jain: ["veg"],
  eggetarian: ["veg", "egg"],
  nonveg: ["veg", "egg", "nonveg"],
};

export function allowedVegTypes(diet: Diet): readonly VegType[] {
  return ALLOWED_VEG_TYPES[diet];
}

export function isDishAllowedForDiet(diet: Diet, dish: Pick<Dish, "vegType" | "jainFriendly">): boolean {
  if (!ALLOWED_VEG_TYPES[diet].includes(dish.vegType)) return false;
  if (diet === "jain") return dish.jainFriendly;
  return true;
}
