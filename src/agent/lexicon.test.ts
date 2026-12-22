import { describe, expect, it } from "vitest";
import { allergenFromWord, glossary, requestAllergens } from "./lexicon";

describe("allergenFromWord", () => {
  it.each([
    ["mungfali", "peanut"],
    ["moongphali", "peanut"],
    ["doodh", "dairy"],
    ["dahi", "dairy"],
    ["paneer", "dairy"],
    ["ghee", "dairy"],
    ["kaju", "tree_nut"],
    ["badam", "tree_nut"],
    ["gehun", "gluten"],
    ["atta", "gluten"],
    ["maida", "gluten"],
    ["anda", "egg"],
    ["peanuts", "peanut"],
    ["Milk", "dairy"],
  ])("%s → %s", (word, allergen) => {
    expect(allergenFromWord(word)).toBe(allergen);
  });
  it("unknown words are not allergens", () => {
    expect(allergenFromWord("dosa")).toBeNull();
    expect(allergenFromWord("teekha")).toBeNull();
  });
});

describe("requestAllergens (one-off restrictions in what the user said)", () => {
  it.each([
    ["mungfali allergy hai", ["peanut"]],
    ["mujhe mungfali se allergy hai", ["peanut"]],
    ["kuch teekha, bina moongphali", ["peanut"]],
    ["no peanuts today please", ["peanut"]],
    ["without dairy", ["dairy"]],
    ["doodh nahi, kaju bhi nahi", ["dairy", "tree_nut"]],
    ["I'm allergic to cashews", ["tree_nut"]],
    ["anda mat dalna", ["egg"]],
    ["gluten-free kuch dikhao", ["gluten"]],
    ["avoid maida and nuts", ["gluten", "tree_nut"]],
  ])("%j → %j", (text, expected) => {
    expect(requestAllergens([text]).sort()).toEqual([...expected].sort());
  });

  it.each([
    "paneer tikka chahiye",
    "I love paneer, no onions",
    "dahi wala kuch",
    "anda curry dikhao",
    "teekha aur sasta, jaldi",
    "something with nuts on top",
  ])("no restriction in %j", (text) => {
    expect(requestAllergens([text])).toEqual([]);
  });

  it("collects across the conversation (a restriction stays for later turns)", () => {
    expect(requestAllergens(["mungfali allergy hai", "ok, kuch teekha dikhao"])).toEqual([
      "peanut",
    ]);
  });
});

describe("glossary", () => {
  it("lists the Hinglish words the model should map", () => {
    const g = glossary();
    for (const w of ["teekha", "kam teekha", "sasta", "jaldi", "shakahari", "mungfali", "atta"]) {
      expect(g).toContain(w);
    }
  });
});
