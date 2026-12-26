import nextEnv from "@next/env";

export function loadProjectEnv(): void {
  nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");
}

export function requireVariable(...names: string[]): string {
  for (const name of names) {
    const value = process.env[name];
    if (value) return value;
  }
  throw new Error(`Missing environment variable: one of ${names.join(", ")}`);
}
