import { count, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { loadDataset } from "../data/dataset";
import type { Db } from "./client";
import { dishes, restaurants } from "./schema";
import { seedCatalog } from "./seed";
import { testDb } from "@/test/db";

let db: Db;
const data = loadDataset();

beforeAll(async () => {
  db = await testDb();
});

describe("seedCatalog", () => {
  it("loads all 120 restaurants and 3,000 dishes, and is idempotent", async () => {
    await seedCatalog(db, data);
    await seedCatalog(db, data);
    const [[r], [d]] = await Promise.all([
      db.select({ n: count() }).from(restaurants),
      db.select({ n: count() }).from(dishes),
    ]);
    expect(r!.n).toBe(120);
    expect(d!.n).toBe(3000);
  });

  it("keeps dataset ids and stores prices as integer paise", async () => {
    const [d1] = await db.select().from(dishes).where(eq(dishes.id, "D0001"));
    const raw = data.dishes.find((x) => x.id === "D0001")!;
    expect(d1).toMatchObject({
      restaurantId: "R001",
      pricePaise: raw.price * 100,
      allergens: raw.allergens,
      vegType: raw.veg_type,
      spiceLevel: raw.spice_level,
    });
  });

  it("re-seeding restores edited rows to the dataset values", async () => {
    await db
      .update(restaurants)
      .set({ isOpen: false, name: "x" })
      .where(eq(restaurants.id, "R001"));
    await seedCatalog(db, data);
    const [r1] = await db.select().from(restaurants).where(eq(restaurants.id, "R001"));
    const raw = data.restaurants.find((x) => x.id === "R001")!;
    expect(r1).toMatchObject({ name: raw.name, isOpen: raw.is_open });
  });

  it("stores the closed flags from the dataset", async () => {
    const closed = await db
      .select({ id: restaurants.id })
      .from(restaurants)
      .where(eq(restaurants.isOpen, false));
    expect(closed.map((c) => c.id).sort()).toEqual([
      "R013",
      "R026",
      "R039",
      "R052",
      "R065",
      "R078",
      "R091",
      "R104",
      "R117",
    ]);
  });
});
