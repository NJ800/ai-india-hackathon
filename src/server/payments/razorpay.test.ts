import { describe, expect, it, vi } from "vitest";
import { createRazorpay, paymentSignatureValid, webhookSignatureValid } from "./razorpay";

// Vectors computed independently with Python's hmac module (HMAC-SHA256, hex).
const PAY_SIG = "f2a414cf1bf2aa8b5ddc0a2cdf159dc27d20f6fd80f578aa83a1d3fc135abee0";
const HOOK_BODY = '{"event":"payment.captured"}';
const HOOK_SIG = "4f463a57dd128675850163391f0311888616d57bccca75c774c9cdb28134f851";

describe("paymentSignatureValid (HMAC-SHA256 of order_id|payment_id with the key secret)", () => {
  it("accepts the exact signature", () => {
    expect(paymentSignatureValid("order_Nx7Kq2", "pay_Ab9Zt4", PAY_SIG, "test_secret_123")).toBe(
      true,
    );
  });
  it("rejects a different order, payment, secret or signature", () => {
    expect(paymentSignatureValid("order_Other", "pay_Ab9Zt4", PAY_SIG, "test_secret_123")).toBe(
      false,
    );
    expect(paymentSignatureValid("order_Nx7Kq2", "pay_Other", PAY_SIG, "test_secret_123")).toBe(
      false,
    );
    expect(paymentSignatureValid("order_Nx7Kq2", "pay_Ab9Zt4", PAY_SIG, "wrong")).toBe(false);
    const flipped = PAY_SIG.slice(0, -1) + (PAY_SIG.endsWith("0") ? "1" : "0");
    expect(paymentSignatureValid("order_Nx7Kq2", "pay_Ab9Zt4", flipped, "test_secret_123")).toBe(
      false,
    );
  });
  it("rejects malformed signatures without throwing (short, empty, non-hex, upper-case)", () => {
    for (const s of ["", "abc", PAY_SIG.slice(2), "z".repeat(64), PAY_SIG.toUpperCase()]) {
      expect(paymentSignatureValid("order_Nx7Kq2", "pay_Ab9Zt4", s, "test_secret_123")).toBe(false);
    }
  });
});

describe("webhookSignatureValid (HMAC-SHA256 of the raw body with the webhook secret)", () => {
  it("accepts the raw body as sent and rejects any change", () => {
    expect(webhookSignatureValid(HOOK_BODY, HOOK_SIG, "whsec_test")).toBe(true);
    expect(webhookSignatureValid(HOOK_BODY + " ", HOOK_SIG, "whsec_test")).toBe(false);
    expect(webhookSignatureValid('{"event": "payment.captured"}', HOOK_SIG, "whsec_test")).toBe(
      false,
    );
    expect(webhookSignatureValid(HOOK_BODY, HOOK_SIG, "other")).toBe(false);
    expect(webhookSignatureValid(HOOK_BODY, null, "whsec_test")).toBe(false);
  });
});

describe("createRazorpay (REST client)", () => {
  const ok = (body: unknown) =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });

  it("creates an order with Basic auth, amount in paise and INR", async () => {
    const fetch = vi.fn(async () => ok({ id: "order_1", amount: 12500, currency: "INR" }));
    const rz = createRazorpay({ keyId: "rzp_test_k", keySecret: "s", fetch });
    const o = await rz.createOrder({ amountPaise: 12500, receipt: "r1", notes: { a: "b" } });
    expect(o).toEqual({ id: "order_1", amount: 12500, currency: "INR" });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.razorpay.com/v1/orders");
    expect(init.method).toBe("POST");
    const headers = new Headers(init.headers);
    expect(headers.get("authorization")).toBe(
      `Basic ${Buffer.from("rzp_test_k:s").toString("base64")}`,
    );
    expect(JSON.parse(String(init.body))).toEqual({
      amount: 12500,
      currency: "INR",
      receipt: "r1",
      notes: { a: "b" },
    });
  });

  it("fetches, captures and refunds a payment at the documented paths", async () => {
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/refund")) return ok({ id: "rfnd_1", status: "processed" });
      return ok({
        id: "pay_1",
        order_id: "order_1",
        amount: 100,
        currency: "INR",
        status: "captured",
      });
    });
    const rz = createRazorpay({ keyId: "rzp_test_k", keySecret: "s", fetch });
    await rz.fetchPayment("pay_1");
    await rz.orderPayments("order_1");
    await rz.capture("pay_1", 100);
    const r = await rz.refund("pay_1", 100, "rcpt");
    await rz.fetchRefund("pay_1", "rfnd_1");
    expect(r).toEqual({ id: "rfnd_1", status: "processed" });
    const calls = fetch.mock.calls as unknown as [string, RequestInit][];
    expect(calls.map(([u, i]) => `${i.method ?? "GET"} ${u}`)).toEqual([
      "GET https://api.razorpay.com/v1/payments/pay_1",
      "GET https://api.razorpay.com/v1/orders/order_1/payments",
      "POST https://api.razorpay.com/v1/payments/pay_1/capture",
      "POST https://api.razorpay.com/v1/payments/pay_1/refund",
      "GET https://api.razorpay.com/v1/payments/pay_1/refunds/rfnd_1",
    ]);
    expect(JSON.parse(String(calls[2]![1].body))).toEqual({ amount: 100, currency: "INR" });
    expect(JSON.parse(String(calls[3]![1].body))).toMatchObject({ amount: 100, speed: "normal" });
  });

  it("refuses ids that could change the URL path", async () => {
    const fetch = vi.fn();
    const rz = createRazorpay({ keyId: "rzp_test_k", keySecret: "s", fetch });
    await expect(rz.fetchPayment("../orders")).rejects.toThrow(/payment id/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("turns an API error into a PAYMENT_GATEWAY_ERROR without the secret or response body", async () => {
    const fetch = vi.fn(
      async () => new Response('{"error":{"description":"bad s"}}', { status: 401 }),
    );
    const rz = createRazorpay({ keyId: "rzp_test_k", keySecret: "topsecret", fetch });
    const err = await rz.createOrder({ amountPaise: 100, receipt: "r" }).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "PAYMENT_GATEWAY_ERROR", status: 502 });
    expect(JSON.stringify(err)).not.toContain("topsecret");
  });
});
