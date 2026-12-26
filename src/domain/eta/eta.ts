import type { GeoPoint } from "../catalog";
import { DELIVERY } from "../config";

const EARTH_RADIUS_KM = 6371;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function haversineKm(from: GeoPoint, to: GeoPoint): number {
  const deltaLat = toRadians(to.lat - from.lat);
  const deltaLng = toRadians(to.lng - from.lng);
  const a = Math.sin(deltaLat / 2) ** 2 + Math.cos(toRadians(from.lat)) * Math.cos(toRadians(to.lat)) * Math.sin(deltaLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
}

export function travelMinutes(restaurant: GeoPoint, user: GeoPoint): number {
  const distanceKm = haversineKm(restaurant, user) * DELIVERY.roadFactor;
  return Math.ceil((distanceKm / DELIVERY.averageSpeedKmh) * 60);
}

export function etaMinutes(restaurant: GeoPoint, user: GeoPoint, prepMinutes: readonly number[]): number {
  const longestPrep = prepMinutes.length === 0 ? 0 : Math.max(...prepMinutes);
  return longestPrep + travelMinutes(restaurant, user);
}
