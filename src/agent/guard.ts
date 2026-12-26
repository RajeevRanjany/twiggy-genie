import { loadCartDetails } from "@/domain/cart/cart-service";
import { DomainError } from "@/domain/errors";
import type { Repositories, ServiceContext } from "@/domain/ports";
import { requireProfile } from "@/domain/profile";
import type { SessionConstraints } from "@/domain/safety/constraints";
import { assertDishAllowed } from "@/domain/safety/dish-safety";

export interface AddRequest {
  dish_id: string;
  quantity: number;
  mode: "add" | "set";
  replace_cart: boolean;
}

function assertSpice(name: string, spiceLevel: number, constraints: SessionConstraints): void {
  if (constraints.minSpice !== undefined && spiceLevel < constraints.minSpice) {
    throw new DomainError("VALIDATION_ERROR", `${name} has spice level ${spiceLevel}, but the user asked for at least ${constraints.minSpice}. Pick a spicier dish.`);
  }
  if (constraints.maxSpice !== undefined && spiceLevel > constraints.maxSpice) {
    throw new DomainError("VALIDATION_ERROR", `${name} has spice level ${spiceLevel}, but the user asked for at most ${constraints.maxSpice}. Pick a milder dish.`);
  }
}

export async function guardAddToCart(repos: Repositories, context: ServiceContext, constraints: SessionConstraints, request: AddRequest): Promise<void> {
  const removing = request.mode === "set" && request.quantity === 0;
  if (removing) return;
  const [profile, dish] = await Promise.all([requireProfile(repos.profiles, context.userId), repos.catalog.findDish(request.dish_id)]);
  if (!dish) return;
  assertDishAllowed(profile, constraints, dish);
  assertSpice(dish.name, dish.spiceLevel, constraints);
  if (constraints.maxTotal === undefined) return;
  const details = await loadCartDetails(repos, await repos.carts.find(context.userId), profile);
  const sameRestaurant = details.restaurant === null || details.restaurant.id === dish.restaurantId;
  const keptLines = sameRestaurant ? details.lines.filter((line) => line.dish.id !== dish.id) : request.replace_cart ? [] : details.lines;
  const existing = sameRestaurant ? (details.lines.find((line) => line.dish.id === dish.id)?.quantity ?? 0) : 0;
  const nextQuantity = request.mode === "add" ? existing + request.quantity : request.quantity;
  const projected = keptLines.reduce((sum, line) => sum + line.dish.price * line.quantity, 0) + dish.price * nextQuantity;
  if (projected > constraints.maxTotal) {
    throw new DomainError("BUDGET_EXCEEDED", `That would make the total ₹${projected}, above the ₹${constraints.maxTotal} limit the user set. Choose a cheaper dish or a smaller quantity, or ask the user to raise the budget.`, {
      projected_total: projected,
      max_total: constraints.maxTotal,
    });
  }
}

export async function guardPreview(repos: Repositories, context: ServiceContext, constraints: SessionConstraints): Promise<void> {
  const profile = await requireProfile(repos.profiles, context.userId);
  const details = await loadCartDetails(repos, await repos.carts.find(context.userId), profile);
  for (const line of details.lines) {
    assertDishAllowed(profile, constraints, line.dish);
    assertSpice(line.dish.name, line.dish.spiceLevel, constraints);
  }
  if (constraints.maxTotal !== undefined && details.total > constraints.maxTotal) {
    throw new DomainError("BUDGET_EXCEEDED", `The cart total ₹${details.total} is above the ₹${constraints.maxTotal} limit the user set.`, { total: details.total, max_total: constraints.maxTotal });
  }
  if (constraints.maxEtaMinutes !== undefined && details.etaMinutes !== null && details.etaMinutes > constraints.maxEtaMinutes) {
    throw new DomainError("VALIDATION_ERROR", `Delivery would take about ${details.etaMinutes} minutes, above the ${constraints.maxEtaMinutes} minutes the user asked for. Tell the user and ask before relaxing the time limit.`, {
      eta_minutes: details.etaMinutes,
      max_eta_minutes: constraints.maxEtaMinutes,
    });
  }
}
