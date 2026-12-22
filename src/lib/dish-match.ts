import { baseDishName, languagePack } from "./language-pack";

/**
 * Dish search that understands common names, Hinglish and typos ("chowmein"
 * → Veg Hakka Noodles, "biryni" → Biryani). Pure; used by search_restaurants.
 * Ranking: exact (every word in the dish name) > alias (a pack alias of the
 * dish) > fuzzy (small typo, per the pack's matching rules). It only widens
 * what a search FINDS; diet, allergen, price and hours filters still apply
 * to every result.
 */

export type MatchRank = "exact" | "alias" | "fuzzy";
export interface DishMatch {
  rank: MatchRank;
  /** The alias or typo'd word that matched, for anything but exact. */
  matched_alias?: string;
}
export const RANK_ORDER: Record<MatchRank, number> = { exact: 3, alias: 2, fuzzy: 1 };

export const searchWords = (s: string | undefined) =>
  (s ?? "")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

/** Spelling-insensitive form: repeated letters collapsed, v=w, ph=f. */
export const canon = (w: string) =>
  w
    .replace(/ph/g, "f")
    .replace(/v/g, "w")
    .replace(/(.)\1+/gu, "$1");

/** Damerau-Levenshtein (optimal string alignment) distance. */
export function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, d[i - 2]![j - 2]! + 1);
      }
      d[i]![j] = v;
    }
  }
  return d[a.length]![b.length]!;
}

/** Typo allowance per the pack: ≤1 for 4–6 letters, ≤2 for 7+, none for ≤3. */
export const typoAllowance = (len: number) => (len >= 7 ? 2 : len >= 4 ? 1 : 0);

/** Same word up to a small typo (Latin words only; short words must be exact). */
export function nearWord(typed: string, word: string): boolean {
  if (typed === word) return true;
  if (!/^[a-z]+$/.test(typed) || !/^[a-z]+$/.test(word)) return false;
  const a = canon(typed);
  const b = canon(word);
  if (a === b) return typed.length >= 4;
  const allow = typoAllowance(typed.length);
  return allow > 0 && Math.abs(a.length - b.length) <= allow && editDistance(a, b) <= allow;
}

interface Alias {
  words: string[];
  phrase: string;
  dish: string;
}
// Longest aliases first so "paneer butter masala" beats "paneer".
const ALIASES: Alias[] = Object.entries(languagePack.dishes)
  .flatMap(([dish, aliases]) =>
    aliases.map((a) => ({
      words: searchWords(a),
      phrase: a.toLowerCase(),
      dish: dish.toLowerCase(),
    })),
  )
  .filter((a) => a.words.length > 0)
  .sort((x, y) => y.words.length - x.words.length);
const VARIANT_WORDS = new Set(
  Object.values(languagePack.dish_variants).flatMap((ws) => ws.flatMap((w) => searchWords(w))),
);

/** Where an alias occurs in the query words (exactly or with a typo). */
function findAlias(q: string[], fuzzy: boolean) {
  for (const a of ALIASES) {
    for (let i = 0; i + a.words.length <= q.length; i++) {
      const ok = a.words.every((w, k) => (fuzzy ? nearWord(q[i + k]!, w) : q[i + k] === w));
      if (ok) return { alias: a, rest: [...q.slice(0, i), ...q.slice(i + a.words.length)] };
    }
  }
  return null;
}

/**
 * How `query` matches a dish, or null. `context` is extra text the plain words
 * may also be found in (restaurant name and cuisine, for the free-text query).
 */
export function matchDish(query: string[], dishName: string, context = ""): DishMatch | null {
  if (query.length === 0) return { rank: "exact" };
  const name = dishName.toLowerCase();
  const hay = `${name} ${context.toLowerCase()}`;
  if (query.every((w) => hay.includes(w))) return { rank: "exact" };

  const base = baseDishName(dishName).toLowerCase();
  // Words left over next to an alias must still fit ("bada chowmein", "chowmein combo").
  const restFits = (rest: string[]) => rest.every((w) => hay.includes(w) || VARIANT_WORDS.has(w));
  for (const fuzzy of [false, true]) {
    const hit = findAlias(query, fuzzy);
    if (hit && hit.alias.dish === base && restFits(hit.rest)) {
      return { rank: fuzzy ? "fuzzy" : "alias", matched_alias: hit.alias.phrase };
    }
  }

  // A typo of the dish name's own words: "biryni", "panner tikka". Never of the
  // restaurant name or cuisine: "spicy" must not find "Spice Junction" (seen live).
  const nameWords = searchWords(name);
  const typo = query.filter((w) => !hay.includes(w));
  if (typo.every((w) => nameWords.some((n) => nearWord(w, n)))) {
    return { rank: "fuzzy", matched_alias: typo.join(" ") };
  }
  return null;
}
