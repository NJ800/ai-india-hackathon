import { describe, expect, it } from "vitest";
import {
  budgetStatus,
  isActiveOrder,
  minutesLeft,
  priceRows,
  stageProgress,
  stampFor,
} from "./ticket-model";

describe("priceRows: what the order costs, from the backend's numbers", () => {
  it("lists item total, delivery and GST, then the total", () => {
    const rows = priceRows({
      subtotal_rupees: 686,
      delivery_fee_rupees: 20,
      taxes_rupees: 34.3,
      total_rupees: 740.3,
    });
    expect(rows.lines).toEqual([
      { label: "Item total", rupees: 686 },
      { label: "Delivery", rupees: 20 },
      { label: "GST (5%)", rupees: 34.3 },
    ]);
    expect(rows.total).toBe(740.3);
  });
  it("never recomputes: a total that doesn't add up is shown as the backend sent it", () => {
    const rows = priceRows({
      subtotal_rupees: 100,
      delivery_fee_rupees: 20,
      taxes_rupees: 5,
      total_rupees: 999,
    });
    expect(rows.total).toBe(999);
  });
});

describe("budgetStatus: under or over the profile budget", () => {
  it("says how much is left under the budget", () => {
    expect(budgetStatus(383.4, 500)).toEqual({
      kind: "under",
      share: 383.4 / 500,
      text: "₹116.60 left of your ₹500 budget",
    });
  });
  it("is exactly at the budget: still under (acks only when strictly over)", () => {
    expect(budgetStatus(500, 500).kind).toBe("under");
  });
  it("says by how much it is over, and that it needs an OK", () => {
    const s = budgetStatus(650.5, 500);
    expect(s.kind).toBe("over");
    if (s.kind !== "over") throw new Error("expected over");
    expect(s.share).toBe(1);
    expect(s.text).toBe("₹150.50 over your ₹500 budget. Needs your OK to order.");
  });
  it("has nothing to say without a budget", () => {
    expect(budgetStatus(100, 0).kind).toBe("none");
  });
});

describe("stampFor: the status stamp says the real status", () => {
  it("uses the same words as the status labels", () => {
    expect(stampFor("PREPARING")).toEqual({ label: "Preparing", tone: "live" });
    expect(stampFor("OUT_FOR_DELIVERY")).toEqual({ label: "Out for delivery", tone: "live" });
    expect(stampFor("DELIVERED")).toEqual({ label: "Delivered", tone: "done" });
    expect(stampFor("CANCELLED")).toEqual({ label: "Cancelled", tone: "void" });
    expect(stampFor("CONFIRMED")).toEqual({ label: "Confirmed", tone: "action" });
  });
  it("shows an unknown status as it is rather than guessing", () => {
    expect(stampFor("ON_HOLD")).toEqual({ label: "ON_HOLD", tone: "neutral" });
  });
});

describe("minutesLeft: the big number on a live order", () => {
  const o = (status: string, at = "2026-12-24T10:40:00.000Z") => ({
    status,
    expected_delivery_at: at,
  });
  const now = Date.parse("2026-12-24T10:18:30.000Z");
  it("rounds up to whole minutes until the expected delivery", () => {
    expect(minutesLeft(o("PREPARING"), now)).toBe(22);
  });
  it("never goes below 1 while the order is still on its way", () => {
    expect(minutesLeft(o("OUT_FOR_DELIVERY", "2026-12-24T10:00:00.000Z"), now)).toBe(1);
  });
  it("has no number once delivered or cancelled", () => {
    expect(minutesLeft(o("DELIVERED"), now)).toBeNull();
    expect(minutesLeft(o("CANCELLED"), now)).toBeNull();
  });
});

describe("stageProgress: progress moves only when the status changes", () => {
  it("steps through the five stages", () => {
    expect(
      ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"].map(stageProgress),
    ).toEqual([0.1, 0.3, 0.55, 0.8, 1]);
  });
  it("is 0 for a cancelled or unknown status", () => {
    expect(stageProgress("CANCELLED")).toBe(0);
    expect(stageProgress("ON_HOLD")).toBe(0);
  });
  it("knows which orders are active", () => {
    expect(isActiveOrder("PREPARING")).toBe(true);
    expect(isActiveOrder("DELIVERED")).toBe(false);
  });
});
