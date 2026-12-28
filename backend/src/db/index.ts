import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema.ts";

// Reuse one pool across hot reloads in development.
const store = globalThis as unknown as { mailvantaPool?: Pool };

function createPool() {
  // Each worker sends and reads inboxes several at a time, so it needs more connections than a page does.
  // PostgreSQL allows 100 by default: keep (web + every worker) × DB_POOL_MAX under that.
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: Number(process.env.DB_POOL_MAX ?? 20), connectionTimeoutMillis: 5000 });
  // Without a listener, a dropped idle connection would crash the server.
  pool.on("error", (e: Error & { code?: string }) => console.error("Database connection lost", e.code ?? ""));
  return pool;
}

export const db = drizzle((store.mailvantaPool ??= createPool()), { schema });
