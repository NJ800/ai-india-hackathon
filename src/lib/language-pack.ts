/**
 * The Genie language pack (data/language/genie-language-pack.json): the words
 * people type when ordering food in India (English, Hinglish, common typos),
 * mapped to the real dish names, cuisines and filters. Bundled at build time
 * (no runtime file reads) and validated with a strict schema on load.
 *
 * Understanding only: every guardrail is still enforced by the server.
 * One source of words: lexicon/context/language/affirm read their shared
 * vocabulary (numbers, fillers, negations, markers) from here.
 */
import { z } from "zod";
import raw from "../../data/language/genie-language-pack.json";

const words = z.array(z.string().min(1));
const DIET = z.enum(["veg", "jain", "eggetarian", "nonveg"]);

export const languagePackSchema = z.strictObject({
  version: z.literal(1),
  about: z.string(),
  matching_rules: z.record(z.string(), z.string()),
  dishes: z.record(z.string(), words),
  ambiguous_dish_words: z.record(z.string(), z.string()),
  dish_variants: z.record(z.string(), words),
  cuisines: z.record(z.string(), words),
  intents: z.strictObject({
    order_now: words,
    browse: words,
    view_cart: words,
    track: words,
    cancel_order: words,
    clear_cart: words,
    remove_item: words,
    swap_item: words,
    more_options: words,
    repeat_usual: words,
  }),
  ambiguous_intents: z.record(z.string(), z.string()),
  quantity: z.strictObject({
    number_words: z.record(z.string(), z.number().int().min(1).max(20)),
    markers: words,
    multipliers: z.record(z.string(), z.union([z.number(), z.enum(["+1", "-1"])])),
    people: words,
    people_rule: z.string(),
  }),
  filters: z.strictObject({
    spice_up: words,
    spice_down: words,
    price_down: words,
    price_cap_patterns: words,
    price_cap_rule: z.string(),
    speed: words,
    eta_patterns: words,
    rating: words,
    open_now: words,
  }),
  moods: z.record(z.string(), z.strictObject({ words, suggest: words })),
  diet_words: z.record(DIET, words),
  diet_rule: z.string(),
  negations: words,
  fillers: words,
  reply_language_markers: z.strictObject({ hinglish: words, note: z.string() }),
});

export type LanguagePack = z.infer<typeof languagePackSchema>;
export type Intent = keyof LanguagePack["intents"];

export const languagePack: LanguagePack = languagePackSchema.parse(raw);

/** Every dish alias (lowercase) → canonical base dish name. */
export const DISH_ALIASES: ReadonlyMap<string, string> = new Map(
  Object.entries(languagePack.dishes).flatMap(([dish, aliases]) =>
    [dish, ...aliases].map((a) => [a.toLowerCase(), dish] as const),
  ),
);

/** Variant word (lowercase) → dish-name suffix, e.g. "bada" → "Large". */
export const VARIANT_WORDS: ReadonlyMap<string, string> = new Map(
  Object.entries(languagePack.dish_variants).flatMap(([v, ws]) =>
    ws.map((w) => [w.toLowerCase(), v] as const),
  ),
);

/** Base dish name: the name without its "(Large)" / "(Combo)" / "(Coastal)" suffixes. */
export function baseDishName(name: string): string {
  // Repeatedly: "Veg Thali (Coastal) (Large)" → "Veg Thali".
  let n = name.trim();
  for (;;) {
    const next = n.replace(/\s*\((?:Large|Regular|Special|Combo|Coastal)\)$/i, "").trim();
    if (next === n) return n;
    n = next;
  }
}
