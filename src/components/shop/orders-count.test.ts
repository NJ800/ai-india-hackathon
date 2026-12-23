import { describe, expect, it } from "vitest";
import { ORDERS_LIMIT, ordersCountText } from "./orders-count";

describe("ordersCountText: true for the real count (bug 3)", () => {
  it("says 2 orders when there are two, never 50", () => {
    expect(ordersCountText(2)).toBe("2 orders. Times are IST.");
    expect(ordersCountText(2)).not.toMatch(/50/);
  });
  it("uses the singular for one order", () => {
    expect(ordersCountText(1)).toBe("1 order. Times are IST.");
  });
  it("says the list is the latest ones only when it was cut at the limit", () => {
    expect(ordersCountText(ORDERS_LIMIT - 1)).toBe(`${ORDERS_LIMIT - 1} orders. Times are IST.`);
    expect(ordersCountText(ORDERS_LIMIT)).toBe(
      `Your latest ${ORDERS_LIMIT} orders. Times are IST.`,
    );
  });
  it("has nothing to say about an empty list (the empty state speaks)", () => {
    expect(ordersCountText(0)).toBeUndefined();
  });
});
