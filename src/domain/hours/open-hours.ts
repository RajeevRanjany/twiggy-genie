import type { Restaurant } from "../catalog";
import { OPEN_HOURS_TIME_ZONE } from "../config";
import { DomainError } from "../errors";

function parseClock(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  if (hours === undefined || minutes === undefined || Number.isNaN(hours) || Number.isNaN(minutes)) {
    throw new Error(`Invalid clock value: ${value}`);
  }
  return hours * 60 + minutes;
}

export function minutesSinceMidnightIn(timeZone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? "0");
  return hour * 60 + minute;
}

export function isWithinOpenHours(openHours: string, at: Date, timeZone: string = OPEN_HOURS_TIME_ZONE): boolean {
  const [openText, closeText] = openHours.split("-");
  if (!openText || !closeText) throw new Error(`Invalid open hours: ${openHours}`);
  const open = parseClock(openText);
  const close = parseClock(closeText);
  const now = minutesSinceMidnightIn(timeZone, at);
  if (open === close) return true;
  if (open < close) return now >= open && now < close;
  return now >= open || now < close;
}

export interface OrderabilityOptions {
  now: Date;
  enforceOpenHours: boolean;
}

export function isRestaurantOrderable(restaurant: Pick<Restaurant, "isOpen" | "openHours">, options: OrderabilityOptions): boolean {
  if (!restaurant.isOpen) return false;
  if (!options.enforceOpenHours) return true;
  return isWithinOpenHours(restaurant.openHours, options.now);
}

export function assertRestaurantOrderable(restaurant: Pick<Restaurant, "id" | "name" | "isOpen" | "openHours">, options: OrderabilityOptions): void {
  if (!restaurant.isOpen) {
    throw new DomainError("RESTAURANT_CLOSED", `${restaurant.name} (${restaurant.id}) is closed and cannot take orders.`, { restaurant_id: restaurant.id });
  }
  if (options.enforceOpenHours && !isWithinOpenHours(restaurant.openHours, options.now)) {
    throw new DomainError("RESTAURANT_CLOSED", `${restaurant.name} (${restaurant.id}) is outside its opening hours (${restaurant.openHours} IST).`, {
      restaurant_id: restaurant.id,
      open_hours: restaurant.openHours,
    });
  }
}
