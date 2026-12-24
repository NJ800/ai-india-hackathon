import type { DishCardData } from "../app/dish-card";

interface SearchDish {
  dish_id: string;
  name: string;
  price_rupees: number;
  veg_type: string;
  eta_min: number;
  why?: string;
}
interface SearchRestaurant {
  name: string;
  cuisine: string;
  is_open: boolean;
  matching_dishes?: SearchDish[];
}

/**
 * The dishes a search found, for the photo row inside Genie's reply: the best
 * dish of each restaurant first, then seconds, up to `max`. Only what the
 * search returned (already filtered by the profile on the server).
 */
export function stripDishes(
  out: { restaurants?: SearchRestaurant[] } | null,
  max = 4,
): (DishCardData & { why?: string })[] {
  const rs = out?.restaurants ?? [];
  const out2: (DishCardData & { why?: string })[] = [];
  const depth = Math.max(0, ...rs.map((r) => r.matching_dishes?.length ?? 0));
  for (let i = 0; i < depth && out2.length < max; i++) {
    for (const r of rs) {
      const d = r.matching_dishes?.[i];
      if (!d || out2.length >= max) continue;
      out2.push({
        dish_id: d.dish_id,
        name: d.name,
        price_rupees: d.price_rupees,
        veg_type: d.veg_type,
        eta_min: d.eta_min,
        restaurant_name: r.name,
        cuisine: r.cuisine,
        open: r.is_open,
        why: d.why,
      });
    }
  }
  return out2;
}
