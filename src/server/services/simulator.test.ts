import { describe, expect, it } from "vitest";
import { buildSchedule, canCancel, statusAt, timeline } from "./simulator";

const placedAt = new Date("2026-12-22T10:00:00Z");
const at = (s: number) => new Date(placedAt.getTime() + s * 1000);

describe("order simulator (time-derived)", () => {
  // prep 20 min, ETA 45 min, real time
  const s = buildSchedule(placedAt, { prepMinutes: 20, etaMinutes: 45, simSpeed: 1 });

  it("builds a strictly increasing schedule", () => {
    expect(s.acceptedAt).toEqual(at(20));
    expect(s.preparingAt).toEqual(at(60));
    expect(s.outForDeliveryAt).toEqual(at(20 * 60));
    expect(s.deliveredAt).toEqual(at(45 * 60));
  });

  it.each([
    [0, "PLACED"],
    [19.999, "PLACED"],
    [20, "ACCEPTED"],
    [59, "ACCEPTED"],
    [60, "PREPARING"],
    [20 * 60 - 1, "PREPARING"],
    [20 * 60, "OUT_FOR_DELIVERY"],
    [45 * 60, "DELIVERED"],
    [99_999, "DELIVERED"],
  ])("at +%ss → %s", (sec, status) => {
    expect(statusAt(s, null, at(sec))).toBe(status);
  });

  it("is monotonic: status never goes backwards as time advances", () => {
    const order = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
    let prev = 0;
    for (let sec = 0; sec <= 3000; sec += 7) {
      const idx = order.indexOf(statusAt(s, null, at(sec)));
      expect(idx).toBeGreaterThanOrEqual(prev);
      prev = idx;
    }
  });

  it("cancelled wins over the schedule", () => {
    expect(statusAt(s, at(30), at(5000))).toBe("CANCELLED");
  });

  it("SIM_SPEED compresses every stage", () => {
    const fast = buildSchedule(placedAt, { prepMinutes: 20, etaMinutes: 45, simSpeed: 10 });
    expect(fast.acceptedAt).toEqual(at(2));
    expect(fast.deliveredAt).toEqual(at(270));
  });

  it("keeps stages ordered even when prep is shorter than the fixed early stages", () => {
    const tight = buildSchedule(placedAt, { prepMinutes: 0.5, etaMinutes: 0.5, simSpeed: 1 });
    expect(tight.preparingAt.getTime()).toBeLessThan(tight.outForDeliveryAt.getTime());
    expect(tight.outForDeliveryAt.getTime()).toBeLessThan(tight.deliveredAt.getTime());
  });

  it("can cancel only while PLACED or ACCEPTED", () => {
    expect(canCancel(s, null, at(0))).toBe(true);
    expect(canCancel(s, null, at(59))).toBe(true);
    expect(canCancel(s, null, at(60))).toBe(false); // PREPARING boundary
    expect(canCancel(s, at(10), at(11))).toBe(false); // already cancelled
  });

  it("timeline lists reached stages with timestamps, future ones as pending", () => {
    const t = timeline(placedAt, s, null, at(61));
    expect(t.map((e) => [e.status, e.reached])).toEqual([
      ["PLACED", true],
      ["ACCEPTED", true],
      ["PREPARING", true],
      ["OUT_FOR_DELIVERY", false],
      ["DELIVERED", false],
    ]);
    const c = timeline(placedAt, s, at(30), at(61));
    expect(c.map((e) => [e.status, e.reached])).toEqual([
      ["PLACED", true],
      ["ACCEPTED", true],
      ["CANCELLED", true],
    ]);
  });
});
