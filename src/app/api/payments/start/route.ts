import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { handle, json, limiter, readJson, requireUser } from "@/server/http";
import { paymentGateway } from "@/server/payments/razorpay";
import { serviceCtx } from "@/server/services/config";
import { startPayment } from "@/server/services/payments";

const checkRate = limiter({ limit: 20, windowMs: 60_000 });

/**
 * { confirmation_id, acknowledgements? } → a Razorpay order for the previewed total.
 * Every place_order check runs first; nothing is placed until the payment is verified.
 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const db = await getDb();
    const me = await requireUser(req, db);
    checkRate(`pay-start:${me.id}`);
    const body = await readJson(req, { requireJsonType: true });
    return json(await startPayment(db, me.id, body, serviceCtx(), paymentGateway()));
  });
}
