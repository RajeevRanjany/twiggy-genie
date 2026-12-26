import type { City } from "./types";

export const DELIVERY = {
  roadFactor: 1.3,
  averageSpeedKmh: 22,
  feeRupees: 0,
  taxRupees: 0,
} as const;

export const CITY_CENTROIDS: Record<City, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.96801, lng: 77.5871 },
  Mumbai: { lat: 19.05897, lng: 72.87822 },
  Delhi: { lat: 28.62248, lng: 77.21457 },
  Hyderabad: { lat: 17.38923, lng: 78.48036 },
  Chennai: { lat: 13.06893, lng: 80.27467 },
  Pune: { lat: 18.51159, lng: 73.87447 },
};

export const ORDER_RULES = {
  highValueThresholdRupees: 2000,
  confirmationTtlSeconds: 300,
  minQuantity: 1,
  maxQuantity: 50,
} as const;

export const SIMULATOR_OFFSETS_SECONDS = {
  ACCEPTED: 15,
  PREPARING: 30,
  OUT_FOR_DELIVERY: 90,
  DELIVERED: 180,
} as const;

export const CANCELLABLE_STATUSES = ["PLACED", "ACCEPTED"] as const;

export const TASTE = {
  spicyMinLevel: 3,
  lightMaxSpice: 2,
} as const;

export const OPEN_HOURS_TIME_ZONE = "Asia/Kolkata";
