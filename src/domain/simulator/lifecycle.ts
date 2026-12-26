import { CANCELLABLE_STATUSES, SIMULATOR_OFFSETS_SECONDS } from "../config";
import { DomainError } from "../errors";
import type { OrderStatus } from "../types";

export const PROGRESS_STATUSES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const satisfies readonly OrderStatus[];

export interface TimelineEntry {
  status: OrderStatus;
  at: Date;
}

export interface LifecycleInput {
  placedAt: Date;
  cancelledAt: Date | null;
  now: Date;
  simSpeed: number;
}

function offsetSeconds(status: (typeof PROGRESS_STATUSES)[number]): number {
  return status === "PLACED" ? 0 : SIMULATOR_OFFSETS_SECONDS[status];
}

function statusTime(placedAt: Date, status: (typeof PROGRESS_STATUSES)[number], simSpeed: number): Date {
  return new Date(placedAt.getTime() + (offsetSeconds(status) * 1000) / simSpeed);
}

export function deriveTimeline(input: LifecycleInput): TimelineEntry[] {
  const horizon = input.cancelledAt && input.cancelledAt < input.now ? input.cancelledAt : input.now;
  const entries: TimelineEntry[] = PROGRESS_STATUSES.map((status) => ({ status, at: statusTime(input.placedAt, status, input.simSpeed) })).filter(
    (entry) => entry.at.getTime() <= horizon.getTime(),
  );
  if (input.cancelledAt && input.cancelledAt.getTime() <= input.now.getTime()) {
    entries.push({ status: "CANCELLED", at: input.cancelledAt });
  }
  return entries;
}

export function deriveStatus(input: LifecycleInput): OrderStatus {
  return deriveTimeline(input).at(-1)?.status ?? "PLACED";
}

export function nextStatusAt(input: LifecycleInput): Date | null {
  if (input.cancelledAt) return null;
  const upcoming = PROGRESS_STATUSES.map((status) => statusTime(input.placedAt, status, input.simSpeed)).find((at) => at.getTime() > input.now.getTime());
  return upcoming ?? null;
}

export function canCancel(status: OrderStatus): boolean {
  return (CANCELLABLE_STATUSES as readonly OrderStatus[]).includes(status);
}

export function assertCancellable(status: OrderStatus): void {
  if (!canCancel(status)) {
    throw new DomainError("CANNOT_CANCEL", `Orders can only be cancelled while PLACED or ACCEPTED. This order is ${status}.`, { status });
  }
}

export function remainingEtaMinutes(etaMinutes: number, placedAt: Date, now: Date, status: OrderStatus): number {
  if (status === "DELIVERED" || status === "CANCELLED") return 0;
  const elapsedMinutes = Math.floor((now.getTime() - placedAt.getTime()) / 60000);
  return Math.max(1, etaMinutes - elapsedMinutes);
}
