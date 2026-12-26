import { count, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadCatalog, seedCatalog, type Catalog } from "@/db/catalog-seed";
import type { DatabaseHandle } from "@/db/client";
import { dishes, restaurants } from "@/db/schema";
import { connectTestDatabase } from "../support/test-database";

let handle: DatabaseHandle;
let catalog: Catalog;

beforeAll(async () => {
  handle = connectTestDatabase();
  catalog = await loadCatalog("data");
});

afterAll(async () => {
  await handle.close();
});

async function tableCounts() {
  const [restaurantCount] = await handle.db.select({ value: count() }).from(restaurants);
  const [dishCount] = await handle.db.select({ value: count() }).from(dishes);
  return { restaurants: restaurantCount?.value, dishes: dishCount?.value };
}

describe("catalog seed", () => {
  it("loads 120 restaurants and 3000 dishes", async () => {
    expect(await tableCounts()).toEqual({ restaurants: 120, dishes: 3000 });
  });

  it("is idempotent when run twice", async () => {
    await seedCatalog(handle.db, catalog);
    await seedCatalog(handle.db, catalog);
    expect(await tableCounts()).toEqual({ restaurants: 120, dishes: 3000 });
  });

  it("restores drifted rows to the dataset values", async () => {
    await handle.db.update(dishes).set({ price: 1, allergens: [] }).where(eq(dishes.id, "D0001"));
    await seedCatalog(handle.db, catalog);
    const [dish] = await handle.db.select().from(dishes).where(eq(dishes.id, "D0001"));
    const source = catalog.dishes.find((candidate) => candidate.id === "D0001");
    expect(dish?.price).toBe(source?.price);
    expect(dish?.allergens).toEqual(source?.allergens);
  });

  it("keeps dataset ids and fields exactly", async () => {
    const [restaurant] = await handle.db.select().from(restaurants).where(eq(restaurants.id, "R001"));
    expect(restaurant).toMatchObject({ id: "R001", name: "Chaat Hub 1", city: "Bengaluru", cuisine: "South Indian", isOpen: true });
    const [dish] = await handle.db.select().from(dishes).where(eq(dishes.id, "D0001"));
    expect(dish).toMatchObject({ id: "D0001", restaurantId: "R001", name: "Mysore Masala Dosa", vegType: "veg", spiceLevel: 4, price: 343 });
  });
});
