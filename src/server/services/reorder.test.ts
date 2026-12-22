import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { loadDataset } from "../data/dataset";
import type { Db } from "../db/client";
import { dishes, orders, users } from "../db/schema";
import { seedCatalog } from "../db/seed";
import { insertUser, testDb } from "@/test/db";
import { addToCart, viewCart } from "./cart";
import type { ServiceCtx } from "./config";
import { placeOrder, previewOrder } from "./orders";
import { reorder } from "./reorder";

let db: Db;
let clock = new Date("2026-12-22T08:00:00Z").getTime(); // 13:30 IST
const ctx = (over: Partial<ServiceCtx> = {}): ServiceCtx => ({
  now: new Date((clock += 60_000)),
  enforceHours: false,
  simSpeed: 1,
  eta: { speedKmph: 20, pickupBufferMin: 5 },
  ...over,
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

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    return (e as { code: string }).code;
  }
};

const orderCount = async (userId: string) =>
  (await db.select().from(orders).where(eq(orders.userId, userId))).length;

describe("reorder", () => {
  it("fills the cart with the same items and places nothing; checkout still needs preview + place", async () => {
    const u = await newUser();
    const id = await order(u.id, [
      ["D0001", 2],
      ["D0005", 1],
    ]);
    const r = await reorder(db, u.id, { order_id: id }, ctx());
    expect(r.reorder.added).toEqual([
      expect.objectContaining({ dish_id: "D0001", quantity: 2 }),
      expect.objectContaining({ dish_id: "D0005", quantity: 1 }),
    ]);
    expect(r.reorder.dropped).toEqual([]);
    expect(r.cart.items.map((i) => [i.dish_id, i.quantity])).toEqual([
      ["D0001", 2],
      ["D0005", 1],
    ]);
    expect(await orderCount(u.id)).toBe(1);
    await order(u.id, []); // preview + place the reordered cart
    expect(await orderCount(u.id)).toBe(2);
  });

  it("re-checks the CURRENT profile: a newly added allergy drops that line", async () => {
    const u = await newUser();
    const id = await order(u.id, [
      ["D0001", 1],
      ["D0010", 1], // contains peanut
    ]);
    await db
      .update(users)
      .set({ allergens: ["peanut"] })
      .where(eq(users.id, u.id));
    const r = await reorder(db, u.id, { order_id: id }, ctx());
    expect(r.reorder.added.map((a) => a.dish_id)).toEqual(["D0001"]);
    expect(r.reorder.dropped).toEqual([
      expect.objectContaining({ dish_id: "D0010", code: "ALLERGEN_CONFLICT" }),
    ]);
    expect(r.cart.items.map((i) => i.dish_id)).toEqual(["D0001"]);
  });

  it("a diet change that blocks everything → NOTHING_TO_REORDER and the cart is untouched", async () => {
    const u = await newUser();
    const id = await order(u.id, [["D0001", 1]]);
    await db.update(users).set({ diet: "jain" }).where(eq(users.id, u.id));
    await addToCart(db, u.id, { dish_id: "D0005" }, ctx());
    let err: { code: string; details: { dropped: { code: string }[] } } | undefined;
    try {
      await reorder(db, u.id, { order_id: id, replace_cart: true }, ctx());
    } catch (e) {
      err = e as typeof err;
    }
    expect(err?.code).toBe("NOTHING_TO_REORDER");
    expect(err?.details.dropped[0]?.code).toBe("DIET_CONFLICT");
    expect((await viewCart(db, u.id, ctx())).items.map((i) => i.dish_id)).toEqual(["D0005"]);
  });

  it("a closed restaurant can't be reordered from", async () => {
    const u = await newUser();
    const id = await order(u.id, [["D0001", 1]]);
    // 03:00 IST, outside R001's 10:00–23:00, with hours enforced.
    const night = ctx({ now: new Date("2026-12-22T21:30:00Z"), enforceHours: true });
    expect(await codeOf(reorder(db, u.id, { order_id: id }, night))).toBe("NOTHING_TO_REORDER");
  });

  it("never replaces a non-empty cart without replace_cart", async () => {
    const u = await newUser();
    const id = await order(u.id, [["D0001", 1]]);
    await addToCart(db, u.id, { dish_id: "D0005", quantity: 3 }, ctx());
    expect(await codeOf(reorder(db, u.id, { order_id: id }, ctx()))).toBe("CART_NOT_EMPTY");
    expect((await viewCart(db, u.id, ctx())).items).toEqual([
      expect.objectContaining({ dish_id: "D0005", quantity: 3 }),
    ]);
    const r = await reorder(db, u.id, { order_id: id, replace_cart: true }, ctx());
    expect(r.cart.items.map((i) => [i.dish_id, i.quantity])).toEqual([["D0001", 1]]);
  });

  it("another user's order id and malformed ids look like a missing order", async () => {
    const a = await newUser();
    const b = await newUser();
    const id = await order(a.id, [["D0001", 1]]);
    expect(await codeOf(reorder(db, b.id, { order_id: id }, ctx()))).toBe("ORDER_NOT_FOUND");
    expect(await codeOf(reorder(db, b.id, { order_id: "nope" }, ctx()))).toBe("ORDER_NOT_FOUND");
    expect((await viewCart(db, b.id, ctx())).items).toEqual([]);
  });

  it("needs exactly one of order_id / usual", async () => {
    const u = await newUser();
    expect(await codeOf(reorder(db, u.id, {}, ctx()))).toBe("VALIDATION_ERROR");
    expect(await codeOf(reorder(db, u.id, { order_id: "x", usual: true }, ctx()))).toBe(
      "VALIDATION_ERROR",
    );
  });

  it("usual: none yet → ORDER_NOT_FOUND; after two orders it fills the cart", async () => {
    const u = await newUser();
    expect(await codeOf(reorder(db, u.id, { usual: true }, ctx()))).toBe("ORDER_NOT_FOUND");
    await order(u.id, [["D0005", 2]]);
    await order(u.id, [["D0005", 2]]);
    const r = await reorder(db, u.id, { usual: true }, ctx());
    expect(r.reorder.source).toBe("usual");
    expect(r.cart.items.map((i) => [i.dish_id, i.quantity])).toEqual([["D0005", 2]]);
  });

  it("uses today's price and reports the change", async () => {
    const u = await newUser();
    const id = await order(u.id, [["D0001", 1]]);
    const [d] = await db.select().from(dishes).where(eq(dishes.id, "D0001"));
    try {
      await db
        .update(dishes)
        .set({ pricePaise: d!.pricePaise + 2_000 })
        .where(eq(dishes.id, "D0001"));
      const r = await reorder(db, u.id, { order_id: id }, ctx());
      expect(r.reorder.price_changes).toEqual([
        {
          dish_id: "D0001",
          name: d!.name,
          was_rupees: d!.pricePaise / 100,
          now_rupees: d!.pricePaise / 100 + 20,
        },
      ]);
      expect(r.cart.items[0]?.unit_price_rupees).toBe(d!.pricePaise / 100 + 20);
    } finally {
      await db.update(dishes).set({ pricePaise: d!.pricePaise }).where(eq(dishes.id, "D0001"));
    }
  });
});
