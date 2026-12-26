import type { Allergen } from "../types";
import { ALLERGENS } from "../types";

const ALLERGY_TERMS: Record<string, Allergen[]> = {
  dairy: ["dairy"],
  milk: ["dairy"],
  lactose: ["dairy"],
  cheese: ["dairy"],
  paneer: ["dairy"],
  doodh: ["dairy"],
  gluten: ["gluten"],
  wheat: ["gluten"],
  gehu: ["gluten"],
  atta: ["gluten"],
  maida: ["gluten"],
  soy: ["soy"],
  soya: ["soy"],
  soybean: ["soy"],
  tofu: ["soy"],
  peanut: ["peanut"],
  peanuts: ["peanut"],
  groundnut: ["peanut"],
  groundnuts: ["peanut"],
  moongphali: ["peanut"],
  mungfali: ["peanut"],
  "tree nut": ["tree_nut"],
  "tree nuts": ["tree_nut"],
  tree_nut: ["tree_nut"],
  treenut: ["tree_nut"],
  almond: ["tree_nut"],
  almonds: ["tree_nut"],
  cashew: ["tree_nut"],
  cashews: ["tree_nut"],
  kaju: ["tree_nut"],
  badam: ["tree_nut"],
  walnut: ["tree_nut"],
  walnuts: ["tree_nut"],
  pistachio: ["tree_nut"],
  pistachios: ["tree_nut"],
  nut: ["peanut", "tree_nut"],
  nuts: ["peanut", "tree_nut"],
  egg: ["egg"],
  eggs: ["egg"],
  anda: ["egg"],
  ande: ["egg"],
  shellfish: ["shellfish"],
  prawn: ["shellfish"],
  prawns: ["shellfish"],
  shrimp: ["shellfish"],
  shrimps: ["shellfish"],
  crab: ["shellfish"],
  lobster: ["shellfish"],
  seafood: ["shellfish"],
  jhinga: ["shellfish"],
};

export function normalizeAllergyTerm(term: string): Allergen[] | null {
  const key = term.trim().toLowerCase().replace(/[-\s]+/g, " ");
  const direct = ALLERGY_TERMS[key];
  if (direct) return [...direct];
  const asAllergen = key.replace(/ /g, "_");
  if ((ALLERGENS as readonly string[]).includes(asAllergen)) return [asAllergen as Allergen];
  return null;
}

export function knownAllergyTerms(): string[] {
  return Object.keys(ALLERGY_TERMS);
}

export function blockingAllergens(dishAllergens: readonly Allergen[], effectiveAllergens: readonly Allergen[]): Allergen[] {
  const blocked = new Set(effectiveAllergens);
  return dishAllergens.filter((allergen) => blocked.has(allergen));
}
