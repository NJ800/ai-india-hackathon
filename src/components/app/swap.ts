import type { MenuView } from "../api";

type MenuDish = MenuView["dishes"][number];

/**
 * Dishes to swap a cart line for: allowed by the profile (the menu marks them),
 * not already in the cart, closest in price to the one being swapped, then the
 * best rated. The server re-checks everything when the swap is applied.
 */
export function swapOptions(
  dishes: readonly MenuDish[],
  current: { dish_id: string; unit_price_rupees: number },
  inCart: ReadonlySet<string>,
  max = 3,
): MenuDish[] {
  return dishes
    .filter((d) => d.allowed && d.dish_id !== current.dish_id && !inCart.has(d.dish_id))
    .sort(
      (a, b) =>
        Math.abs(a.price_rupees - current.unit_price_rupees) -
          Math.abs(b.price_rupees - current.unit_price_rupees) || b.rating - a.rating,
    )
    .slice(0, max);
}
