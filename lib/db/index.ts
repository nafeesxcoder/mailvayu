import "server-only";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

// Reuse one pool across hot reloads in development.
const store = globalThis as unknown as { mailvantaPool?: Pool };

function createPool() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 10, connectionTimeoutMillis: 5000 });
  // Without a listener, a dropped idle connection would crash the server.
  pool.on("error", (e: Error & { code?: string }) => console.error("Database connection lost", e.code ?? ""));
  return pool;
}

export const db = drizzle((store.mailvantaPool ??= createPool()), { schema });
