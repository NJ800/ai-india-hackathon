import { describe, expect, it } from "vitest";
import {
  DELIVERY_FEE_PAISE,
  HIGH_VALUE_THRESHOLD_PAISE,
  priceCart,
  requiredAcknowledgements,
} from "./pricing";

describe("priceCart (integer paise)", () => {
  it("subtotal + flat delivery fee + 5% GST on food", () => {
    const p = priceCart([
      { pricePaise: 10_000, quantity: 2 },
      { pricePaise: 15_000, quantity: 1 },
    ]);
    expect(p).toEqual({
      subtotalPaise: 35_000,
      deliveryFeePaise: DELIVERY_FEE_PAISE,
      taxesPaise: 1_750,
      totalPaise: 35_000 + DELIVERY_FEE_PAISE + 1_750,
    });
  });

  it("rounds tax to the nearest paisa (never fractional money)", () => {
    const p = priceCart([{ pricePaise: 9_999, quantity: 1 }]); // 5% = 499.95
    expect(p.taxesPaise).toBe(500);
    expect(Number.isInteger(p.totalPaise)).toBe(true);
  });

  it("the cheapest dessert (₹100) stays under a ₹150 cap", () => {
    expect(priceCart([{ pricePaise: 10_000, quantity: 1 }]).totalPaise).toBeLessThanOrEqual(15_000);
  });

  it("an empty cart costs nothing (no fee on nothing)", () => {
    expect(priceCart([]).totalPaise).toBe(0);
  });
});

describe("requiredAcknowledgements", () => {
  const budget = 50_000;
  it.each([
    [50_000, []], // exactly at budget: fine
    [50_001, ["over_budget"]],
    [HIGH_VALUE_THRESHOLD_PAISE, ["over_budget"]], // exactly ₹2,000: not high value
    [HIGH_VALUE_THRESHOLD_PAISE + 1, ["over_budget", "high_value"]],
  ])("total %i paise → %j", (total, acks) => {
    expect(requiredAcknowledgements(total, budget)).toEqual(acks);
  });

  it("high_value applies even when the budget is larger", () => {
    expect(requiredAcknowledgements(250_000, 1_000_000)).toEqual(["high_value"]);
  });
});
