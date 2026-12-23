import { describe, expect, it } from "vitest";
import { pickPanelOrder } from "./panel-order";

const o = (order_id: string, status: string) => ({ order_id, status });

describe("pickPanelOrder: the order beside the chat", () => {
  it("shows the active order, not a cancelled one Genie touched last (bug 1)", () => {
    const recent = [o("B", "CANCELLED"), o("A", "PREPARING")];
    expect(pickPanelOrder("B", recent)).toBe("A");
  });
  it("shows the active order over a delivered one Genie touched last", () => {
    expect(pickPanelOrder("B", [o("B", "DELIVERED"), o("A", "OUT_FOR_DELIVERY")])).toBe("A");
  });
  it("keeps the touched order when it is itself active", () => {
    const recent = [o("B", "PLACED"), o("A", "PREPARING")];
    expect(pickPanelOrder("A", recent)).toBe("A");
  });
  it("picks the newest active order when Genie touched none", () => {
    expect(pickPanelOrder(null, [o("C", "DELIVERED"), o("B", "ACCEPTED"), o("A", "PLACED")])).toBe(
      "B",
    );
  });
  it("falls back to the touched order when nothing is active", () => {
    expect(pickPanelOrder("B", [o("B", "CANCELLED"), o("A", "DELIVERED")])).toBe("B");
  });
  it("shows nothing when nothing is active and nothing was touched", () => {
    expect(pickPanelOrder(null, [o("A", "DELIVERED")])).toBeNull();
    expect(pickPanelOrder(null, [])).toBeNull();
  });
});
