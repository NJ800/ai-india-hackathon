import { and, asc, eq, inArray, isNotNull, isNull, lt } from "drizzle-orm";
import type { Db } from "../db/client";
import { orders, payments, type Payment } from "../db/schema";
import { AppError } from "../errors";
import type { PaymentGateway } from "../payments/razorpay";

/** A refund call that failed is retried by the cron once it is this old. */
export const REFUND_RETRY_AFTER_MS = 60_000;

async function setOrderPayment(db: Db, paymentId: string, status: "REFUND_PENDING" | "REFUNDED") {
  await db.update(orders).set({ paymentStatus: status }).where(eq(orders.paymentId, paymentId));
}

async function markRefunded(db: Db, p: Payment, refundId: string, now: Date) {
  await db
    .update(payments)
    .set({ status: "REFUNDED", refundId, updatedAt: now })
    .where(eq(payments.id, p.id));
  await setOrderPayment(db, p.id, "REFUNDED");
}

/** Ask the provider to refund the full amount. A failure leaves REFUND_PENDING with no refund id. */
async function requestRefund(db: Db, p: Payment, gateway: PaymentGateway | null, now: Date) {
  if (!gateway || !p.razorpayPaymentId) return "REFUND_PENDING" as const;
  try {
    const r = await gateway.refund(p.razorpayPaymentId, p.amountPaise, p.id);
    if (r.status === "processed") {
      await markRefunded(db, p, r.id, now);
      return "REFUNDED" as const;
    }
    await db.update(payments).set({ refundId: r.id, updatedAt: now }).where(eq(payments.id, p.id));
  } catch (e) {
    // Bump updatedAt so a refund that keeps failing goes to the back of the retry queue.
    await db.update(payments).set({ updatedAt: now }).where(eq(payments.id, p.id));
    // Name only: provider errors never include the secret, but keep logs minimal anyway.
    console.error(
      "[payments] refund request failed:",
      e instanceof AppError
        ? `${e.code} ${e.message} ${JSON.stringify(e.details)}`
        : e instanceof Error
          ? e.name
          : typeof e,
    );
  }
  return "REFUND_PENDING" as const;
}

/**
 * Refund a captured payment in full, exactly once. Only the caller that moves the
 * row from PAID/PLACED to REFUND_PENDING asks the provider, so a concurrent verify,
 * webhook and cancel can never refund twice. Returns the resulting status.
 */
export async function refundPayment(
  db: Db,
  paymentId: string,
  reason: string,
  gateway: PaymentGateway | null,
  now: Date,
): Promise<"REFUND_PENDING" | "REFUNDED"> {
  const [claimed] = await db
    .update(payments)
    .set({ status: "REFUND_PENDING", reason, updatedAt: now })
    .where(and(eq(payments.id, paymentId), inArray(payments.status, ["PAID", "PLACED"])))
    .returning();
  if (!claimed) {
    const [cur] = await db.select().from(payments).where(eq(payments.id, paymentId));
    return cur?.status === "REFUNDED" ? "REFUNDED" : "REFUND_PENDING";
  }
  await setOrderPayment(db, paymentId, "REFUND_PENDING");
  return requestRefund(db, claimed, gateway, now);
}

/** Webhook refund.processed: the provider confirmed the refund. */
export async function refundProcessed(
  db: Db,
  razorpayPaymentId: string,
  refundId: string,
  now: Date,
) {
  const [p] = await db
    .select()
    .from(payments)
    .where(eq(payments.razorpayPaymentId, razorpayPaymentId));
  if (!p || p.status === "REFUNDED") return false;
  if (p.status !== "REFUND_PENDING") return false; // a refund we didn't ask for: leave as is
  await markRefunded(db, p, refundId, now);
  return true;
}

/** Webhook refund.failed: clear the refund id so the cron asks again. */
export async function refundFailed(db: Db, razorpayPaymentId: string, now: Date) {
  await db
    .update(payments)
    .set({ refundId: null, updatedAt: now })
    .where(
      and(eq(payments.razorpayPaymentId, razorpayPaymentId), eq(payments.status, "REFUND_PENDING")),
    );
}

/** Cron: retry refunds whose request failed (REFUND_PENDING, no refund id, older than a minute). */
export async function retryPendingRefunds(
  db: Db,
  gateway: PaymentGateway | null,
  now: Date = new Date(),
): Promise<number> {
  if (!gateway) return 0;
  const due = await db
    .select()
    .from(payments)
    .where(
      and(
        eq(payments.status, "REFUND_PENDING"),
        isNull(payments.refundId),
        lt(payments.updatedAt, new Date(now.getTime() - REFUND_RETRY_AFTER_MS)),
      ),
    )
    .orderBy(asc(payments.updatedAt))
    .limit(20);
  let done = 0;
  for (const p of due) {
    await requestRefund(db, p, gateway, now);
    const [cur] = await db.select().from(payments).where(eq(payments.id, p.id));
    if (cur?.refundId) done++;
  }

  // Refunds the provider accepted but never confirmed to us (webhook missed or not configured).
  const unconfirmed = await db
    .select()
    .from(payments)
    .where(
      and(
        eq(payments.status, "REFUND_PENDING"),
        isNotNull(payments.refundId),
        lt(payments.updatedAt, new Date(now.getTime() - REFUND_RETRY_AFTER_MS)),
      ),
    )
    .orderBy(asc(payments.updatedAt))
    .limit(20);
  for (const p of unconfirmed) {
    try {
      const r = await gateway.fetchRefund(p.razorpayPaymentId!, p.refundId!);
      if (r.status === "processed") await markRefunded(db, p, r.id, now);
      else if (r.status === "failed") {
        await db
          .update(payments)
          .set({ refundId: null, updatedAt: now })
          .where(eq(payments.id, p.id)); // asked again on the next run
      } else {
        await db.update(payments).set({ updatedAt: now }).where(eq(payments.id, p.id));
      }
    } catch {
      await db.update(payments).set({ updatedAt: now }).where(eq(payments.id, p.id));
    }
  }
  return done;
}
