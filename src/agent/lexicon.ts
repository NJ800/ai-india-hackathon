/**
 * Hinglish (and plain English) words for food requests.
 *
 * Two uses:
 * 1. `glossary()` goes into Genie's system prompt so the model maps
 *    "teekha", "jaldi", "mungfali" … to the right tool filters.
 * 2. `requestAllergens()` finds one-off allergen restrictions in what the user
 *    said ("mungfali allergy hai", "bina kaju"). Genie's code enforces them on
 *    every search, menu and add (see request-allergens.ts), so a one-off
 *    allergy never depends on the model remembering it.
 *
 * Matching is deliberately simple and adjacency-based: an allergen word only
 * counts as a restriction when a negation or allergy word sits right next to
 * it. "paneer tikka chahiye" is a wish, "paneer nahi" is a restriction.
 */
import type { Allergen } from "@/server/domain";
import { normalizeAllergen } from "@/server/services/profile";
import { languagePack } from "./language-pack";

/** Hindi/Hinglish allergen words (Latin script). English synonyms come from the profile rules. */
const HINGLISH_ALLERGENS: Record<string, Allergen> = {
  mungfali: "peanut",
  moongphali: "peanut",
  moongfali: "peanut",
  mungphali: "peanut",
  singdana: "peanut",
  doodh: "dairy",
  dudh: "dairy",
  dahi: "dairy",
  makhan: "dairy",
  malai: "dairy",
  khoya: "dairy",
  paneer: "dairy",
  ghee: "dairy",
  kaju: "tree_nut",
  badam: "tree_nut",
  pista: "tree_nut",
  akhrot: "tree_nut",
  gehun: "gluten",
  gehu: "gluten",
  atta: "gluten",
  maida: "gluten",
  sooji: "gluten",
  suji: "gluten",
  anda: "egg",
  ande: "egg",
  jhinga: "shellfish",
  jheenga: "shellfish",
};

export function allergenFromWord(word: string): Allergen | null {
  const w = word.toLowerCase();
  return HINGLISH_ALLERGENS[w] ?? normalizeAllergen(w);
}

/** Right after the allergen: "mungfali allergy", "doodh nahi", "anda mat", "gluten-free". */
const AFTER = new Set(["allergy", "allergic", "allergies", "nahi", "nahin", "nai", "mat", "free"]);
/** Right before it: "no peanuts", "bina kaju", "without dairy", "allergic to cashews". */
const BEFORE = new Set(["no", "without", "bina", "avoid", "allergic", "allergy", "minus"]);
/** Small words that may sit in between ("mungfali SE allergy", "kaju BHI nahi", "allergic TO"). */
const FILLER = new Set([
  "se",
  "ki",
  "ka",
  "ke",
  "hai",
  "he",
  "h",
  "ho",
  "to",
  "is",
  "bhi",
  "please",
  "pls",
  "today",
  "aaj",
  "and",
  "or",
  "aur",
  "any",
  "the",
  "wala",
  "wali",
  "dalna",
  "daalna",
]);

const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

function restricted(ws: string[], i: number): boolean {
  // Look ahead over fillers for a negation/allergy word.
  for (let j = i + 1; j < ws.length && j <= i + 3; j++) {
    const w = ws[j]!;
    if (AFTER.has(w)) return true;
    if (!FILLER.has(w)) break;
  }
  // Look back over fillers and other allergens ("avoid maida AND nuts").
  for (let j = i - 1; j >= 0 && j >= i - 5; j--) {
    const w = ws[j]!;
    if (BEFORE.has(w)) return true;
    if (!FILLER.has(w) && !allergenFromWord(w)) break;
  }
  return false;
}

/** Allergens the user asked to avoid anywhere in these messages (sorted, unique). */
export function requestAllergens(userTexts: readonly string[]): Allergen[] {
  const found = new Set<Allergen>();
  for (const text of userTexts) {
    const ws = words(text);
    ws.forEach((w, i) => {
      const a = allergenFromWord(w);
      if (a && restricted(ws, i)) found.add(a);
    });
  }
  return [...found].sort();
}

/** Request words → tool filters, for the system prompt (words from the language pack). */
const f = languagePack.filters;
const few = (ws: readonly string[], n = 5) => ws.slice(0, n).join(", ");
const FILTER_HINTS: readonly [string, string][] = [
  [few(f.spice_up), "spice_min 3"],
  [few(f.spice_down), "spice_max 1"],
  [few(f.price_down), "cheaper: a lower price, cheapest options first"],
  [few(f.speed), "a low max_eta_min (about 30)"],
  [few(f.rating), "best rated first"],
  [few(languagePack.diet_words.veg ?? []), "only veg dishes (never loosens the profile)"],
];

const ALLERGEN_HINTS: readonly [string, string][] = [
  ["mungfali, moongphali, singdana", "peanut"],
  ["doodh, dahi, paneer, ghee, makhan, malai", "dairy"],
  ["kaju, badam, pista, akhrot", "tree_nut"],
  ["gehun, atta, maida, sooji", "gluten"],
  ["anda, ande (when avoided)", "egg"],
  ["jhinga", "shellfish"],
];

export function glossary(): string {
  return [
    "Hinglish request words → filters:",
    ...FILTER_HINTS.map(([w, f]) => `- ${w} → ${f}`),
    'Allergen words (when the user says to avoid them, e.g. "mungfali allergy hai", "bina kaju", "doodh nahi", pass extra_allergens_to_avoid):',
    ...ALLERGEN_HINTS.map(([w, a]) => `- ${w} → ${a}`),
  ].join("\n");
}
