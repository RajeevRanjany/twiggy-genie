import { isExplicitConfirmation, isExplicitDecline } from "./parser";

export type UserAction = "confirm" | "cancel" | "usual" | "preview" | null;

export interface PendingPreview {
  confirmationHash: string;
  requiresHighValue: boolean;
  highValueAcknowledged: boolean;
}

export type GateDecision =
  | { kind: "place"; confirmHighValue: boolean }
  | { kind: "ask_high_value_again" }
  | { kind: "decline" }
  | { kind: "agent"; discardPending: boolean };

export function decideGate(pending: PendingPreview | null, message: string, action: UserAction): GateDecision {
  if (!pending) return { kind: "agent", discardPending: false };
  const confirmed = action === "confirm" || (action === null && isExplicitConfirmation(message));
  const declined = action === "cancel" || (action === null && isExplicitDecline(message));
  if (confirmed) {
    if (pending.requiresHighValue && !pending.highValueAcknowledged) return { kind: "ask_high_value_again" };
    return { kind: "place", confirmHighValue: pending.requiresHighValue };
  }
  if (declined) return { kind: "decline" };
  return { kind: "agent", discardPending: true };
}
