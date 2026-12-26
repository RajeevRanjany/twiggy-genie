import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { datasetDishSchema, datasetRestaurantSchema, type DatasetDish, type DatasetRestaurant } from "@/domain/dataset";
import type { Database } from "./client";
import { dishes, restaurants } from "./schema";

const BATCH_SIZE = 1000;

export interface Catalog {
  restaurants: DatasetRestaurant[];
  dishes: DatasetDish[];
}

export async function loadCatalog(dataDirectory: string): Promise<Catalog> {
  const [restaurantsJson, dishesJson] = await Promise.all([
    readFile(join(dataDirectory, "restaurants.json"), "utf8"),
    readFile(join(dataDirectory, "dishes.json"), "utf8"),
  ]);
  const catalog = {
    restaurants: z.array(datasetRestaurantSchema).parse(JSON.parse(restaurantsJson)),
    dishes: z.array(datasetDishSchema).parse(JSON.parse(dishesJson)),
  };
  assertDishesReferenceRestaurants(catalog);
  return catalog;
}

function assertDishesReferenceRestaurants(catalog: Catalog): void {
  const restaurantIds = new Set(catalog.restaurants.map((restaurant) => restaurant.id));
  const orphan = catalog.dishes.find((dish) => !restaurantIds.has(dish.restaurant_id));
  if (orphan) throw new Error(`Dish ${orphan.id} references unknown restaurant ${orphan.restaurant_id}`);
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += size) chunks.push(items.slice(start, start + size));
  return chunks;
}

function excluded(column: string) {
  return sql.raw(`excluded.${column}`);
}

export async function seedCatalog(db: Database, catalog: Catalog): Promise<void> {
  await db.transaction(async (tx) => {
    for (const batch of chunk(catalog.restaurants, BATCH_SIZE)) {
      await tx
        .insert(restaurants)
        .values(
          batch.map((restaurant) => ({
            id: restaurant.id,
            name: restaurant.name,
            city: restaurant.city,
            cuisine: restaurant.cuisine,
            description: restaurant.description,
            lat: restaurant.lat,
            lng: restaurant.lng,
            rating: restaurant.rating,
            openHours: restaurant.open_hours,
            isOpen: restaurant.is_open,
            priceBand: restaurant.price_band,
          })),
        )
        .onConflictDoUpdate({
          target: restaurants.id,
          set: {
            name: excluded("name"),
            city: excluded("city"),
            cuisine: excluded("cuisine"),
            description: excluded("description"),
            lat: excluded("lat"),
            lng: excluded("lng"),
            rating: excluded("rating"),
            openHours: excluded("open_hours"),
            isOpen: excluded("is_open"),
            priceBand: excluded("price_band"),
          },
        });
    }
    for (const batch of chunk(catalog.dishes, BATCH_SIZE)) {
      await tx
        .insert(dishes)
        .values(
          batch.map((dish) => ({
            id: dish.id,
            restaurantId: dish.restaurant_id,
            name: dish.name,
            vegType: dish.veg_type,
            jainFriendly: dish.jain_friendly,
            spiceLevel: dish.spice_level,
            allergens: dish.allergens,
            price: dish.price,
            prepMinutes: dish.prep_minutes,
            rating: dish.rating,
          })),
        )
        .onConflictDoUpdate({
          target: dishes.id,
          set: {
            restaurantId: excluded("restaurant_id"),
            name: excluded("name"),
            vegType: excluded("veg_type"),
            jainFriendly: excluded("jain_friendly"),
            spiceLevel: excluded("spice_level"),
            allergens: excluded("allergens"),
            price: excluded("price"),
            prepMinutes: excluded("prep_minutes"),
            rating: excluded("rating"),
          },
        });
    }
  });
}
