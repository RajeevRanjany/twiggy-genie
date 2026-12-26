import { z } from "zod";
import { allergenSchema, dietSchema, orderStatusSchema, vegTypeSchema } from "../types";

export const checkedAgainstSchema = z.object({
  diet: dietSchema,
  allergens: z.array(allergenSchema),
  note: z.string(),
});

export const restaurantSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  rating: z.number(),
  is_open: z.boolean(),
  price_band: z.number().int(),
  eta_minutes: z.number().int(),
});

export const matchingDishSchema = z.object({
  id: z.string(),
  name: z.string(),
  veg_type: vegTypeSchema,
  spice_level: z.number().int(),
  allergens: z.array(allergenSchema),
  price: z.number().int(),
  rating: z.number(),
  eta_minutes: z.number().int(),
});

export const searchResultSchema = z.object({
  restaurants: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      cuisine: z.string(),
      rating: z.number(),
      is_open: z.boolean(),
      eta_minutes: z.number().int(),
      matching_dishes: z.array(matchingDishSchema),
    }),
  ),
  total_matches: z.number().int(),
  checked_against: checkedAgainstSchema,
});

export const menuDishSchema = z.object({
  id: z.string(),
  name: z.string(),
  veg_type: vegTypeSchema,
  jain_friendly: z.boolean(),
  spice_level: z.number().int(),
  allergens: z.array(allergenSchema),
  price: z.number().int(),
  prep_minutes: z.number().int(),
  rating: z.number(),
  allowed: z.boolean(),
  blocked_reasons: z.array(z.string()),
});

export const menuSchema = z.object({
  restaurant: restaurantSummarySchema,
  dishes: z.array(menuDishSchema),
  checked_against: checkedAgainstSchema,
});

export const warningSchema = z.object({
  code: z.enum(["over_budget", "high_value", "session_budget_exceeded", "item_blocked", "restaurant_closed", "eta_exceeded"]),
  message: z.string(),
});

export const cartItemSchema = z.object({
  dish_id: z.string(),
  name: z.string(),
  unit_price: z.number().int(),
  quantity: z.number().int(),
  line_total: z.number().int(),
  veg_type: vegTypeSchema,
  spice_level: z.number().int(),
  allergens: z.array(allergenSchema),
  allowed: z.boolean(),
  blocked_reasons: z.array(z.string()),
});

export const cartSchema = z.object({
  restaurant: z.object({ id: z.string(), name: z.string(), is_open: z.boolean() }).nullable(),
  items: z.array(cartItemSchema),
  total: z.number().int(),
  eta_minutes: z.number().int().nullable(),
  warnings: z.array(warningSchema),
  version: z.number().int(),
});

export const addressSchema = z.object({
  line: z.string(),
  city: z.string(),
});

export const previewSchema = z.object({
  confirmation_id: z.string(),
  expires_at: z.string(),
  restaurant: z.object({ id: z.string(), name: z.string() }),
  items: z.array(z.object({ dish_id: z.string(), name: z.string(), unit_price: z.number().int(), quantity: z.number().int(), line_total: z.number().int() })),
  total: z.number().int(),
  eta_minutes: z.number().int(),
  address: addressSchema,
  over_budget: z.boolean(),
  requires_high_value_confirmation: z.boolean(),
  warnings: z.array(warningSchema),
  checked_against: checkedAgainstSchema,
});

export const placedOrderSchema = z.object({
  order_id: z.string(),
  status: orderStatusSchema,
  total: z.number().int(),
  eta_minutes: z.number().int(),
});

export const timelineEntrySchema = z.object({ status: orderStatusSchema, at: z.string() });

export const orderSchema = z.object({
  order_id: z.string(),
  status: orderStatusSchema,
  restaurant: z.object({ id: z.string(), name: z.string() }),
  items: z.array(z.object({ dish_id: z.string(), name: z.string(), unit_price: z.number().int(), quantity: z.number().int() })),
  total: z.number().int(),
  address: addressSchema,
  placed_at: z.string(),
  eta_minutes: z.number().int(),
  timeline: z.array(timelineEntrySchema),
  can_cancel: z.boolean(),
});

export const trackSchema = z.object({
  order_id: z.string(),
  status: orderStatusSchema,
  timeline: z.array(timelineEntrySchema),
  eta_minutes: z.number().int(),
  restaurant: z.object({ id: z.string(), name: z.string() }),
  total: z.number().int(),
});

export const cancelSchema = z.object({ order_id: z.string(), status: orderStatusSchema });

export type CheckedAgainst = z.infer<typeof checkedAgainstSchema>;
export type RestaurantSummary = z.infer<typeof restaurantSummarySchema>;
export type SearchResult = z.infer<typeof searchResultSchema>;
export type MenuView = z.infer<typeof menuSchema>;
export type CartWarningView = z.infer<typeof warningSchema>;
export type CartView = z.infer<typeof cartSchema>;
export type PreviewView = z.infer<typeof previewSchema>;
export type PlacedOrderView = z.infer<typeof placedOrderSchema>;
export type OrderView = z.infer<typeof orderSchema>;
export type TrackView = z.infer<typeof trackSchema>;
export type CancelView = z.infer<typeof cancelSchema>;
export type AddressView = z.infer<typeof addressSchema>;
