import { z } from "zod";
import { allergenSchema, citySchema, dishIdSchema, restaurantIdSchema, vegTypeSchema } from "./types";

export const datasetRestaurantSchema = z.object({
  id: restaurantIdSchema,
  name: z.string().min(1),
  city: citySchema,
  cuisine: z.string().min(1),
  description: z.string(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  rating: z.number().min(0).max(5),
  open_hours: z.string().regex(/^\d{2}:\d{2}-\d{2}:\d{2}$/),
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4),
});

export const datasetDishSchema = z.object({
  id: dishIdSchema,
  restaurant_id: restaurantIdSchema,
  name: z.string().min(1),
  veg_type: vegTypeSchema,
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(allergenSchema),
  price: z.number().int().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().min(0).max(5),
});

export type DatasetRestaurant = z.infer<typeof datasetRestaurantSchema>;
export type DatasetDish = z.infer<typeof datasetDishSchema>;
