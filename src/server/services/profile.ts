import { z } from "zod";
import { ALLERGENS, CITIES, DIETS } from "../data/dataset";
import type { Allergen, City } from "../domain";

/** Default profile budget when none is given (the project spec's eval-token example). */
export const DEFAULT_BUDGET_RUPEES = 500;
export const MAX_BUDGET_RUPEES = 1_000_000;

const ALLERGEN_SYNONYMS: Record<string, Allergen> = {
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  tree_nuts: "tree_nut",
  treenut: "tree_nut",
  nut: "tree_nut",
  nuts: "tree_nut",
  cashew: "tree_nut",
  cashews: "tree_nut",
  almond: "tree_nut",
  almonds: "tree_nut",
  walnut: "tree_nut",
  walnuts: "tree_nut",
  pistachio: "tree_nut",
  pistachios: "tree_nut",
  milk: "dairy",
  lactose: "dairy",
  paneer: "dairy",
  ghee: "dairy",
  cheese: "dairy",
  curd: "dairy",
  wheat: "gluten",
  maida: "gluten",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  soya: "soy",
  soybean: "soy",
  soybeans: "soy",
  eggs: "egg",
  // Hindi (Latin script). Genie reads the same words in chat ("kaju se allergy").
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
  kaju: "tree_nut",
  badam: "tree_nut",
  pista: "tree_nut",
  akhrot: "tree_nut",
  gehun: "gluten",
  gehu: "gluten",
  atta: "gluten",
  sooji: "gluten",
  suji: "gluten",
  anda: "egg",
  ande: "egg",
  jhinga: "shellfish",
  jheenga: "shellfish",
};

const CANONICAL = new Set<string>(ALLERGENS);

/**
 * Map a user-supplied allergen term to the canonical vocabulary, or null if it
 * is unknown. Unknown terms are rejected by callers so nothing passes silently.
 */
export function normalizeAllergen(term: string): Allergen | null {
  const key = term
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  if (CANONICAL.has(key)) return key as Allergen;
  return ALLERGEN_SYNONYMS[key] ?? null;
}

const CITY_ALIASES: Record<string, City> = {
  bangalore: "Bengaluru",
  bombay: "Mumbai",
  "new delhi": "Delhi",
  madras: "Chennai",
  poona: "Pune",
};
const CITY_BY_LOWER = new Map<string, City>(CITIES.map((c) => [c.toLowerCase(), c]));

/** Map a city name (case-insensitive, common old names) to a served city, or null. */
export function normalizeCity(name: string): City | null {
  const key = name.trim().toLowerCase().replace(/\s+/g, " ");
  return CITY_BY_LOWER.get(key) ?? CITY_ALIASES[key] ?? null;
}

const allergenList = z
  .array(z.string().max(40))
  .max(20)
  .transform((terms, ctx) => {
    const out: Allergen[] = [];
    for (const term of terms) {
      const a = normalizeAllergen(term);
      if (!a) {
        ctx.addIssue({
          code: "custom",
          message: `Unknown allergen "${term.slice(0, 40)}". Use one of: ${ALLERGENS.join(", ")}`,
        });
        return z.NEVER;
      }
      if (!out.includes(a)) out.push(a);
    }
    return out;
  });

const city = z
  .string()
  .max(40)
  .transform((name, ctx) => {
    const c = normalizeCity(name);
    if (!c) {
      ctx.addIssue({
        code: "custom",
        message: `Unsupported city. Use one of: ${CITIES.join(", ")}`,
      });
      return z.NEVER;
    }
    return c;
  });

/** Profile fields shared by /api/eval/token, signup and profile updates. */
export const profileFields = {
  diet: z.enum(DIETS),
  allergens: allergenList.optional(),
  city,
  /** Rupees (the public contract); stored as paise. */
  budget: z.number().positive().max(MAX_BUDGET_RUPEES).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
};

function toProfile(p: {
  diet: (typeof DIETS)[number];
  allergens?: Allergen[] | undefined;
  city: City;
  budget?: number | undefined;
  lat?: number | undefined;
  lng?: number | undefined;
}) {
  return {
    diet: p.diet,
    allergens: p.allergens ?? [],
    city: p.city,
    budgetPaise: Math.round((p.budget ?? DEFAULT_BUDGET_RUPEES) * 100),
    lat: p.lat ?? null,
    lng: p.lng ?? null,
  };
}

const bothOrNeitherCoords = (p: { lat?: number | undefined; lng?: number | undefined }) =>
  (p.lat === undefined) === (p.lng === undefined);
const coordsMessage = { message: "lat and lng must be given together", path: ["lat"] };

/** Validated profile, normalized for storage. Unknown keys are ignored. */
export const profileInputSchema = z
  .object(profileFields)
  .refine(bothOrNeitherCoords, coordsMessage)
  .transform(toProfile);

export type ProfileInput = z.output<typeof profileInputSchema>;
