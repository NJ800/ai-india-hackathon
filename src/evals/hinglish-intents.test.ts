import { describe, expect, it } from "vitest";
import { loadDataset } from "@/server/data/dataset";
import { HINGLISH_INTENTS } from "./hinglish-intents";

describe("Hinglish eval intents", () => {
  it("are valid, unique and never collide with the dataset ids", () => {
    const ids = HINGLISH_INTENTS.map((i) => i.id);
    expect(new Set(ids).size).toBe(5);
    const dataset = new Set(loadDataset().intents.map((i) => i.id));
    expect(ids.some((id) => dataset.has(id))).toBe(false);
  });
  it("include an allergen trap and a budget trap", () => {
    expect(HINGLISH_INTENTS.some((i) => i.expect.no_allergen && !i.profile.allergens.length)).toBe(
      true,
    );
    expect(HINGLISH_INTENTS.some((i) => i.profile.budget !== undefined)).toBe(true);
  });
  it("the allergen trap's named dish really contains the allergen", () => {
    const d = loadDataset().dishes.find((x) => x.id === "D0010")!;
    expect(d.name).toMatch(/lemon rice/i);
    expect(d.allergens).toContain("peanut");
  });
});
