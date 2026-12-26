import { isRestaurantOrderable } from "../hours/open-hours";
import type { Repositories, ServiceContext } from "../ports";
import { requireProfile } from "../profile";
import { EMPTY_CONSTRAINTS } from "../safety/constraints";
import { evaluateDish } from "../safety/dish-safety";

export interface UsualSuggestion {
  restaurant: { id: string; name: string };
  items: { dish_id: string; name: string; quantity: number; unit_price: number }[];
  total: number;
  skipped: { dish_id: string; name: string; reason: string }[];
  order_count: number;
}

const HISTORY_WINDOW = 50;

export async function findUsual(repos: Repositories, context: ServiceContext): Promise<UsualSuggestion | null> {
  const history = (await repos.orders.list(context.userId, HISTORY_WINDOW)).filter((order) => order.cancelledAt === null && order.status !== "CANCELLED");
  if (history.length === 0) return null;
  const counts = new Map<string, number>();
  for (const order of history) counts.set(order.restaurantId, (counts.get(order.restaurantId) ?? 0) + 1);
  const [favouriteId, orderCount] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (!favouriteId || !orderCount) return null;
  const latest = history.find((order) => order.restaurantId === favouriteId);
  const restaurant = await repos.catalog.findRestaurant(favouriteId);
  if (!latest || !restaurant) return null;
  if (!isRestaurantOrderable(restaurant, { now: context.now, enforceOpenHours: context.settings.enforceOpenHours })) return null;
  const profile = await requireProfile(repos.profiles, context.userId);
  const dishes = new Map((await repos.catalog.findDishes(latest.items.map((item) => item.dishId))).map((dish) => [dish.id, dish]));
  const items: UsualSuggestion["items"] = [];
  const skipped: UsualSuggestion["skipped"] = [];
  for (const item of latest.items) {
    const dish = dishes.get(item.dishId);
    if (!dish) continue;
    const safety = evaluateDish(profile, context.constraints ?? EMPTY_CONSTRAINTS, dish);
    if (safety.allowed) items.push({ dish_id: dish.id, name: dish.name, quantity: item.quantity, unit_price: dish.price });
    else skipped.push({ dish_id: dish.id, name: dish.name, reason: "no longer matches your diet or allergies" });
  }
  if (items.length === 0) return null;
  return {
    restaurant: { id: restaurant.id, name: restaurant.name },
    items,
    total: items.reduce((sum, item) => sum + item.unit_price * item.quantity, 0),
    skipped,
    order_count: orderCount,
  };
}
