/**
 * `pnpm db:seed`: idempotent upsert of data/raw into Neon (DATABASE_URL set)
 * or local PGlite (.pglite/). Run `pnpm db:migrate` first for Neon.
 */
import { loadDataset } from "../src/server/data/dataset";
import { createNeonDb, LOCAL_PGLITE_DIR, openPglite } from "../src/server/db/client";
import { seedCatalog } from "../src/server/db/seed";

async function main() {
  const data = loadDataset();
  const url = process.env.DATABASE_URL;
  if (url) {
    const counts = await seedCatalog(createNeonDb(url), data);
    console.log(`Seeded Neon: ${counts.restaurants} restaurants, ${counts.dishes} dishes.`);
    // Neon's Pool keeps sockets open; exit explicitly once done.
    process.exit(0);
  }
  const { db, close } = await openPglite(LOCAL_PGLITE_DIR);
  try {
    const counts = await seedCatalog(db, data);
    console.log(`Seeded local PGlite: ${counts.restaurants} restaurants, ${counts.dishes} dishes.`);
  } finally {
    await close();
  }
}

main().catch((e: unknown) => {
  console.error("Seed failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
