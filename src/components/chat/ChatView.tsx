"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { ChatEvent, PreviewCard as PreviewData } from "@/agent/events";
import { CartPanel } from "@/components/cart/CartPanel";
import { OrderTimeline } from "@/components/order/OrderTimeline";
import type { CartView } from "@/domain/contracts/outputs";
import type { UsualSuggestion } from "@/domain/order/usual";
import { api, readNdjson } from "@/lib/client/api";
import { PreviewCard } from "./PreviewCard";
import { ThinkingIndicator } from "./ThinkingIndicator";
import { ToolTrace, type TraceItem } from "./ToolTrace";

type Action = "confirm" | "cancel" | "usual" | "preview";

interface ChatEntry {
  id: string;
  role: "user" | "assistant";
  text: string;
  kind: "text" | "question" | "error";
  trace: TraceItem[];
  preview: { data: PreviewData; needsSecond: boolean } | null;
  orderId: string | null;
  status: string;
}

const SESSION_KEY = "twiggy.chat.session";
const TOOL_STATUS: Record<string, string> = {
  search_restaurants: "Searching restaurants near you…",
  get_menu: "Opening the menu…",
  add_to_cart: "Updating your cart…",
  view_cart: "Checking your cart…",
  preview_order: "Preparing your order preview…",
  track_order: "Checking your order status…",
  cancel_order: "Cancelling your order…",
  set_constraints: "Noting your preferences…",
  ask_user: "Writing a question…",
};
const SUGGESTIONS = ["Something spicy under ₹300 in 30 minutes", "Paneer for two", "A light lunch, no dairy", "kuch teekha 300 ke andar"];

function newEntry(role: ChatEntry["role"], text = ""): ChatEntry {
  return { id: crypto.randomUUID(), role, text, kind: "text", trace: [], preview: null, orderId: null, status: "Connecting to Genie…" };
}

export function ChatView() {
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [cart, setCart] = useState<CartView | null>(null);
  const [usual, setUsual] = useState<UsualSuggestion | null>(null);
  const sessionId = useRef<string | undefined>(undefined);
  const [pending, setPending] = useState<{ entryId: string; needsSecond: boolean } | null>(null);
  const currentAssistantId = useRef<string | null>(null);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const stored = window.localStorage.getItem(SESSION_KEY) ?? undefined;
    sessionId.current = stored;
    api<CartView>("/api/cart").then(setCart).catch(() => undefined);
    api<{ usual: UsualSuggestion | null }>("/api/usual").then((result) => setUsual(result.usual)).catch(() => undefined);
    if (stored) {
      api<{ messages: { role: string; content: string }[] }>(`/api/chat?session_id=${stored}`)
        .then((result) =>
          setEntries(result.messages.filter((message) => message.role === "user" || message.role === "assistant").map((message) => newEntry(message.role as ChatEntry["role"], message.content))),
        )
        .catch(() => window.localStorage.removeItem(SESSION_KEY));
    }
  }, []);

  useEffect(() => {
    listRef.current?.lastElementChild?.scrollIntoView({ block: "end" });
  }, [entries]);

  const updateLast = useCallback((change: (entry: ChatEntry) => ChatEntry) => {
    setEntries((current) => {
      const last = current.at(-1);
      if (!last || last.role !== "assistant") return current;
      return [...current.slice(0, -1), change(last)];
    });
  }, []);

  const handleEvent = useCallback(
    (event: ChatEvent) => {
      switch (event.type) {
        case "session":
          sessionId.current = event.session_id;
          window.localStorage.setItem(SESSION_KEY, event.session_id);
          break;
        case "status":
          updateLast((entry) => ({ ...entry, status: event.text }));
          break;
        case "text":
          updateLast((entry) => ({ ...entry, text: entry.text + event.delta }));
          break;
        case "question":
          updateLast((entry) => ({ ...entry, text: event.text, kind: "question" }));
          if (/confirm once more/i.test(event.text)) setPending((current) => (current ? { ...current, needsSecond: true } : current));
          break;
        case "tool_start":
          updateLast((entry) => ({
            ...entry,
            status: TOOL_STATUS[event.name] ?? "Working on it…",
            trace: [...entry.trace, { id: event.id, name: event.name, args: event.args, ok: null, summary: "", durationMs: null }],
          }));
          break;
        case "tool_end":
          updateLast((entry) => ({
            ...entry,
            trace: entry.trace.map((item) => (item.id === event.id ? { ...item, ok: event.ok, summary: event.summary, durationMs: event.duration_ms } : item)),
          }));
          break;
        case "cart":
          setCart(event.cart);
          break;
        case "preview":
          updateLast((entry) => ({ ...entry, preview: { data: event.preview, needsSecond: event.needs_second_confirmation } }));
          if (currentAssistantId.current) setPending({ entryId: currentAssistantId.current, needsSecond: event.needs_second_confirmation });
          break;
        case "order":
          updateLast((entry) => ({ ...entry, orderId: event.order.order_id }));
          setPending(null);
          setCart((current) => (current ? { ...current, items: [], total: 0, restaurant: null, warnings: [], eta_minutes: null } : current));
          break;
        case "error":
          updateLast((entry) => ({ ...entry, kind: "error", text: entry.text ? `${entry.text}\n${event.message}` : event.message }));
          break;
        default:
          break;
      }
    },
    [updateLast],
  );

  async function send(message: string, action: Action | null = null) {
    if (busy || (!message.trim() && !action)) return;
    setBusy(true);
    const label = action === "confirm" ? "Confirm" : action === "cancel" ? "Cancel" : action === "usual" ? "Order my usual" : action === "preview" ? "Review my order" : message;
    const assistant = newEntry("assistant");
    currentAssistantId.current = assistant.id;
    if (action !== "confirm") setPending(null);
    setEntries((current) => [...current, newEntry("user", label), assistant]);
    setInput("");
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ session_id: sessionId.current, message: action ? "" : message, action }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
        handleEvent({ type: "error", code: "HTTP", message: body.error?.message ?? "Genie is unavailable right now." });
      } else {
        for await (const event of readNdjson<ChatEvent>(response)) handleEvent(event);
      }
    } catch {
      handleEvent({ type: "error", code: "NETWORK", message: "Connection lost. Please try again." });
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void send(input);
  }

  function startNewChat() {
    window.localStorage.removeItem(SESSION_KEY);
    sessionId.current = undefined;
    setEntries([]);
  }

  const lastEntryId = entries.at(-1)?.id;

  return (
    <div className="chat-layout">
      <section className="chat" aria-label="Chat with Genie">
        <div className="chat-toolbar">
          <button type="button" onClick={startNewChat} disabled={busy}>
            New chat
          </button>
        </div>
        {entries.length === 0 ? (
          <div className="empty">
            <h1>What are you craving?</h1>
            <p className="muted">Genie checks every dish against your diet, allergies and budget before it reaches your cart.</p>
            {usual ? (
              <button type="button" className="usual" onClick={() => void send("", "usual")} disabled={busy}>
                Your usual from {usual.restaurant.name}? ({usual.items.map((item) => `${item.quantity} × ${item.name}`).join(", ")}, ₹{usual.total})
              </button>
            ) : null}
            <div className="suggestions">
              {SUGGESTIONS.map((suggestion) => (
                <button key={suggestion} type="button" onClick={() => void send(suggestion)} disabled={busy}>
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <ol className="messages" ref={listRef} aria-live="polite">
          {entries.map((entry) => (
            <li key={entry.id} className={`message ${entry.role} ${entry.kind}`}>
              {entry.role === "assistant" ? <ToolTrace items={entry.trace} /> : null}
              {entry.text ? <p>{entry.text}</p> : null}
              {entry.role === "assistant" && busy && entry.id === lastEntryId && !entry.preview && !entry.orderId ? <ThinkingIndicator status={entry.status} /> : null}
              {entry.preview ? (
                <PreviewCard
                  preview={entry.preview.data}
                  needsSecondConfirmation={pending?.entryId === entry.id && pending.needsSecond}
                  active={!busy && pending?.entryId === entry.id}
                  onConfirm={() => void send("", "confirm")}
                  onCancel={() => void send("", "cancel")}
                />
              ) : null}
              {entry.orderId ? <OrderTimeline orderId={entry.orderId} /> : null}
            </li>
          ))}
        </ol>
        <form className="composer" onSubmit={onSubmit}>
          <label htmlFor="chat-input" className="visually-hidden">
            Message Genie
          </label>
          <input id="chat-input" value={input} onChange={(event) => setInput(event.target.value)} placeholder="Ask for food, change the cart, or say yes to confirm" autoComplete="off" maxLength={2000} disabled={busy} />
          <button type="submit" className="primary" disabled={busy || !input.trim()}>
            Send
          </button>
        </form>
      </section>
      <CartPanel cart={cart} onChange={setCart} onPreview={() => void send("", "preview")} />
    </div>
  );
}
