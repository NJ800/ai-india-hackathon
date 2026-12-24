import { describe, expect, it } from "vitest";
import { liveBarOrder } from "./live-bar";

const o = (order_id: string, status: string) => ({ order_id, status });

describe("liveBarOrder", () => {
  it("picks the newest order still on its way", () => {
    const list = [o("c", "CANCELLED"), o("b", "PREPARING"), o("a", "PLACED")];
    expect(liveBarOrder(list, "/")?.order_id).toBe("b");
  });
  it("shows nothing when every order is finished", () => {
    expect(liveBarOrder([o("a", "DELIVERED"), o("b", "CANCELLED")], "/")).toBeNull();
    expect(liveBarOrder([], "/")).toBeNull();
  });
  it("stays off pages that already show the order", () => {
    const list = [o("a", "OUT_FOR_DELIVERY")];
    for (const p of ["/genie", "/orders", "/orders/a", "/login"]) {
      expect(liveBarOrder(list, p)).toBeNull();
    }
    expect(liveBarOrder(list, "/orders/zzz")?.order_id).toBe("a");
    expect(liveBarOrder(list, "/cart")?.order_id).toBe("a");
  });
});
