import { POST as evalTokenPost } from "@/app/api/eval/token/route";
import type { Allergen, City, Diet } from "@/domain/types";
import { call } from "./http";

export interface EvalProfile {
  diet: Diet;
  allergens?: Allergen[];
  city: City;
  budget?: number;
}

export async function evalToken(profile: EvalProfile): Promise<string> {
  const result = await call<{ token: string }>(evalTokenPost, { path: "/api/eval/token", body: { allergens: [], budget: 500, ...profile }, origin: null });
  if (result.status !== 200) throw new Error(`eval token failed: ${result.status} ${JSON.stringify(result.body)}`);
  return result.body.token;
}
