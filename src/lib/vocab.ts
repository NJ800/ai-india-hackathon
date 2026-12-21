/**
 * Dataset vocabulary, safe to import from client components (no Node APIs).
 * src/server/data/dataset.ts re-exports these; this file is the single source.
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
