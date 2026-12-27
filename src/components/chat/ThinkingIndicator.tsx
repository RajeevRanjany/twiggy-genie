"use client";

export function ThinkingIndicator({ status }: { status: string }) {
  return (
    <div className="thinking" role="status" aria-live="polite">
      <span className="shimmer-text">{status}</span>
      <div className="skeleton" aria-hidden="true">
        <span className="skeleton-line" />
        <span className="skeleton-line short" />
      </div>
    </div>
  );
}
