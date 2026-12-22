import { beforeAll, describe, expect, it } from "vitest";
import { loadDataset } from "../data/dataset";
import type { Db } from "../db/client";
import { seedCatalog } from "../db/seed";
import { insertUser, testDb } from "@/test/db";
import { addToCart } from "./cart";
import type { ServiceCtx } from "./config";
import { cancelOrder, listOrders, placeOrder, previewOrder } from "./orders";

let db: Db;
let clock = new Date("2026-12-22T08:00:00Z").getTime();
const ctxAt = (ms: number): ServiceCtx => ({
  now: new Date(ms),
  enforceHours: false,
  simSpeed: 1,
  eta: { speedKmph: 20, pickupBufferMin: 5 },
});
const ctx = () => ctxAt((clock += 60_000));

beforeAll(async () => {
  db = await testDb();
  await seedCatalog(db, loadDataset());
});

const newUser = () => insertUser(db, { diet: "veg", city: "Bengaluru", budgetPaise: 1_000_000 });

async function order(userId: string, dish_id: string, quantity = 1): Promise<string> {
  await addToCart(db, userId, { dish_id, quantity, replace_cart: true }, ctx());
  const p = await previewOrder(db, userId, ctx());
  const o = await placeOrder(
    db,
    userId,
    { confirmation_id: p.confirmation_id, acknowledgements: p.required_acknowledgements },
    ctx(),
  );
  return o.order_id;
}

describe("listOrders", () => {
  it("is empty for a user with no orders", async () => {
    const u = await newUser();
    expect(await listOrders(db, u.id, {}, ctx())).toEqual({ orders: [] });
  });

  it("lists only the caller's orders, newest first, with a summary per order", async () => {
    const a = await newUser();
    const b = await newUser();
    const first = await order(a.id, "D0001", 2);
    const other = await order(b.id, "D0001");
    const second = await order(a.id, "D0027");

    const { orders } = await listOrders(db, a.id, {}, ctx());
    expect(orders.map((o) => o.order_id)).toEqual([second, first]);
    expect(orders.map((o) => o.order_id)).not.toContain(other);
    expect(orders[1]).toMatchObject({
      order_id: first,
      restaurant: { restaurant_id: "R001", name: expect.any(String) },
      items: [{ dish_id: "D0001", name: "Mysore Masala Dosa", quantity: 2 }],
      item_count: 2,
      total_rupees: expect.any(Number),
      placed_at: expect.any(String),
    });
  });

  it("derives status from time, like track_order, and shows cancellations", async () => {
    const u = await newUser();
    const id = await order(u.id, "D0001");
    await cancelOrder(db, u.id, { order_id: id }, ctxAt(clock)); // still PLACED
    await order(u.id, "D0005");
    const now = await listOrders(db, u.id, {}, ctxAt(clock + 1000));
    expect(now.orders.find((o) => o.order_id === id)!.status).toBe("CANCELLED");
    const muchLater = await listOrders(db, u.id, {}, ctxAt(clock + 24 * 3600_000));
    expect(muchLater.orders.find((o) => o.order_id !== id)!.status).toBe("DELIVERED");
  });

  it("honours limit (default 20, 1–50) and rejects bad input", async () => {
    const u = await newUser();
    for (let i = 0; i < 3; i++) await order(u.id, "D0001");
    expect((await listOrders(db, u.id, { limit: 2 }, ctx())).orders).toHaveLength(2);
    await expect(listOrders(db, u.id, { limit: 0 }, ctx())).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    await expect(listOrders(db, u.id, { limit: 51 }, ctx())).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });
});
