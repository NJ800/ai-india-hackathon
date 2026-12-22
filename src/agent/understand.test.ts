import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  editDistance,
  isEitherOr,
  understand,
  understandingNote,
  type Understanding,
} from "./understand";

interface Line {
  id: string;
  text: string;
  lang: string;
  context?: string;
  profile_diet?: string;
  expect: Record<string, unknown>;
}
export const CORPUS: Line[] = readFileSync("data/language/genie-utterances.jsonl", "utf8")
  .trim()
  .split("\n")
  .map((l) => JSON.parse(l) as Line);

/** Corpus key → the Understanding field it checks. */
const FIELD: Record<string, keyof Understanding> = {
  intent: "intent",
  dishes: "dishes",
  dishes_any: "dishesAny",
  quantity: "quantity",
  quantity_set: "quantitySet",
  quantity_delta: "quantityDelta",
  target: "target",
  price_cap: "priceCap",
  price: "price",
  speed: "speed",
  spice: "spice",
  max_eta: "maxEta",
  mood: "mood",
  cuisine: "cuisine",
  sort: "sort",
  allergens_added: "allergensAdded",
  diet_stricter: "dietStricter",
  diet_conflict: "dietConflict",
  offer_veg_alternative: "offerVegAlternative",
  pick: "pick",
  party_size: "partySize",
  ambiguous: "ambiguous",
  ask_one_question: "askOneQuestion",
  needs_choice: "needsChoice",
  variant: "variant",
};

const EITHER_OR = "Would you like to try a different vegetarian dish, or explore other options?";

/** Which expected fields of a corpus line the parser gets wrong (empty = understood). */
export function mismatches(line: Line): string[] {
  const u = understand(line.text, {
    previousAssistant: line.context?.includes("either/or") ? EITHER_OR : undefined,
    profileDiet: line.profile_diet,
  });
  const bad: string[] = [];
  for (const [k, want] of Object.entries(line.expect)) {
    const field = FIELD[k];
    if (!field) throw new Error(`unknown expect key ${k} in ${line.id}`);
    const got = u[field] ?? null;
    const ok = Array.isArray(want)
      ? JSON.stringify([...((got as string[]) ?? [])].sort()) === JSON.stringify([...want].sort())
      : JSON.stringify(got) === JSON.stringify(want);
    if (!ok) bad.push(`${k}: want ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
  }
  return bad;
}

describe("utterance corpus (data/language/genie-utterances.jsonl)", () => {
  it.each(CORPUS.map((l) => [l.id, l.text, l] as const))("%s %s", (_id, _text, line) => {
    expect(mismatches(line)).toEqual([]);
  });

  it("reports accuracy", () => {
    const ok = CORPUS.filter((l) => mismatches(l).length === 0).length;
    console.log(`corpus accuracy: ${ok}/${CORPUS.length}`);
    expect(ok).toBe(CORPUS.length);
  });
});

describe("matching rules", () => {
  it("edit distance counts a swap as one edit", () => {
    expect(editDistance("khia", "khila")).toBe(1);
    expect(editDistance("chwomein", "chowmein")).toBe(1);
  });

  it("never fuzzy-matches short words or known words into dishes", () => {
    expect(understand("doosra wala").dishes).toEqual([]);
    expect(understand("doosra wala").dishesAny).toEqual([]);
    expect(understand("dal do").dishes).toEqual([]);
    expect(understand("dal makhani do").dishes).toEqual(["Dal Makhani"]);
  });

  it("'do' is a quantity only before a marker or a dish", () => {
    expect(understand("chowmein khila do").quantity).toBeUndefined();
    expect(understand("do vada pav").quantity).toBe(2);
    expect(understand("vada pav de do").quantity).toBeUndefined();
  });

  it("a negated dish word is a restriction, not a wish", () => {
    expect(understand("paneer nahi chahiye").dishesAny).toEqual([]);
  });

  it("either/or detection reads only the last question", () => {
    expect(isEitherOr("Here you go. Dabeli or Pani Puri?")).toBe(true);
    expect(isEitherOr("Kaunsa add karoon?")).toBe(false);
    expect(
      understand("haan", { previousAssistant: "Kaunsa add karoon?" }).ambiguous,
    ).toBeUndefined();
  });

  it("writes a short note for the model", () => {
    expect(understandingNote(understand("ek kaaam karo chowmein khia do"))).toBe(
      "Understood (from code): order_now · dish Veg Hakka Noodles · no quantity given.",
    );
  });
});
