import type { CartView, PlacedOrderView, PreviewView } from "@/domain/contracts/outputs";
import type { SessionConstraints } from "@/domain/safety/constraints";

export type PreviewCard = Omit<PreviewView, "confirmation_id">;

export type ChatEvent =
  | { type: "session"; session_id: string }
  | { type: "status"; text: string }
  | { type: "text"; delta: string }
  | { type: "tool_start"; id: string; name: string; args: unknown }
  | { type: "tool_end"; id: string; name: string; ok: boolean; summary: string; duration_ms: number }
  | { type: "constraints"; constraints: SessionConstraints }
  | { type: "cart"; cart: CartView }
  | { type: "preview"; preview: PreviewCard; needs_second_confirmation: boolean }
  | { type: "question"; text: string }
  | { type: "order"; order: PlacedOrderView }
  | { type: "error"; code: string; message: string }
  | { type: "usage"; model: string; input_tokens: number; output_tokens: number; cost_usd: number; latency_ms: number }
  | { type: "done" };

export type EmitEvent = (event: ChatEvent) => void;

export interface ToolTraceEntry {
  id: string;
  name: string;
  args: unknown;
  ok: boolean;
  summary: string;
  duration_ms: number;
}
