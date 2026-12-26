"use client";

import type { CartView } from "@/domain/contracts/outputs";
import { api } from "@/lib/client/api";
import { useState } from "react";

interface Props {
  cart: CartView | null;
  onChange: (cart: CartView) => void;
  onPreview: () => void;
}

export function CartPanel({ cart, onChange, onPreview }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function setQuantity(dishId: string, quantity: number) {
    setBusy(true);
    setError(null);
    try {
      onChange(await api<CartView>("/api/cart", { method: "POST", body: JSON.stringify({ dish_id: dishId, quantity, mode: "set" }) }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update the cart.");
    } finally {
      setBusy(false);
    }
  }

  if (!cart) return <aside className="cart" aria-label="Cart"><p className="muted">Loading cart…</p></aside>;
  return (
    <aside className="cart" aria-label="Cart">
      <h2>Cart</h2>
      {cart.items.length === 0 ? (
        <p className="muted">Your cart is empty. Ask Genie for something tasty.</p>
      ) : (
        <>
          <p className="muted">{cart.restaurant?.name}</p>
          <ul>
            {cart.items.map((item) => (
              <li key={item.dish_id}>
                <div>
                  <span>{item.name}</span>
                  <span className="muted"> ₹{item.unit_price}</span>
                  {!item.allowed ? <span className="warning"> {item.blocked_reasons.join(", ")}</span> : null}
                </div>
                <div className="qty" role="group" aria-label={`Quantity of ${item.name}`}>
                  <button type="button" disabled={busy} onClick={() => setQuantity(item.dish_id, item.quantity - 1)} aria-label={`Remove one ${item.name}`}>
                    −
                  </button>
                  <span aria-live="polite">{item.quantity}</span>
                  <button type="button" disabled={busy || item.quantity >= 50} onClick={() => setQuantity(item.dish_id, item.quantity + 1)} aria-label={`Add one ${item.name}`}>
                    +
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <div className="preview-total">
            <span>Total</span>
            <strong>₹{cart.total}</strong>
          </div>
          {cart.eta_minutes !== null ? <p className="muted">About {cart.eta_minutes} min</p> : null}
          {cart.warnings.map((warning) => (
            <p key={`${warning.code}-${warning.message}`} className="warning">
              {warning.message}
            </p>
          ))}
          <button type="button" className="primary" onClick={onPreview} disabled={busy}>
            Review order
          </button>
        </>
      )}
      {error ? <p className="warning" role="alert">{error}</p> : null}
    </aside>
  );
}
