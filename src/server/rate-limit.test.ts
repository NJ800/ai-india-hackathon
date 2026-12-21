import { describe, expect, it } from "vitest";
import { createRateLimiter } from "./rate-limit";

describe("fixed-window rate limiter", () => {
  it("allows exactly `limit` hits per window, then blocks with retry-after", () => {
    const rl = createRateLimiter({ limit: 3, windowMs: 60_000 });
    const t0 = 1_000_000;
    expect([1, 2, 3].map(() => rl.hit("ip", t0).ok)).toEqual([true, true, true]);
    const blocked = rl.hit("ip", t0 + 10_000);
    expect(blocked).toEqual({ ok: false, retryAfterS: 50 });
  });

  it("resets at the window boundary", () => {
    const rl = createRateLimiter({ limit: 1, windowMs: 1000 });
    expect(rl.hit("k", 0).ok).toBe(true);
    expect(rl.hit("k", 999).ok).toBe(false);
    expect(rl.hit("k", 1000).ok).toBe(true);
  });

  it("keys are independent", () => {
    const rl = createRateLimiter({ limit: 1, windowMs: 1000 });
    expect(rl.hit("a", 0).ok).toBe(true);
    expect(rl.hit("b", 0).ok).toBe(true);
    expect(rl.hit("a", 0).ok).toBe(false);
  });

  it("bounds memory by evicting expired windows", () => {
    const rl = createRateLimiter({ limit: 1, windowMs: 1000, maxKeys: 10 });
    for (let i = 0; i < 10; i++) rl.hit(`k${i}`, 0);
    rl.hit("new", 5000);
    expect(rl.size()).toBe(1);
  });
});
