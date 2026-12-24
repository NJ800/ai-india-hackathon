import { describe, expect, it } from "vitest";
import { swapOptions } from "./swap";

const dish = (id: string, price: number, allowed = true, rating = 4) => ({
  dish_id: id,
  name: id,
  price_rupees: price,
  veg_type: "veg",
  jain_friendly: false,
  spice_level: 1,
  allergens: [],
  prep_minutes: 10,
  eta_min: 30,
  rating,
  allowed,
  blocked_reasons: [],
});

describe("swapOptions", () => {
  const menu = [
    dish("cur", 200),
    dish("near", 204),
    dish("far", 500),
    dish("blocked", 200, false),
    dish("incart", 205),
    dish("tieLow", 190, true, 3.9),
    dish("tieHigh", 190, true, 4.6),
  ];
  it("offers only allowed dishes not in the cart, nearest price first, then rating", () => {
    const got = swapOptions(
      menu,
      { dish_id: "cur", unit_price_rupees: 200 },
      new Set(["cur", "incart"]),
    );
    expect(got.map((d) => d.dish_id)).toEqual(["near", "tieHigh", "tieLow"]);
  });
  it("never offers a dish the profile blocks", () => {
    const got = swapOptions(menu, { dish_id: "cur", unit_price_rupees: 200 }, new Set(), 10);
    expect(got.map((d) => d.dish_id)).not.toContain("blocked");
  });
  it("is empty when nothing else fits", () => {
    expect(
      swapOptions([dish("cur", 200)], { dish_id: "cur", unit_price_rupees: 200 }, new Set()),
    ).toEqual([]);
  });
});
