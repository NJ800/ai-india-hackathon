/**
 * `pnpm db:migrate`: apply drizzle/ migrations to Neon (DATABASE_URL set) or
 * to the local PGlite directory (.pglite/). Stop `pnpm dev` first when using
 * PGlite: only one process can open the directory.
 */
import { LOCAL_PGLITE_DIR, migrateNeonDb, openPglite } from "../src/server/db/client";

async function main() {
  const url = process.env.DATABASE_URL;
  if (url) {
    await migrateNeonDb(url);
    console.log("Migrated Neon database.");
  } else {
    const { close } = await openPglite(LOCAL_PGLITE_DIR);
    await close();
    console.log(`Migrated local PGlite at ${LOCAL_PGLITE_DIR}`);
  }
}

main().catch((e: unknown) => {
  console.error("Migration failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
