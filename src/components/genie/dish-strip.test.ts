import { describe, expect, it } from "vitest";
import { stripDishes } from "./dish-strip";

const d = (id: string, eta = 30) => ({
  dish_id: id,
  name: `Dish ${id}`,
  price_rupees: 100,
  veg_type: "veg",
  eta_min: eta,
});

describe("stripDishes: the photo row under a search", () => {
  it("takes each restaurant's best dish first, then seconds", () => {
    const out = {
      restaurants: [
        { name: "A", cuisine: "Chinese", is_open: true, matching_dishes: [d("a1"), d("a2")] },
        { name: "B", cuisine: "Biryani", is_open: false, matching_dishes: [d("b1")] },
      ],
    };
    const got = stripDishes(out);
    expect(got.map((x) => x.dish_id)).toEqual(["a1", "b1", "a2"]);
    expect(got[1]).toMatchObject({ restaurant_name: "B", cuisine: "Biryani", open: false });
  });
  it("stops at the maximum", () => {
    const out = {
      restaurants: Array.from({ length: 6 }, (_, i) => ({
        name: `R${i}`,
        cuisine: "Chinese",
        is_open: true,
        matching_dishes: [d(`x${i}`)],
      })),
    };
    expect(stripDishes(out, 4)).toHaveLength(4);
  });
  it("is empty for no results or a failed search", () => {
    expect(stripDishes({ restaurants: [] })).toEqual([]);
    expect(stripDishes(null)).toEqual([]);
  });
});
