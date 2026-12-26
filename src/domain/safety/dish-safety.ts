import type { Dish, SafetyProfile } from "../catalog";
import { DomainError } from "../errors";
import type { Allergen } from "../types";
import { blockingAllergens } from "./allergens";
import { mergeAllergens, type SessionConstraints } from "./constraints";
import { isDishAllowedForDiet } from "./diet";

export type BlockReason =
  | { kind: "diet"; diet: SafetyProfile["diet"]; vegType: Dish["vegType"]; jainFriendly: boolean }
  | { kind: "allergen"; allergens: Allergen[] };

export interface DishSafety {
  allowed: boolean;
  reasons: BlockReason[];
}

type SafetyDish = Pick<Dish, "vegType" | "jainFriendly" | "allergens">;

export function effectiveAllergens(profile: SafetyProfile, constraints: Pick<SessionConstraints, "extraAllergens">): Allergen[] {
  return mergeAllergens(profile.allergens, constraints.extraAllergens);
}

export function evaluateDish(profile: SafetyProfile, constraints: Pick<SessionConstraints, "extraAllergens">, dish: SafetyDish): DishSafety {
  const reasons: BlockReason[] = [];
  if (!isDishAllowedForDiet(profile.diet, dish)) {
    reasons.push({ kind: "diet", diet: profile.diet, vegType: dish.vegType, jainFriendly: dish.jainFriendly });
  }
  const allergens = blockingAllergens(dish.allergens, effectiveAllergens(profile, constraints));
  if (allergens.length > 0) reasons.push({ kind: "allergen", allergens });
  return { allowed: reasons.length === 0, reasons };
}

export function describeBlockReason(reason: BlockReason): string {
  if (reason.kind === "allergen") return `contains ${reason.allergens.join(", ")}`;
  if (reason.diet === "jain" && reason.vegType === "veg") return "not jain friendly";
  return `${reason.vegType} dish not allowed for a ${reason.diet} diet`;
}

export function assertDishAllowed(
  profile: SafetyProfile,
  constraints: Pick<SessionConstraints, "extraAllergens">,
  dish: SafetyDish & Pick<Dish, "id" | "name">,
): void {
  const safety = evaluateDish(profile, constraints, dish);
  const allergenReason = safety.reasons.find((reason) => reason.kind === "allergen");
  if (allergenReason && allergenReason.kind === "allergen") {
    throw new DomainError("ALLERGEN_BLOCKED", `${dish.name} (${dish.id}) contains ${allergenReason.allergens.join(", ")}, which this user is allergic to.`, {
      dish_id: dish.id,
      allergens: allergenReason.allergens,
    });
  }
  const dietReason = safety.reasons.find((reason) => reason.kind === "diet");
  if (dietReason) {
    throw new DomainError("DIET_BLOCKED", `${dish.name} (${dish.id}) is not allowed: ${describeBlockReason(dietReason)}.`, {
      dish_id: dish.id,
      diet: profile.diet,
      veg_type: dish.vegType,
    });
  }
}
