import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadDataset } from "@/server/data/dataset";
import { baseDishName, DISH_ALIASES, languagePack as pack } from "./language-pack";

const data = loadDataset();
const baseNames = new Set(data.dishes.map((d) => baseDishName(d.name)));
const cuisines = new Set(data.restaurants.map((r) => r.cuisine));

describe("language pack matches the real data", () => {
  it("every dish key is a real base dish name, and every base dish is covered", () => {
    const keys = Object.keys(pack.dishes);
    expect(keys.filter((k) => !baseNames.has(k))).toEqual([]);
    expect([...baseNames].filter((b) => !keys.includes(b))).toEqual([]);
  });

  it("base names strip every size / style suffix", () => {
    expect(baseDishName("Veg Thali (Coastal) (Large)")).toBe("Veg Thali");
    expect(baseDishName("Pav Bhaji (Special)")).toBe("Pav Bhaji");
    expect(baseDishName("Rasmalai")).toBe("Rasmalai");
  });

  it("every cuisine key is a real cuisine", () => {
    expect(Object.keys(pack.cuisines).sort()).toEqual([...cuisines].sort());
  });

  it("every mood suggestion is a real dish", () => {
    const bad = Object.values(pack.moods)
      .flatMap((m) => m.suggest)
      .filter((s) => !baseNames.has(s));
    expect(bad).toEqual([]);
  });

  it("no alias points to two dishes", () => {
    const owner = new Map<string, string>();
    const clashes: string[] = [];
    for (const [dish, aliases] of Object.entries(pack.dishes)) {
      for (const a of [dish, ...aliases].map((x) => x.toLowerCase())) {
        const prev = owner.get(a);
        if (prev && prev !== dish) clashes.push(`${a}: ${prev} / ${dish}`);
        owner.set(a, dish);
      }
    }
    expect(clashes).toEqual([]);
    expect(DISH_ALIASES.get("chowmein")).toBe("Veg Hakka Noodles");
  });

  it("the utterance corpus parses (60 labelled lines, unique ids)", () => {
    const lines = readFileSync("data/language/genie-utterances.jsonl", "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as { id: string; text: string; expect: object });
    expect(lines.length).toBeGreaterThanOrEqual(60);
    expect(new Set(lines.map((l) => l.id)).size).toBe(lines.length);
  });
});
