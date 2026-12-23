import { describe, expect, it } from "vitest";
import { orderHeadline } from "./order-tracking";

const timeline = [
  { status: "PLACED", at: "2026-12-22T16:00:00Z", reached: true },
  { status: "DELIVERED", at: "2026-12-22T16:39:00Z", reached: false },
];

describe("orderHeadline", () => {
  it("leads with the arrival time while the order is on its way", () => {
    expect(
      orderHeadline({
        status: "PREPARING",
        cancelled_at: null,
        expected_delivery_at: "2026-12-22T16:39:00Z",
        timeline,
      }),
    ).toBe("Arriving about 22:09");
  });
  it("a cancelled order says when it was cancelled and never an arrival time", () => {
    const h = orderHeadline({
      status: "CANCELLED",
      cancelled_at: "2026-12-22T16:10:00Z",
      expected_delivery_at: "2026-12-22T16:39:00Z",
      timeline,
    });
    expect(h).toBe("Cancelled at 21:40");
    expect(h).not.toMatch(/arriv/i);
  });
  it("a delivered order says when it was delivered", () => {
    expect(
      orderHeadline({
        status: "DELIVERED",
        cancelled_at: null,
        expected_delivery_at: "2026-12-22T16:39:00Z",
        timeline: timeline.map((s) => ({ ...s, reached: true })),
      }),
    ).toBe("Delivered at 22:09");
  });
});
