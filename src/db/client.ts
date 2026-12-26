import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { attachDatabasePool } from "@vercel/functions";
import { Pool } from "pg";
import { getEnv } from "@/lib/env";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;

export interface DatabaseHandle {
  db: Database;
  close: () => Promise<void>;
}

export function createDatabase(connectionString: string, maxConnections = 5): DatabaseHandle {
  const pool = new Pool({ connectionString, max: maxConnections, idleTimeoutMillis: 5000 });
  if (process.env.VERCEL) attachDatabasePool(pool);
  const db = drizzle({ client: pool, schema });
  return { db, close: () => pool.end() };
}

let sharedHandle: DatabaseHandle | undefined;

export function getDatabase(): Database {
  sharedHandle ??= createDatabase(getEnv().DATABASE_URL);
  return sharedHandle.db;
}
