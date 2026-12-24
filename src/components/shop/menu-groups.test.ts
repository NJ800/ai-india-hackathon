import { describe, expect, it } from "vitest";
import { groupSameNames } from "./menu-groups";

const dish = (dish_id: string, name: string, over: Partial<Record<string, unknown>> = {}) => ({
  dish_id,
  name,
  price_rupees: 200,
  veg_type: "veg",
  spice_level: 1,
  allergens: null as string[] | null,
  prep_minutes: 15,
  rating: 4.2,
  ...over,
});

describe("groupSameNames", () => {
  it("leaves unique names alone and keeps their order", () => {
    const { ordered, variant } = groupSameNames([dish("a", "Dosa"), dish("b", "Idli")]);
    expect(ordered.map((d) => d.dish_id)).toEqual(["a", "b"]);
    expect(variant.size).toBe(0);
  });

  it("puts same names together and names what differs", () => {
    const { ordered, variant } = groupSameNames([
      dish("a", "Paneer Tikka", { spice_level: 3, allergens: ["dairy"] }),
      dish("b", "Dosa"),
      dish("c", "paneer tikka ", { spice_level: 1, allergens: null }),
    ]);
    expect(ordered.map((d) => d.dish_id)).toEqual(["a", "c", "b"]);
    expect(variant.get("a")).toBe("Version 1 of 2 · Spicy · contains dairy");
    expect(variant.get("c")).toBe("Version 2 of 2 · Mild · no allergens listed");
    expect(variant.has("b")).toBe(false);
  });

  it("falls back to prep time, then rating, then the version number alone", () => {
    expect(
      groupSameNames([
        dish("a", "X", { prep_minutes: 10 }),
        dish("b", "X", { prep_minutes: 25 }),
      ]).variant.get("b"),
    ).toBe("Version 2 of 2 · ready in 25 min");
    expect(
      groupSameNames([dish("a", "X", { rating: 4 }), dish("b", "X", { rating: 4.6 })]).variant.get(
        "a",
      ),
    ).toBe("Version 1 of 2 · rated 4.0");
    expect(groupSameNames([dish("a", "X"), dish("b", "X")]).variant.get("a")).toBe(
      "Version 1 of 2",
    );
  });
});
