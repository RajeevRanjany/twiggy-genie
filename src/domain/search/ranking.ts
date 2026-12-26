import type { Dish } from "../catalog";
import { TASTE } from "../config";

export interface DishFilters {
  maxPrice?: number | undefined;
  minSpice?: number | undefined;
  maxSpice?: number | undefined;
  query?: string | undefined;
}

export function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function queryTokens(query: string | undefined): string[] {
  if (!query) return [];
  return normalizeText(query)
    .split(" ")
    .filter((token) => token.length > 1);
}

export function textMatches(haystack: string, tokens: readonly string[]): boolean {
  if (tokens.length === 0) return true;
  const normalized = normalizeText(haystack);
  return tokens.every((token) => normalized.includes(token));
}

export function dishMatchesFilters(dish: Pick<Dish, "price" | "spiceLevel" | "name">, filters: DishFilters, restaurantText = ""): boolean {
  if (filters.maxPrice !== undefined && dish.price > filters.maxPrice) return false;
  if (filters.minSpice !== undefined && dish.spiceLevel < filters.minSpice) return false;
  if (filters.maxSpice !== undefined && dish.spiceLevel > filters.maxSpice) return false;
  return textMatches(`${dish.name} ${restaurantText}`, queryTokens(filters.query));
}

export function isSpicy(dish: Pick<Dish, "spiceLevel">): boolean {
  return dish.spiceLevel >= TASTE.spicyMinLevel;
}

export interface RankableOption {
  constraintFit: number;
  rating: number;
  etaMinutes: number;
  price: number;
}

export function compareOptions(a: RankableOption, b: RankableOption): number {
  return b.constraintFit - a.constraintFit || b.rating - a.rating || a.etaMinutes - b.etaMinutes || a.price - b.price;
}
