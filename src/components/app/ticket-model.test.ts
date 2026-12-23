import { describe, expect, it } from "vitest";
import { budgetStatus, priceRows, stampFor } from "./ticket-model";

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
