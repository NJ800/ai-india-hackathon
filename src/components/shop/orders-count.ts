import { plural } from "@/lib/plural";

/** How many orders the Orders page asks for. */
export const ORDERS_LIMIT = 50;

/**
 * The Orders page subtitle, true for the real count: "2 orders", "1 order", and
 * "Your latest 50 orders" only when the list was cut at the limit.
 */
export function ordersCountText(count: number): string | undefined {
  if (count <= 0) return undefined;
  const head =
    count >= ORDERS_LIMIT ? `Your latest ${ORDERS_LIMIT} orders` : plural(count, "order");
  return `${head}. Times are IST.`;
}
