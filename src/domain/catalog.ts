import type { Allergen, City, Diet, VegType } from "./types";

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
}

export interface Dish {
  id: string;
  restaurantId: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: Allergen[];
  price: number;
  prepMinutes: number;
  rating: number;
}

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface SafetyProfile {
  diet: Diet;
  allergens: Allergen[];
}

export interface UserProfile extends SafetyProfile {
  city: City;
  addressLine: string | null;
  lat: number;
  lng: number;
  defaultBudget: number | null;
}
