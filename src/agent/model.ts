import { createDeepSeek } from "@ai-sdk/deepseek";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import type { LanguageModel } from "ai";
import { DomainError } from "@/domain/errors";
import { getEnv, type Env } from "@/lib/env";

export type ProviderOptions = Record<string, Record<string, string | number | boolean | Record<string, string>>>;

export interface ModelChoice {
  model: LanguageModel;
  modelId: string;
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
  providerOptions?: ProviderOptions;
}

const DEFAULT_MODELS: Record<Env["LLM_PROVIDER"], string> = {
  google: "gemini-3.5-flash-lite",
  deepseek: "deepseek-flash",
};

function missingKey(provider: string): DomainError {
  return new DomainError("INTERNAL_ERROR", `Genie is not configured yet: the ${provider} API key is missing.`);
}

function buildModel(env: Env, modelName: string): ModelChoice {
  const pricing = { inputUsdPerMillion: env.LLM_INPUT_USD_PER_MTOK, outputUsdPerMillion: env.LLM_OUTPUT_USD_PER_MTOK };
  if (env.LLM_PROVIDER === "deepseek") {
    if (!env.DEEPSEEK_API_KEY) throw missingKey("DeepSeek");
    const deepseek = createDeepSeek({ apiKey: env.DEEPSEEK_API_KEY });
    return { model: deepseek(modelName), modelId: `deepseek:${modelName}`, providerOptions: { deepseek: { thinking: { type: "disabled" } } }, ...pricing };
  }
  if (!env.GOOGLE_GENERATIVE_AI_API_KEY) throw missingKey("Gemini");
  const google = createGoogleGenerativeAI({ apiKey: env.GOOGLE_GENERATIVE_AI_API_KEY });
  return { model: google(modelName), modelId: `google:${modelName}`, ...pricing };
}

export function configuredModel(): ModelChoice {
  const env = getEnv();
  return buildModel(env, env.LLM_MODEL ?? DEFAULT_MODELS[env.LLM_PROVIDER]);
}

export function configuredFallbackModel(): ModelChoice | null {
  const env = getEnv();
  return env.LLM_FALLBACK_MODEL ? buildModel(env, env.LLM_FALLBACK_MODEL) : null;
}

export function estimateCostUsd(choice: Pick<ModelChoice, "inputUsdPerMillion" | "outputUsdPerMillion">, inputTokens: number, outputTokens: number): number {
  return (inputTokens * choice.inputUsdPerMillion + outputTokens * choice.outputUsdPerMillion) / 1_000_000;
}
