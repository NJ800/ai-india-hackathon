/**
 * `pnpm demo:account`: creates the public demo account (src/lib/demo-account.ts),
 * or resets its profile. Neon when DATABASE_URL is set, else local PGlite.
 */
import { createNeonDb, LOCAL_PGLITE_DIR, openPglite } from "../src/server/db/client";
import { ensureDemoAccount } from "../src/server/services/demo-account";

async function main() {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { status } = await ensureDemoAccount(createNeonDb(url));
    console.log(`Demo account on Neon: ${status}.`);
    process.exit(0); // Neon's Pool keeps sockets open
  }
  const { db, close } = await openPglite(LOCAL_PGLITE_DIR);
  try {
    const { status } = await ensureDemoAccount(db);
    console.log(`Demo account on local PGlite: ${status}.`);
  } finally {
    await close();
  }
}

main().catch((e: unknown) => {
  console.error("Demo account failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
