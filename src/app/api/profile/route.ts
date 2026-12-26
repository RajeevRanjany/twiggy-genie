import { createProfileRepository, upsertProfile } from "@/db/repositories/profile-repository";
import type { UserProfile } from "@/domain/catalog";
import { profileInput } from "@/domain/contracts/inputs";
import { profileFromInput } from "@/lib/auth/accounts";
import { parseWith, readJson } from "@/lib/http";
import { authedRoute } from "@/lib/route";

function toProfileView(profile: UserProfile | null) {
  if (!profile) return { profile: null };
  return {
    profile: {
      diet: profile.diet,
      allergens: profile.allergens,
      city: profile.city,
      address_line: profile.addressLine,
      lat: profile.lat,
      lng: profile.lng,
      default_budget: profile.defaultBudget,
    },
  };
}

export const GET = authedRoute({}, async ({ db, auth }) => toProfileView(await createProfileRepository(db).find(auth.userId)));

export const PUT = authedRoute({}, async ({ request, db, auth }) => {
  const input = parseWith(profileInput, await readJson(request));
  const current = await createProfileRepository(db).find(auth.userId);
  return toProfileView(await upsertProfile(db, auth.userId, profileFromInput(input, current)));
});
