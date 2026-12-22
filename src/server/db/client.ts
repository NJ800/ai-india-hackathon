import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { Pool } from "@neondatabase/serverless";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-serverless";
import { migrate as migrateNeon } from "drizzle-orm/neon-serverless/migrator";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { env } from "../../env";
import * as schema from "./schema";

/** Driver-agnostic database handle. Services take this as their first argument. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const MIGRATIONS = path.join(process.cwd(), "drizzle");
/**
 * Local data directory when DATABASE_URL is unset (git-ignored). PGLITE_DIR
 * lets the browser tests use their own throwaway database next to `pnpm dev`.
 */
export const LOCAL_PGLITE_DIR = process.env.PGLITE_DIR
  ? // Local-only override; keep it out of the deploy's file tracing.
    path.resolve(/*turbopackIgnore: true*/ process.env.PGLITE_DIR)
  : path.join(process.cwd(), ".pglite");

/** A migrated PGlite database plus its close(). No dataDir = in memory (tests). */
export async function openPglite(
  dataDir?: string,
): Promise<{ db: Db; close: () => Promise<void> }> {
  const client = dataDir ? new PGlite(dataDir) : new PGlite();
  const db = drizzlePglite({ client, schema });
  await migratePglite(db, { migrationsFolder: MIGRATIONS });
  return { db: db as unknown as Db, close: () => client.close() };
}

export async function createPgliteDb(dataDir?: string): Promise<Db> {
  return (await openPglite(dataDir)).db;
}

/** Neon (production). Migrations are applied by `pnpm db:migrate`, not per request. */
export function createNeonDb(url: string): Db {
  return drizzleNeon({ client: neonPool(url), schema }) as unknown as Db;
}

/**
 * Pool with an 'error' listener. Neon closes idle WebSocket connections; without a
 * listener, Node treats that event as an uncaught exception and kills the process
 * (or the serverless function). The next query just opens a new connection.
 */
function neonPool(url: string): Pool {
  const pool = new Pool({ connectionString: url });
  // Name and driver code only: driver messages could echo connection details.
  pool.on("error", (err: Error & { code?: string }) =>
    console.error("[db] idle pool connection error:", err.name, err.code ?? ""),
  );
  return pool;
}

export async function migrateNeonDb(url: string): Promise<void> {
  const pool = neonPool(url);
  try {
    await migrateNeon(drizzleNeon({ client: pool, schema }), { migrationsFolder: MIGRATIONS });
  } finally {
    await pool.end();
  }
}

// Cached on globalThis so Next dev hot reloads don't open a second PGlite on the same directory.
const globalForDb = globalThis as unknown as { __twiggyDb?: Promise<Db> };

/**
 * The app's database: Neon when DATABASE_URL is set; otherwise PGlite (in memory
 * under NODE_ENV=test, on disk in .pglite/ for local dev, migrated on open).
 */
export function getDb(): Promise<Db> {
  if (!globalForDb.__twiggyDb) {
    const { DATABASE_URL, NODE_ENV } = env();
    globalForDb.__twiggyDb = DATABASE_URL
      ? Promise.resolve(createNeonDb(DATABASE_URL))
      : createPgliteDb(NODE_ENV === "test" ? undefined : LOCAL_PGLITE_DIR);
    // A failed open must not be cached forever.
    globalForDb.__twiggyDb.catch(() => {
      globalForDb.__twiggyDb = undefined;
    });
  }
  return globalForDb.__twiggyDb;
}
