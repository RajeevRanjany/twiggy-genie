import { budgetWarnings, orderTotal } from "../budget/budget";
import type { Dish, Restaurant, UserProfile } from "../catalog";
import type { AddToCartInput } from "../contracts/inputs";
import type { CartView, CartWarningView } from "../contracts/outputs";
import { DomainError } from "../errors";
import { etaMinutes } from "../eta/eta";
import { assertRestaurantOrderable, isRestaurantOrderable } from "../hours/open-hours";
import type { CartRecord, Repositories, ServiceContext, Store } from "../ports";
import { requireProfile } from "../profile";
import { EMPTY_CONSTRAINTS } from "../safety/constraints";
import { assertDishAllowed, describeBlockReason, evaluateDish } from "../safety/dish-safety";
import { planCartChange } from "./cart";

export interface CartDetails {
  cart: CartRecord | null;
  restaurant: Restaurant | null;
  lines: { dish: Dish; quantity: number }[];
  total: number;
  etaMinutes: number | null;
}

export async function loadCartDetails(repos: Repositories, cart: CartRecord | null, profile: UserProfile): Promise<CartDetails> {
  if (!cart || cart.lines.length === 0 || !cart.restaurantId) return { cart, restaurant: null, lines: [], total: 0, etaMinutes: null };
  const [restaurant, dishes] = await Promise.all([repos.catalog.findRestaurant(cart.restaurantId), repos.catalog.findDishes(cart.lines.map((line) => line.dishId))]);
  if (!restaurant) throw new DomainError("NOT_FOUND", `Restaurant ${cart.restaurantId} no longer exists.`);
  const dishById = new Map(dishes.map((dish) => [dish.id, dish]));
  const lines = cart.lines.flatMap((line) => {
    const dish = dishById.get(line.dishId);
    return dish ? [{ dish, quantity: line.quantity }] : [];
  });
  return {
    cart,
    restaurant,
    lines,
    total: orderTotal(lines.map((line) => ({ unitPrice: line.dish.price, quantity: line.quantity }))),
    etaMinutes: etaMinutes(restaurant, profile, lines.map((line) => line.dish.prepMinutes)),
  };
}

function cartWarnings(details: CartDetails, profile: UserProfile, context: ServiceContext): CartWarningView[] {
  if (details.lines.length === 0) return [];
  const constraints = context.constraints ?? EMPTY_CONSTRAINTS;
  const warnings: CartWarningView[] = budgetWarnings(details.total, profile.defaultBudget).map(({ code, message }) => ({ code, message }));
  if (constraints.maxTotal !== undefined && details.total > constraints.maxTotal) {
    warnings.push({ code: "session_budget_exceeded", message: `Total ₹${details.total} is above the ₹${constraints.maxTotal} limit you set.` });
  }
  if (constraints.maxEtaMinutes !== undefined && details.etaMinutes !== null && details.etaMinutes > constraints.maxEtaMinutes) {
    warnings.push({ code: "eta_exceeded", message: `Delivery takes about ${details.etaMinutes} minutes, above the ${constraints.maxEtaMinutes} minutes you asked for.` });
  }
  for (const line of details.lines) {
    const safety = evaluateDish(profile, constraints, line.dish);
    if (!safety.allowed) warnings.push({ code: "item_blocked", message: `${line.dish.name} (${line.dish.id}) ${safety.reasons.map(describeBlockReason).join("; ")}. Remove it before ordering.` });
  }
  if (details.restaurant && !isRestaurantOrderable(details.restaurant, { now: context.now, enforceOpenHours: context.settings.enforceOpenHours })) {
    warnings.push({ code: "restaurant_closed", message: `${details.restaurant.name} is closed and cannot take this order.` });
  }
  return warnings;
}

export function toCartView(details: CartDetails, profile: UserProfile, context: ServiceContext): CartView {
  const constraints = context.constraints ?? EMPTY_CONSTRAINTS;
  return {
    restaurant: details.restaurant
      ? {
          id: details.restaurant.id,
          name: details.restaurant.name,
          is_open: isRestaurantOrderable(details.restaurant, { now: context.now, enforceOpenHours: context.settings.enforceOpenHours }),
        }
      : null,
    items: details.lines.map(({ dish, quantity }) => {
      const safety = evaluateDish(profile, constraints, dish);
      return {
        dish_id: dish.id,
        name: dish.name,
        unit_price: dish.price,
        quantity,
        line_total: dish.price * quantity,
        veg_type: dish.vegType,
        spice_level: dish.spiceLevel,
        allergens: dish.allergens,
        allowed: safety.allowed,
        blocked_reasons: safety.reasons.map(describeBlockReason),
      };
    }),
    total: details.total,
    eta_minutes: details.etaMinutes,
    warnings: cartWarnings(details, profile, context),
    version: details.cart?.version ?? 0,
  };
}

function assertSessionDishConstraints(dish: Dish, context: ServiceContext): void {
  const constraints = context.constraints;
  if (!constraints) return;
  if (constraints.minSpice !== undefined && dish.spiceLevel < constraints.minSpice) {
    throw new DomainError("VALIDATION_ERROR", `${dish.name} has spice level ${dish.spiceLevel}, below the minimum ${constraints.minSpice} asked for.`, { dish_id: dish.id });
  }
  if (constraints.maxSpice !== undefined && dish.spiceLevel > constraints.maxSpice) {
    throw new DomainError("VALIDATION_ERROR", `${dish.name} has spice level ${dish.spiceLevel}, above the maximum ${constraints.maxSpice} asked for.`, { dish_id: dish.id });
  }
}

export async function addToCart(store: Store, context: ServiceContext, input: AddToCartInput): Promise<CartView> {
  return store.transaction(async (repos) => {
    const profile = await requireProfile(repos.profiles, context.userId);
    const dish = await repos.catalog.findDish(input.dish_id);
    if (!dish) throw new DomainError("NOT_FOUND", `No dish with id ${input.dish_id}. Use get_menu to find valid dish ids.`, { dish_id: input.dish_id });
    const restaurant = await repos.catalog.findRestaurant(dish.restaurantId);
    if (!restaurant) throw new DomainError("NOT_FOUND", `Restaurant ${dish.restaurantId} not found.`);
    const removing = input.mode === "set" && input.quantity === 0;
    if (!removing) {
      if (input.mode === "add" && input.quantity === 0) throw new DomainError("VALIDATION_ERROR", "Quantity must be at least 1 when adding.", { quantity: 0 });
      assertRestaurantOrderable(restaurant, { now: context.now, enforceOpenHours: context.settings.enforceOpenHours });
      assertDishAllowed(profile, context.constraints ?? EMPTY_CONSTRAINTS, dish);
      assertSessionDishConstraints(dish, context);
    }
    const cart = await repos.carts.lockOrCreate(context.userId);
    const plan = planCartChange(
      { restaurantId: cart.restaurantId, lines: cart.lines },
      { dishId: dish.id, restaurantId: dish.restaurantId, quantity: input.quantity, mode: input.mode, replaceCart: input.replace_cart },
    );
    const nextCart = await repos.carts.replaceContents(context.userId, cart.id, plan.restaurantId, plan.lines);
    const details = await loadCartDetails(repos, nextCart, profile);
    const maxTotal = context.constraints?.maxTotal;
    if (!removing && maxTotal !== undefined && details.total > maxTotal) {
      throw new DomainError("BUDGET_EXCEEDED", `Adding this would make the total ₹${details.total}, above the ₹${maxTotal} limit set for this conversation.`, {
        total: details.total,
        max_total: maxTotal,
      });
    }
    return toCartView(details, profile, context);
  });
}

export async function viewCart(repos: Repositories, context: ServiceContext): Promise<CartView> {
  const profile = await requireProfile(repos.profiles, context.userId);
  const details = await loadCartDetails(repos, await repos.carts.find(context.userId), profile);
  return toCartView(details, profile, context);
}

export async function clearCart(store: Store, context: ServiceContext): Promise<CartView> {
  return store.transaction(async (repos) => {
    const profile = await requireProfile(repos.profiles, context.userId);
    const cart = await repos.carts.lockOrCreate(context.userId);
    const cleared = cart.lines.length === 0 ? cart : await repos.carts.replaceContents(context.userId, cart.id, null, []);
    return toCartView(await loadCartDetails(repos, cleared, profile), profile, context);
  });
}
