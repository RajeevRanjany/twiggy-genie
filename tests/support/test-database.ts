import nextEnv from "@next/env";
import { createDatabase, type DatabaseHandle } from "@/db/client";

export function testDatabaseUrl(): string {
  nextEnv.loadEnvConfig(process.cwd(), false);
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is required for integration tests");
  const databaseName = new URL(url).pathname.slice(1);
  if (!databaseName.endsWith("_test")) {
    throw new Error(`Refusing to use "${databaseName}" for integration tests: the database name must end with _test`);
  }
  return url;
}

export function connectTestDatabase(): DatabaseHandle {
  return createDatabase(testDatabaseUrl(), 10);
}
