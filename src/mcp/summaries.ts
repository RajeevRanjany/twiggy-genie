import type { CancelView, CartView, MenuView, PlacedOrderView, PreviewView, SearchResult, TrackView } from "@/domain/contracts/outputs";

export function summarizeSearch(result: SearchResult): string {
  if (result.restaurants.length === 0) return `No restaurants match these filters with dishes safe for this user. ${result.checked_against.note}`;
  const top = result.restaurants
    .slice(0, 3)
    .map((restaurant) => `${restaurant.name} (${restaurant.id}, ${restaurant.cuisine}, ~${restaurant.eta_minutes} min${restaurant.is_open ? "" : ", closed"})`)
    .join("; ");
  return `Found ${result.total_matches} restaurant(s) with safe matching dishes. Top: ${top}. ${result.checked_against.note}`;
}

export function summarizeMenu(menu: MenuView): string {
  const allowed = menu.dishes.filter((dish) => dish.allowed).length;
  return `${menu.restaurant.name} (${menu.restaurant.id}, ${menu.restaurant.cuisine}${menu.restaurant.is_open ? "" : ", closed"}): ${allowed} of ${menu.dishes.length} dishes are allowed for this user. Only order dishes with allowed: true.`;
}

export function summarizeCart(cart: CartView): string {
  if (cart.items.length === 0) return "The cart is empty.";
  const items = cart.items.map((item) => `${item.quantity} x ${item.name} (${item.dish_id}) ₹${item.line_total}`).join(", ");
  const warnings = cart.warnings.length > 0 ? ` Warnings: ${cart.warnings.map((warning) => warning.message).join(" ")}` : "";
  return `Cart from ${cart.restaurant?.name ?? "unknown"}: ${items}. Total ₹${cart.total}, about ${cart.eta_minutes ?? "?"} min.${warnings}`;
}

export function summarizePreview(preview: PreviewView): string {
  const items = preview.items.map((item) => `${item.quantity} x ${item.name} ₹${item.line_total}`).join(", ");
  const extras = [
    preview.over_budget ? "This is over the user's usual budget." : "",
    preview.requires_high_value_confirmation ? "Total is above ₹2,000: a second explicit yes and confirm_high_value: true are required." : "",
  ]
    .filter(Boolean)
    .join(" ");
  return `Preview from ${preview.restaurant.name}: ${items}. Total ₹${preview.total}, about ${preview.eta_minutes} min, to ${preview.address.line}. ${extras} Show this to the user and get an explicit yes before calling place_order. Expires ${preview.expires_at}.`.replace(/\s+/g, " ");
}

export function summarizePlaced(order: PlacedOrderView): string {
  return `Order ${order.order_id} placed: ₹${order.total}, status ${order.status}, about ${order.eta_minutes} min.`;
}

export function summarizeTrack(track: TrackView): string {
  return `Order ${track.order_id} from ${track.restaurant.name} is ${track.status}${track.eta_minutes > 0 ? `, about ${track.eta_minutes} min left` : ""}.`;
}

export function summarizeCancel(cancel: CancelView): string {
  return `Order ${cancel.order_id} is ${cancel.status}.`;
}
