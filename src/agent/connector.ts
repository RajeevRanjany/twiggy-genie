import type { Database } from "@/db/client";
import { deleteApiToken, issueApiToken } from "@/lib/auth/tokens";
import { connectGenieMcp, type FetchLike, type GenieMcp } from "./mcp-connection";

export const GENIE_TOKEN_LABEL = "genie";
const GENIE_TOKEN_TTL_SECONDS = 600;

export function genieMcpConnector(db: Database, userId: string, mcpUrl: URL, fetchImpl?: FetchLike): () => Promise<GenieMcp> {
  return async () => {
    const issued = await issueApiToken(db, userId, GENIE_TOKEN_LABEL, GENIE_TOKEN_TTL_SECONDS);
    try {
      const mcp = await connectGenieMcp({ url: mcpUrl, token: issued.token, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
      return {
        call: (name, args) => mcp.call(name, args),
        close: async () => {
          await mcp.close().catch(() => undefined);
          await deleteApiToken(db, userId, issued.id);
        },
      };
    } catch (error) {
      await deleteApiToken(db, userId, issued.id);
      throw error;
    }
  };
}
