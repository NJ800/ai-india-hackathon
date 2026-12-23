/**
 * Licensed food photos (Wikimedia Commons, see /credits). The index itself is
 * generated from data/images/manifest.json by `pnpm images:check --write`.
 */
import { PHOTOS } from "./photos.generated";

import { cuisineKey, photoKey, type Photo } from "./photo-types";

const DISH = new Map<string, Photo[]>();
const POOL = new Map<string, Photo[]>();
for (const p of PHOTOS) {
  const map = p.kind === "dish" ? DISH : POOL;
  map.set(p.for, [...(map.get(p.for) ?? []), p]);
}

/** The dish's photos: main first, then the second one if there is one. */
export const dishPhotos = (dishName: string): readonly Photo[] =>
  DISH.get(photoKey(dishName)) ?? [];

/** The cuisine's pool photos, in manifest order. */
export const poolPhotos = (cuisine: string): readonly Photo[] =>
  POOL.get(cuisineKey(cuisine)) ?? [];

export { PHOTOS };
export { cuisineKey, photoKey, type Photo, type PhotoDiet } from "./photo-types";
