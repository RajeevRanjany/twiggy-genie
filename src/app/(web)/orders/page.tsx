"use client";

import { useEffect, useState } from "react";
import { OrderTimeline } from "@/components/order/OrderTimeline";
import { Nav } from "@/components/ui/Nav";
import type { OrderView } from "@/domain/contracts/outputs";
import { api } from "@/lib/client/api";
import { useSession } from "@/lib/client/use-session";

export default function OrdersPage() {
  const session = useSession();
  const [orders, setOrders] = useState<OrderView[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    api<{ orders: OrderView[] }>("/api/orders")
      .then((result) => setOrders(result.orders))
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Could not load orders."));
  }, [session]);

  return (
    <>
      <Nav />
      <main className="narrow">
        <h1>Your orders</h1>
        {error ? <p className="warning">{error}</p> : null}
        {orders === null && !error ? <p className="muted">Loading…</p> : null}
        {orders?.length === 0 ? <p className="muted">No orders yet. Ask Genie for something.</p> : null}
        <ul className="orders">
          {orders?.map((order) => (
            <li key={order.order_id}>
              <button type="button" className="order-row" onClick={() => setOpen(open === order.order_id ? null : order.order_id)} aria-expanded={open === order.order_id}>
                <span>
                  <strong>{order.restaurant.name}</strong>
                  <span className="muted"> {new Date(order.placed_at).toLocaleString()}</span>
                </span>
                <span>
                  ₹{order.total} · {order.status.replaceAll("_", " ").toLowerCase()}
                </span>
              </button>
              {open === order.order_id ? (
                <div>
                  <p className="muted">{order.items.map((item) => `${item.quantity} × ${item.name}`).join(", ")}</p>
                  <OrderTimeline orderId={order.order_id} />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
