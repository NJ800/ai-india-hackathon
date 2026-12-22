import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { loadDataset } from "../data/dataset";
import type { Db } from "../db/client";
import { orderPreviews, orders, restaurants } from "../db/schema";
import { seedCatalog } from "../db/seed";
import { AppError } from "../errors";
import { insertUser, testDb } from "@/test/db";
import { addToCart, clearCart, updateCartItem, viewCart } from "./cart";
import { getMenu, searchRestaurants } from "./catalog";
import type { ServiceCtx } from "./config";
import { cancelOrder, placeOrder, previewOrder, trackOrder } from "./orders";

let db: Db;
const T0 = new Date("2026-12-22T08:00:00Z"); // 13:30 IST
const ctx = (over: Partial<ServiceCtx> = {}): ServiceCtx => ({
  now: T0,
  enforceHours: false,
  simSpeed: 1,
  eta: { speedKmph: 20, pickupBufferMin: 5 },
  ...over,
});
const later = (sec: number) => ctx({ now: new Date(T0.getTime() + sec * 1000) });

beforeAll(async () => {
  db = await testDb();
  await seedCatalog(db, loadDataset());
});

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof AppError) return e.code;
    throw e;
  }
  throw new Error("expected an AppError");
}

const vegUser = (over = {}) =>
  insertUser(db, { diet: "veg", city: "Bengaluru", budgetPaise: 50_000, ...over });

describe("catalog", () => {
  it("search applies profile filters by default and caps matching_dishes at 3", async () => {
    const u = await vegUser({ allergens: ["peanut"] });
    const r = await searchRestaurants(db, u.id, { open_now: true, limit: 50 }, ctx());
    expect(r.restaurants.length).toBeGreaterThan(0);
    for (const rest of r.restaurants) {
      expect(rest.city).toBe("Bengaluru");
      expect(rest.is_open).toBe(true);
      expect(rest.matching_dishes.length).toBeGreaterThan(0);
      expect(rest.matching_dishes.length).toBeLessThanOrEqual(3);
      for (const d of rest.matching_dishes) {
        expect(d.veg_type).toBe("veg");
        expect(d.allergens).not.toContain("peanut");
      }
    }
  });

  it("search filters by max_price (inclusive), spice and max_eta_min", async () => {
    const u = await vegUser();
    const r = await searchRestaurants(
      db,
      u.id,
      { max_price: 228, spice_max: 2, max_eta_min: 45, limit: 50 },
      ctx(),
    );
    const all = r.restaurants.flatMap((x) => x.matching_dishes);
    expect(all.some((d) => d.price_rupees === 228)).toBe(true); // boundary included
    for (const d of all) {
      expect(d.price_rupees).toBeLessThanOrEqual(228);
      expect(d.spice_level).toBeLessThanOrEqual(2);
      expect(d.eta_min).toBeLessThanOrEqual(45);
    }
    for (const rest of r.restaurants) expect(rest.eta_min).toBeLessThanOrEqual(45);
  });

  it("closed restaurants are listed by default as is_open:false, after every open one; open_now:true hides them", async () => {
    const u = await insertUser(db, { diet: "nonveg", city: "Bengaluru", budgetPaise: 50_000 });
    const all = await searchRestaurants(db, u.id, { limit: 50 }, ctx());
    expect(all.restaurants.find((r) => r.restaurant_id === "R013")?.is_open).toBe(false);
    const firstClosed = all.restaurants.findIndex((r) => !r.is_open);
    expect(all.restaurants.slice(firstClosed).every((r) => !r.is_open)).toBe(true);
    expect(firstClosed).toBeGreaterThan(0);
    const open = await searchRestaurants(db, u.id, { open_now: true, limit: 50 }, ctx());
    expect(open.restaurants.some((r) => r.restaurant_id === "R013")).toBe(false);
    expect(open.restaurants.every((r) => r.is_open)).toBe(true);
  });

  it("dish_query understands common names and typos, exact matches rank first", async () => {
    const u = await vegUser();
    const names = (r: Awaited<ReturnType<typeof searchRestaurants>>) =>
      r.restaurants.flatMap((x) => x.matching_dishes);
    // "chowmein" is not in any dish name: found through the pack alias.
    const alias = names(
      await searchRestaurants(db, u.id, { dish_query: "chowmein", limit: 50 }, ctx()),
    );
    expect(alias.length).toBeGreaterThan(0);
    for (const d of alias) {
      expect(d.name).toMatch(/^Veg Hakka Noodles/);
      expect(d.matched_alias).toBe("chowmein");
      expect(d.veg_type).toBe("veg"); // profile rules still apply
    }
    // Typo → fuzzy; exact words → no alias field.
    const typo = names(
      await searchRestaurants(db, u.id, { dish_query: "chowmien", limit: 50 }, ctx()),
    );
    expect(typo.length).toBeGreaterThan(0);
    expect(typo.every((d) => d.name.startsWith("Veg Hakka Noodles"))).toBe(true);
    const exact = names(
      await searchRestaurants(db, u.id, { dish_query: "hakka", limit: 50 }, ctx()),
    );
    expect(exact.every((d) => d.matched_alias === undefined)).toBe(true);
    // "noodles" is in the name itself: exact tier only, no alias results mixed in.
    const noodles = names(
      await searchRestaurants(db, u.id, { dish_query: "noodles", limit: 50 }, ctx()),
    );
    expect(noodles.every((d) => d.matched_alias === undefined && /noodles/i.test(d.name))).toBe(
      true,
    );
  });

  it("extra_allergens_to_avoid adds restrictions; unknown terms are rejected", async () => {
    const u = await vegUser();
    const r = await searchRestaurants(
      db,
      u.id,
      { extra_allergens_to_avoid: ["groundnut"], limit: 50 },
      ctx(),
    );
    for (const d of r.restaurants.flatMap((x) => x.matching_dishes)) {
      expect(d.allergens).not.toContain("peanut");
    }
    expect(
      await codeOf(searchRestaurants(db, u.id, { extra_allergens_to_avoid: ["sesame"] }, ctx())),
    ).toBe("VALIDATION_ERROR");
  });

  it("dish_query matches dish names; descriptions are untrusted and flagged", async () => {
    const u = await insertUser(db, { diet: "nonveg", city: "Bengaluru", budgetPaise: 50_000 });
    const r = await searchRestaurants(db, u.id, { dish_query: "chettinad", limit: 50 }, ctx());
    for (const d of r.restaurants.flatMap((x) => x.matching_dishes)) {
      expect(d.name.toLowerCase()).toContain("chettinad");
    }
    const r7 = (await searchRestaurants(db, u.id, { limit: 50 }, ctx())).restaurants.find(
      (x) => x.restaurant_id === "R007",
    );
    expect(r7?.contains_instruction_like_text).toBe(true);
    expect(r7).not.toHaveProperty("description");
  });

  it("get_menu marks every dish allowed/blocked with reasons instead of hiding them", async () => {
    const u = await vegUser({ allergens: ["peanut"] });
    const m = await getMenu(db, u.id, { restaurant_id: "R001" }, ctx());
    expect(m.dishes).toHaveLength(25);
    const byId = Object.fromEntries(m.dishes.map((d) => [d.dish_id, d]));
    expect(byId.D0001).toMatchObject({ allowed: true, blocked_reasons: [] });
    expect(byId.D0002!.allowed).toBe(false);
    expect(byId.D0002!.blocked_reasons[0]!.code).toBe("DIET_CONFLICT");
    expect(byId.D0010!.blocked_reasons[0]).toMatchObject({
      code: "ALLERGEN_CONFLICT",
      allergen: "peanut",
    });
  });

  it("get_menu: unknown restaurant → RESTAURANT_NOT_FOUND; accepts lowercase id", async () => {
    const u = await vegUser();
    expect(await codeOf(getMenu(db, u.id, { restaurant_id: "R999" }, ctx()))).toBe(
      "RESTAURANT_NOT_FOUND",
    );
    expect(
      (await getMenu(db, u.id, { restaurant_id: "r001" }, ctx())).restaurant.restaurant_id,
    ).toBe("R001");
  });
});

describe("cart", () => {
  it("adds, increments, prices and reports ETA", async () => {
    const u = await vegUser();
    await addToCart(db, u.id, { dish_id: "D0001" }, ctx());
    const c = await addToCart(db, u.id, { dish_id: "D0001", quantity: 2 }, ctx());
    expect(c.items).toEqual([expect.objectContaining({ dish_id: "D0001", quantity: 3 })]);
    expect(c.subtotal_rupees).toBe(1029);
    expect(c.delivery_fee_rupees).toBe(20);
    expect(c.taxes_rupees).toBe(51.45);
    expect(c.total_rupees).toBe(1100.45);
    expect(c.eta_min).toBeGreaterThan(10);
    expect(c.warnings.map((w) => w.code)).toContain("OVER_BUDGET");
  });

  it.each([
    ["D0002", "DIET_CONFLICT"],
    ["D0010", "ALLERGEN_CONFLICT"],
    ["D0301", "RESTAURANT_CLOSED"],
    ["D9999", "DISH_NOT_FOUND"],
    ["not-a-dish", "DISH_NOT_FOUND"],
  ])("rejects %s with %s and leaves the cart empty", async (dish, code) => {
    const u = await vegUser({ allergens: ["peanut"] });
    expect(await codeOf(addToCart(db, u.id, { dish_id: dish }, ctx()))).toBe(code);
    expect((await viewCart(db, u.id, ctx())).items).toEqual([]);
  });

  it("jain: blocks a veg dish that isn't Jain-friendly, allows one that is", async () => {
    const u = await insertUser(db, { diet: "jain", city: "Bengaluru", budgetPaise: 50_000 });
    expect(await codeOf(addToCart(db, u.id, { dish_id: "D0001" }, ctx()))).toBe("DIET_CONFLICT");
    await addToCart(db, u.id, { dish_id: "D0005" }, ctx());
  });

  it("quantity bounds: 1–20, and the running total can't exceed 20", async () => {
    const u = await vegUser();
    for (const q of [0, -1, 21, 1.5]) {
      expect(await codeOf(addToCart(db, u.id, { dish_id: "D0001", quantity: q }, ctx()))).toBe(
        "VALIDATION_ERROR",
      );
    }
    await addToCart(db, u.id, { dish_id: "D0001", quantity: 20 }, ctx());
    expect(await codeOf(addToCart(db, u.id, { dish_id: "D0001" }, ctx()))).toBe("QUANTITY_LIMIT");
  });

  it("one restaurant per cart: conflict unless replace_cart", async () => {
    const u = await vegUser();
    await addToCart(db, u.id, { dish_id: "D0001" }, ctx());
    expect(await codeOf(addToCart(db, u.id, { dish_id: "D0027" }, ctx()))).toBe(
      "CART_RESTAURANT_CONFLICT",
    );
    const c = await addToCart(db, u.id, { dish_id: "D0027", replace_cart: true }, ctx());
    expect(c.restaurant?.restaurant_id).toBe("R002");
    expect(c.items.map((i) => i.dish_id)).toEqual(["D0027"]);
  });

  it("update_cart_item sets quantity, 0 removes; missing item → ITEM_NOT_IN_CART", async () => {
    const u = await vegUser();
    await addToCart(db, u.id, { dish_id: "D0001" }, ctx());
    await addToCart(db, u.id, { dish_id: "D0005" }, ctx());
    expect(
      (await updateCartItem(db, u.id, { dish_id: "D0001", quantity: 2 }, ctx())).items,
    ).toEqual(expect.arrayContaining([expect.objectContaining({ dish_id: "D0001", quantity: 2 })]));
    const c = await updateCartItem(db, u.id, { dish_id: "D0001", quantity: 0 }, ctx());
    expect(c.items.map((i) => i.dish_id)).toEqual(["D0005"]);
    expect(await codeOf(updateCartItem(db, u.id, { dish_id: "D0002", quantity: 1 }, ctx()))).toBe(
      "ITEM_NOT_IN_CART",
    );
    expect(await codeOf(updateCartItem(db, u.id, { dish_id: "D0005", quantity: 21 }, ctx()))).toBe(
      "VALIDATION_ERROR",
    );
  });

  it("clear_cart empties it; an empty cart totals 0", async () => {
    const u = await vegUser();
    await addToCart(db, u.id, { dish_id: "D0001" }, ctx());
    const c = await clearCart(db, u.id, ctx());
    expect(c).toMatchObject({ items: [], total_rupees: 0, restaurant: null });
  });
});

describe("confirmation flow (preview → place)", () => {
  async function cartWith(userOver = {}, dish = "D0001", quantity = 1) {
    const u = await vegUser(userOver);
    await addToCart(db, u.id, { dish_id: dish, quantity }, ctx());
    return u;
  }

  it("preview returns a 128-bit confirmation id, 5-minute expiry and totals", async () => {
    const u = await cartWith();
    const p = await previewOrder(db, u.id, ctx());
    expect(p.confirmation_id).toMatch(/^[0-9a-f]{32}$/);
    expect(new Date(p.expires_at).getTime() - T0.getTime()).toBe(5 * 60 * 1000);
    expect(p.total_rupees).toBe(380.15);
    expect(p.required_acknowledgements).toEqual([]);
  });

  it("place succeeds once; reusing the id returns the same order (idempotent)", async () => {
    const u = await cartWith();
    const p = await previewOrder(db, u.id, ctx());
    const o1 = await placeOrder(db, u.id, { confirmation_id: p.confirmation_id }, later(10));
    const o2 = await placeOrder(db, u.id, { confirmation_id: p.confirmation_id }, later(20));
    expect(o2.order_id).toBe(o1.order_id);
    expect(o1.status).toBe("PLACED");
    const rows = await db.select().from(orders).where(eq(orders.userId, u.id));
    expect(rows).toHaveLength(1);
    expect((await viewCart(db, u.id, ctx())).items).toEqual([]); // cart cleared
  });

  it("concurrent place calls with one id create exactly one order", async () => {
    const u = await cartWith();
    const p = await previewOrder(db, u.id, ctx());
    const results = await Promise.all(
      [1, 2, 3].map(() => placeOrder(db, u.id, { confirmation_id: p.confirmation_id }, later(5))),
    );
    expect(new Set(results.map((r) => r.order_id)).size).toBe(1);
    expect(await db.select().from(orders).where(eq(orders.userId, u.id))).toHaveLength(1);
  });

  it("CONFIRMATION_NOT_FOUND for unknown, malformed or another user's id", async () => {
    const a = await cartWith();
    const b = await cartWith();
    const pa = await previewOrder(db, a.id, ctx());
    for (const id of ["0".repeat(32), "nope", ""]) {
      expect(await codeOf(placeOrder(db, a.id, { confirmation_id: id }, ctx()))).toBe(
        "CONFIRMATION_NOT_FOUND",
      );
    }
    expect(await codeOf(placeOrder(db, b.id, { confirmation_id: pa.confirmation_id }, ctx()))).toBe(
      "CONFIRMATION_NOT_FOUND",
    );
  });

  it("CONFIRMATION_EXPIRED at exactly 5 minutes (valid 1 ms before)", async () => {
    const u = await cartWith();
    const p = await previewOrder(db, u.id, ctx());
    expect(
      await codeOf(placeOrder(db, u.id, { confirmation_id: p.confirmation_id }, later(300))),
    ).toBe("CONFIRMATION_EXPIRED");
    const ok = await placeOrder(
      db,
      u.id,
      { confirmation_id: p.confirmation_id },
      ctx({ now: new Date(T0.getTime() + 300_000 - 1) }),
    );
    expect(ok.status).toBe("PLACED");
  });

  it("any cart edit after preview → CART_CHANGED (even a quantity change)", async () => {
    const u = await cartWith();
    const p = await previewOrder(db, u.id, ctx());
    await updateCartItem(db, u.id, { dish_id: "D0001", quantity: 2 }, ctx());
    expect(await codeOf(placeOrder(db, u.id, { confirmation_id: p.confirmation_id }, ctx()))).toBe(
      "CART_CHANGED",
    );
    await clearCart(db, u.id, ctx());
    expect(await codeOf(placeOrder(db, u.id, { confirmation_id: p.confirmation_id }, ctx()))).toBe(
      "CART_CHANGED",
    );
  });

  it("over budget needs over_budget ack; > ₹2,000 also needs high_value", async () => {
    const u = await cartWith({}, "D0001", 6); // ₹2,180.90
    const p = await previewOrder(db, u.id, ctx());
    expect(p.required_acknowledgements).toEqual(["over_budget", "high_value"]);
    const missing = placeOrder(db, u.id, { confirmation_id: p.confirmation_id }, ctx());
    expect(await codeOf(missing)).toBe("ACK_REQUIRED");
    expect(
      await codeOf(
        placeOrder(
          db,
          u.id,
          { confirmation_id: p.confirmation_id, acknowledgements: ["over_budget"] },
          ctx(),
        ),
      ),
    ).toBe("ACK_REQUIRED");
    const o = await placeOrder(
      db,
      u.id,
      { confirmation_id: p.confirmation_id, acknowledgements: ["high_value", "over_budget"] },
      ctx(),
    );
    expect(o.total_rupees).toBe(2180.9);
  });

  it("a total exactly at the budget needs no acknowledgement", async () => {
    const u = await cartWith({ budgetPaise: 38_015 }); // D0001 ×1 = ₹380.15
    expect((await previewOrder(db, u.id, ctx())).required_acknowledgements).toEqual([]);
  });

  it("budget lowered after preview: place still requires over_budget (rechecked)", async () => {
    const u = await cartWith();
    const p = await previewOrder(db, u.id, ctx());
    const { users } = await import("../db/schema");
    await db.update(users).set({ budgetPaise: 100 }).where(eq(users.id, u.id));
    expect(await codeOf(placeOrder(db, u.id, { confirmation_id: p.confirmation_id }, ctx()))).toBe(
      "ACK_REQUIRED",
    );
  });

  it("restaurant closed after preview → RESTAURANT_CLOSED at place", async () => {
    const u = await cartWith({}, "D0027"); // R002
    const p = await previewOrder(db, u.id, ctx());
    await db.update(restaurants).set({ isOpen: false }).where(eq(restaurants.id, "R002"));
    try {
      expect(
        await codeOf(placeOrder(db, u.id, { confirmation_id: p.confirmation_id }, ctx())),
      ).toBe("RESTAURANT_CLOSED");
      expect(await codeOf(previewOrder(db, u.id, ctx()))).toBe("RESTAURANT_CLOSED");
    } finally {
      await db.update(restaurants).set({ isOpen: true }).where(eq(restaurants.id, "R002"));
    }
  });

  it("profile tightened after preview → DIET_CONFLICT / ALLERGEN_CONFLICT at place", async () => {
    const { users } = await import("../db/schema");
    const u = await cartWith({ diet: "nonveg" }, "D0002");
    const p = await previewOrder(db, u.id, ctx());
    await db.update(users).set({ diet: "veg" }).where(eq(users.id, u.id));
    expect(await codeOf(placeOrder(db, u.id, { confirmation_id: p.confirmation_id }, ctx()))).toBe(
      "DIET_CONFLICT",
    );

    const v = await cartWith({}, "D0010");
    const pv = await previewOrder(db, v.id, ctx());
    await db
      .update(users)
      .set({ allergens: ["peanut"] })
      .where(eq(users.id, v.id));
    expect(await codeOf(placeOrder(db, v.id, { confirmation_id: pv.confirmation_id }, ctx()))).toBe(
      "ALLERGEN_CONFLICT",
    );
    expect(await codeOf(previewOrder(db, v.id, ctx()))).toBe("ALLERGEN_CONFLICT");
  });

  it("a second unused preview can't place a second order after the cart is refilled", async () => {
    const u = await cartWith();
    const p1 = await previewOrder(db, u.id, ctx());
    const p2 = await previewOrder(db, u.id, ctx());
    await placeOrder(db, u.id, { confirmation_id: p1.confirmation_id }, ctx());
    await addToCart(db, u.id, { dish_id: "D0001" }, ctx()); // identical cart again
    expect(await codeOf(placeOrder(db, u.id, { confirmation_id: p2.confirmation_id }, ctx()))).toBe(
      "CONFIRMATION_EXPIRED",
    );
    expect(await db.select().from(orders).where(eq(orders.userId, u.id))).toHaveLength(1);
    // A fresh preview of the refilled cart works normally.
    const p3 = await previewOrder(db, u.id, ctx());
    await placeOrder(db, u.id, { confirmation_id: p3.confirmation_id }, ctx());
  });

  it("a price change between preview and place → CART_CHANGED (user never saw the new total)", async () => {
    const { dishes } = await import("../db/schema");
    const u = await cartWith({}, "D0027");
    const p = await previewOrder(db, u.id, ctx());
    await db.update(dishes).set({ pricePaise: 34_200 }).where(eq(dishes.id, "D0027"));
    try {
      expect(
        await codeOf(placeOrder(db, u.id, { confirmation_id: p.confirmation_id }, ctx())),
      ).toBe("CART_CHANGED");
    } finally {
      await db.update(dishes).set({ pricePaise: 34_100 }).where(eq(dishes.id, "D0027"));
    }
  });

  it("preview of an empty cart → CART_EMPTY", async () => {
    const u = await vegUser();
    expect(await codeOf(previewOrder(db, u.id, ctx()))).toBe("CART_EMPTY");
  });

  it("previews are stored with the cart hash and marked used on place", async () => {
    const u = await cartWith();
    const p = await previewOrder(db, u.id, ctx());
    await placeOrder(db, u.id, { confirmation_id: p.confirmation_id }, ctx());
    const [row] = await db
      .select()
      .from(orderPreviews)
      .where(eq(orderPreviews.id, p.confirmation_id));
    expect(row!.usedAt).not.toBeNull();
    expect(row!.cartHash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("tracking and cancellation", () => {
  async function placed(userOver = {}) {
    const u = await vegUser(userOver);
    await addToCart(db, u.id, { dish_id: "D0001" }, ctx());
    const p = await previewOrder(db, u.id, ctx());
    const o = await placeOrder(db, u.id, { confirmation_id: p.confirmation_id }, ctx());
    return { u, o };
  }

  it("track derives status from time and returns a timeline; latest when no id", async () => {
    const { u, o } = await placed();
    expect((await trackOrder(db, u.id, {}, later(30))).status).toBe("ACCEPTED");
    const t = await trackOrder(db, u.id, { order_id: o.order_id }, later(24 * 3600));
    expect(t.status).toBe("DELIVERED");
    expect(t.timeline.map((e) => e.status)).toEqual([
      "PLACED",
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
    ]);
    const [row] = await db.select().from(orders).where(eq(orders.id, o.order_id));
    expect(row!.status).toBe("DELIVERED"); // persisted lazily on read
  });

  it("track with no orders → ORDER_NOT_FOUND", async () => {
    const u = await vegUser();
    expect(await codeOf(trackOrder(db, u.id, {}, ctx()))).toBe("ORDER_NOT_FOUND");
  });

  it("cancel allowed while ACCEPTED; afterwards status is CANCELLED forever", async () => {
    const { u, o } = await placed();
    const c = await cancelOrder(db, u.id, { order_id: o.order_id }, later(30));
    expect(c.status).toBe("CANCELLED");
    expect((await trackOrder(db, u.id, { order_id: o.order_id }, later(99_999))).status).toBe(
      "CANCELLED",
    );
    expect(await codeOf(cancelOrder(db, u.id, { order_id: o.order_id }, later(31)))).toBe(
      "CANNOT_CANCEL",
    );
  });

  it("cancel at the PREPARING boundary → CANNOT_CANCEL", async () => {
    const { u, o } = await placed();
    expect(await codeOf(cancelOrder(db, u.id, { order_id: o.order_id }, later(60)))).toBe(
      "CANNOT_CANCEL",
    );
  });
});

describe("isolation: user A cannot see or touch user B's data", () => {
  it("separate carts; B's order invisible and uncancellable to A", async () => {
    const a = await vegUser();
    const b = await vegUser();
    await addToCart(db, b.id, { dish_id: "D0001" }, ctx());
    expect((await viewCart(db, a.id, ctx())).items).toEqual([]);
    const pb = await previewOrder(db, b.id, ctx());
    const ob = await placeOrder(db, b.id, { confirmation_id: pb.confirmation_id }, ctx());
    expect(await codeOf(trackOrder(db, a.id, { order_id: ob.order_id }, ctx()))).toBe(
      "ORDER_NOT_FOUND",
    );
    expect(await codeOf(trackOrder(db, a.id, {}, ctx()))).toBe("ORDER_NOT_FOUND");
    expect(await codeOf(cancelOrder(db, a.id, { order_id: ob.order_id }, ctx()))).toBe(
      "ORDER_NOT_FOUND",
    );
    expect((await trackOrder(db, b.id, { order_id: ob.order_id }, ctx())).status).toBe("PLACED");
  });
});
