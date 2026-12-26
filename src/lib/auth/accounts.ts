import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "@/db/client";
import { upsertProfile } from "@/db/repositories/profile-repository";
import { users } from "@/db/schema";
import type { UserProfile } from "@/domain/catalog";
import { CITY_CENTROIDS } from "@/domain/config";
import type { EvalTokenInput, ProfileInput } from "@/domain/contracts/inputs";
import { DomainError } from "@/domain/errors";
import { hashPassword, verifyPassword } from "./passwords";
import { issueApiToken } from "./tokens";

export const credentialsInput = z.object({
  email: z.email().max(254).transform((email) => email.trim().toLowerCase()),
  password: z.string().min(8, "Use at least 8 characters").max(200),
});

export type Credentials = z.infer<typeof credentialsInput>;

export const EVAL_TOKEN_TTL_SECONDS = 24 * 3600;

let dummyHash: Promise<string> | undefined;

function equaliseTiming(password: string): Promise<boolean> {
  dummyHash ??= hashPassword("timing-equaliser-password");
  return dummyHash.then((value) => verifyPassword(value, password));
}

export async function signUp(db: Database, credentials: Credentials): Promise<{ userId: string }> {
  const passwordHash = await hashPassword(credentials.password);
  const [row] = await db.insert(users).values({ email: credentials.email, passwordHash }).onConflictDoNothing({ target: users.email }).returning({ id: users.id });
  if (!row) throw new DomainError("CONFLICT", "An account with this email already exists. Log in instead.");
  return { userId: row.id };
}

export async function logIn(db: Database, credentials: Credentials): Promise<{ userId: string }> {
  const [row] = await db.select({ id: users.id, passwordHash: users.passwordHash }).from(users).where(eq(users.email, credentials.email));
  if (!row?.passwordHash) {
    await equaliseTiming(credentials.password);
    throw new DomainError("UNAUTHENTICATED", "Email or password is incorrect.");
  }
  if (!(await verifyPassword(row.passwordHash, credentials.password))) throw new DomainError("UNAUTHENTICATED", "Email or password is incorrect.");
  return { userId: row.id };
}

export function profileFromInput(input: ProfileInput, current: UserProfile | null): UserProfile {
  const centroid = CITY_CENTROIDS[input.city];
  const cityChanged = current !== null && current.city !== input.city;
  const keepCurrentLocation = current !== null && !cityChanged;
  return {
    diet: input.diet,
    allergens: [...new Set(input.allergens)].sort(),
    city: input.city,
    addressLine: input.address_line === undefined ? (keepCurrentLocation ? current.addressLine : null) : input.address_line,
    lat: input.lat ?? (keepCurrentLocation ? current.lat : centroid.lat),
    lng: input.lng ?? (keepCurrentLocation ? current.lng : centroid.lng),
    defaultBudget: input.default_budget === undefined ? (current?.defaultBudget ?? null) : input.default_budget,
  };
}

export async function createEvalUser(db: Database, input: EvalTokenInput): Promise<{ userId: string; token: string; expiresAt: Date }> {
  return db.transaction(async (tx) => {
    const [user] = await tx.insert(users).values({ isEval: true }).returning({ id: users.id });
    if (!user) throw new Error("Eval user insert returned no row");
    const centroid = CITY_CENTROIDS[input.city];
    await upsertProfile(tx, user.id, {
      diet: input.diet,
      allergens: [...new Set(input.allergens)].sort(),
      city: input.city,
      addressLine: `${input.city} city centre`,
      lat: centroid.lat,
      lng: centroid.lng,
      defaultBudget: input.budget,
    });
    const issued = await issueApiToken(tx, user.id, "eval", EVAL_TOKEN_TTL_SECONDS);
    return { userId: user.id, token: issued.token, expiresAt: issued.expiresAt };
  });
}
