import { assertWithinSessionBudget, budgetWarnings, isOverBudget, requiresHighValueConfirmation } from "../budget/budget";
import type { UserProfile } from "../catalog";
import { loadCartDetails, type CartDetails } from "../cart/cart-service";
import { assertConfirmationUsable, confirmationExpiry, generateConfirmationId, hashSecret } from "../confirmation/confirmation";
import type { PlaceOrderInput } from "../contracts/inputs";
import type { CancelView, OrderView, PlacedOrderView, PreviewView, TrackView } from "../contracts/outputs";
import { DomainError } from "../errors";
import { assertRestaurantOrderable } from "../hours/open-hours";
import type { OrderRecord, PreviewSnapshot, Repositories, ServiceContext, Store } from "../ports";
import { addressOf, checkedAgainst, requireProfile } from "../profile";
import { EMPTY_CONSTRAINTS } from "../safety/constraints";
import { assertDishAllowed } from "../safety/dish-safety";
import { assertCancellable, canCancel, deriveStatus, deriveTimeline, remainingEtaMinutes } from "../simulator/lifecycle";

function assertCartOrderable(details: CartDetails, profile: UserProfile, context: ServiceContext): asserts details is CartDetails & { restaurant: NonNullable<CartDetails["restaurant"]>; etaMinutes: number } {
  if (!details.cart || details.lines.length === 0 || !details.restaurant || details.etaMinutes === null) {
    throw new DomainError("CART_EMPTY", "The cart is empty. Add dishes with add_to_cart first.");
  }
  assertRestaurantOrderable(details.restaurant, { now: context.now, enforceOpenHours: context.settings.enforceOpenHours });
  const constraints = context.constraints ?? EMPTY_CONSTRAINTS;
  for (const line of details.lines) assertDishAllowed(profile, constraints, line.dish);
  assertWithinSessionBudget(details.total, constraints.maxTotal);
}

export async function previewOrder(store: Store, context: ServiceContext): Promise<PreviewView> {
  return store.transaction(async (repos) => {
    const profile = await requireProfile(repos.profiles, context.userId);
    const cart = await repos.carts.lockOrCreate(context.userId);
    const details = await loadCartDetails(repos, cart, profile);
    assertCartOrderable(details, profile, context);
    const address = addressOf(profile);
    const snapshot: PreviewSnapshot = {
      restaurantId: details.restaurant.id,
      restaurantName: details.restaurant.name,
      items: details.lines.map(({ dish, quantity }) => ({ dishId: dish.id, name: dish.name, unitPrice: dish.price, quantity })),
      total: details.total,
      etaMinutes: details.etaMinutes,
      address,
    };
    const confirmationId = generateConfirmationId();
    const expiresAt = confirmationExpiry(context.now);
    const highValue = requiresHighValueConfirmation(details.total);
    await repos.confirmations.create({
      idHash: hashSecret(confirmationId),
      userId: context.userId,
      cartId: cart.id,
      cartVersion: cart.version,
      snapshot,
      total: details.total,
      requiresHighValueAck: highValue,
      expiresAt,
    });
    return {
      confirmation_id: confirmationId,
      expires_at: expiresAt.toISOString(),
      restaurant: { id: snapshot.restaurantId, name: snapshot.restaurantName },
      items: snapshot.items.map((item) => ({ dish_id: item.dishId, name: item.name, unit_price: item.unitPrice, quantity: item.quantity, line_total: item.unitPrice * item.quantity })),
      total: details.total,
      eta_minutes: details.etaMinutes,
      address: { line: address.line, city: address.city },
      over_budget: isOverBudget(details.total, profile.defaultBudget),
      requires_high_value_confirmation: highValue,
      warnings: budgetWarnings(details.total, profile.defaultBudget).map(({ code, message }) => ({ code, message })),
      checked_against: checkedAgainst(profile, context),
    };
  });
}

export async function placeOrderByHash(store: Store, context: ServiceContext, idHash: string, confirmHighValue: boolean): Promise<PlacedOrderView> {
  return store.transaction(async (repos) => {
    const consumed = await repos.confirmations.consume(context.userId, idHash, context.now);
    if (!consumed) {
      const existing = await repos.confirmations.find(idHash);
      const cart = await repos.carts.find(context.userId);
      assertConfirmationUsable(existing, { userId: context.userId, cartId: cart?.id ?? null, cartVersion: cart?.version ?? null, now: context.now });
      throw new DomainError("CONFIRMATION_INVALID", "This confirmation id cannot be used. Call preview_order again.");
    }
    if (consumed.requiresHighValueAck && !confirmHighValue) {
      throw new DomainError("HIGH_VALUE_CONFIRMATION_REQUIRED", `The total is ₹${consumed.total}, above ₹2,000. Ask the user to explicitly approve this amount, then call place_order again with confirm_high_value: true.`, {
        total: consumed.total,
      });
    }
    const cart = await repos.carts.lockOrCreate(context.userId);
    assertConfirmationUsable({ ...consumed, consumedAt: null }, { userId: context.userId, cartId: cart.id, cartVersion: cart.version, now: context.now });
    const profile = await requireProfile(repos.profiles, context.userId);
    const details = await loadCartDetails(repos, cart, profile);
    assertCartOrderable(details, profile, context);
    if (details.total !== consumed.total) {
      throw new DomainError("CONFIRMATION_INVALID", "Prices changed after the preview. Call preview_order again and show the new total to the user.");
    }
    const order = await repos.orders.create({
      userId: context.userId,
      restaurantId: details.restaurant.id,
      total: details.total,
      address: consumed.snapshot.address,
      etaMinutes: details.etaMinutes,
      placedAt: context.now,
      confirmationIdHash: idHash,
      items: details.lines.map(({ dish, quantity }) => ({ dishId: dish.id, name: dish.name, unitPrice: dish.price, quantity })),
    });
    await repos.carts.replaceContents(context.userId, cart.id, null, []);
    return { order_id: order.id, status: order.status, total: order.total, eta_minutes: order.etaMinutes };
  });
}

export async function placeOrder(store: Store, context: ServiceContext, input: PlaceOrderInput): Promise<PlacedOrderView> {
  return placeOrderByHash(store, context, hashSecret(input.confirmation_id), input.confirm_high_value);
}

async function refreshOrder(repos: Repositories, order: OrderRecord, context: ServiceContext): Promise<OrderRecord> {
  const lifecycle = { placedAt: order.placedAt, cancelledAt: order.cancelledAt, now: context.now, simSpeed: context.settings.simSpeed };
  const timeline = deriveTimeline(lifecycle);
  const status = deriveStatus(lifecycle);
  const known = new Set(order.events.map((event) => event.status));
  const missing = timeline.filter((entry) => !known.has(entry.status));
  if (missing.length > 0 || status !== order.status) await repos.orders.syncStatus(order.id, status, missing);
  return { ...order, status, events: timeline };
}

function toOrderView(order: OrderRecord, context: ServiceContext): OrderView {
  return {
    order_id: order.id,
    status: order.status,
    restaurant: { id: order.restaurantId, name: order.restaurantName },
    items: order.items.map((item) => ({ dish_id: item.dishId, name: item.name, unit_price: item.unitPrice, quantity: item.quantity })),
    total: order.total,
    address: { line: order.address.line, city: order.address.city },
    placed_at: order.placedAt.toISOString(),
    eta_minutes: remainingEtaMinutes(order.etaMinutes, order.placedAt, context.now, order.status),
    timeline: order.events.map((event) => ({ status: event.status, at: event.at.toISOString() })),
    can_cancel: canCancel(order.status),
  };
}

function orderNotFound(orderId: string | undefined): DomainError {
  return new DomainError("NOT_FOUND", orderId ? `No order with id ${orderId}.` : "There are no orders yet.", orderId ? { order_id: orderId } : {});
}

export async function getOrder(repos: Repositories, context: ServiceContext, orderId: string): Promise<OrderView> {
  const order = await repos.orders.find(context.userId, orderId);
  if (!order) throw orderNotFound(orderId);
  return toOrderView(await refreshOrder(repos, order, context), context);
}

export async function listOrders(repos: Repositories, context: ServiceContext, limit = 20): Promise<OrderView[]> {
  const orders = await repos.orders.list(context.userId, limit);
  const refreshed = await Promise.all(orders.map((order) => refreshOrder(repos, order, context)));
  return refreshed.map((order) => toOrderView(order, context));
}

export async function trackOrder(repos: Repositories, context: ServiceContext, orderId?: string): Promise<TrackView> {
  const order = orderId ? await repos.orders.find(context.userId, orderId) : await repos.orders.findLatest(context.userId);
  if (!order) throw orderNotFound(orderId);
  const view = toOrderView(await refreshOrder(repos, order, context), context);
  return { order_id: view.order_id, status: view.status, timeline: view.timeline, eta_minutes: view.eta_minutes, restaurant: view.restaurant, total: view.total };
}

export async function cancelOrder(store: Store, context: ServiceContext, orderId: string): Promise<CancelView> {
  return store.transaction(async (repos) => {
    const order = await repos.orders.lock(context.userId, orderId);
    if (!order) throw orderNotFound(orderId);
    const current = await refreshOrder(repos, order, context);
    assertCancellable(current.status);
    await repos.orders.markCancelled(order.id, context.now);
    return { order_id: order.id, status: "CANCELLED" };
  });
}
