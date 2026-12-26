import type { CartLine } from "./cart/cart";
import type { Dish, Restaurant, UserProfile } from "./catalog";
import type { ConfirmationRecord } from "./confirmation/confirmation";
import type { SessionConstraints } from "./safety/constraints";
import type { TimelineEntry } from "./simulator/lifecycle";
import type { OrderStatus } from "./types";

export interface AddressSnapshot {
  line: string;
  city: string;
  lat: number;
  lng: number;
}

export interface CartRecord {
  id: string;
  userId: string;
  restaurantId: string | null;
  version: number;
  lines: CartLine[];
}

export interface PreviewSnapshotItem {
  dishId: string;
  name: string;
  unitPrice: number;
  quantity: number;
}

export interface PreviewSnapshot {
  restaurantId: string;
  restaurantName: string;
  items: PreviewSnapshotItem[];
  total: number;
  etaMinutes: number;
  address: AddressSnapshot;
}

export interface StoredConfirmation extends ConfirmationRecord {
  idHash: string;
  snapshot: PreviewSnapshot;
  total: number;
  requiresHighValueAck: boolean;
}

export interface NewConfirmation {
  idHash: string;
  userId: string;
  cartId: string;
  cartVersion: number;
  snapshot: PreviewSnapshot;
  total: number;
  requiresHighValueAck: boolean;
  expiresAt: Date;
}

export interface OrderItemRecord {
  dishId: string;
  name: string;
  unitPrice: number;
  quantity: number;
}

export interface OrderRecord {
  id: string;
  userId: string;
  restaurantId: string;
  restaurantName: string;
  total: number;
  address: AddressSnapshot;
  status: OrderStatus;
  etaMinutes: number;
  placedAt: Date;
  cancelledAt: Date | null;
  items: OrderItemRecord[];
  events: TimelineEntry[];
}

export interface NewOrder {
  userId: string;
  restaurantId: string;
  total: number;
  address: AddressSnapshot;
  etaMinutes: number;
  placedAt: Date;
  confirmationIdHash: string;
  items: OrderItemRecord[];
}

export interface RestaurantFilter {
  city?: string | undefined;
  cuisine?: string | undefined;
  minRating?: number | undefined;
}

export interface CatalogRepository {
  findRestaurant(id: string): Promise<Restaurant | null>;
  findDish(id: string): Promise<Dish | null>;
  findDishes(ids: readonly string[]): Promise<Dish[]>;
  listRestaurants(filter: RestaurantFilter): Promise<Restaurant[]>;
  listDishesForRestaurants(restaurantIds: readonly string[]): Promise<Dish[]>;
}

export interface ProfileRepository {
  find(userId: string): Promise<UserProfile | null>;
}

export interface CartRepository {
  find(userId: string): Promise<CartRecord | null>;
  lockOrCreate(userId: string): Promise<CartRecord>;
  replaceContents(userId: string, cartId: string, restaurantId: string | null, lines: readonly CartLine[]): Promise<CartRecord>;
}

export interface ConfirmationRepository {
  create(confirmation: NewConfirmation): Promise<void>;
  consume(userId: string, idHash: string, now: Date): Promise<StoredConfirmation | null>;
  find(idHash: string): Promise<StoredConfirmation | null>;
}

export interface OrderRepository {
  create(order: NewOrder): Promise<OrderRecord>;
  find(userId: string, orderId: string): Promise<OrderRecord | null>;
  findLatest(userId: string): Promise<OrderRecord | null>;
  list(userId: string, limit: number): Promise<OrderRecord[]>;
  lock(userId: string, orderId: string): Promise<OrderRecord | null>;
  syncStatus(orderId: string, status: OrderStatus, events: readonly TimelineEntry[]): Promise<void>;
  markCancelled(orderId: string, at: Date): Promise<void>;
}

export interface Repositories {
  catalog: CatalogRepository;
  profiles: ProfileRepository;
  carts: CartRepository;
  confirmations: ConfirmationRepository;
  orders: OrderRepository;
}

export interface Store {
  repos: Repositories;
  transaction<T>(work: (repos: Repositories) => Promise<T>): Promise<T>;
}

export interface ServiceSettings {
  enforceOpenHours: boolean;
  simSpeed: number;
}

export interface ServiceContext {
  userId: string;
  now: Date;
  settings: ServiceSettings;
  constraints?: SessionConstraints | undefined;
}
