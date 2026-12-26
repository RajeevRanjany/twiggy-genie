"use client";

import type { PreviewCard as PreviewData } from "@/agent/events";

interface Props {
  preview: PreviewData;
  active: boolean;
  needsSecondConfirmation: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function PreviewCard({ preview, active, needsSecondConfirmation, onConfirm, onCancel }: Props) {
  return (
    <section className="preview" aria-label="Order preview">
      <header>
        <strong>{preview.restaurant.name}</strong>
        <span className="muted">about {preview.eta_minutes} min</span>
      </header>
      <ul>
        {preview.items.map((item) => (
          <li key={item.dish_id}>
            <span>
              {item.quantity} × {item.name}
            </span>
            <span>₹{item.line_total}</span>
          </li>
        ))}
      </ul>
      <div className="preview-total">
        <span>Total</span>
        <strong>₹{preview.total}</strong>
      </div>
      <p className="muted">Deliver to {preview.address.line}</p>
      {preview.warnings.map((warning) => (
        <p key={warning.code} className="warning" role="alert">
          {warning.message}
        </p>
      ))}
      <p className="checked">✓ {preview.checked_against.note}</p>
      {active ? (
        <div className="preview-actions">
          <button type="button" className="primary" onClick={onConfirm}>
            {needsSecondConfirmation ? "Confirm again" : "Confirm order"}
          </button>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      ) : null}
    </section>
  );
}
