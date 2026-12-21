import { createPgliteDb, type Db } from "@/server/db/client";
import { users } from "@/server/db/schema";

/** Fresh, migrated in-memory database for one test file. */
export function testDb(): Promise<Db> {
  return createPgliteDb();
}

/** Insert a minimal user directly (no password). */
export async function insertUser(db: Db, overrides: Partial<typeof users.$inferInsert> = {}) {
  const [u] = await db
    .insert(users)
    .values({ diet: "veg", city: "Pune", budgetPaise: 50_000, ...overrides })
    .returning();
  if (!u) throw new Error("insert failed");
  return u;
}
