import type { UserProfile } from "./catalog";
import type { CheckedAgainst } from "./contracts/outputs";
import { DomainError } from "./errors";
import type { AddressSnapshot, ProfileRepository, ServiceContext } from "./ports";
import { effectiveAllergens } from "./safety/dish-safety";
import { EMPTY_CONSTRAINTS } from "./safety/constraints";

export async function requireProfile(profiles: ProfileRepository, userId: string): Promise<UserProfile> {
  const profile = await profiles.find(userId);
  if (!profile) throw new DomainError("VALIDATION_ERROR", "Set up your profile (diet, allergies, city) before ordering.", { field: "profile" });
  return profile;
}

export function checkedAgainst(profile: UserProfile, context: ServiceContext): CheckedAgainst {
  const allergens = effectiveAllergens(profile, context.constraints ?? EMPTY_CONSTRAINTS);
  const allergyText = allergens.length > 0 ? allergens.join(", ") : "no allergies";
  return { diet: profile.diet, allergens, note: `Checked against your profile: ${profile.diet} diet, ${allergyText}.` };
}

export function addressOf(profile: UserProfile): AddressSnapshot {
  return { line: profile.addressLine ?? `${profile.city} city centre`, city: profile.city, lat: profile.lat, lng: profile.lng };
}
