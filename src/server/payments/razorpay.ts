import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../../env";
import { AppError } from "../errors";

/**
 * Razorpay (TEST MODE only, B8), called over its REST API with fetch: no SDK,
 * so tests inject a fake and nothing here can leak the secret into logs.
 * Docs: Standard Checkout + Orders API (amount in paise), payments fetch/capture,
 * refunds, and webhook signatures (HMAC-SHA256).
 */

const API = "https://api.razorpay.com/v1";
const HEX64 = /^[0-9a-f]{64}$/;
const ID = /^[A-Za-z0-9_]{1,64}$/;

function hmacEquals(message: string, signature: string | null | undefined, secret: string) {
  if (!signature || !HEX64.test(signature)) return false;
  const want = createHmac("sha256", secret).update(message).digest();
  return timingSafeEqual(want, Buffer.from(signature, "hex"));
}

/**
 * Checkout's success handler returns razorpay_signature =
 * HMAC-SHA256(order_id + "|" + razorpay_payment_id, key_secret). `orderId` must
 * be the one we stored when creating the order, never the one the browser sent.
 */
export function paymentSignatureValid(
  orderId: string,
  paymentId: string,
  signature: string,
  keySecret: string,
) {
  return hmacEquals(`${orderId}|${paymentId}`, signature, keySecret);
}

/** X-Razorpay-Signature = HMAC-SHA256(raw request body, webhook secret). */
export function webhookSignatureValid(
  rawBody: string,
  signature: string | null | undefined,
  webhookSecret: string,
) {
  return hmacEquals(rawBody, signature, webhookSecret);
}

export interface RzPayment {
  id: string;
  order_id: string | null;
  amount: number;
  currency: string;
  status: "created" | "authorized" | "captured" | "refunded" | "failed" | string;
}
export interface RzRefund {
  id: string;
  status: "pending" | "processed" | "failed" | string;
}

export interface PaymentGateway {
  /** Public: sent to the browser for Checkout. */
  keyId: string;
  createOrder(i: {
    amountPaise: number;
    receipt: string;
    notes?: Record<string, string>;
  }): Promise<{ id: string; amount: number; currency: string }>;
  fetchPayment(paymentId: string): Promise<RzPayment>;
  /** Every payment attempt on an order (for reconciling when no webhook arrived). */
  orderPayments(orderId: string): Promise<RzPayment[]>;
  capture(paymentId: string, amountPaise: number): Promise<RzPayment>;
  refund(paymentId: string, amountPaise: number, receipt: string): Promise<RzRefund>;
  /** A refund's current status (for when the refund.processed webhook never arrived). */
  fetchRefund(paymentId: string, refundId: string): Promise<RzRefund>;
  verifyPayment(orderId: string, paymentId: string, signature: string): boolean;
  /** Null when no webhook secret is configured (the webhook route then refuses). */
  verifyWebhook: ((rawBody: string, signature: string | null) => boolean) | null;
}

export function createRazorpay(o: {
  keyId: string;
  keySecret: string;
  webhookSecret?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}): PaymentGateway {
  const doFetch = o.fetch ?? fetch;
  const auth = `Basic ${Buffer.from(`${o.keyId}:${o.keySecret}`).toString("base64")}`;

  async function call<T>(path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await doFetch(`${API}${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { authorization: auth, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(o.timeoutMs ?? 10_000),
      });
    } catch {
      throw new AppError("PAYMENT_GATEWAY_ERROR", "Couldn't reach the payment provider", 502);
    }
    if (!res.ok) {
      // Razorpay's error code + description go to the server log only (they never contain
      // our secret, which is sent only in the Authorization header). Clients get the status.
      const err = ((await res.json().catch(() => ({}))) as { error?: Record<string, unknown> })
        .error;
      const field = (v: unknown) => (typeof v === "string" ? v.slice(0, 160) : "");
      console.error(
        `[payments] ${path.replace(/\/(pay|order)_\w+/, "/…")} refused: ${res.status}`,
        field(err?.code),
        field(err?.description),
      );
      throw new AppError("PAYMENT_GATEWAY_ERROR", "The payment provider refused the request", 502, {
        provider_status: res.status,
      });
    }
    return (await res.json()) as T;
  }
  const safeId = (id: string) => {
    if (!ID.test(id)) throw new AppError("VALIDATION_ERROR", "Invalid payment id", 400);
    return id;
  };

  return {
    keyId: o.keyId,
    createOrder: (i) =>
      call("/orders", {
        amount: i.amountPaise,
        currency: "INR",
        receipt: i.receipt,
        ...(i.notes ? { notes: i.notes } : {}),
      }),
    fetchPayment: async (id) => call(`/payments/${safeId(id)}`),
    orderPayments: async (id) =>
      (await call<{ items?: RzPayment[] }>(`/orders/${safeId(id)}/payments`)).items ?? [],
    capture: async (id, amountPaise) =>
      call(`/payments/${safeId(id)}/capture`, { amount: amountPaise, currency: "INR" }),
    refund: async (id, amountPaise, receipt) =>
      call(`/payments/${safeId(id)}/refund`, { amount: amountPaise, speed: "normal", receipt }),
    fetchRefund: async (id, refundId) =>
      call(`/payments/${safeId(id)}/refunds/${safeId(refundId)}`),
    verifyPayment: (orderId, paymentId, signature) =>
      paymentSignatureValid(orderId, paymentId, signature, o.keySecret),
    verifyWebhook: o.webhookSecret
      ? (raw, sig) => webhookSignatureValid(raw, sig, o.webhookSecret!)
      : null,
  };
}

let cached: PaymentGateway | null | undefined;

/** The configured gateway, or null when no test keys are set (online payment hidden). */
export function paymentGateway(): PaymentGateway | null {
  if (cached !== undefined) return cached;
  const e = env();
  cached =
    e.RAZORPAY_KEY_ID && e.RAZORPAY_KEY_SECRET
      ? createRazorpay({
          keyId: e.RAZORPAY_KEY_ID,
          keySecret: e.RAZORPAY_KEY_SECRET,
          webhookSecret: e.RAZORPAY_WEBHOOK_SECRET,
        })
      : null;
  return cached;
}
