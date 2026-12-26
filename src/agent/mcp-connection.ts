import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface McpCallOutcome {
  ok: boolean;
  structured: Record<string, unknown> | null;
  summary: string;
  error: { code: string; message: string; next_step?: string } | null;
}

export interface GenieMcp {
  call(name: string, args: Record<string, unknown>): Promise<McpCallOutcome>;
  close(): Promise<void>;
}

export interface McpConnectionOptions {
  url: URL;
  token: string;
  fetch?: FetchLike;
}

function firstText(content: unknown): string {
  if (!Array.isArray(content)) return "";
  const block = content.find((item): item is { type: string; text: string } => typeof item === "object" && item !== null && (item as { type?: unknown }).type === "text");
  return block?.text ?? "";
}

function parseError(text: string): McpCallOutcome["error"] {
  try {
    const parsed = JSON.parse(text) as { error?: { code?: string; message?: string; next_step?: string } };
    if (parsed.error?.code) return { code: parsed.error.code, message: parsed.error.message ?? "", ...(parsed.error.next_step ? { next_step: parsed.error.next_step } : {}) };
  } catch {
    return { code: "TOOL_ERROR", message: text.slice(0, 300) };
  }
  return { code: "TOOL_ERROR", message: text.slice(0, 300) };
}

export async function connectGenieMcp(options: McpConnectionOptions): Promise<GenieMcp> {
  const client = new Client({ name: "genie", version: "1.0.0" }, { versionNegotiation: { mode: "auto" } });
  const transport = new StreamableHTTPClientTransport(options.url, {
    requestInit: { headers: { authorization: `Bearer ${options.token}` } },
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
  await client.connect(transport);
  return {
    async call(name, args) {
      const result = await client.callTool({ name, arguments: args });
      const text = firstText(result.content);
      if (result.isError) return { ok: false, structured: null, summary: text, error: parseError(text) };
      const structured = (result.structuredContent ?? null) as Record<string, unknown> | null;
      return { ok: true, structured, summary: text.split("\n")[0] ?? "", error: null };
    },
    close: () => client.close(),
  };
}
