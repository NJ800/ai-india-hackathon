/** Photo types and the dish → photo key rule. No data: safe for scripts that generate the index. */

export type PhotoDiet = "veg" | "egg" | "nonveg";

export interface Photo {
  id: string;
  kind: "dish" | "pool";
  /** Base dish key for `dish`, cuisine key for `pool`. */
  for: string;
  /** What the photo shows. A veg card never gets an egg or non-veg photo. */
  diet: PhotoDiet;
  /** 1200 px WebP. */
  src: string;
  /** 640 px WebP. */
  srcSmall: string;
  width: number;
  height: number;
  /** Tiny WebP data URL, shown until the photo loads. */
  blur: string;
  alt: string;
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/**
 * "Idli Sambar (Combo)" → "idli-sambar"; "Veg Thali (Coastal) (Large)" → "veg-thali".
 * Variants share their base dish's photo.
 */
export function photoKey(dishName: string): string {
  return slug(dishName.replace(/\s*\([^)]*\)/g, ""));
}

/** "South Indian" → "south-indian". */
export const cuisineKey = slug;
