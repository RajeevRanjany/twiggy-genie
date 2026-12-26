"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Nav } from "@/components/ui/Nav";
import { api } from "@/lib/client/api";
import { useSession } from "@/lib/client/use-session";

interface TokenRow {
  id: string;
  label: string;
  expires_at: string;
  revoked_at: string | null;
  last_used_at: string | null;
}

export default function ConnectPage() {
  const session = useSession();
  const [tokens, setTokens] = useState<TokenRow[]>([]);
  const [label, setLabel] = useState("Claude");
  const [created, setCreated] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    api<{ tokens: TokenRow[] }>("/api/tokens")
      .then((result) => setTokens(result.tokens))
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Could not load tokens."));
  }, []);

  useEffect(() => {
    if (!session) return;
    refresh();
  }, [session, refresh]);

  async function create(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      const result = await api<{ token: string }>("/api/tokens", { method: "POST", body: JSON.stringify({ label, expires_in_days: 30 }) });
      setCreated(result.token);
      refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create a token.");
    }
  }

  async function revoke(id: string) {
    await api(`/api/tokens?id=${id}`, { method: "DELETE" }).catch(() => undefined);
    refresh();
  }

  if (!session) {
    return (
      <>
        <Nav />
        <main className="narrow">
          <p className="muted">Loading…</p>
        </main>
      </>
    );
  }

  const origin = window.location.origin;
  const config = JSON.stringify(
    { mcpServers: { twiggy: { command: "npx", args: ["-y", "mcp-remote", `${origin}/mcp`, "--header", "Authorization:${AUTH_HEADER}"], env: { AUTH_HEADER: `Bearer ${created ?? "YOUR_TOKEN"}` } } } },
    null,
    2,
  );

  return (
    <>
      <Nav />
      <main className="narrow">
        <h1>Connect an assistant</h1>
        <p className="muted">
          Use Twiggy from Claude, Cursor or any MCP client. The server URL is <code>{origin}/mcp</code> and it needs a bearer token.
        </p>
        <form className="form inline" onSubmit={create}>
          <label>
            Token name
            <input value={label} onChange={(event) => setLabel(event.target.value)} maxLength={60} required />
          </label>
          <button type="submit" className="primary">
            Create token
          </button>
        </form>
        {created ? (
          <div className="notice" role="status">
            <p>Copy this token now. It will not be shown again.</p>
            <code className="secret">{created}</code>
            <button type="button" onClick={() => void navigator.clipboard.writeText(created)}>
              Copy token
            </button>
          </div>
        ) : null}
        {error ? <p className="warning">{error}</p> : null}
        <h2>Client config</h2>
        <p className="muted">Claude custom connectors: add the URL and put the token in the Authorization request header. For clients that only run local servers:</p>
        <pre className="code">{config}</pre>
        <button type="button" onClick={() => void navigator.clipboard.writeText(config)}>
          Copy config
        </button>
        <h2>Your tokens</h2>
        {tokens.length === 0 ? <p className="muted">No tokens yet.</p> : null}
        <ul className="tokens">
          {tokens.map((token) => (
            <li key={token.id}>
              <span>
                <strong>{token.label}</strong>
                <span className="muted">
                  {" "}
                  {token.revoked_at ? "revoked" : `expires ${new Date(token.expires_at).toLocaleDateString()}`}
                  {token.last_used_at ? `, last used ${new Date(token.last_used_at).toLocaleString()}` : ""}
                </span>
              </span>
              {!token.revoked_at ? (
                <button type="button" onClick={() => void revoke(token.id)}>
                  Revoke
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
