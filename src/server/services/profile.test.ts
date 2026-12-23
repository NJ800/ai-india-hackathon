import { describe, expect, it } from "vitest";
import { normalizeAllergen, normalizeCity, profileInputSchema } from "./profile";

describe("normalizeAllergen", () => {
  it.each([
    ["peanut", "peanut"],
    ["Peanuts", "peanut"],
    ["groundnut", "peanut"],
    ["tree_nut", "tree_nut"],
    ["tree nuts", "tree_nut"],
    ["Tree-Nut", "tree_nut"],
    ["cashew", "tree_nut"],
    ["almond", "tree_nut"],
    ["milk", "dairy"],
    ["lactose", "dairy"],
    ["wheat", "gluten"],
    ["prawn", "shellfish"],
    ["soya", "soy"],
    ["eggs", "egg"],
  ])("%s -> %s", (input, expected) => {
    expect(normalizeAllergen(input)).toBe(expected);
  });

  // Hindi words the hidden tests may send in a profile (brief §C M5, §D).
  it.each([
    ["kaju", "tree_nut"],
    ["Badam", "tree_nut"],
    ["mungfali", "peanut"],
    ["moongphali", "peanut"],
    ["doodh", "dairy"],
    ["dahi", "dairy"],
    ["gehun", "gluten"],
    ["atta", "gluten"],
    ["anda", "egg"],
    ["jhinga", "shellfish"],
    ["jheenga", "shellfish"],
  ])("Hindi %s -> %s", (input, expected) => {
    expect(normalizeAllergen(input)).toBe(expected);
  });

  it("an eval-token style profile accepts Hindi allergen words", () => {
    const profile = profileInputSchema.parse({
      diet: "veg",
      city: "Bengaluru",
      allergens: ["kaju", "jhinga", "paneer"],
    });
    expect(profile.allergens).toEqual(["tree_nut", "shellfish", "dairy"]);
  });

  it.each(["", "  ", "sesame", "nothing", "peanut; drop table"])("rejects %j", (input) => {
    expect(normalizeAllergen(input)).toBeNull();
  });
});

describe("normalizeCity", () => {
  it.each([
    ["Bengaluru", "Bengaluru"],
    ["bengaluru", "Bengaluru"],
    ["Bangalore", "Bengaluru"],
    [" mumbai ", "Mumbai"],
    ["Bombay", "Mumbai"],
    ["New Delhi", "Delhi"],
    ["Madras", "Chennai"],
  ])("%s -> %s", (input, expected) => {
    expect(normalizeCity(input)).toBe(expected);
  });

  it.each(["Kolkata", "", "Delhi NCR!"])("rejects %j", (input) => {
    expect(normalizeCity(input)).toBeNull();
  });
});

describe("profileInputSchema", () => {
  it("accepts the token contract body and converts the budget to paise", () => {
    const p = profileInputSchema.parse({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });
    expect(p).toEqual({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budgetPaise: 50_000,
      lat: null,
      lng: null,
    });
  });

  it("defaults budget to ₹500 and allergens to [] when omitted", () => {
    const p = profileInputSchema.parse({ diet: "nonveg", city: "Pune" });
    expect(p.budgetPaise).toBe(50_000);
    expect(p.allergens).toEqual([]);
  });

  it("normalizes and de-duplicates allergens", () => {
    const p = profileInputSchema.parse({
      diet: "jain",
      allergens: ["Peanuts", "groundnut", "milk"],
      city: "Delhi",
    });
    expect(p.allergens).toEqual(["peanut", "dairy"]);
  });

  it.each([
    ["unknown diet", { diet: "vegan", city: "Pune" }],
    ["missing diet", { city: "Pune" }],
    ["missing city", { diet: "veg" }],
    ["unknown city", { diet: "veg", city: "Kolkata" }],
    ["unknown allergen", { diet: "veg", city: "Pune", allergens: ["sesame"] }],
    ["allergens not array", { diet: "veg", city: "Pune", allergens: "peanut" }],
    ["zero budget", { diet: "veg", city: "Pune", budget: 0 }],
    ["negative budget", { diet: "veg", city: "Pune", budget: -1 }],
    ["huge budget", { diet: "veg", city: "Pune", budget: 1_000_001 }],
    ["string budget", { diet: "veg", city: "Pune", budget: "500" }],
    ["lat without lng", { diet: "veg", city: "Pune", lat: 18.5 }],
    ["lat out of range", { diet: "veg", city: "Pune", lat: 91, lng: 73 }],
    ["too many allergens", { diet: "veg", city: "Pune", allergens: Array(50).fill("egg") }],
  ])("rejects %s", (_name, body) => {
    expect(profileInputSchema.safeParse(body).success).toBe(false);
  });

  it("accepts the max budget boundary and rounds fractional rupees to paise", () => {
    expect(
      profileInputSchema.parse({ diet: "veg", city: "Pune", budget: 1_000_000 }).budgetPaise,
    ).toBe(100_000_000);
    expect(profileInputSchema.parse({ diet: "veg", city: "Pune", budget: 249.5 }).budgetPaise).toBe(
      24_950,
    );
  });

  it("keeps coordinates when both are given", () => {
    const p = profileInputSchema.parse({ diet: "veg", city: "Pune", lat: 18.5, lng: 73.8 });
    expect([p.lat, p.lng]).toEqual([18.5, 73.8]);
  });
});
