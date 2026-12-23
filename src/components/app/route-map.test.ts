import { describe, expect, it } from "vitest";
import { routeShare } from "./route-map";

const placed = "2026-12-24T10:00:00.000Z";
const at = (min: number) => Date.parse(placed) + min * 60_000;
const order = (status: string, deliveredAt?: string) => ({
  status,
  placed_at: placed,
  expected_delivery_at: "2026-12-24T10:40:00.000Z",
  timeline: deliveredAt ? [{ status: "DELIVERED", at: deliveredAt, reached: false }] : [],
});

describe("routeShare: where elapsed time puts the scooter", () => {
  it("is 0 at the order and grows with time", () => {
    expect(routeShare(order("PLACED"), at(0))).toBe(0);
    expect(routeShare(order("PREPARING"), at(10))).toBeCloseTo(0.25);
    expect(routeShare(order("OUT_FOR_DELIVERY"), at(30))).toBeCloseTo(0.75);
  });
  it("uses the timeline's delivery time when there is one", () => {
    expect(routeShare(order("PREPARING", "2026-12-24T10:20:00.000Z"), at(10))).toBeCloseTo(0.5);
  });
  it("rests at the ends: never below 0 or past 1", () => {
    expect(routeShare(order("PLACED"), at(-5))).toBe(0);
    expect(routeShare(order("OUT_FOR_DELIVERY"), at(90))).toBe(1);
  });
  it("is 1 once delivered, whatever the clock says", () => {
    expect(routeShare(order("DELIVERED"), at(1))).toBe(1);
  });
  it("is 0 for a broken time window instead of NaN", () => {
    expect(routeShare({ ...order("PLACED"), expected_delivery_at: placed }, at(5))).toBe(0);
  });
});
