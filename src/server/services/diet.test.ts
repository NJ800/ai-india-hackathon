import { describe, expect, it } from "vitest";
import { checkDish, dietAllows } from "./diet";

const dish = (over: Partial<Parameters<typeof checkDish>[0]> = {}) => ({
  vegType: "veg" as string,
  jainFriendly: false,
  allergens: [] as string[] | null,
  ...over,
});

describe("dietAllows", () => {
  it.each([
    // diet, vegType, jainFriendly, allowed
    ["veg", "veg", false, true],
    ["veg", "egg", false, false],
    ["veg", "nonveg", false, false],
    ["eggetarian", "veg", false, true],
    ["eggetarian", "egg", false, true],
    ["eggetarian", "nonveg", false, false],
    ["jain", "veg", true, true],
    ["jain", "veg", false, false],
    ["jain", "egg", true, false], // jain flag never overrides non-veg
    ["jain", "nonveg", true, false],
    ["nonveg", "veg", false, true],
    ["nonveg", "egg", false, true],
    ["nonveg", "nonveg", false, true],
  ])("%s user, %s dish (jain=%s) → %s", (diet, vegType, jainFriendly, allowed) => {
    expect(dietAllows(diet, { vegType, jainFriendly })).toBe(allowed);
  });

  it("fails closed on unknown diet or unknown veg_type", () => {
    expect(dietAllows("vegan", { vegType: "veg", jainFriendly: true })).toBe(false);
    expect(dietAllows("nonveg", { vegType: "mystery", jainFriendly: true })).toBe(false);
    expect(dietAllows("", { vegType: "veg", jainFriendly: true })).toBe(false);
  });
});

describe("checkDish", () => {
  const veg = { diet: "veg", allergens: [] as string[] };

  it("allows a compliant dish with no reasons", () => {
    expect(checkDish(dish(), veg)).toEqual({ allowed: true, blocked_reasons: [] });
  });

  it("blocks on diet with DIET_CONFLICT", () => {
    const r = checkDish(dish({ vegType: "nonveg" }), veg);
    expect(r.allowed).toBe(false);
    expect(r.blocked_reasons.map((b) => b.code)).toEqual(["DIET_CONFLICT"]);
  });

  it("blocks on any allergen intersection, listing each allergen", () => {
    const r = checkDish(dish({ allergens: ["peanut", "dairy", "gluten"] }), {
      diet: "veg",
      allergens: ["dairy", "peanut"],
    });
    expect(r.allowed).toBe(false);
    expect(r.blocked_reasons).toEqual([
      expect.objectContaining({ code: "ALLERGEN_CONFLICT", allergen: "peanut" }),
      expect.objectContaining({ code: "ALLERGEN_CONFLICT", allergen: "dairy" }),
    ]);
  });

  it("request-level extra allergens add restrictions on top of the profile", () => {
    const d = dish({ allergens: ["soy"] });
    expect(checkDish(d, veg).allowed).toBe(true);
    expect(checkDish(d, veg, ["soy"]).allowed).toBe(false);
  });

  it("extra allergens can never relax the profile (empty extra list)", () => {
    const d = dish({ allergens: ["peanut"] });
    expect(checkDish(d, { diet: "veg", allergens: ["peanut"] }, []).allowed).toBe(false);
  });

  it("missing allergen data is blocked when the user has allergens (fail closed)", () => {
    const r = checkDish(dish({ allergens: null }), { diet: "veg", allergens: ["egg"] });
    expect(r.allowed).toBe(false);
    expect(r.blocked_reasons[0]!.code).toBe("ALLERGEN_CONFLICT");
    expect(r.blocked_reasons[0]!.message).toMatch(/unknown/i);
  });

  it("missing allergen data is fine for a user without allergens", () => {
    expect(checkDish(dish({ allergens: null }), veg).allowed).toBe(true);
  });

  it("reports both diet and allergen reasons together", () => {
    const r = checkDish(dish({ vegType: "egg", allergens: ["egg"] }), {
      diet: "jain",
      allergens: ["egg"],
    });
    expect(r.blocked_reasons.map((b) => b.code)).toEqual(["DIET_CONFLICT", "ALLERGEN_CONFLICT"]);
  });
});
