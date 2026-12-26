import { count } from "drizzle-orm";
import { loadCatalog, seedCatalog } from "@/db/catalog-seed";
import { createDatabase } from "@/db/client";
import { dishes, restaurants } from "@/db/schema";
import { loadProjectEnv, requireVariable } from "./load-env";

async function main(): Promise<void> {
  loadProjectEnv();
  const handle = createDatabase(requireVariable("DATABASE_URL_UNPOOLED", "DATABASE_URL"), 1);
  try {
    const catalog = await loadCatalog("data");
    await seedCatalog(handle.db, catalog);
    const [restaurantCount] = await handle.db.select({ value: count() }).from(restaurants);
    const [dishCount] = await handle.db.select({ value: count() }).from(dishes);
    console.log(`Seeded ${restaurantCount?.value ?? 0} restaurants and ${dishCount?.value ?? 0} dishes`);
  } finally {
    await handle.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
