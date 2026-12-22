import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Payment routes with test keys configured. No request here reaches Razorpay:
 * the webhook is authenticated locally, and start/verify fail on our own checks first.
 */
const HOOK = "route_test_webhook_secret";
beforeAll(() => {
  vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_RouteTest1");
  vi.stubEnv("RAZORPAY_KEY_SECRET", "route_test_key_secret");
  vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", HOOK);
});
afterAll(() => vi.unstubAllEnvs());

const post = (path: string, body: string, headers: Record<string, string> = {}) =>
  new NextRequest(`http://localhost${path}`, { method: "POST", body, headers });
const sign = (raw: string) => createHmac("sha256", HOOK).update(raw).digest("hex");

describe("payment routes (test mode on)", () => {
  it("config exposes only the public key id", async () => {
    const { GET } = await import("./payments/config/route");
    const res = await GET();
    const body = await res.json();
    expect(body).toEqual({ enabled: true, test_mode: true, key_id: "rzp_test_RouteTest1" });
    expect(JSON.stringify(body)).not.toContain("secret");
  });

  it("webhook: 400 without or with a wrong signature, 200 with the right one", async () => {
    const { POST } = await import("./payments/webhook/route");
    const raw = JSON.stringify({ event: "payment.failed", payload: {} });
    expect((await POST(post("/api/payments/webhook", raw))).status).toBe(400);
    const bad = await POST(
      post("/api/payments/webhook", raw, { "x-razorpay-signature": "0".repeat(64) }),
    );
    expect(bad.status).toBe(400);
    expect((await bad.json()).code).toBe("WEBHOOK_SIGNATURE_INVALID");
    const ok = await POST(
      post("/api/payments/webhook", raw, {
        "x-razorpay-signature": sign(raw),
        "x-razorpay-event-id": "evt_route_1",
      }),
    );
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ processed: false, duplicate: false });
    const again = await POST(
      post("/api/payments/webhook", raw, {
        "x-razorpay-signature": sign(raw),
        "x-razorpay-event-id": "evt_route_1",
      }),
    );
    expect(await again.json()).toEqual({ processed: false, duplicate: true });
  });

  it("webhook: 413 for an oversized body", async () => {
    const { POST } = await import("./payments/webhook/route");
    const raw = "x".repeat(70 * 1024);
    expect(
      (await POST(post("/api/payments/webhook", raw, { "x-razorpay-signature": sign(raw) })))
        .status,
    ).toBe(413);
  });

  it("start and verify need a signed-in user and a JSON body", async () => {
    const start = (await import("./payments/start/route")).POST;
    const verify = (await import("./payments/verify/route")).POST;
    const json = { "content-type": "application/json" };
    expect((await start(post("/api/payments/start", "{}", json))).status).toBe(401);
    expect((await verify(post("/api/payments/verify", "{}", json))).status).toBe(401);
  });
});
