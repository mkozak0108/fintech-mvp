import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "@/db/schema";
import { DATABASE_URL } from "./config";

function makePool(): Pool {
  const pool = new Pool({
    connectionString: DATABASE_URL,
    // Sized for a single dev-server process: enough for the concurrency tests
    // (20 parallel authorizations queue fine on 10 connections) without
    // exhausting Postgres' default max_connections when Next.js hot-reloads.
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  // Idle clients can be killed by network blips or server restarts; without a
  // handler that is an uncaught exception that takes the process down.
  pool.on("error", (err) => {
    console.error("pg pool idle client error", err);
  });
  return pool;
}

// Next.js dev mode re-evaluates modules on hot reload; stash the pool on
// globalThis so we keep one long-lived pool instead of leaking dozens.
const globalForDb = globalThis as unknown as { __pgPool?: Pool };

export const pool = globalForDb.__pgPool ?? (globalForDb.__pgPool = makePool());

export const db: NodePgDatabase<typeof schema> = drizzle(pool, { schema });

export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
