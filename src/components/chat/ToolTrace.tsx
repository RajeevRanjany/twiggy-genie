"use client";

export interface TraceItem {
  id: string;
  name: string;
  args: unknown;
  ok: boolean | null;
  summary: string;
  durationMs: number | null;
}

export function ToolTrace({ items }: { items: TraceItem[] }) {
  if (items.length === 0) return null;
  return (
    <details className="trace">
      <summary>
        {items.length} tool call{items.length === 1 ? "" : "s"}
      </summary>
      <ol>
        {items.map((item) => (
          <li key={item.id} className={item.ok === false ? "trace-error" : undefined}>
            <div className="trace-head">
              <code>{item.name}</code>
              <span className="muted">{item.ok === null ? "running…" : `${item.durationMs ?? 0} ms`}</span>
            </div>
            <pre className="trace-args">{JSON.stringify(item.args)}</pre>
            {item.summary ? <p className="trace-summary">{item.summary}</p> : null}
          </li>
        ))}
      </ol>
    </details>
  );
}
