import { createHash } from "node:crypto";
import { and, asc, eq, isNotNull, lt } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { orders, paymentEvents, payments, restaurants, type Payment } from "../db/schema";
import { AppError, parseOrThrow } from "../errors";
import type { PaymentGateway } from "../payments/razorpay";
import type { ServiceCtx } from "./config";
import { checkPlace, placeOrder, placeOrderSchema, trackOrder } from "./orders";
import { refundFailed, refundPayment, refundProcessed } from "./refunds";
import { rupees } from "./pricing";

/**
 * Online payment (B8, Razorpay TEST MODE, web checkout only). Pay first, then place:
 *
 * 1. startPayment: every place_order check runs first (confirmation, cart unchanged,
 *    acknowledgements, open, diet/allergens). Only then is a Razorpay order created,
 *    for exactly the previewed total. Nothing is placed yet.
 * 2. verifyPayment (browser) or the webhook (if the browser closed): the signature is
 *    checked against OUR stored Razorpay order id, the payment is fetched and its
 *    amount compared, then placeOrder runs with the same checks as cash on delivery.
 * 3. If placing fails after the money moved (cart changed, preview expired, profile
 *    changed, already placed), the payment is refunded in full, exactly once.
 *
 * MCP place_order never comes here: it is always cash on delivery.
 */

export const verifyPaymentSchema = z.object({
  razorpay_order_id: z.string().max(64),
  razorpay_payment_id: z.string().max(64),
  razorpay_signature: z.string().max(128),
});

const disabled = () =>
  new AppError("PAYMENTS_DISABLED", "Online payment isn't available. Pay on delivery.", 404);

export function paymentsInfo(gateway: PaymentGateway | null) {
  return gateway
    ? { enabled: true, test_mode: true, key_id: gateway.keyId }
    : { enabled: false, test_mode: true, key_id: null };
}

function refunded(reason: string, message: string, refundStatus: string) {
  return new AppError(
    "PAYMENT_REFUNDED",
    `The order couldn't be placed, so your payment is being refunded in full. ${message}`,
    409,
    { reason, refund_status: refundStatus },
  );
}

/** Step 1: checks, then a Razorpay order for the previewed total. Idempotent per confirmation. */
export async function startPayment(
  db: Db,
  userId: string,
  input: unknown,
  ctx: ServiceCtx,
  gateway: PaymentGateway | null,
) {
  if (!gateway) throw disabled();
  const f = parseOrThrow(placeOrderSchema, input);
  const { p, existing } = await db.transaction(async (tx) => {
    const c = await checkPlace(tx, userId, f, ctx);
    if (c.placed) {
      throw new AppError("ALREADY_PLACED", "This order was already placed", 409, {
        order_id: c.orderId,
      });
    }
    const [row] = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.previewId, c.p.id), eq(payments.userId, userId)));
    return { p: c.p, existing: row };
  });

  let row: Payment | undefined = existing;
  if (row && row.status !== "CREATED") {
    throw row.status === "PAID" || row.status === "PLACED"
      ? new AppError("ALREADY_PAID", "This order is already paid", 409)
      : refunded(row.reason ?? "REFUNDED", "Preview the order again.", row.status);
  }
  if (row) {
    // Same Razorpay order (Checkout allows retries); keep the latest checked acknowledgements.
    await db
      .update(payments)
      .set({ acknowledgements: f.acknowledgements, updatedAt: ctx.now })
      .where(eq(payments.id, row.id));
  } else {
    const rz = await gateway.createOrder({
      amountPaise: p.totalPaise,
      receipt: p.id,
      notes: { confirmation_id: p.id },
    });
    if (rz.amount !== p.totalPaise || rz.currency !== "INR" || !/^order_\w+$/.test(rz.id)) {
      throw new AppError("PAYMENT_GATEWAY_ERROR", "The payment provider returned a bad order", 502);
    }
    [row] = await db
      .insert(payments)
      .values({
        userId,
        previewId: p.id,
        razorpayOrderId: rz.id,
        amountPaise: p.totalPaise,
        acknowledgements: f.acknowledgements,
        status: "CREATED",
        createdAt: ctx.now,
        updatedAt: ctx.now,
      })
      .onConflictDoNothing({ target: payments.previewId })
      .returning();
    // A double click raced us: use the row that won (the extra Razorpay order is never paid).
    row ??= (await db.select().from(payments).where(eq(payments.previewId, p.id)))[0];
  }
  const [r] = await db.select().from(restaurants).where(eq(restaurants.id, p.restaurantId));
  return {
    payment_id: row!.id,
    key_id: gateway.keyId,
    razorpay_order_id: row!.razorpayOrderId,
    amount_paise: row!.amountPaise,
    currency: "INR" as const,
    total_rupees: rupees(row!.amountPaise),
    restaurant_name: r?.name ?? p.restaurantId,
    expires_at: p.expiresAt.toISOString(),
  };
}

async function placedOrder(db: Db, row: Payment, ctx: ServiceCtx) {
  const [o] = await db.select({ id: orders.id }).from(orders).where(eq(orders.paymentId, row.id));
  if (!o) throw new AppError("ORDER_NOT_FOUND", "No such order", 404);
  return trackOrder(db, row.userId, { order_id: o.id }, ctx);
}

/**
 * Step 2, shared by verify and the webhook. Safe to run twice or concurrently:
 * status moves forward only with conditional updates, placeOrder is idempotent
 * per confirmation, and refundPayment refunds at most once.
 */
async function settle(
  db: Db,
  paymentRowId: string,
  razorpayPaymentId: string,
  ctx: ServiceCtx,
  gateway: PaymentGateway,
) {
  let [row] = await db.select().from(payments).where(eq(payments.id, paymentRowId));
  if (!row) throw new AppError("PAYMENT_NOT_FOUND", "No such payment", 404);
  // A second payment on the same Razorpay order (retry in another tab, a late UPI): refund it.
  if (row.razorpayPaymentId && row.razorpayPaymentId !== razorpayPaymentId) {
    return refundExtraPayment(db, row, razorpayPaymentId, gateway);
  }
  if (row.status === "PLACED") return placedOrder(db, row, ctx);
  if (row.status === "REFUND_PENDING" || row.status === "REFUNDED") {
    throw refunded(row.reason ?? "REFUNDED", "", row.status);
  }

  const rp = await gateway.fetchPayment(razorpayPaymentId);
  if (rp.order_id !== row.razorpayOrderId) {
    throw new AppError("PAYMENT_NOT_FOUND", "That payment isn't for this order", 404);
  }
  if (rp.status !== "authorized" && rp.status !== "captured") {
    throw new AppError("PAYMENT_NOT_COMPLETED", "The payment didn't go through. Try again.", 409, {
      payment_status: rp.status,
    });
  }
  const amountOk = rp.amount === row.amountPaise && rp.currency === "INR";
  await db
    .update(payments)
    .set({
      status: "PAID",
      razorpayPaymentId,
      // Refunds return what was actually paid.
      ...(amountOk ? {} : { amountPaise: rp.amount }),
      updatedAt: ctx.now,
    })
    .where(and(eq(payments.id, row.id), eq(payments.status, "CREATED")));
  [row] = await db.select().from(payments).where(eq(payments.id, paymentRowId));
  // Another payment won the CREATED → PAID race: this one is the extra.
  if (row!.razorpayPaymentId !== razorpayPaymentId) {
    return refundExtraPayment(db, row!, razorpayPaymentId, gateway);
  }
  if (rp.status === "authorized") await captureOnce(gateway, razorpayPaymentId, rp.amount);

  try {
    if (!amountOk) {
      throw new AppError("AMOUNT_MISMATCH", "The amount paid doesn't match the order total.", 409);
    }
    const order = await placeOrder(
      db,
      row!.userId,
      { confirmation_id: row!.previewId, acknowledgements: row!.acknowledgements },
      ctx,
      { paymentId: row!.id },
    );
    const [o] = await db
      .select({ paymentId: orders.paymentId })
      .from(orders)
      .where(eq(orders.id, order.order_id));
    if (o?.paymentId !== row!.id) {
      throw new AppError(
        "ALREADY_PLACED",
        "This order was already placed as cash on delivery.",
        409,
      );
    }
    await db
      .update(payments)
      .set({ status: "PLACED", updatedAt: ctx.now })
      .where(and(eq(payments.id, row!.id), eq(payments.status, "PAID")));
    return order;
  } catch (e) {
    if (!(e instanceof AppError)) throw e; // transient: stays PAID; the webhook retry finishes it
    const status = await refundPayment(db, row!.id, e.code, gateway, ctx.now);
    throw refunded(e.code, e.message, status);
  }
}

/**
 * Capture, tolerating the race where the browser's verify and Razorpay's
 * webhook both see "authorized": the loser's capture is refused, so re-read
 * the payment and accept it if it is captured now (seen live).
 */
async function captureOnce(gateway: PaymentGateway, id: string, amount: number) {
  try {
    await gateway.capture(id, amount);
  } catch (err) {
    const now = await gateway.fetchPayment(id).catch(() => null);
    if (now?.status !== "captured") throw err;
  }
}

/**
 * Refund (once) a captured payment that isn't the one recorded for this order.
 * An authorized-only extra is never captured, so Razorpay releases it by itself.
 * Idempotency: a payment_events row keyed on the Razorpay payment id.
 */
async function refundExtraPayment(
  db: Db,
  row: Payment,
  razorpayPaymentId: string,
  gateway: PaymentGateway,
): Promise<never> {
  const rp = await gateway.fetchPayment(razorpayPaymentId);
  if (rp.order_id !== row.razorpayOrderId) {
    throw new AppError("PAYMENT_NOT_FOUND", "That payment isn't for this order", 404);
  }
  if (rp.status === "captured") {
    const key = `extra-refund:${razorpayPaymentId}`;
    const [claim] = await db
      .insert(paymentEvents)
      .values({ eventId: key, event: "extra.refund" })
      .onConflictDoNothing()
      .returning();
    if (claim) {
      try {
        await gateway.refund(razorpayPaymentId, rp.amount, key.slice(0, 40));
      } catch (e) {
        await db.delete(paymentEvents).where(eq(paymentEvents.eventId, key)); // retry later
        throw e;
      }
    }
  }
  throw new AppError(
    "DUPLICATE_PAYMENT",
    "This order was already paid. The extra payment is refunded in full.",
    409,
  );
}

/** Checkout's success handler posts here. The signature must match our stored order id. */
export async function verifyPayment(
  db: Db,
  userId: string,
  input: unknown,
  ctx: ServiceCtx,
  gateway: PaymentGateway | null,
) {
  if (!gateway) throw disabled();
  const f = parseOrThrow(verifyPaymentSchema, input);
  const [row] = await db
    .select()
    .from(payments)
    .where(and(eq(payments.razorpayOrderId, f.razorpay_order_id), eq(payments.userId, userId)));
  if (!row) throw new AppError("PAYMENT_NOT_FOUND", "No such payment", 404);
  if (!gateway.verifyPayment(row.razorpayOrderId, f.razorpay_payment_id, f.razorpay_signature)) {
    throw new AppError("PAYMENT_SIGNATURE_INVALID", "Payment verification failed", 400);
  }
  return settle(db, row.id, f.razorpay_payment_id, ctx, gateway);
}

type Entity = { id?: unknown; order_id?: unknown; payment_id?: unknown };
const str = (v: unknown) => (typeof v === "string" && v.length <= 64 ? v : undefined);

/**
 * Razorpay webhook. The signature covers the raw body. Each event id is processed
 * once; the handlers are idempotent anyway, so a retry after a crash is safe.
 * Business outcomes (placed, refunded) return normally; only transient failures
 * throw, so Razorpay retries them.
 */
export async function handleWebhook(
  db: Db,
  input: { rawBody: string; signature: string | null; eventId: string | null },
  ctx: ServiceCtx,
  gateway: PaymentGateway | null,
) {
  if (!gateway?.verifyWebhook) {
    throw new AppError("PAYMENTS_DISABLED", "Webhook not configured", 503);
  }
  if (!gateway.verifyWebhook(input.rawBody, input.signature)) {
    throw new AppError("WEBHOOK_SIGNATURE_INVALID", "Invalid signature", 400);
  }
  let body: { event?: unknown; payload?: Record<string, { entity?: Entity }> };
  try {
    body = JSON.parse(input.rawBody) as typeof body;
  } catch {
    throw new AppError("INVALID_JSON", "Request body must be valid JSON", 400);
  }
  const eventId =
    input.eventId && /^[\w.-]{1,100}$/.test(input.eventId)
      ? input.eventId
      : `sha256:${createHash("sha256").update(input.rawBody).digest("hex")}`;
  const seen = await db
    .select({ id: paymentEvents.eventId })
    .from(paymentEvents)
    .where(eq(paymentEvents.eventId, eventId));
  if (seen.length > 0) return { processed: false, duplicate: true };

  const event = typeof body.event === "string" ? body.event : "";
  let processed = false;
  if (event === "payment.authorized" || event === "payment.captured" || event === "order.paid") {
    const ent = body.payload?.payment?.entity;
    const payId = str(ent?.id);
    const orderId = str(ent?.order_id);
    const [row] = orderId
      ? await db.select().from(payments).where(eq(payments.razorpayOrderId, orderId))
      : [];
    if (row && payId) {
      try {
        await settle(db, row.id, payId, ctx, gateway);
      } catch (e) {
        const final = [
          "PAYMENT_REFUNDED",
          "PAYMENT_NOT_COMPLETED",
          "PAYMENT_NOT_FOUND",
          "DUPLICATE_PAYMENT",
        ];
        if (!(e instanceof AppError) || !final.includes(e.code)) throw e;
      }
      processed = true;
    }
  } else if (event === "refund.processed" || event === "refund.failed") {
    const ent = body.payload?.refund?.entity;
    const payId = str(ent?.payment_id);
    const refundId = str(ent?.id);
    if (payId && refundId) {
      processed =
        event === "refund.processed"
          ? await refundProcessed(db, payId, refundId, ctx.now)
          : (await refundFailed(db, payId, ctx.now), true);
    }
  }
  await db
    .insert(paymentEvents)
    .values({ eventId, event: event.slice(0, 64) })
    .onConflictDoNothing();
  return { processed, duplicate: false };
}

/** Payments untouched this long are swept (well past the 5-minute confirmation). */
export const RECONCILE_AFTER_MS = 10 * 60_000;
const GIVE_UP_AFTER_MS = 24 * 60 * 60_000;

/**
 * Cron safety net for when neither the browser nor the webhook finished a payment:
 * - PAID rows (verify or webhook died mid-way): settle again: place, or refund;
 * - CREATED rows (browser closed, no webhook): ask Razorpay for the order's payments
 *   and settle any that went through (the preview has expired by then, so: refund);
 *   rows never paid are closed as EXPIRED after a day;
 * - PLACED payments whose order was cancelled but not refunded: refund.
 */
export async function reconcilePayments(
  db: Db,
  gateway: PaymentGateway | null,
  ctx: ServiceCtx,
): Promise<{ settled: number; refunded: number; expired: number }> {
  const out = { settled: 0, refunded: 0, expired: 0 };
  if (!gateway) return out;
  const now = ctx.now;
  const cutoff = new Date(now.getTime() - RECONCILE_AFTER_MS);
  const touch = (id: string) =>
    db.update(payments).set({ updatedAt: now }).where(eq(payments.id, id));
  const due = (status: "PAID" | "CREATED") =>
    db
      .select()
      .from(payments)
      .where(and(eq(payments.status, status), lt(payments.updatedAt, cutoff)))
      .orderBy(asc(payments.updatedAt))
      .limit(20);

  const attempt = async (row: Payment, payId: string) => {
    try {
      await settle(db, row.id, payId, ctx, gateway);
    } catch (e) {
      if (!(e instanceof AppError)) {
        console.error("[payments] reconcile failed:", e instanceof Error ? e.name : typeof e);
        await touch(row.id);
        return;
      }
      if (e.code === "PAYMENT_GATEWAY_ERROR") return void (await touch(row.id));
    }
    out.settled++;
  };

  for (const row of await due("PAID")) await attempt(row, row.razorpayPaymentId!);

  for (const row of await due("CREATED")) {
    let items: Awaited<ReturnType<PaymentGateway["orderPayments"]>>;
    try {
      items = await gateway.orderPayments(row.razorpayOrderId);
    } catch {
      await touch(row.id);
      continue;
    }
    const paid = items.find((p) => p.status === "captured" || p.status === "authorized");
    if (paid) await attempt(row, paid.id);
    else if (now.getTime() - row.createdAt.getTime() > GIVE_UP_AFTER_MS) {
      await db
        .update(payments)
        .set({ status: "EXPIRED", updatedAt: now })
        .where(and(eq(payments.id, row.id), eq(payments.status, "CREATED")));
      out.expired++;
    } else await touch(row.id);
  }

  const cancelledPaid = await db
    .select({ id: payments.id })
    .from(payments)
    .innerJoin(orders, eq(orders.paymentId, payments.id))
    .where(and(eq(payments.status, "PLACED"), isNotNull(orders.cancelledAt)))
    .limit(20);
  for (const p of cancelledPaid) {
    await refundPayment(db, p.id, "CANCELLED", gateway, now);
    out.refunded++;
  }
  return out;
}
