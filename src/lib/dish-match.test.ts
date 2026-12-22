import { describe, expect, it } from "vitest";
import { matchDish, nearWord, searchWords } from "./dish-match";

const m = (q: string, name: string, ctx = "") => matchDish(searchWords(q), name, ctx);

describe("matchDish", () => {
  it("exact words beat everything and carry no alias", () => {
    expect(m("hakka noodles", "Veg Hakka Noodles (Combo)")).toEqual({ rank: "exact" });
    expect(m("", "Anything")).toEqual({ rank: "exact" });
  });

  it("pack aliases find the real dish (Hinglish / common names)", () => {
    expect(m("chowmein", "Veg Hakka Noodles (Combo)")).toEqual({
      rank: "alias",
      matched_alias: "chowmein",
    });
    expect(m("chow mein", "Veg Hakka Noodles")).toEqual({
      rank: "alias",
      matched_alias: "chow mein",
    });
    expect(m("chole bature", "Chole Bhature (Large)")?.rank).toBe("alias");
    // A variant word next to the alias still fits.
    expect(m("bada chowmein", "Veg Hakka Noodles (Large)")?.rank).toBe("alias");
    // An alias never matches a different dish.
    expect(m("chowmein", "Paneer Butter Masala")).toBeNull();
  });

  it("small typos match per the pack rules (fuzzy), short words never do", () => {
    expect(m("chowmien", "Veg Hakka Noodles")).toEqual({
      rank: "fuzzy",
      matched_alias: "chowmein",
    });
    expect(m("panner tikka", "Paneer Tikka (Regular)")?.rank).toBe("fuzzy");
    expect(nearWord("biryni", "biryani")).toBe(true);
    expect(nearWord("dal", "dahl")).toBe(false); // ≤3 letters: exact only
    expect(nearWord("pizza", "pasta")).toBe(false);
    expect(m("burger", "Veg Hakka Noodles")).toBeNull();
  });

  it("typos match dish names only, never restaurant names (live bug: spicy → Spice Junction)", () => {
    expect(m("spicy", "Paneer Tikka", "Spice Junction 13 North Indian")).toBeNull();
    expect(m("spice", "Paneer Tikka", "Spice Junction 13 North Indian")).toEqual({ rank: "exact" });
  });

  it("free-text query words may also hit the restaurant name or cuisine", () => {
    expect(m("chinese chowmein", "Veg Hakka Noodles", "Wok Express Chinese")?.rank).toBe("alias");
  });
});
