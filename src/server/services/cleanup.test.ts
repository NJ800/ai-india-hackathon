import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { loadDataset } from "../data/dataset";
import type { Db } from "../db/client";
import { mcpTokens, orders, users } from "../db/schema";
import { seedCatalog } from "../db/seed";
import { insertUser, testDb } from "@/test/db";
import { addToCart } from "./cart";
import { deleteStaleEvalUsers, EVAL_USER_MAX_AGE_MS } from "./cleanup";
import type { ServiceCtx } from "./config";
import { placeOrder, previewOrder } from "./orders";
import { issueMcpToken } from "./tokens";

let db: Db;
const NOW = new Date("2026-12-22T08:00:00Z");
const ctx: ServiceCtx = {
  now: NOW,
  enforceHours: false,
  simSpeed: 1,
  eta: { speedKmph: 20, pickupBufferMin: 5 },
};
const ago = (ms: number) => new Date(NOW.getTime() - ms);

beforeAll(async () => {
  db = await testDb();
  await seedCatalog(db, loadDataset());
});

const exists = async (id: string) =>
  (await db.select().from(users).where(eq(users.id, id))).length === 1;

describe("deleteStaleEvalUsers", () => {
  it("deletes eval users older than 7 days, with their tokens, carts, previews and orders", async () => {
    const old = await insertUser(db, {
      isEval: true,
      city: "Bengaluru",
      budgetPaise: 1_000_000,
      createdAt: ago(EVAL_USER_MAX_AGE_MS + 1),
    });
    await issueMcpToken(db, old.id);
    await addToCart(db, old.id, { dish_id: "D0001", quantity: 1 }, ctx);
    const p = await previewOrder(db, old.id, ctx);
    await placeOrder(db, old.id, { confirmation_id: p.confirmation_id }, ctx);

    const deleted = await deleteStaleEvalUsers(db, NOW);
    expect(deleted).toBeGreaterThanOrEqual(1);
    expect(await exists(old.id)).toBe(false);
    expect(await db.select().from(mcpTokens).where(eq(mcpTokens.userId, old.id))).toHaveLength(0);
    expect(await db.select().from(orders).where(eq(orders.userId, old.id))).toHaveLength(0);
  });

  it("keeps eval users at or under 7 days, and never touches real users however old", async () => {
    const boundary = await insertUser(db, { isEval: true, createdAt: ago(EVAL_USER_MAX_AGE_MS) });
    const fresh = await insertUser(db, { isEval: true, createdAt: ago(60_000) });
    const realOld = await insertUser(db, { isEval: false, createdAt: ago(365 * 86_400_000) });
    await deleteStaleEvalUsers(db, NOW);
    expect(await exists(boundary.id)).toBe(true);
    expect(await exists(fresh.id)).toBe(true);
    expect(await exists(realOld.id)).toBe(true);
  });
});
