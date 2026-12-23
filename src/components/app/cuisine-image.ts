import { poolPhotos, type Photo } from "@/lib/photos";

/** The cuisines with photos, in the order the home page lists them. */
export const CUISINES = [
  "South Indian",
  "North Indian",
  "Biryani",
  "Chinese",
  "Street Food",
  "Seafood",
  "Healthy",
  "Desserts",
];

/**
 * An illustrative photo for a cuisine: its first vegetarian pool photo, so it is
 * safe to show to anyone. `null` for an unknown cuisine (callers show a neutral tile).
 */
export function cuisineImage(cuisine: string): Photo | null {
  return poolPhotos(cuisine).find((p) => p.diet === "veg") ?? null;
}
