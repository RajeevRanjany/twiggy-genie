import { beforeAll, describe, expect, it } from "vitest";
import { loadCatalog, type Catalog } from "@/db/catalog-seed";
import { ALLERGENS, CITIES } from "@/domain/types";

let catalog: Catalog;

beforeAll(async () => {
  catalog = await loadCatalog("data");
});

function countBy<T>(items: T[], key: (item: T) => string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) counts[key(item)] = (counts[key(item)] ?? 0) + 1;
  return counts;
}

describe("dataset contract", () => {
  it("has 120 restaurants, 20 in each of the 6 cities", () => {
    expect(catalog.restaurants).toHaveLength(120);
    expect(countBy(catalog.restaurants, (restaurant) => restaurant.city)).toEqual(Object.fromEntries(CITIES.map((city) => [city, 20])));
  });

  it("has 3000 dishes, 25 per restaurant", () => {
    expect(catalog.dishes).toHaveLength(3000);
    expect(new Set(Object.values(countBy(catalog.dishes, (dish) => dish.restaurant_id)))).toEqual(new Set([25]));
  });

  it("keeps ids unique and in the documented ranges", () => {
    expect(new Set(catalog.restaurants.map((restaurant) => restaurant.id)).size).toBe(120);
    expect(new Set(catalog.dishes.map((dish) => dish.id)).size).toBe(3000);
    expect(catalog.restaurants[0]?.id).toBe("R001");
    expect(catalog.dishes.at(-1)?.id).toBe("D3000");
  });

  it("matches the documented veg type split and never marks non-veg as jain", () => {
    expect(countBy(catalog.dishes, (dish) => dish.veg_type)).toEqual({ veg: 2032, nonveg: 775, egg: 193 });
    expect(catalog.dishes.filter((dish) => dish.jain_friendly && dish.veg_type !== "veg")).toHaveLength(0);
  });

  it("uses only the seven known allergens", () => {
    const seen = new Set(catalog.dishes.flatMap((dish) => dish.allergens));
    expect([...seen].sort()).toEqual([...ALLERGENS].sort());
  });

  it("uses only the two documented opening windows", () => {
    expect(new Set(catalog.restaurants.map((restaurant) => restaurant.open_hours))).toEqual(new Set(["10:00-23:00", "18:00-02:00"]));
  });
});
