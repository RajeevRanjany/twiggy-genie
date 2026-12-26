import type { Plan } from "@/domain/types";

export interface PlanLimits {
  chatMessagesPerDay: number;
  groupOrders: boolean;
}

export const PLAN_LIMITS: Record<Plan, PlanLimits> = {
  free: { chatMessagesPerDay: 100, groupOrders: false },
  pro: { chatMessagesPerDay: 1000, groupOrders: true },
};
