import type { ALLERGENS, CITIES, DIETS, VEG_TYPES } from "./data/dataset";

/** Shared domain types, derived from the dataset vocabulary (single source of truth). */
export type Allergen = (typeof ALLERGENS)[number];
export type City = (typeof CITIES)[number];
export type Diet = (typeof DIETS)[number];
export type VegType = (typeof VEG_TYPES)[number];
