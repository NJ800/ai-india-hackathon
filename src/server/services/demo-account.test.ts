import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { DEMO_ACCOUNT } from "@/lib/demo-account";
import type { Db } from "@/server/db/client";
import { users } from "@/server/db/schema";
import { testDb } from "@/test/db";
import { login, updateProfile } from "./auth";
import { ensureDemoAccount } from "./demo-account";

let db: Db;
beforeAll(async () => {
  db = await testDb();
});

describe("ensureDemoAccount", () => {
  it("creates the demo account, which can then sign in", async () => {
    const created = await ensureDemoAccount(db);
    expect(created.status).toBe("created");
    const u = await login(db, { email: DEMO_ACCOUNT.email, password: DEMO_ACCOUNT.password });
    expect(u).toMatchObject({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
  });

  it("is safe to run again, and puts back a profile a visitor changed", async () => {
    const [before] = await db.select().from(users).where(eq(users.email, DEMO_ACCOUNT.email));
    await updateProfile(db, before!.id, { diet: "nonveg", city: "Pune", allergens: [] });

    const again = await ensureDemoAccount(db);
    expect(again.status).toBe("reset");
    const rows = await db.select().from(users).where(eq(users.email, DEMO_ACCOUNT.email));
    expect(rows).toHaveLength(1);
    const u = await login(db, { email: DEMO_ACCOUNT.email, password: DEMO_ACCOUNT.password });
    expect(u).toMatchObject({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
  });
});
