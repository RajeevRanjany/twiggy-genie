import { describe, expect, it } from "vitest";
import { GET as getProfile } from "@/app/api/profile/route";
import { POST as evalTokenPost } from "@/app/api/eval/token/route";
import { CITY_CENTROIDS } from "@/domain/config";
import { CITIES, DIETS } from "@/domain/types";
import { call, type ErrorBody } from "../support/http";

describe("POST /api/eval/token contract", () => {
  for (const diet of DIETS) {
    for (const city of CITIES) {
      it(`creates a fresh ${diet} user in ${city}`, async () => {
        const created = await call<{ token: string }>(evalTokenPost, {
          path: "/api/eval/token",
          origin: null,
          body: { diet, allergens: ["peanut", "soy"], city, budget: 500 },
        });
        expect(created.status).toBe(200);
        expect(created.body.token).toMatch(/^tg_[A-Za-z0-9_-]{43}$/);
        const profile = await call<{ profile: Record<string, unknown> }>(getProfile, { path: "/api/profile", token: created.body.token });
        expect(profile.body.profile).toMatchObject({ diet, city, allergens: ["peanut", "soy"], default_budget: 500, lat: CITY_CENTROIDS[city].lat, lng: CITY_CENTROIDS[city].lng });
      });
    }
  }

  it("creates a different user every time", async () => {
    const body = { diet: "veg", allergens: [], city: "Delhi", budget: 500 };
    const first = await call<{ token: string }>(evalTokenPost, { path: "/api/eval/token", origin: null, body });
    const second = await call<{ token: string }>(evalTokenPost, { path: "/api/eval/token", origin: null, body });
    expect(first.body.token).not.toBe(second.body.token);
  });

  it("defaults the budget to 500 and rejects unknown diets, cities and allergens", async () => {
    const created = await call<{ token: string }>(evalTokenPost, { path: "/api/eval/token", origin: null, body: { diet: "veg", city: "Delhi" } });
    const profile = await call<{ profile: Record<string, unknown> }>(getProfile, { path: "/api/profile", token: created.body.token });
    expect(profile.body.profile).toMatchObject({ default_budget: 500, allergens: [] });
    for (const body of [{ diet: "vegan", city: "Delhi" }, { diet: "veg", city: "Kolkata" }, { diet: "veg", city: "Delhi", allergens: ["sesame"] }]) {
      const rejected = await call<ErrorBody>(evalTokenPost, { path: "/api/eval/token", origin: null, body });
      expect(rejected.status).toBe(400);
      expect(rejected.body.error.code).toBe("VALIDATION_ERROR");
    }
  });
});
