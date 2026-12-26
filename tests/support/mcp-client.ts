import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { handleMcpRequest } from "@/mcp/handler";

export const MCP_URL = "http://localhost:3000/mcp";

function inProcessFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const request = input instanceof Request ? input : new Request(input, init);
  return handleMcpRequest(request);
}

export interface ConnectedClient {
  client: Client;
  close: () => Promise<void>;
}

export async function connectMcp(token: string, mode: "legacy" | "auto" = "legacy"): Promise<ConnectedClient> {
  const client = new Client({ name: "twiggy-tests", version: "1.0.0" }, { versionNegotiation: { mode } });
  const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
    fetch: inProcessFetch,
  });
  await client.connect(transport);
  return { client, close: () => client.close() };
}

export function structured<T>(result: { structuredContent?: unknown }): T {
  return result.structuredContent as T;
}

export function errorCodeOf(result: { isError?: boolean; content?: unknown }): string | null {
  if (!result.isError) return null;
  const content = result.content as { type: string; text?: string }[];
  const text = content.find((block) => block.type === "text")?.text ?? "{}";
  return (JSON.parse(text) as { error?: { code?: string } }).error?.code ?? null;
}
