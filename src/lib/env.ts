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

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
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
