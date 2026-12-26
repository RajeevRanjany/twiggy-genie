import { sql } from "drizzle-orm";
import { loadCatalog, seedCatalog } from "@/db/catalog-seed";
import { runMigrations } from "@/db/migrate";
import { connectTestDatabase } from "./test-database";

export default async function setup(): Promise<void> {
  const handle = connectTestDatabase();
  try {
    await handle.db.execute(sql`DROP SCHEMA IF EXISTS public CASCADE`);
    await handle.db.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`);
    await handle.db.execute(sql`CREATE SCHEMA public`);
    await runMigrations(handle.db);
    await seedCatalog(handle.db, await loadCatalog("data"));
  } finally {
    await handle.close();
  }
}
