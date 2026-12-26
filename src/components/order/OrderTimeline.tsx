"use client";

import { useEffect, useState } from "react";
import type { OrderView } from "@/domain/contracts/outputs";
import { api } from "@/lib/client/api";

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
const LABELS: Record<string, string> = {
  PLACED: "Placed",
  ACCEPTED: "Accepted",
  PREPARING: "Preparing",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

export function OrderTimeline({ orderId }: { orderId: string }) {
  const [order, setOrder] = useState<OrderView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const source = new EventSource(`/api/orders/${orderId}/stream`);
    source.addEventListener("status", (event) => setOrder(JSON.parse((event as MessageEvent<string>).data) as OrderView));
    source.addEventListener("done", () => source.close());
    source.addEventListener("error", () => setError("Live updates paused. Retrying…"));
    return () => source.close();
  }, [orderId]);

  async function cancel() {
    try {
      await api(`/api/orders/${orderId}/cancel`, { method: "POST", body: "{}" });
      setOrder(await api<OrderView>(`/api/orders/${orderId}`));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not cancel.");
    }
  }

  if (!order) return <p className="muted">Loading order status…</p>;
  const reached = new Set(order.timeline.map((entry) => entry.status));
  return (
    <section className="timeline" aria-live="polite" aria-label="Order status">
      <header>
        <strong>{order.restaurant.name}</strong>
        <span>{order.status === "DELIVERED" || order.status === "CANCELLED" ? LABELS[order.status] : `about ${order.eta_minutes} min`}</span>
      </header>
      <ol>
        {(order.status === "CANCELLED" ? [...STEPS.filter((step) => reached.has(step)), "CANCELLED" as const] : STEPS).map((step) => (
          <li key={step} className={reached.has(step) ? "done" : undefined}>
            {LABELS[step]}
          </li>
        ))}
      </ol>
      {order.can_cancel ? (
        <button type="button" onClick={cancel}>
          Cancel order
        </button>
      ) : null}
      {error ? <p className="muted">{error}</p> : null}
    </section>
  );
}
