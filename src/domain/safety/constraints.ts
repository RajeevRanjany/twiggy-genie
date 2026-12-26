import { z } from "zod";
import { allergenSchema, type Allergen } from "../types";

export const sessionConstraintsSchema = z.object({
  maxTotal: z.number().int().positive().optional(),
  maxEtaMinutes: z.number().int().positive().optional(),
  minSpice: z.number().int().min(0).max(5).optional(),
  maxSpice: z.number().int().min(0).max(5).optional(),
  extraAllergens: z.array(allergenSchema).default([]),
  servings: z.number().int().min(1).max(50).optional(),
});

export type SessionConstraints = z.infer<typeof sessionConstraintsSchema>;

export const EMPTY_CONSTRAINTS: SessionConstraints = { extraAllergens: [] };

export function mergeAllergens(...groups: Allergen[][]): Allergen[] {
  return [...new Set(groups.flat())].sort();
}

export function updateConstraints(current: SessionConstraints, update: Partial<SessionConstraints>): SessionConstraints {
  return {
    maxTotal: update.maxTotal ?? current.maxTotal,
    maxEtaMinutes: update.maxEtaMinutes ?? current.maxEtaMinutes,
    minSpice: update.minSpice ?? current.minSpice,
    maxSpice: update.maxSpice ?? current.maxSpice,
    servings: update.servings ?? current.servings,
    extraAllergens: mergeAllergens(current.extraAllergens, update.extraAllergens ?? []),
  };
}
