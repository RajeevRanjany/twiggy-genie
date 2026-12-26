import { describe, expect, it } from "vitest";
import { parseEnv } from "@/lib/env";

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

  it("rejects invalid values with a readable message", () => {
    expect(() => parseEnv({ ...required, SIM_SPEED: "0" })).toThrow(/SIM_SPEED/);
    expect(() => parseEnv({ ...required, ENFORCE_OPEN_HOURS: "yes" })).toThrow(/ENFORCE_OPEN_HOURS/);
  });
});
