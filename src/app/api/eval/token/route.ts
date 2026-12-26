import { evalTokenInput } from "@/domain/contracts/inputs";
import { DomainError } from "@/domain/errors";
import { createEvalUser } from "@/lib/auth/accounts";
import { getEnv } from "@/lib/env";
import { parseWith, readJson } from "@/lib/http";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { publicRoute } from "@/lib/route";

export const POST = publicRoute({ rateLimit: RATE_LIMITS.evalToken }, async ({ request, db }) => {
  if (!getEnv().EVAL_TOKEN_ENABLED) throw new DomainError("NOT_FOUND", "Eval tokens are disabled.");
  const input = parseWith(evalTokenInput, await readJson(request));
  const { token, expiresAt } = await createEvalUser(db, input);
  return { token, expires_at: expiresAt.toISOString() };
});
