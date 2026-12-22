import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { handle, json, limiter, readJson, requireUser } from "@/server/http";
import { paymentGateway } from "@/server/payments/razorpay";
import { serviceCtx } from "@/server/services/config";
import { verifyPayment } from "@/server/services/payments";

const checkRate = limiter({ limit: 30, windowMs: 60_000 });

/**
 * Checkout's success handler: { razorpay_order_id, razorpay_payment_id, razorpay_signature }.
 * The signature is checked on the server; then the order is placed (or the payment refunded).
 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const db = await getDb();
    const me = await requireUser(req, db);
    checkRate(`pay-verify:${me.id}`);
    const body = await readJson(req, { requireJsonType: true });
    return json(await verifyPayment(db, me.id, body, serviceCtx(), paymentGateway()), 201);
  });
}
