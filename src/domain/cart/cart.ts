import { z } from "zod";
import { ORDER_RULES } from "../config";
import { DomainError } from "../errors";

export const quantitySchema = z.number().int().min(ORDER_RULES.minQuantity).max(ORDER_RULES.maxQuantity);
export const cartModeSchema = z.enum(["add", "set"]);
export type CartMode = z.infer<typeof cartModeSchema>;

export interface CartLine {
  dishId: string;
  quantity: number;
}

export interface CartState {
  restaurantId: string | null;
  lines: CartLine[];
}

export interface CartChange {
  dishId: string;
  restaurantId: string;
  quantity: number;
  mode: CartMode;
  replaceCart: boolean;
}

export interface CartChangePlan {
  restaurantId: string | null;
  lines: CartLine[];
  replaced: boolean;
}

function assertQuantity(quantity: number, mode: CartMode): void {
  const valid = Number.isInteger(quantity) && quantity <= ORDER_RULES.maxQuantity && (quantity >= ORDER_RULES.minQuantity || (mode === "set" && quantity === 0));
  if (!valid) {
    throw new DomainError("VALIDATION_ERROR", `Quantity must be a whole number from ${ORDER_RULES.minQuantity} to ${ORDER_RULES.maxQuantity}${mode === "set" ? ", or 0 to remove" : ""}.`, {
      quantity,
    });
  }
}

export function planCartChange(current: CartState, change: CartChange): CartChangePlan {
  assertQuantity(change.quantity, change.mode);
  const hasOtherRestaurant = current.lines.length > 0 && current.restaurantId !== null && current.restaurantId !== change.restaurantId;
  if (hasOtherRestaurant && !change.replaceCart) {
    if (change.mode === "set" && change.quantity === 0) return { restaurantId: current.restaurantId, lines: current.lines, replaced: false };
    throw new DomainError("CART_RESTAURANT_CONFLICT", "The cart already has items from another restaurant. Pass replace_cart: true to start a new cart.", {
      cart_restaurant_id: current.restaurantId,
      dish_restaurant_id: change.restaurantId,
    });
  }
  const baseLines = hasOtherRestaurant ? [] : current.lines;
  const existing = baseLines.find((line) => line.dishId === change.dishId);
  const nextQuantity = change.mode === "add" ? (existing?.quantity ?? 0) + change.quantity : change.quantity;
  if (nextQuantity > ORDER_RULES.maxQuantity) {
    throw new DomainError("VALIDATION_ERROR", `A dish can have at most ${ORDER_RULES.maxQuantity} portions in the cart.`, { quantity: nextQuantity });
  }
  const updated = existing
    ? baseLines.map((line) => (line.dishId === change.dishId ? { dishId: line.dishId, quantity: nextQuantity } : line))
    : [...baseLines, { dishId: change.dishId, quantity: nextQuantity }];
  const lines = updated.filter((line) => line.quantity > 0);
  return {
    restaurantId: lines.length === 0 ? null : change.restaurantId,
    lines,
    replaced: hasOtherRestaurant,
  };
}
