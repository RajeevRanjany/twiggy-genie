import { eq } from "drizzle-orm";
import { profiles, users } from "@/db/schema";
import { authenticateRequest } from "@/lib/auth/request-auth";
import { publicRoute } from "@/lib/route";

export const GET = publicRoute({}, async ({ request, db }) => {
  const auth = await authenticateRequest(db, request);
  if (!auth) return { user: null };
  const [row] = await db
    .select({ id: users.id, email: users.email, plan: users.plan, profileUserId: profiles.userId })
    .from(users)
    .leftJoin(profiles, eq(profiles.userId, users.id))
    .where(eq(users.id, auth.userId));
  return { user: row ? { id: row.id, email: row.email, plan: row.plan } : null, has_profile: Boolean(row?.profileUserId) };
});
