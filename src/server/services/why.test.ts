import { describe, expect, it } from "vitest";
import { dishWhy } from "./why";

const dish = (o: Partial<Parameters<typeof dishWhy>[0]> = {}) => ({
  vegType: "veg",
  jainFriendly: false,
  allergens: [] as string[],
  spiceLevel: 2,
  pricePaise: 18_000,
  rating: 4.2,
  ...o,
});
const veg = { diet: "veg", allergens: ["peanut"], budgetPaise: 50_000 };

describe("dishWhy", () => {
  it("names the diet and the allergens it is free of", () => {
    expect(dishWhy(dish(), veg, {}, 40)).toBe("Veg · no peanut · fits your ₹500 budget");
    expect(
      dishWhy(
        dish({ jainFriendly: true }),
        { diet: "jain", allergens: [], budgetPaise: 50_000 },
        {},
        40,
      ),
    ).toMatch(/^Jain-friendly/);
    expect(
      dishWhy(dish({ vegType: "egg" }), { ...veg, diet: "eggetarian", allergens: [] }, {}, 40),
    ).toMatch(/^Eggetarian-friendly/);
    // Non-veg profiles: no diet note needed.
    expect(dishWhy(dish(), { ...veg, diet: "nonveg", allergens: [] }, {}, 40)).toBe(
      "fits your ₹500 budget",
    );
  });

  it("includes one-off request allergens and lists several briefly", () => {
    expect(dishWhy(dish(), veg, { extra_allergens_to_avoid: ["dairy"] }, 40)).toMatch(
      /no peanut or dairy/,
    );
  });

  it("explains the filters it satisfies: spice, price cap, delivery time", () => {
    const w = dishWhy(
      dish({ spiceLevel: 4 }),
      veg,
      { spice_min: 3, max_price: 266, max_eta_min: 30 },
      28,
    );
    expect(w).toBe(
      "Veg · no peanut · spicy (4/5) · ₹180, within your ₹266 limit · 28 min, within 30",
    );
    expect(dishWhy(dish({ spiceLevel: 0 }), veg, { spice_max: 1 }, 40)).toMatch(/mild \(0\/5\)/);
  });

  it("budget: counts delivery and GST for one portion; says nothing when it doesn't fit", () => {
    // ₹380 × 1.05 + ₹20 = ₹419 ≤ ₹420 → fits; ₹381 → ₹420.05 > ₹420.
    const b = { ...veg, budgetPaise: 42_000 };
    expect(dishWhy(dish({ pricePaise: 38_000 }), b, {}, 40)).toMatch(/fits your ₹420 budget/);
    expect(dishWhy(dish({ pricePaise: 38_100 }), b, {}, 40)).not.toMatch(/budget/);
  });

  it("mentions fast delivery (≤ 30 min) and high ratings (≥ 4.5) without filters", () => {
    expect(dishWhy(dish({ rating: 4.7 }), veg, {}, 25)).toBe(
      "Veg · no peanut · fits your ₹500 budget · 25 min · rated 4.7",
    );
  });

  it("never claims a dish is safe when allergen data is missing", () => {
    expect(dishWhy(dish({ allergens: null }), veg, {}, 40)).not.toMatch(/no peanut/);
  });
});
