import { createDatabase } from "@/db/client";
import { runMigrations } from "@/db/migrate";
import { loadProjectEnv, requireVariable } from "./load-env";

async function main(): Promise<void> {
  loadProjectEnv();
  const handle = createDatabase(requireVariable("DATABASE_URL_UNPOOLED", "DATABASE_URL"), 1);
  try {
    await runMigrations(handle.db);
    console.log("Migrations applied");
  } finally {
    await handle.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
