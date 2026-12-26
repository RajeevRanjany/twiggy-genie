import { loadCatalog, seedCatalog } from "../../src/db/catalog-seed";
import { createDatabase } from "../../src/db/client";
import { runMigrations } from "../../src/db/migrate";

export default async function globalSetup(): Promise<void> {
  const url = process.env.E2E_DATABASE_URL ?? "postgresql://postgres@localhost:54329/twiggy_e2e";
  const handle = createDatabase(url, 2);
  try {
    await runMigrations(handle.db);
    await seedCatalog(handle.db, await loadCatalog("data"));
  } finally {
    await handle.close();
  }
}
