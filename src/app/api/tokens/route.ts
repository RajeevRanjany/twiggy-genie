import { z } from "zod";
import { issueApiToken, listApiTokens, revokeApiToken } from "@/lib/auth/tokens";
import { parseWith, readJson } from "@/lib/http";
import { authedRoute } from "@/lib/route";

const createTokenInput = z.object({
  label: z.string().trim().min(1).max(60).default("MCP client"),
  expires_in_days: z.number().int().min(1).max(90).default(30),
});

const revokeTokenInput = z.object({ id: z.uuid() });

export const GET = authedRoute({}, async ({ db, auth }) => {
  const tokens = await listApiTokens(db, auth.userId);
  return {
    tokens: tokens
      .filter((token) => token.label !== "genie")
      .map((token) => ({
        id: token.id,
        label: token.label,
        expires_at: token.expiresAt.toISOString(),
        revoked_at: token.revokedAt?.toISOString() ?? null,
        last_used_at: token.lastUsedAt?.toISOString() ?? null,
        created_at: token.createdAt.toISOString(),
      })),
  };
});

export const POST = authedRoute({}, async ({ request, db, auth }) => {
  const input = parseWith(createTokenInput, await readJson(request));
  const issued = await issueApiToken(db, auth.userId, input.label, input.expires_in_days * 86400);
  return Response.json({ id: issued.id, token: issued.token, label: issued.label, expires_at: issued.expiresAt.toISOString() }, { status: 201 });
});

export const DELETE = authedRoute({}, async ({ request, db, auth }) => {
  const queryId = new URL(request.url).searchParams.get("id");
  const input = parseWith(revokeTokenInput, queryId ? { id: queryId } : await readJson(request));
  await revokeApiToken(db, auth.userId, input.id);
  return { ok: true };
});
