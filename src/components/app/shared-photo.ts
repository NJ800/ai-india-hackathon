import type { Photo } from "@/lib/photos";

/**
 * The photo a restaurant card showed when it was clicked, so the menu can open
 * with the same photo and morph into it (React <ViewTransition>, a progressive
 * enhancement). `name` is unique per list: the same restaurant can sit in a rail
 * and the grid at once, and duplicate transition names would abort the morph.
 * In memory only, for this tab.
 */
const picked = new Map<string, { photo: Photo; name: string }>();

export const shotName = (list: string, restaurantId: string) => `shot-${list}-${restaurantId}`;

export function rememberShot(restaurantId: string, photo: Photo, name: string) {
  picked.set(restaurantId, { photo, name });
}

export function rememberedShot(restaurantId: string) {
  return picked.get(restaurantId) ?? null;
}
