import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { AppError } from "@/server/errors";
import { handle, json } from "@/server/http";
import { paymentGateway } from "@/server/payments/razorpay";
import { serviceCtx } from "@/server/services/config";
import { handleWebhook } from "@/server/services/payments";

const MAX_BYTES = 64 * 1024;

/**
 * Razorpay webhook (server to server, no cookies). Authenticated only by
 * X-Razorpay-Signature over the raw body; deduplicated by x-razorpay-event-id.
 * 2xx = handled; 4xx = rejected; 5xx = transient, so Razorpay retries.
 */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const declared = Number(req.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > MAX_BYTES) {
      throw new AppError("PAYLOAD_TOO_LARGE", "Request body too large", 413);
    }
    const rawBody = await req.text();
    if (Buffer.byteLength(rawBody, "utf8") > MAX_BYTES) {
      throw new AppError("PAYLOAD_TOO_LARGE", "Request body too large", 413);
    }
    const result = await handleWebhook(
      await getDb(),
      {
        rawBody,
        signature: req.headers.get("x-razorpay-signature"),
        eventId: req.headers.get("x-razorpay-event-id"),
      },
      serviceCtx(),
      paymentGateway(),
    );
    return json(result);
  });
}
