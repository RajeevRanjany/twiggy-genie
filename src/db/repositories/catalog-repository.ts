import { and, asc, eq, gte, inArray } from "drizzle-orm";
import type { Dish, Restaurant } from "@/domain/catalog";
import type { CatalogRepository, RestaurantFilter } from "@/domain/ports";
import type { Allergen } from "@/domain/types";
import type { Executor } from "../executor";
import { dishes, restaurants } from "../schema";

type RestaurantRow = Omit<typeof restaurants.$inferSelect, "description">;
type DishRow = typeof dishes.$inferSelect;

export function toRestaurant(row: RestaurantRow): Restaurant {
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    cuisine: row.cuisine,
    lat: row.lat,
    lng: row.lng,
    rating: row.rating,
    openHours: row.openHours,
    isOpen: row.isOpen,
    priceBand: row.priceBand,
  };
}

export function toDish(row: DishRow): Dish {
  return {
    id: row.id,
    restaurantId: row.restaurantId,
    name: row.name,
    vegType: row.vegType,
    jainFriendly: row.jainFriendly,
    spiceLevel: row.spiceLevel,
    allergens: row.allergens as Allergen[],
    price: row.price,
    prepMinutes: row.prepMinutes,
    rating: row.rating,
  };
}

const restaurantColumns = {
  id: restaurants.id,
  name: restaurants.name,
  city: restaurants.city,
  cuisine: restaurants.cuisine,
  lat: restaurants.lat,
  lng: restaurants.lng,
  rating: restaurants.rating,
  openHours: restaurants.openHours,
  isOpen: restaurants.isOpen,
  priceBand: restaurants.priceBand,
  createdAt: restaurants.createdAt,
};

export function createCatalogRepository(db: Executor): CatalogRepository {
  return {
    async findRestaurant(id) {
      const [row] = await db.select(restaurantColumns).from(restaurants).where(eq(restaurants.id, id));
      return row ? toRestaurant(row) : null;
    },
    async findDish(id) {
      const [row] = await db.select().from(dishes).where(eq(dishes.id, id));
      return row ? toDish(row) : null;
    },
    async findDishes(ids) {
      if (ids.length === 0) return [];
      const rows = await db.select().from(dishes).where(inArray(dishes.id, [...ids]));
      return rows.map(toDish);
    },
    async listRestaurants(filter: RestaurantFilter) {
      const conditions = [
        filter.city ? eq(restaurants.city, filter.city) : undefined,
        filter.cuisine ? eq(restaurants.cuisine, filter.cuisine) : undefined,
        filter.minRating !== undefined ? gte(restaurants.rating, filter.minRating) : undefined,
      ].filter((condition) => condition !== undefined);
      const rows = await db
        .select(restaurantColumns)
        .from(restaurants)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(asc(restaurants.id));
      return rows.map(toRestaurant);
    },
    async listDishesForRestaurants(restaurantIds) {
      if (restaurantIds.length === 0) return [];
      const rows = await db.select().from(dishes).where(inArray(dishes.restaurantId, [...restaurantIds])).orderBy(asc(dishes.id));
      return rows.map(toDish);
    },
  };
}
