import { assertSameOrigin, clearedSessionCookie, readCookie } from "@/lib/auth/request-auth";
import { deleteSession, SESSION_COOKIE } from "@/lib/auth/tokens";
import { publicRoute } from "@/lib/route";

export const POST = publicRoute({}, async ({ request, db }) => {
  const token = readCookie(request, SESSION_COOKIE);
  if (token) {
    assertSameOrigin(request);
    await deleteSession(db, token);
  }
  return Response.json({ ok: true }, { headers: { "set-cookie": clearedSessionCookie() } });
});
