import { beforeAll, describe, expect, it } from "vitest";
import { loadDataset } from "../data/dataset";
import type { Db } from "../db/client";
import { seedCatalog } from "../db/seed";
import { insertUser, testDb } from "@/test/db";
import { addToCart } from "./cart";
import type { ServiceCtx } from "./config";
import { cancelOrder, placeOrder, previewOrder } from "./orders";
import { usualOrder } from "./usual";

let db: Db;
let clock = new Date("2026-12-22T08:00:00Z").getTime();
const ctx = (): ServiceCtx => ({
  now: new Date((clock += 60_000)),
  enforceHours: false,
  simSpeed: 1,
  eta: { speedKmph: 20, pickupBufferMin: 5 },
});

beforeAll(async () => {
  db = await testDb();
  await seedCatalog(db, loadDataset());
});

const newUser = () => insertUser(db, { diet: "veg", city: "Bengaluru", budgetPaise: 1_000_000 });

async function order(userId: string, lines: [string, number][]): Promise<string> {
  let first = true;
  for (const [dish_id, quantity] of lines) {
    await addToCart(db, userId, { dish_id, quantity, replace_cart: first }, ctx());
    first = false;
  }
  const p = await previewOrder(db, userId, ctx());
  const o = await placeOrder(
    db,
    userId,
    { confirmation_id: p.confirmation_id, acknowledgements: p.required_acknowledgements },
    ctx(),
  );
  return o.order_id;
}

describe("usualOrder", () => {
  it("is null with no orders, or with only one order at any restaurant", async () => {
    const u = await newUser();
    expect(await usualOrder(db, u.id)).toBeNull();
    await order(u.id, [["D0001", 1]]);
    await order(u.id, [["D0027", 1]]);
    expect(await usualOrder(db, u.id)).toBeNull();
  });

  it("picks the most frequent restaurant and its most frequent item set", async () => {
    const u = await newUser();
    await order(u.id, [
      ["D0001", 2],
      ["D0005", 1],
    ]);
    await order(u.id, [["D0027", 1]]);
    await order(u.id, [
      ["D0005", 1],
      ["D0001", 2],
    ]); // same set, different add order
    await order(u.id, [["D0006", 1]]);
    const usual = await usualOrder(db, u.id);
    expect(usual).toMatchObject({
      restaurant_id: "R001",
      order_count: 3,
      items: [
        { dish_id: "D0001", quantity: 2, name: "Mysore Masala Dosa" },
        { dish_id: "D0005", quantity: 1, name: "Idli Sambar" },
      ],
    });
    expect(usual!.restaurant_name).toEqual(expect.any(String));
  });

  it("breaks ties by the most recent order", async () => {
    const u = await newUser();
    await order(u.id, [["D0001", 1]]);
    await order(u.id, [["D0005", 1]]);
    expect((await usualOrder(db, u.id))!.items).toEqual([
      expect.objectContaining({ dish_id: "D0005", quantity: 1 }),
    ]);
  });

  it("ignores cancelled orders", async () => {
    const u = await newUser();
    await order(u.id, [["D0001", 1]]);
    const cancelled = await order(u.id, [["D0001", 1]]);
    // Same instant as placement (ctx() advances the clock), so it's still cancellable.
    await cancelOrder(
      db,
      u.id,
      { order_id: cancelled },
      { ...ctx(), now: new Date(clock - 60_000) },
    );
    expect(await usualOrder(db, u.id)).toBeNull();
  });

  it("only looks at the user's own orders", async () => {
    const a = await newUser();
    const b = await newUser();
    await order(a.id, [["D0001", 1]]);
    await order(a.id, [["D0001", 1]]);
    expect(await usualOrder(db, a.id)).not.toBeNull();
    expect(await usualOrder(db, b.id)).toBeNull();
  });

  it("only considers the last N orders", async () => {
    const u = await newUser();
    await order(u.id, [["D0001", 1]]);
    await order(u.id, [["D0001", 1]]);
    await order(u.id, [["D0027", 1]]);
    await order(u.id, [["D0027", 1]]);
    await order(u.id, [["D0027", 1]]);
    expect((await usualOrder(db, u.id, { lastN: 3 }))!.restaurant_id).toBe("R002");
    expect(await usualOrder(db, u.id, { lastN: 1 })).toBeNull();
  });
});
