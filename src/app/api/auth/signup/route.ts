import { credentialsInput, signUp } from "@/lib/auth/accounts";
import { sessionCookie } from "@/lib/auth/request-auth";
import { createSession } from "@/lib/auth/tokens";
import { parseWith, readJson } from "@/lib/http";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { publicRoute } from "@/lib/route";

export const POST = publicRoute({ rateLimit: RATE_LIMITS.signup }, async ({ request, db }) => {
  const credentials = parseWith(credentialsInput, await readJson(request));
  const { userId } = await signUp(db, credentials);
  const session = await createSession(db, userId);
  return Response.json({ user: { id: userId, email: credentials.email }, has_profile: false }, { status: 201, headers: { "set-cookie": sessionCookie(session.token, session.expiresAt) } });
});
