import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";

export interface ScriptedStep {
  toolCalls?: { name: string; input: Record<string, unknown> }[];
  text?: string;
  error?: unknown;
}

const usage = {
  inputTokens: { total: 100, noCache: 100, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 20, text: 20, reasoning: undefined },
};

function chunksFor(step: ScriptedStep, stepIndex: number): LanguageModelV4StreamPart[] {
  if (step.error !== undefined) return [{ type: "error", error: step.error }];
  const chunks: LanguageModelV4StreamPart[] = [];
  if (step.text) {
    chunks.push({ type: "text-start", id: `t${stepIndex}` }, { type: "text-delta", id: `t${stepIndex}`, delta: step.text }, { type: "text-end", id: `t${stepIndex}` });
  }
  (step.toolCalls ?? []).forEach((call, index) => {
    chunks.push({ type: "tool-call", toolCallId: `call-${stepIndex}-${index}`, toolName: call.name, input: JSON.stringify(call.input) });
  });
  const hasTools = (step.toolCalls ?? []).length > 0;
  chunks.push({ type: "finish", finishReason: { unified: hasTools ? "tool-calls" : "stop", raw: undefined }, usage });
  return chunks;
}

export function scriptedModel(steps: ScriptedStep[]): MockLanguageModelV4 {
  let index = 0;
  return new MockLanguageModelV4({
    doStream: async () => {
      const step = steps[index] ?? { text: "(no more scripted steps)" };
      const current = index;
      index += 1;
      return { stream: simulateReadableStream({ chunks: chunksFor(step, current) }) };
    },
  });
}
