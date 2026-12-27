import { createGoogleGenerativeAI } from "@ai-sdk/google";
import type { LanguageModel } from "ai";
import { DomainError } from "@/domain/errors";
import { getEnv } from "@/lib/env";

export interface ModelChoice {
  model: LanguageModel;
  modelId: string;
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
}

function googleModel(modelName: string): ModelChoice {
  const env = getEnv();
  if (!env.GOOGLE_GENERATIVE_AI_API_KEY) {
    throw new DomainError("INTERNAL_ERROR", "Genie is not configured yet: the LLM API key is missing.");
  }
  const google = createGoogleGenerativeAI({ apiKey: env.GOOGLE_GENERATIVE_AI_API_KEY });
  return {
    model: google(modelName),
    modelId: `${env.LLM_PROVIDER}:${modelName}`,
    inputUsdPerMillion: env.LLM_INPUT_USD_PER_MTOK,
    outputUsdPerMillion: env.LLM_OUTPUT_USD_PER_MTOK,
  };
}

export function configuredModel(): ModelChoice {
  return googleModel(getEnv().LLM_MODEL);
}

export function configuredFallbackModel(): ModelChoice | null {
  const fallback = getEnv().LLM_FALLBACK_MODEL;
  return fallback ? googleModel(fallback) : null;
}

export function estimateCostUsd(choice: Pick<ModelChoice, "inputUsdPerMillion" | "outputUsdPerMillion">, inputTokens: number, outputTokens: number): number {
  return (inputTokens * choice.inputUsdPerMillion + outputTokens * choice.outputUsdPerMillion) / 1_000_000;
}
