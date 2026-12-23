/**
 * Which photo a restaurant card shows (design v2, BRIEF §3). Per card, left to
 * right in a row:
 *  1. the featured dish's photo;
 *  2. if that is already in this row, the dish's second photo;
 *  3. then a pool photo for the cuisine, starting at a hash of the restaurant id,
 *     whose diet is the same as the card's or stricter (a veg card never gets meat);
 *  4. then `null`: the caller draws the illustrated placeholder.
 * The row rule (no repeats) wins over "a restaurant always shows the same photo".
 */
import { dishPhotos, poolPhotos, type Photo, type PhotoDiet } from "@/lib/photos";

export interface CardForImage {
  restaurantId: string;
  cuisine: string;
  /** The dish the card names, if any. */
  dish: { name: string; veg_type: PhotoDiet } | null;
}

const RANK: Record<PhotoDiet, number> = { veg: 0, egg: 1, nonveg: 2 };

/** FNV-1a: a small, stable string hash (the same id always starts at the same pool photo). */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function pickRowImages(cards: readonly CardForImage[]): (Photo | null)[] {
  const used = new Set<string>();
  return cards.map((c) => {
    // No featured dish: treat the card as veg, so the photo is safe for anyone.
    const diet = c.dish?.veg_type ?? "veg";
    const fits = (p: Photo) => !used.has(p.id) && RANK[p.diet] <= RANK[diet];

    let pick = c.dish ? dishPhotos(c.dish.name).find(fits) : undefined;
    if (!pick) {
      const pool = poolPhotos(c.cuisine);
      const start = pool.length ? hash(c.restaurantId) % pool.length : 0;
      for (let k = 0; k < pool.length && !pick; k++) {
        const p = pool[(start + k) % pool.length]!;
        if (fits(p)) pick = p;
      }
    }
    if (!pick) return null;
    used.add(pick.id);
    return pick;
  });
}

/** A menu dish's photo. Dishes the profile blocks get none: they stay calm, not advertised. */
export function dishImage(dish: { name: string; allowed: boolean }): Photo | null {
  return dish.allowed ? (dishPhotos(dish.name)[0] ?? null) : null;
}
