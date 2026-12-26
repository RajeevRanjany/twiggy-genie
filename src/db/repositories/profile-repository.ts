import { eq } from "drizzle-orm";
import type { UserProfile } from "@/domain/catalog";
import type { ProfileRepository } from "@/domain/ports";
import { citySchema, type Allergen } from "@/domain/types";
import type { Executor } from "../executor";
import { profiles } from "../schema";

type ProfileRow = typeof profiles.$inferSelect;

export function toUserProfile(row: ProfileRow): UserProfile {
  return {
    diet: row.diet,
    allergens: row.allergens as Allergen[],
    city: citySchema.parse(row.city),
    addressLine: row.addressLine,
    lat: row.lat,
    lng: row.lng,
    defaultBudget: row.defaultBudget,
  };
}

export function createProfileRepository(db: Executor): ProfileRepository {
  return {
    async find(userId) {
      const [row] = await db.select().from(profiles).where(eq(profiles.userId, userId));
      return row ? toUserProfile(row) : null;
    },
  };
}

export async function upsertProfile(db: Executor, userId: string, profile: UserProfile): Promise<UserProfile> {
  const values = {
    diet: profile.diet,
    allergens: profile.allergens,
    city: profile.city,
    addressLine: profile.addressLine,
    lat: profile.lat,
    lng: profile.lng,
    defaultBudget: profile.defaultBudget,
  };
  const [row] = await db
    .insert(profiles)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: profiles.userId, set: values })
    .returning();
  if (!row) throw new Error("Profile upsert returned no row");
  return toUserProfile(row);
}
