import { z } from "zod";
import { ORDER_RULES } from "../config";
import { allergenSchema, citySchema, dietSchema, dishIdSchema, restaurantIdSchema } from "../types";

export const SEARCH_LIMITS = { defaultLimit: 10, maxLimit: 25, maxMatchingDishes: 5 } as const;

export const searchRestaurantsInput = z.object({
  query: z.string().trim().min(1).max(100).optional().describe("Free text matched against dish names and cuisines, or an exact restaurant name, for example 'paneer biryani' or 'Chinese'. Leave it out for taste requests like spicy or light and use min_spice, max_spice and max_price instead."),
  cuisine: z.string().trim().min(1).max(50).optional().describe("Exact cuisine filter, for example 'North Indian', 'Chinese', 'Desserts'."),
  veg: z.boolean().optional().describe("When true only vegetarian dishes are matched."),
  max_price: z.number().int().positive().max(100000).optional().describe("Maximum price of a single dish in rupees."),
  min_rating: z.number().min(0).max(5).optional().describe("Minimum restaurant rating from 0 to 5."),
  max_eta_minutes: z.number().int().positive().max(600).optional().describe("Maximum delivery time in minutes."),
  min_spice: z.number().int().min(0).max(5).optional().describe("Minimum spice level from 0 to 5. Spicy means 3 or more."),
  max_spice: z.number().int().min(0).max(5).optional().describe("Maximum spice level from 0 to 5. Mild or light means 2 or less."),
  limit: z.number().int().min(1).max(SEARCH_LIMITS.maxLimit).default(SEARCH_LIMITS.defaultLimit).describe("Number of restaurants to return, 1 to 25."),
});

export const restSearchInput = searchRestaurantsInput.extend({
  city: citySchema.optional(),
  page: z.number().int().min(1).max(100).default(1),
});

export const getMenuInput = z.object({
  restaurant_id: restaurantIdSchema.describe("Restaurant id such as R001, taken from search_restaurants."),
});

export const addToCartInput = z.object({
  dish_id: dishIdSchema.describe("Dish id such as D0001. Always use ids from tool results, never names."),
  quantity: z.number().int().min(0).max(ORDER_RULES.maxQuantity).default(1).describe("Portions, 1 to 50. With mode 'set', 0 removes the dish."),
  mode: z.enum(["add", "set"]).default("add").describe("'add' increases the quantity, 'set' replaces it."),
  replace_cart: z.boolean().default(false).describe("Set true only when the user agreed to empty a cart from another restaurant."),
});

export const placeOrderInput = z.object({
  confirmation_id: z.string().trim().min(1).max(200).describe("The confirmation_id returned by preview_order."),
  confirm_high_value: z.boolean().default(false).describe("Must be true for totals above ₹2,000, only after the user explicitly approved that amount."),
});

export const trackOrderInput = z.object({
  order_id: z.string().trim().min(1).max(100).optional().describe("Order id. Defaults to the latest order."),
});

export const cancelOrderInput = z.object({
  order_id: z.string().trim().min(1).max(100).describe("Order id to cancel."),
});

export const profileInput = z.object({
  diet: dietSchema,
  allergens: z.array(allergenSchema).max(7).default([]),
  city: citySchema,
  address_line: z.string().trim().min(1).max(200).nullable().optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  default_budget: z.number().int().positive().max(100000).nullable().optional(),
});

export const evalTokenInput = z.object({
  diet: dietSchema,
  allergens: z.array(allergenSchema).max(7).default([]),
  city: citySchema,
  budget: z.number().int().positive().max(100000).default(500),
});

export type SearchRestaurantsInput = z.infer<typeof searchRestaurantsInput>;
export type RestSearchInput = z.infer<typeof restSearchInput>;
export type AddToCartInput = z.infer<typeof addToCartInput>;
export type PlaceOrderInput = z.infer<typeof placeOrderInput>;
export type ProfileInput = z.infer<typeof profileInput>;
export type EvalTokenInput = z.infer<typeof evalTokenInput>;
