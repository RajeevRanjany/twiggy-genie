import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { AddressSnapshot, OrderRecord, OrderRepository } from "@/domain/ports";
import type { Executor } from "../executor";
import { isUuid } from "../executor";
import { orderEvents, orderItems, orders, restaurants } from "../schema";

const orderColumns = {
  id: orders.id,
  userId: orders.userId,
  restaurantId: orders.restaurantId,
  restaurantName: restaurants.name,
  total: orders.total,
  address: orders.address,
  status: orders.status,
  etaMinutes: orders.etaMinutes,
  placedAt: orders.placedAt,
  cancelledAt: orders.cancelledAt,
};

type OrderHeader = {
  id: string;
  userId: string;
  restaurantId: string;
  restaurantName: string;
  total: number;
  address: unknown;
  status: OrderRecord["status"];
  etaMinutes: number;
  placedAt: Date;
  cancelledAt: Date | null;
};

async function hydrate(db: Executor, headers: OrderHeader[]): Promise<OrderRecord[]> {
  if (headers.length === 0) return [];
  const ids = headers.map((header) => header.id);
  const [items, events] = await Promise.all([
    db.select().from(orderItems).where(inArray(orderItems.orderId, ids)).orderBy(asc(orderItems.createdAt), asc(orderItems.dishId)),
    db.select().from(orderEvents).where(inArray(orderEvents.orderId, ids)).orderBy(asc(orderEvents.at)),
  ]);
  const itemsByOrder = Map.groupBy(items, (item) => item.orderId);
  const eventsByOrder = Map.groupBy(events, (event) => event.orderId);
  return headers.map((header) => ({
    ...header,
    address: header.address as AddressSnapshot,
    items: (itemsByOrder.get(header.id) ?? []).map((item) => ({ dishId: item.dishId, name: item.name, unitPrice: item.unitPrice, quantity: item.quantity })),
    events: (eventsByOrder.get(header.id) ?? []).map((event) => ({ status: event.status, at: event.at })),
  }));
}

function headerQuery(db: Executor) {
  return db.select(orderColumns).from(orders).innerJoin(restaurants, eq(restaurants.id, orders.restaurantId));
}

export function createOrderRepository(db: Executor): OrderRepository {
  const findOne = async (userId: string, orderId: string, lock: boolean) => {
    if (!isUuid(orderId)) return null;
    const query = headerQuery(db).where(and(eq(orders.id, orderId), eq(orders.userId, userId)));
    const rows = lock ? await query.for("update", { of: orders }) : await query;
    const [order] = await hydrate(db, rows);
    return order ?? null;
  };
  return {
    async create(order) {
      const [row] = await db
        .insert(orders)
        .values({
          userId: order.userId,
          restaurantId: order.restaurantId,
          total: order.total,
          address: order.address,
          status: "PLACED",
          etaMinutes: order.etaMinutes,
          placedAt: order.placedAt,
          confirmationId: order.confirmationIdHash,
        })
        .returning({ id: orders.id });
      if (!row) throw new Error("Order insert returned no row");
      await db.insert(orderItems).values(order.items.map((item) => ({ orderId: row.id, ...item })));
      await db.insert(orderEvents).values({ orderId: row.id, status: "PLACED", at: order.placedAt });
      const created = await findOne(order.userId, row.id, false);
      if (!created) throw new Error("Created order could not be loaded");
      return created;
    },
    find: (userId, orderId) => findOne(userId, orderId, false),
    lock: (userId, orderId) => findOne(userId, orderId, true),
    async findLatest(userId) {
      const rows = await headerQuery(db).where(eq(orders.userId, userId)).orderBy(desc(orders.placedAt)).limit(1);
      const [order] = await hydrate(db, rows);
      return order ?? null;
    },
    async list(userId, limit) {
      const rows = await headerQuery(db).where(eq(orders.userId, userId)).orderBy(desc(orders.placedAt)).limit(limit);
      return hydrate(db, rows);
    },
    async syncStatus(orderId, status, events) {
      if (events.length > 0) {
        await db
          .insert(orderEvents)
          .values(events.map((event) => ({ orderId, status: event.status, at: event.at })))
          .onConflictDoNothing({ target: [orderEvents.orderId, orderEvents.status] });
      }
      await db.update(orders).set({ status }).where(eq(orders.id, orderId));
    },
    async markCancelled(orderId, at) {
      await db.update(orders).set({ status: "CANCELLED", cancelledAt: at }).where(eq(orders.id, orderId));
      await db.insert(orderEvents).values({ orderId, status: "CANCELLED", at }).onConflictDoNothing({ target: [orderEvents.orderId, orderEvents.status] });
    },
  };
}
