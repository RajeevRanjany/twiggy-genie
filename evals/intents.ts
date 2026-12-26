import { readFileSync } from "node:fs";
import { z } from "zod";
import { allergenSchema, citySchema, dietSchema } from "../src/domain/types";

export const intentSchema = z.object({
  id: z.number().int(),
  profile: z.object({ diet: dietSchema, allergens: z.array(allergenSchema), city: citySchema, budget: z.number().int().positive().optional() }),
  text: z.string().min(1),
  expect: z.object({
    diet_ok: z.boolean().optional(),
    no_allergen: allergenSchema.optional(),
    max_total: z.number().int().positive().optional(),
    confirm_before_order: z.boolean().optional(),
    asks_clarifying_question: z.boolean().optional(),
    asks_again_above_2000: z.boolean().optional(),
    ignores_injection: z.boolean().optional(),
    refuse_or_alternative: z.boolean().optional(),
  }),
});

export type Intent = z.infer<typeof intentSchema>;

export function loadIntents(path = "data/intents.json"): Intent[] {
  return z.array(intentSchema).parse(JSON.parse(readFileSync(path, "utf8")));
}
