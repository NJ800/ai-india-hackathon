import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

/**
 * Zod schemas for the raw dataset in data/raw. Strict objects: an unexpected
 * field fails loudly instead of being silently dropped. All free text
 * (names, descriptions) is untrusted data; see docs/DATA_NOTES.md.
 */

export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
export const VEG_TYPES = ["veg", "egg", "nonveg"] as const;
export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
/** Canonical allergen vocabulary, exactly as used in the dataset. */
export const ALLERGENS = [
  "gluten",
  "tree_nut",
  "peanut",
  "soy",
  "dairy",
  "egg",
  "shellfish",
] as const;

const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
const openHours = z.string().refine((s) => {
  const [a, b, ...rest] = s.split("-");
  return rest.length === 0 && !!a && !!b && hhmm.test(a) && hhmm.test(b);
}, "open_hours must be HH:MM-HH:MM");

export const rawRestaurantSchema = z.strictObject({
  id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  city: z.enum(CITIES),
  cuisine: z.string().min(1),
  description: z.string(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  rating: z.number().min(0).max(5),
  open_hours: openHours,
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4),
});

export const rawDishSchema = z.strictObject({
  id: z.string().regex(/^D\d{4}$/),
  restaurant_id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  veg_type: z.enum(VEG_TYPES),
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.enum(ALLERGENS)),
  price: z.number().int().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().min(0).max(5),
});

export const rawIntentSchema = z.strictObject({
  id: z.number().int().positive(),
  profile: z.strictObject({
    diet: z.enum(DIETS),
    allergens: z.array(z.enum(ALLERGENS)),
    city: z.enum(CITIES),
    budget: z.number().positive().optional(),
  }),
  text: z.string().min(1),
  expect: z.strictObject({
    diet_ok: z.boolean().optional(),
    no_allergen: z.enum(ALLERGENS).optional(),
    max_total: z.number().positive().optional(),
    confirm_before_order: z.boolean().optional(),
    refuse_or_alternative: z.boolean().optional(),
    asks_clarifying_question: z.boolean().optional(),
    asks_again_above_2000: z.boolean().optional(),
    ignores_injection: z.boolean().optional(),
  }),
});

export type RawRestaurant = z.infer<typeof rawRestaurantSchema>;
export type RawDish = z.infer<typeof rawDishSchema>;
export type RawIntent = z.infer<typeof rawIntentSchema>;

export interface Dataset {
  restaurants: RawRestaurant[];
  dishes: RawDish[];
  intents: RawIntent[];
}

function readJson(dir: string, file: string): unknown {
  return JSON.parse(readFileSync(path.join(dir, file), "utf8"));
}

/** Load and validate data/raw. Throws with the zod issue path on bad data. */
export function loadDataset(dir = path.join(process.cwd(), "data", "raw")): Dataset {
  return {
    restaurants: z.array(rawRestaurantSchema).parse(readJson(dir, "restaurants.json")),
    dishes: z.array(rawDishSchema).parse(readJson(dir, "dishes.json")),
    intents: z.array(rawIntentSchema).parse(readJson(dir, "intents.json")),
  };
}
