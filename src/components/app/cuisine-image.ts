/** Illustrative photo per cuisine (public/images/cuisines, credits in src/lib/image-credits.ts). */
const SLUG: Record<string, string> = {
  "South Indian": "south-indian",
  "North Indian": "north-indian",
  Biryani: "biryani",
  Chinese: "chinese",
  "Street Food": "street-food",
  Seafood: "seafood",
  Healthy: "healthy",
  Desserts: "desserts",
};

export const CUISINES = Object.keys(SLUG);

/** `null` for an unknown cuisine: callers show a neutral tile instead of a wrong photo. */
export function cuisineImage(cuisine: string): { src: string; alt: string } | null {
  const slug = SLUG[cuisine];
  if (!slug) return null;
  // The alt text says it's illustrative: it is not this restaurant's own dish.
  return { src: `/images/cuisines/${slug}.jpg`, alt: `${cuisine} dishes (illustrative photo)` };
}
