import { z } from "zod";

const booleanFlag = z
  .enum(["true", "false"])
  .transform((value) => value === "true");

const optionalText = z
  .string()
  .optional()
  .transform((value) => (value && value.trim().length > 0 ? value.trim() : undefined));

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  APP_URL: optionalText.pipe(z.url().optional()),
  EVAL_TOKEN_ENABLED: booleanFlag.default(true),
  ENFORCE_OPEN_HOURS: booleanFlag.default(false),
  SIM_SPEED: z.coerce.number().positive().default(1),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  LLM_PROVIDER: z.enum(["google", "deepseek"]).default("google"),
  LLM_MODEL: optionalText,
  LLM_FALLBACK_MODEL: optionalText,
  GOOGLE_GENERATIVE_AI_API_KEY: optionalText,
  DEEPSEEK_API_KEY: optionalText,
  LLM_INPUT_USD_PER_MTOK: z.coerce.number().min(0).default(0),
  LLM_OUTPUT_USD_PER_MTOK: z.coerce.number().min(0).default(0),
  MCP_ALLOWED_ORIGINS: z
    .string()
    .default("")
    .transform((value) =>
      value
        .split(",")
        .map((host) => host.trim())
        .filter((host) => host.length > 0),
    ),
});

export type Env = z.infer<typeof envSchema>;

const CASE_INSENSITIVE_KEYS = new Set(["NODE_ENV", "LLM_PROVIDER", "LOG_LEVEL", "EVAL_TOKEN_ENABLED", "ENFORCE_OPEN_HOURS"]);

function unwrap(value: string): string {
  const psqlCommand = /^psql\s+['"]?([^'"\s]+)['"]?$/i.exec(value);
  if (psqlCommand?.[1]) return psqlCommand[1];
  const quoted = /^(['"])(.*)\1$/.exec(value);
  return quoted?.[2] ?? value;
}

export function normalizeEnvSource(source: Record<string, string | undefined>): Record<string, string | undefined> {
  const normalized: Record<string, string | undefined> = {};
  for (const [key, raw] of Object.entries(source)) {
    if (raw === undefined) continue;
    const value = unwrap(raw.trim()).trim();
    if (value.length === 0) continue;
    normalized[key] = CASE_INSENSITIVE_KEYS.has(key) ? value.toLowerCase() : value;
  }
  return normalized;
}

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(normalizeEnvSource(source));
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Invalid environment variables:\n${problems.join("\n")}`);
  }
  return result.data;
}

let cachedEnv: Env | undefined;

export function getEnv(): Env {
  cachedEnv ??= parseEnv(process.env);
  return cachedEnv;
}

export function environmentProblems(source: Record<string, string | undefined> = process.env): string[] {
  const result = envSchema.safeParse(normalizeEnvSource(source));
  if (result.success) return [];
  return [...new Set(result.error.issues.map((issue) => issue.path.join(".")))];
}
