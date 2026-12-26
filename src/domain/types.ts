import { z } from "zod";

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export const ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"] as const;
export const VEG_TYPES = ["veg", "egg", "nonveg"] as const;
export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
export const PLANS = ["free", "pro"] as const;
export const ORDER_STATUSES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"] as const;
export const OPEN_HOURS = ["10:00-23:00", "18:00-02:00"] as const;

export const dietSchema = z.enum(DIETS);
export const allergenSchema = z.enum(ALLERGENS);
export const vegTypeSchema = z.enum(VEG_TYPES);
export const citySchema = z.enum(CITIES);
export const planSchema = z.enum(PLANS);
export const orderStatusSchema = z.enum(ORDER_STATUSES);

export type Diet = z.infer<typeof dietSchema>;
export type Allergen = z.infer<typeof allergenSchema>;
export type VegType = z.infer<typeof vegTypeSchema>;
export type City = z.infer<typeof citySchema>;
export type Plan = z.infer<typeof planSchema>;
export type OrderStatus = z.infer<typeof orderStatusSchema>;

export const restaurantIdSchema = z.string().regex(/^R\d{3}$/, "Restaurant ids look like R001");
export const dishIdSchema = z.string().regex(/^D\d{4}$/, "Dish ids look like D0001");
