import { asc, eq, sql } from "drizzle-orm";
import type { CartRecord, CartRepository } from "@/domain/ports";
import type { Executor } from "../executor";
import { cartItems, carts } from "../schema";

async function loadLines(db: Executor, cartId: string) {
  const rows = await db.select({ dishId: cartItems.dishId, quantity: cartItems.quantity }).from(cartItems).where(eq(cartItems.cartId, cartId)).orderBy(asc(cartItems.position));
  return rows;
}

export function createCartRepository(db: Executor): CartRepository {
  return {
    async find(userId) {
      const [cart] = await db.select().from(carts).where(eq(carts.userId, userId));
      if (!cart) return null;
      return { id: cart.id, userId: cart.userId, restaurantId: cart.restaurantId, version: cart.version, lines: await loadLines(db, cart.id) };
    },
    async lockOrCreate(userId) {
      await db.insert(carts).values({ userId }).onConflictDoNothing({ target: carts.userId });
      const [cart] = await db.select().from(carts).where(eq(carts.userId, userId)).for("update");
      if (!cart) throw new Error("Cart could not be created");
      return { id: cart.id, userId: cart.userId, restaurantId: cart.restaurantId, version: cart.version, lines: await loadLines(db, cart.id) };
    },
    async replaceContents(userId, cartId, restaurantId, lines): Promise<CartRecord> {
      const [cart] = await db
        .update(carts)
        .set({ restaurantId, version: sql`${carts.version} + 1` })
        .where(sql`${carts.id} = ${cartId} AND ${carts.userId} = ${userId}`)
        .returning();
      if (!cart) throw new Error("Cart not found for update");
      await db.delete(cartItems).where(eq(cartItems.cartId, cartId));
      if (lines.length > 0) {
        await db.insert(cartItems).values(lines.map((line, position) => ({ cartId, dishId: line.dishId, quantity: line.quantity, position })));
      }
      return { id: cart.id, userId: cart.userId, restaurantId: cart.restaurantId, version: cart.version, lines: [...lines] };
    },
  };
}
