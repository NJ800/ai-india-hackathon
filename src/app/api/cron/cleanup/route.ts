import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { env } from "@/env";
import { getDb } from "@/server/db/client";
import { AppError } from "@/server/errors";
import { handle, json } from "@/server/http";
import { paymentGateway } from "@/server/payments/razorpay";
import { deleteStaleEvalUsers } from "@/server/services/cleanup";
import { serviceCtx } from "@/server/services/config";
import { reconcilePayments } from "@/server/services/payments";
import { retryPendingRefunds } from "@/server/services/refunds";

/** Constant-time compare of the bearer token with CRON_SECRET. */
function authorized(header: string | null, secret: string): boolean {
  const got = Buffer.from(header ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * Daily (vercel.json crons): delete eval-token users older than 7 days, and retry
 * refund requests that failed and reconcile payments nobody finished (online payments, B8).
 * Fails closed: without CRON_SECRET configured, nobody can call it.
 */
export async function GET(req: NextRequest) {
  return handle(async () => {
    const secret = env().CRON_SECRET;
    if (!secret || !authorized(req.headers.get("authorization"), secret)) {
      throw new AppError("UNAUTHENTICATED", "Unauthorized", 401);
    }
    const db = await getDb();
    const deleted = await deleteStaleEvalUsers(db);
    const gateway = paymentGateway();
    const refunds_retried = await retryPendingRefunds(db, gateway);
    const payments = await reconcilePayments(db, gateway, serviceCtx());
    return json({ deleted, refunds_retried, payments });
  });
}
