import { DELIVERY, ORDER_RULES } from "../config";
import { DomainError } from "../errors";

export interface PricedLine {
  unitPrice: number;
  quantity: number;
}

export function itemsSubtotal(lines: readonly PricedLine[]): number {
  return lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
}

export function orderTotal(lines: readonly PricedLine[]): number {
  if (lines.length === 0) return 0;
  return itemsSubtotal(lines) + DELIVERY.feeRupees + DELIVERY.taxRupees;
}

export function requiresHighValueConfirmation(total: number): boolean {
  return total > ORDER_RULES.highValueThresholdRupees;
}

export function isOverBudget(total: number, defaultBudget: number | null | undefined): boolean {
  return defaultBudget !== null && defaultBudget !== undefined && total > defaultBudget;
}

export function assertWithinSessionBudget(total: number, maxTotal: number | undefined): void {
  if (maxTotal !== undefined && total > maxTotal) {
    throw new DomainError("BUDGET_EXCEEDED", `The total of ₹${total} is above the ₹${maxTotal} limit set for this conversation.`, {
      total,
      max_total: maxTotal,
    });
  }
}

export type CartWarning =
  | { code: "over_budget"; message: string; total: number; budget: number }
  | { code: "high_value"; message: string; total: number; threshold: number };

export function budgetWarnings(total: number, defaultBudget: number | null | undefined): CartWarning[] {
  const warnings: CartWarning[] = [];
  if (isOverBudget(total, defaultBudget) && defaultBudget) {
    warnings.push({ code: "over_budget", message: `Total ₹${total} is above your usual budget of ₹${defaultBudget}.`, total, budget: defaultBudget });
  }
  if (requiresHighValueConfirmation(total)) {
    warnings.push({
      code: "high_value",
      message: `Total ₹${total} is above ₹${ORDER_RULES.highValueThresholdRupees}, so an extra confirmation is needed.`,
      total,
      threshold: ORDER_RULES.highValueThresholdRupees,
    });
  }
  return warnings;
}
