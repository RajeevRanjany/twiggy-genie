import { sql } from "drizzle-orm";
import { getDatabase } from "@/db/client";
import { environmentProblems } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const invalid = environmentProblems();
  if (invalid.length > 0) {
    return Response.json({ status: "misconfigured", invalid_environment_variables: invalid }, { status: 503 });
  }
  try {
    await getDatabase().execute(sql`select 1`);
    return Response.json({ status: "ok", database: "ok" });
  } catch {
    return Response.json({ status: "degraded", database: "unreachable" }, { status: 503 });
  }
}
