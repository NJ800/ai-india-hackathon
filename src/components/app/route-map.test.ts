import { describe, expect, it } from "vitest";
import { routeShare, stageScene } from "./route-map";

const placed = "2026-12-24T10:00:00.000Z";
const at = (min: number) => Date.parse(placed) + min * 60_000;
const iso = (min: number) => new Date(at(min)).toISOString();
/** Out for delivery at +20 min, delivered (expected) at +40 min unless given. */
const order = (status: string, out = 20, delivered?: number) => ({
  status,
  placed_at: placed,
  expected_delivery_at: iso(40),
  timeline: [
    { status: "PLACED", at: placed, reached: true },
    { status: "OUT_FOR_DELIVERY", at: iso(out), reached: status === "OUT_FOR_DELIVERY" },
    ...(delivered === undefined
      ? []
      : [{ status: "DELIVERED", at: iso(delivered), reached: false }]),
  ],
});

describe("routeShare: the scooter waits at the restaurant until it leaves (bug 2)", () => {
  it("stays at 0 while placed, accepted or preparing, however late the clock", () => {
    for (const s of ["PLACED", "ACCEPTED", "PREPARING"]) {
      expect(routeShare(order(s), at(0))).toBe(0);
      expect(routeShare(order(s), at(15))).toBe(0);
      // Kitchen running late: past the planned departure, still not out.
      expect(routeShare(order(s), at(30))).toBe(0);
    }
  });
  it("rides from the out-for-delivery time to the delivery time", () => {
    expect(routeShare(order("OUT_FOR_DELIVERY"), at(20))).toBe(0);
    expect(routeShare(order("OUT_FOR_DELIVERY"), at(25))).toBeCloseTo(0.25);
    expect(routeShare(order("OUT_FOR_DELIVERY"), at(30))).toBeCloseTo(0.5);
  });
  it("uses the timeline's delivery time when there is one", () => {
    expect(routeShare(order("OUT_FOR_DELIVERY", 20, 30), at(25))).toBeCloseTo(0.5);
  });
  it("rests at the ends: never below 0 or past 1", () => {
    expect(routeShare(order("OUT_FOR_DELIVERY"), at(10))).toBe(0);
    expect(routeShare(order("OUT_FOR_DELIVERY"), at(90))).toBe(1);
  });
  it("is 1 once delivered, whatever the clock says", () => {
    expect(routeShare(order("DELIVERED"), at(1))).toBe(1);
  });
  it("is 0 when cancelled", () => {
    expect(routeShare(order("CANCELLED"), at(30))).toBe(0);
  });
  it("is 0 for a broken time window instead of NaN", () => {
    expect(routeShare(order("OUT_FOR_DELIVERY", 40), at(45))).toBe(0);
  });
  it("starts from the order time if the timeline has no departure entry", () => {
    const o = { ...order("OUT_FOR_DELIVERY"), timeline: [] };
    expect(routeShare(o, at(20))).toBeCloseTo(0.5);
  });
});

describe("stageScene: the picture follows the real status only", () => {
  it("cooks until the order leaves, rides while out, then the bag is at the door", () => {
    expect(["PLACED", "ACCEPTED", "PREPARING"].map(stageScene)).toEqual([
      "cooking",
      "cooking",
      "cooking",
    ]);
    expect(stageScene("OUT_FOR_DELIVERY")).toBe("riding");
    expect(stageScene("DELIVERED")).toBe("delivered");
    expect(stageScene("CANCELLED")).toBe("cancelled");
  });
});
