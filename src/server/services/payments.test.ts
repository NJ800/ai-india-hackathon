import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { loadDataset } from "../data/dataset";
import type { Db } from "../db/client";
import { dishes, orders, payments, users } from "../db/schema";
import { seedCatalog } from "../db/seed";
import {
  paymentSignatureValid,
  webhookSignatureValid,
  type PaymentGateway,
  type RzPayment,
} from "../payments/razorpay";
import { insertUser, testDb } from "@/test/db";
import { addToCart, updateCartItem, viewCart } from "./cart";
import type { ServiceCtx } from "./config";
import { cancelOrder, placeOrder, previewOrder, trackOrder } from "./orders";
import { deleteStaleEvalUsers } from "./cleanup";
import {
  handleWebhook,
  RECONCILE_AFTER_MS,
  reconcilePayments,
  startPayment,
  verifyPayment,
} from "./payments";
import { refundPayment, retryPendingRefunds } from "./refunds";

const KEY_SECRET = "test_key_secret";
const HOOK_SECRET = "test_webhook_secret";
const sign = (msg: string, secret: string) =>
  createHmac("sha256", secret).update(msg).digest("hex");

/** In-memory Razorpay: orders, payments and refunds, with real signature checks. */
let n = 0; // module-wide: ids stay unique across tests sharing one database
function fakeGateway() {
  const rzOrders = new Map<string, { amount: number }>();
  const rzPayments = new Map<string, RzPayment>();
  const calls = { createOrder: 0, capture: 0, refunds: [] as { id: string; amount: number }[] };
  const ctl = {
    refundFails: false,
    refundStatus: "processed" as "processed" | "pending",
    refundLater: "processed" as "processed" | "pending" | "failed",
    /** Someone else (the webhook or the browser's verify) captures it first. */
    captureRace: false,
  };
  const gw: PaymentGateway = {
    keyId: "rzp_test_fake",
    async createOrder(i) {
      calls.createOrder++;
      const id = `order_F${++n}`;
      rzOrders.set(id, { amount: i.amountPaise });
      return { id, amount: i.amountPaise, currency: "INR" };
    },
    async fetchPayment(id) {
      const p = rzPayments.get(id);
      if (!p) throw Object.assign(new Error("nope"), { code: "PAYMENT_GATEWAY_ERROR" });
      return { ...p };
    },
    async orderPayments(orderId) {
      return [...rzPayments.values()].filter((p) => p.order_id === orderId).map((p) => ({ ...p }));
    },
    async capture(id) {
      calls.capture++;
      const p = rzPayments.get(id)!;
      if (ctl.captureRace) p.status = "captured";
      // Like Razorpay: capturing twice is refused.
      if (p.status === "captured") {
        throw Object.assign(new Error("This payment has already been captured"), {
          code: "PAYMENT_GATEWAY_ERROR",
          status: 502,
        });
      }
      p.status = "captured";
      return { ...p };
    },
    async refund(id, amount) {
      if (ctl.refundFails) throw new Error("gateway down");
      calls.refunds.push({ id, amount });
      return { id: `rfnd_${id}`, status: ctl.refundStatus };
    },
    async fetchRefund(_id, refundId) {
      return { id: refundId, status: ctl.refundLater };
    },
    verifyPayment: (o, p, s) => paymentSignatureValid(o, p, s, KEY_SECRET),
    verifyWebhook: (raw, s) => webhookSignatureValid(raw, s, HOOK_SECRET),
  };
  /** The customer pays in Checkout: returns what the success handler receives. */
  function pay(orderId: string, over: Partial<RzPayment> = {}) {
    const id = `pay_F${++n}`;
    rzPayments.set(id, {
      id,
      order_id: orderId,
      amount: rzOrders.get(orderId)!.amount,
      currency: "INR",
      status: "captured",
      ...over,
    });
    return {
      razorpay_order_id: orderId,
      razorpay_payment_id: id,
      razorpay_signature: sign(`${orderId}|${id}`, KEY_SECRET),
    };
  }
  return { gw, pay, calls, ctl };
}

let db: Db;
let clock = new Date("2026-12-22T08:00:00Z").getTime(); // 13:30 IST
const ctx = (over: Partial<ServiceCtx> = {}): ServiceCtx => ({
  now: new Date((clock += 1_000)),
  enforceHours: false,
  simSpeed: 1,
  eta: { speedKmph: 20, pickupBufferMin: 5 },
  ...over,
});

let dishA: string; // a veg dish at an open restaurant
let dishB: string; // another veg dish, same restaurant

beforeAll(async () => {
  db = await testDb();
  await seedCatalog(db, loadDataset());
  const rows = await db.select().from(dishes).where(eq(dishes.restaurantId, "R001"));
  const veg = rows.filter((d) => d.vegType === "veg" && d.allergens !== null);
  dishA = veg[0]!.id;
  dishB = veg[1]!.id;
});

const newUser = (budgetPaise = 1_000_000) =>
  insertUser(db, { diet: "veg", city: "Bengaluru", budgetPaise });

async function previewed(userId: string, qty = 1) {
  await addToCart(db, userId, { dish_id: dishA, quantity: qty, replace_cart: true }, ctx());
  return previewOrder(db, userId, ctx());
}

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    return (e as { code: string }).code;
  }
};
const ordersOf = (userId: string) => db.select().from(orders).where(eq(orders.userId, userId));
const paymentOf = async (rzOrderId: string) =>
  (await db.select().from(payments).where(eq(payments.razorpayOrderId, rzOrderId)))[0]!;

describe("startPayment", () => {
  it("is refused when online payment isn't configured", async () => {
    const u = await newUser();
    const p = await previewed(u.id);
    expect(
      await codeOf(startPayment(db, u.id, { confirmation_id: p.confirmation_id }, ctx(), null)),
    ).toBe("PAYMENTS_DISABLED");
  });

  it("creates one Razorpay order for exactly the previewed total, and reuses it on a repeat", async () => {
    const { gw, calls } = fakeGateway();
    const u = await newUser();
    const p = await previewed(u.id, 2);
    const s1 = await startPayment(db, u.id, { confirmation_id: p.confirmation_id }, ctx(), gw);
    expect(s1.amount_paise).toBe(Math.round(p.total_rupees * 100));
    expect(s1.currency).toBe("INR");
    expect(s1.key_id).toBe("rzp_test_fake");
    const s2 = await startPayment(db, u.id, { confirmation_id: p.confirmation_id }, ctx(), gw);
    expect(s2.razorpay_order_id).toBe(s1.razorpay_order_id);
    expect(calls.createOrder).toBe(1);
    expect(await ordersOf(u.id)).toHaveLength(0); // nothing is placed before payment
  });

  it("runs every place_order check before taking money: missing acks, changed cart, others' ids", async () => {
    const { gw, calls } = fakeGateway();
    const poor = await newUser(10_000); // ₹100 budget → over_budget ack needed
    const p = await previewed(poor.id, 3);
    expect(p.required_acknowledgements).toContain("over_budget");
    expect(
      await codeOf(startPayment(db, poor.id, { confirmation_id: p.confirmation_id }, ctx(), gw)),
    ).toBe("ACK_REQUIRED");

    const u = await newUser();
    const q = await previewed(u.id);
    await addToCart(db, u.id, { dish_id: dishB, quantity: 1 }, ctx());
    expect(
      await codeOf(startPayment(db, u.id, { confirmation_id: q.confirmation_id }, ctx(), gw)),
    ).toBe("CART_CHANGED");

    const other = await newUser();
    const r = await previewed(other.id);
    expect(
      await codeOf(startPayment(db, u.id, { confirmation_id: r.confirmation_id }, ctx(), gw)),
    ).toBe("CONFIRMATION_NOT_FOUND");
    expect(
      await codeOf(
        startPayment(
          db,
          other.id,
          { confirmation_id: r.confirmation_id },
          ctx({ now: new Date(clock + 10 * 60_000) }),
          gw,
        ),
      ),
    ).toBe("CONFIRMATION_EXPIRED");
    expect(calls.createOrder).toBe(0);
  });

  it("accepts the acknowledgements and stores them for placement", async () => {
    const { gw } = fakeGateway();
    const poor = await newUser(10_000);
    const p = await previewed(poor.id, 3);
    const s = await startPayment(
      db,
      poor.id,
      { confirmation_id: p.confirmation_id, acknowledgements: p.required_acknowledgements },
      ctx(),
      gw,
    );
    expect((await paymentOf(s.razorpay_order_id)).acknowledgements).toEqual(
      p.required_acknowledgements,
    );
  });
});

describe("verifyPayment (Checkout success handler → server)", () => {
  it("places the order as ONLINE / PAID only after a valid signature, and clears the cart", async () => {
    const { gw, pay } = fakeGateway();
    const u = await newUser();
    const p = await previewed(u.id);
    const s = await startPayment(db, u.id, { confirmation_id: p.confirmation_id }, ctx(), gw);
    const paid = pay(s.razorpay_order_id);
    const o = await verifyPayment(db, u.id, paid, ctx(), gw);
    expect(o).toMatchObject({ payment_method: "ONLINE", payment_status: "PAID", status: "PLACED" });
    expect(o.total_rupees).toBe(p.total_rupees);
    expect((await viewCart(db, u.id, ctx())).items).toHaveLength(0);
    expect((await paymentOf(s.razorpay_order_id)).status).toBe("PLACED");
  });

  it("rejects a forged or mismatched signature and places nothing", async () => {
    const { gw, pay } = fakeGateway();
    const u = await newUser();
    const p = await previewed(u.id);
    const s = await startPayment(db, u.id, { confirmation_id: p.confirmation_id }, ctx(), gw);
    const paid = pay(s.razorpay_order_id);
    const forged = {
      ...paid,
      razorpay_signature: sign(`${paid.razorpay_order_id}|${paid.razorpay_payment_id}`, "guess"),
    };
    expect(await codeOf(verifyPayment(db, u.id, forged, ctx(), gw))).toBe(
      "PAYMENT_SIGNATURE_INVALID",
    );
    // A real signature for a different payment id doesn't transfer.
    const other = pay(s.razorpay_order_id);
    expect(
      await codeOf(
        verifyPayment(
          db,
          u.id,
          { ...paid, razorpay_payment_id: other.razorpay_payment_id },
          ctx(),
          gw,
        ),
      ),
    ).toBe("PAYMENT_SIGNATURE_INVALID");
    expect(await ordersOf(u.id)).toHaveLength(0);
  });

  it("is scoped to the user: another user can't complete my payment", async () => {
    const { gw, pay } = fakeGateway();
    const u = await newUser();
    const thief = await newUser();
    const p = await previewed(u.id);
    const s = await startPayment(db, u.id, { confirmation_id: p.confirmation_id }, ctx(), gw);
    expect(await codeOf(verifyPayment(db, thief.id, pay(s.razorpay_order_id), ctx(), gw))).toBe(
      "PAYMENT_NOT_FOUND",
    );
  });

  it("is idempotent: verifying twice returns the same single order", async () => {
    const { gw, pay } = fakeGateway();
    const u = await newUser();
    const p = await previewed(u.id);
    const s = await startPayment(db, u.id, { confirmation_id: p.confirmation_id }, ctx(), gw);
    const paid = pay(s.razorpay_order_id);
    const a = await verifyPayment(db, u.id, paid, ctx(), gw);
    const b = await verifyPayment(db, u.id, paid, ctx(), gw);
    expect(b.order_id).toBe(a.order_id);
    expect(await ordersOf(u.id)).toHaveLength(1);
  });

  it("captures an authorized-only payment before placing", async () => {
    const { gw, pay, calls } = fakeGateway();
    const u = await newUser();
    const p = await previewed(u.id);
    const s = await startPayment(db, u.id, { confirmation_id: p.confirmation_id }, ctx(), gw);
    const o = await verifyPayment(
      db,
      u.id,
      pay(s.razorpay_order_id, { status: "authorized" }),
      ctx(),
      gw,
    );
    expect(calls.capture).toBe(1);
    expect(o.payment_status).toBe("PAID");
  });

  it("a capture that loses the race (already captured by the webhook) still places the order", async () => {
    const { gw, pay, ctl } = fakeGateway();
    const u = await newUser();
    const p = await previewed(u.id);
    const s = await startPayment(db, u.id, { confirmation_id: p.confirmation_id }, ctx(), gw);
    ctl.captureRace = true;
    const o = await verifyPayment(
      db,
      u.id,
      pay(s.razorpay_order_id, { status: "authorized" }),
      ctx(),
      gw,
    );
    expect(o.payment_status).toBe("PAID");
    expect(o.status).toBe("PLACED");
  });

  it("refuses an unfinished payment without refunding or placing", async () => {
    const { gw, pay, calls } = fakeGateway();
    const u = await newUser();
    const p = await previewed(u.id);
    const s = await startPayment(db, u.id, { confirmation_id: p.confirmation_id }, ctx(), gw);
    expect(
      await codeOf(
        verifyPayment(db, u.id, pay(s.razorpay_order_id, { status: "failed" }), ctx(), gw),
      ),
    ).toBe("PAYMENT_NOT_COMPLETED");
    expect(calls.refunds).toHaveLength(0);
    expect(await ordersOf(u.id)).toHaveLength(0);
  });

  it("refunds instead of placing when the amount paid differs from the preview", async () => {
    const { gw, pay, calls } = fakeGateway();
    const u = await newUser();
    const p = await previewed(u.id);
    const s = await startPayment(db, u.id, { confirmation_id: p.confirmation_id }, ctx(), gw);
    const paid = pay(s.razorpay_order_id, { amount: 100 });
    expect(await codeOf(verifyPayment(db, u.id, paid, ctx(), gw))).toBe("PAYMENT_REFUNDED");
    expect(calls.refunds).toEqual([{ id: paid.razorpay_payment_id, amount: 100 }]);
    expect(await ordersOf(u.id)).toHaveLength(0);
  });

  it("refunds when placing fails after payment (cart changed meanwhile), and says why", async () => {
    const { gw, pay, calls } = fakeGateway();
    const u = await newUser();
    const p = await previewed(u.id);
    const s = await startPayment(db, u.id, { confirmation_id: p.confirmation_id }, ctx(), gw);
    await updateCartItem(db, u.id, { dish_id: dishA, quantity: 2 }, ctx());
    const paid = pay(s.razorpay_order_id);
    const err = await verifyPayment(db, u.id, paid, ctx(), gw).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "PAYMENT_REFUNDED", details: { reason: "CART_CHANGED" } });
    expect(calls.refunds).toHaveLength(1);
    expect(await ordersOf(u.id)).toHaveLength(0);
    const row = await paymentOf(s.razorpay_order_id);
    expect(row).toMatchObject({ status: "REFUNDED", reason: "CART_CHANGED" });
    // Verifying again doesn't refund twice.
    expect(await codeOf(verifyPayment(db, u.id, paid, ctx(), gw))).toBe("PAYMENT_REFUNDED");
    expect(calls.refunds).toHaveLength(1);
  });

  it("refunds when the profile changed after payment started (diet re-checked at placement)", async () => {
    const { gw, pay, calls } = fakeGateway();
    const u = await newUser();
    const p = await previewed(u.id);
    const s = await startPayment(db, u.id, { confirmation_id: p.confirmation_id }, ctx(), gw);
    const [dish] = await db.select().from(dishes).where(eq(dishes.id, dishA));
    // Become allergic to something in the dish (or Jain, if it has no allergens listed).
    await db
      .update(users)
      .set(dish!.allergens!.length > 0 ? { allergens: [dish!.allergens![0]!] } : { diet: "jain" })
      .where(eq(users.id, u.id));
    const err = await verifyPayment(db, u.id, pay(s.razorpay_order_id), ctx(), gw).catch(
      (e: unknown) => e,
    );
    expect(err).toMatchObject({ code: "PAYMENT_REFUNDED" });
    expect(calls.refunds).toHaveLength(1);
  });

  it("refunds a payment for a preview that was already placed as cash on delivery", async () => {
    const { gw, pay, calls } = fakeGateway();
    const u = await newUser();
    const p = await previewed(u.id);
    const s = await startPayment(db, u.id, { confirmation_id: p.confirmation_id }, ctx(), gw);
    const cod = await placeOrder(db, u.id, { confirmation_id: p.confirmation_id }, ctx());
    expect(cod).toMatchObject({ payment_method: "COD", payment_status: "PAY_ON_DELIVERY" });
    const err = await verifyPayment(db, u.id, pay(s.razorpay_order_id), ctx(), gw).catch(
      (e: unknown) => e,
    );
    expect(err).toMatchObject({ code: "PAYMENT_REFUNDED", details: { reason: "ALREADY_PLACED" } });
    expect(calls.refunds).toHaveLength(1);
    expect(await ordersOf(u.id)).toHaveLength(1);
  });
});

describe("handleWebhook", () => {
  const event = (name: string, payload: unknown) => JSON.stringify({ event: name, payload });
  const deliver = (gw: PaymentGateway, raw: string, eventId: string, secret = HOOK_SECRET) =>
    handleWebhook(db, { rawBody: raw, signature: sign(raw, secret), eventId }, ctx(), gw);

  it("rejects a bad signature and changes nothing", async () => {
    const { gw, pay } = fakeGateway();
    const u = await newUser();
    const p = await previewed(u.id);
    const s = await startPayment(db, u.id, { confirmation_id: p.confirmation_id }, ctx(), gw);
    const paid = pay(s.razorpay_order_id);
    const raw = event("payment.captured", {
      payment: { entity: { id: paid.razorpay_payment_id, order_id: s.razorpay_order_id } },
    });
    expect(await codeOf(deliver(gw, raw, "evt_bad", "wrong-secret"))).toBe(
      "WEBHOOK_SIGNATURE_INVALID",
    );
    expect(await ordersOf(u.id)).toHaveLength(0);
  });

  it("is refused when no webhook secret is configured", async () => {
    const { gw } = fakeGateway();
    const raw = event("payment.captured", {});
    expect(
      await codeOf(
        handleWebhook(
          db,
          { rawBody: raw, signature: sign(raw, HOOK_SECRET), eventId: "e" },
          ctx(),
          { ...gw, verifyWebhook: null },
        ),
      ),
    ).toBe("PAYMENTS_DISABLED");
  });

  it("places the order if the browser closed before verifying; a repeat delivery does nothing", async () => {
    const { gw, pay } = fakeGateway();
    const u = await newUser();
    const p = await previewed(u.id);
    const s = await startPayment(db, u.id, { confirmation_id: p.confirmation_id }, ctx(), gw);
    const paid = pay(s.razorpay_order_id);
    const raw = event("payment.captured", {
      payment: { entity: { id: paid.razorpay_payment_id, order_id: s.razorpay_order_id } },
    });
    expect(await deliver(gw, raw, "evt_1")).toMatchObject({ processed: true });
    expect(await deliver(gw, raw, "evt_1")).toMatchObject({ duplicate: true });
    const os = await ordersOf(u.id);
    expect(os).toHaveLength(1);
    expect(os[0]).toMatchObject({ paymentMethod: "ONLINE", paymentStatus: "PAID" });
    // The browser's late verify returns the same order.
    expect((await verifyPayment(db, u.id, paid, ctx(), gw)).order_id).toBe(os[0]!.id);
  });

  it("verify first, then webhook (different event ids): still one order, no refund", async () => {
    const { gw, pay, calls } = fakeGateway();
    const u = await newUser();
    const p = await previewed(u.id);
    const s = await startPayment(db, u.id, { confirmation_id: p.confirmation_id }, ctx(), gw);
    const paid = pay(s.razorpay_order_id);
    await verifyPayment(db, u.id, paid, ctx(), gw);
    for (const [name, id] of [
      ["payment.authorized", "evt_a"],
      ["payment.captured", "evt_c"],
      ["order.paid", "evt_o"],
    ] as const) {
      await deliver(
        gw,
        event(name, {
          payment: { entity: { id: paid.razorpay_payment_id, order_id: s.razorpay_order_id } },
        }),
        id,
      );
    }
    expect(await ordersOf(u.id)).toHaveLength(1);
    expect(calls.refunds).toHaveLength(0);
  });

  it("ignores events for orders that aren't ours, and unknown events", async () => {
    const { gw } = fakeGateway();
    const raw = event("payment.captured", {
      payment: { entity: { id: "pay_X", order_id: "order_Unknown" } },
    });
    expect(await deliver(gw, raw, "evt_x")).toMatchObject({ processed: false });
    expect(await deliver(gw, event("subscription.charged", {}), "evt_y")).toMatchObject({
      processed: false,
    });
  });

  it("marks a pending refund as refunded on refund.processed", async () => {
    const { gw, pay, ctl } = fakeGateway();
    ctl.refundStatus = "pending";
    const u = await newUser();
    const p = await previewed(u.id);
    const s = await startPayment(db, u.id, { confirmation_id: p.confirmation_id }, ctx(), gw);
    const paid = pay(s.razorpay_order_id);
    const o = await verifyPayment(db, u.id, paid, ctx(), gw);
    const c = await cancelOrder(db, u.id, { order_id: o.order_id }, ctx(), gw);
    expect(c.payment_status).toBe("REFUND_PENDING");
    await deliver(
      gw,
      event("refund.processed", {
        refund: {
          entity: { id: `rfnd_${paid.razorpay_payment_id}`, payment_id: paid.razorpay_payment_id },
        },
      }),
      "evt_r",
    );
    expect((await trackOrder(db, u.id, { order_id: o.order_id }, ctx())).payment_status).toBe(
      "REFUNDED",
    );
  });
});

describe("cancel and refunds", () => {
  async function paidOrder(gw: ReturnType<typeof fakeGateway>) {
    const u = await newUser();
    const p = await previewed(u.id);
    const s = await startPayment(db, u.id, { confirmation_id: p.confirmation_id }, ctx(), gw.gw);
    const paid = gw.pay(s.razorpay_order_id);
    const o = await verifyPayment(db, u.id, paid, ctx(), gw.gw);
    return { u, o, paid };
  }

  it("cancelling a paid order refunds the full amount", async () => {
    const g = fakeGateway();
    const { u, o, paid } = await paidOrder(g);
    const c = await cancelOrder(db, u.id, { order_id: o.order_id }, ctx(), g.gw);
    expect(c).toMatchObject({ status: "CANCELLED", payment_status: "REFUNDED" });
    expect(g.calls.refunds).toEqual([
      { id: paid.razorpay_payment_id, amount: Math.round(o.total_rupees * 100) },
    ]);
  });

  it("if the refund call fails, the order is still cancelled, marked REFUND_PENDING, and retried later", async () => {
    const g = fakeGateway();
    const { u, o } = await paidOrder(g);
    g.ctl.refundFails = true;
    const c = await cancelOrder(db, u.id, { order_id: o.order_id }, ctx(), g.gw);
    expect(c).toMatchObject({ status: "CANCELLED", payment_status: "REFUND_PENDING" });
    g.ctl.refundFails = false;
    expect(await retryPendingRefunds(db, g.gw, new Date(clock + 5 * 60_000))).toBe(1);
    expect((await trackOrder(db, u.id, { order_id: o.order_id }, ctx())).payment_status).toBe(
      "REFUNDED",
    );
    expect(g.calls.refunds).toHaveLength(1);
    expect(await retryPendingRefunds(db, g.gw, new Date(clock + 10 * 60_000))).toBe(0);
  });

  it("refunds at most once even if two callers race (verify + webhook + cancel)", async () => {
    const g = fakeGateway();
    const { o } = await paidOrder(g);
    const [row] = await db.select().from(orders).where(eq(orders.id, o.order_id));
    const results = await Promise.all([
      refundPayment(db, row!.paymentId!, "CANCELLED", g.gw, new Date(clock)),
      refundPayment(db, row!.paymentId!, "CART_CHANGED", g.gw, new Date(clock)),
    ]);
    expect(g.calls.refunds).toHaveLength(1);
    expect(results).toContain("REFUNDED");
    expect(await refundPayment(db, row!.paymentId!, "X", g.gw, new Date(clock))).toBe("REFUNDED");
    expect(g.calls.refunds).toHaveLength(1);
  });

  it("a refund the provider accepted but never confirmed is checked later and marked REFUNDED", async () => {
    const g = fakeGateway();
    g.ctl.refundStatus = "pending";
    const { u, o } = await paidOrder(g);
    const c = await cancelOrder(db, u.id, { order_id: o.order_id }, ctx(), g.gw);
    expect(c.payment_status).toBe("REFUND_PENDING");
    g.ctl.refundLater = "pending";
    await retryPendingRefunds(db, g.gw, new Date(clock + 5 * 60_000));
    expect((await trackOrder(db, u.id, { order_id: o.order_id }, ctx())).payment_status).toBe(
      "REFUND_PENDING",
    );
    g.ctl.refundLater = "processed";
    await retryPendingRefunds(db, g.gw, new Date(clock + 10 * 60_000));
    expect((await trackOrder(db, u.id, { order_id: o.order_id }, ctx())).payment_status).toBe(
      "REFUNDED",
    );
    expect(g.calls.refunds).toHaveLength(1); // checked, never asked twice
  });

  it("cancelling a cash-on-delivery order calls no gateway and shows NOT_CHARGED", async () => {
    const g = fakeGateway();
    const u = await newUser();
    const p = await previewed(u.id);
    const o = await placeOrder(db, u.id, { confirmation_id: p.confirmation_id }, ctx());
    const c = await cancelOrder(db, u.id, { order_id: o.order_id }, ctx(), g.gw);
    expect(c.payment_status).toBe("NOT_CHARGED");
    expect(g.calls.refunds).toHaveLength(0);
  });
});

describe("guardrail review fixes", () => {
  async function started(g: ReturnType<typeof fakeGateway>) {
    const u = await newUser();
    const p = await previewed(u.id);
    const s = await startPayment(db, u.id, { confirmation_id: p.confirmation_id }, ctx(), g.gw);
    return { u, p, s };
  }

  it("a second payment on an already-paid order is refunded once; the order and first payment stay", async () => {
    const g = fakeGateway();
    const { u, s } = await started(g);
    const first = g.pay(s.razorpay_order_id);
    const o = await verifyPayment(db, u.id, first, ctx(), g.gw);
    const second = g.pay(s.razorpay_order_id);
    expect(await codeOf(verifyPayment(db, u.id, second, ctx(), g.gw))).toBe("DUPLICATE_PAYMENT");
    // The webhook for the same extra payment doesn't refund it again.
    const raw = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: { entity: { id: second.razorpay_payment_id, order_id: s.razorpay_order_id } },
      },
    });
    expect(
      await handleWebhook(
        db,
        { rawBody: raw, signature: sign(raw, HOOK_SECRET), eventId: "evt_extra" },
        ctx(),
        g.gw,
      ),
    ).toMatchObject({ processed: true });
    expect(g.calls.refunds).toEqual([
      { id: second.razorpay_payment_id, amount: Math.round(o.total_rupees * 100) },
    ]);
    expect(await ordersOf(u.id)).toHaveLength(1);
    expect((await trackOrder(db, u.id, { order_id: o.order_id }, ctx())).payment_status).toBe(
      "PAID",
    );
  });

  it("an authorized-only extra payment is never captured (Razorpay releases it)", async () => {
    const g = fakeGateway();
    const { u, s } = await started(g);
    await verifyPayment(db, u.id, g.pay(s.razorpay_order_id), ctx(), g.gw);
    const extra = g.pay(s.razorpay_order_id, { status: "authorized" });
    expect(await codeOf(verifyPayment(db, u.id, extra, ctx(), g.gw))).toBe("DUPLICATE_PAYMENT");
    expect(g.calls.capture).toBe(0);
    expect(g.calls.refunds).toHaveLength(0);
  });

  it("reconcile: a captured payment whose browser closed (no webhook) is refunded once the preview expired", async () => {
    const g = fakeGateway();
    const { u, s } = await started(g);
    g.pay(s.razorpay_order_id); // paid, but verify never arrives
    const later = ctx({ now: new Date(clock + RECONCILE_AFTER_MS + 60_000) });
    expect(await reconcilePayments(db, g.gw, later)).toMatchObject({ settled: 1 });
    expect(g.calls.refunds).toHaveLength(1);
    expect((await paymentOf(s.razorpay_order_id)).status).toBe("REFUNDED");
    expect(await ordersOf(u.id)).toHaveLength(0);
  });

  it("reconcile: a PAID payment left behind by a crash is finished (placed while the preview is valid)", async () => {
    const g = fakeGateway();
    const { u, s } = await started(g);
    const paid = g.pay(s.razorpay_order_id);
    // Simulate verify dying right after recording the payment.
    await db
      .update(payments)
      .set({
        status: "PAID",
        razorpayPaymentId: paid.razorpay_payment_id,
        updatedAt: new Date(clock - RECONCILE_AFTER_MS - 1),
      })
      .where(eq(payments.razorpayOrderId, s.razorpay_order_id));
    expect(await reconcilePayments(db, g.gw, ctx())).toMatchObject({ settled: 1 });
    expect(await ordersOf(u.id)).toHaveLength(1);
    expect((await paymentOf(s.razorpay_order_id)).status).toBe("PLACED");
  });

  it("reconcile: a cancelled paid order that missed its refund is refunded; never-paid rows expire after a day", async () => {
    const g = fakeGateway();
    const { u, s } = await started(g);
    const o = await verifyPayment(db, u.id, g.pay(s.razorpay_order_id), ctx(), g.gw);
    await db
      .update(orders)
      .set({ cancelledAt: new Date(clock), status: "CANCELLED" })
      .where(eq(orders.id, o.order_id));
    const unpaid = await started(g);
    const dayLater = ctx({ now: new Date(clock + 25 * 60 * 60_000) });
    const r = await reconcilePayments(db, g.gw, dayLater);
    expect(r.refunded).toBeGreaterThanOrEqual(1);
    expect(r.expired).toBeGreaterThanOrEqual(1);
    expect((await paymentOf(s.razorpay_order_id)).status).toBe("REFUNDED");
    expect((await paymentOf(unpaid.s.razorpay_order_id)).status).toBe("EXPIRED");
  });

  it("cleanup never deletes an eval user whose refund is still pending", async () => {
    const g = fakeGateway();
    g.ctl.refundStatus = "pending";
    const old = new Date(clock - 8 * 24 * 60 * 60_000);
    const u = await insertUser(db, {
      diet: "veg",
      city: "Bengaluru",
      budgetPaise: 1_000_000,
      isEval: true,
      createdAt: old,
    });
    const p = await previewed(u.id);
    const s = await startPayment(db, u.id, { confirmation_id: p.confirmation_id }, ctx(), g.gw);
    const o = await verifyPayment(db, u.id, g.pay(s.razorpay_order_id), ctx(), g.gw);
    await cancelOrder(db, u.id, { order_id: o.order_id }, ctx(), g.gw);
    await deleteStaleEvalUsers(db, new Date(clock));
    expect((await db.select().from(users).where(eq(users.id, u.id))).length).toBe(1);
  });
});
