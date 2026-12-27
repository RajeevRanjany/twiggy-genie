import { describe, expect, it } from "vitest";
import { environmentProblems, parseEnv } from "@/lib/env";

const required = { DATABASE_URL: "postgresql://user@localhost:5432/app" };

describe("parseEnv", () => {
  it("applies safe defaults", () => {
    const env = parseEnv(required);
    expect(env.EVAL_TOKEN_ENABLED).toBe(true);
    expect(env.ENFORCE_OPEN_HOURS).toBe(false);
    expect(env.SIM_SPEED).toBe(1);
  });

  it("parses boolean flags and numbers", () => {
    const env = parseEnv({ ...required, EVAL_TOKEN_ENABLED: "false", ENFORCE_OPEN_HOURS: "true", SIM_SPEED: "10" });
    expect(env.EVAL_TOKEN_ENABLED).toBe(false);
    expect(env.ENFORCE_OPEN_HOURS).toBe(true);
    expect(env.SIM_SPEED).toBe(10);
  });

  it("requires a Postgres DATABASE_URL", () => {
    expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
    expect(() => parseEnv({ DATABASE_URL: "mysql://localhost/app" })).toThrow(/DATABASE_URL/);
  });

  it("treats blank optional values as unset", () => {
    const env = parseEnv({ ...required, LLM_MODEL: "", LLM_FALLBACK_MODEL: "  ", APP_URL: "", DEEPSEEK_API_KEY: "" });
    expect(env.LLM_MODEL).toBeUndefined();
    expect(env.LLM_FALLBACK_MODEL).toBeUndefined();
    expect(env.APP_URL).toBeUndefined();
    expect(env.DEEPSEEK_API_KEY).toBeUndefined();
  });

  it("accepts the deepseek provider", () => {
    expect(parseEnv({ ...required, LLM_PROVIDER: "deepseek" }).LLM_PROVIDER).toBe("deepseek");
  });

  it("forgives case, spaces, quotes and a pasted psql command", () => {
    const env = parseEnv({
      DATABASE_URL: "psql 'postgresql://user:pw@host.neon.tech/neondb?sslmode=require'",
      LLM_PROVIDER: " DeepSeek ",
      APP_URL: '"https://example.vercel.app"',
      EVAL_TOKEN_ENABLED: "TRUE",
      ENFORCE_OPEN_HOURS: "",
    });
    expect(env.DATABASE_URL).toBe("postgresql://user:pw@host.neon.tech/neondb?sslmode=require");
    expect(env.LLM_PROVIDER).toBe("deepseek");
    expect(env.APP_URL).toBe("https://example.vercel.app");
    expect(env.EVAL_TOKEN_ENABLED).toBe(true);
    expect(env.ENFORCE_OPEN_HOURS).toBe(false);
  });

  it("rejects invalid values with a readable message", () => {
    expect(() => parseEnv({ ...required, SIM_SPEED: "0" })).toThrow(/SIM_SPEED/);
    expect(() => parseEnv({ ...required, ENFORCE_OPEN_HOURS: "yes" })).toThrow(/ENFORCE_OPEN_HOURS/);
  });
});

describe("environmentProblems", () => {
  it("names invalid or missing variables without throwing", () => {
    expect(environmentProblems({ LLM_PROVIDER: "openai" })).toEqual(["DATABASE_URL", "LLM_PROVIDER"]);
    expect(environmentProblems({ DATABASE_URL: "postgresql://u@h/db" })).toEqual([]);
  });
});
