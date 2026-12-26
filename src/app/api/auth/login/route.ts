import { eq } from "drizzle-orm";
import { profiles } from "@/db/schema";
import { credentialsInput, logIn } from "@/lib/auth/accounts";
import { sessionCookie } from "@/lib/auth/request-auth";
import { createSession } from "@/lib/auth/tokens";
import { parseWith, readJson } from "@/lib/http";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { publicRoute } from "@/lib/route";

export const POST = publicRoute({ rateLimit: RATE_LIMITS.login }, async ({ request, db }) => {
  const credentials = parseWith(credentialsInput, await readJson(request));
  const { userId } = await logIn(db, credentials);
  const session = await createSession(db, userId);
  const [profile] = await db.select({ userId: profiles.userId }).from(profiles).where(eq(profiles.userId, userId));
  return Response.json({ user: { id: userId, email: credentials.email }, has_profile: Boolean(profile) }, { headers: { "set-cookie": sessionCookie(session.token, session.expiresAt) } });
});
