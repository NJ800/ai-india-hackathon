import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { orderItems, orders, restaurants } from "../db/schema";

export interface UsualOrder {
  restaurant_id: string;
  restaurant_name: string;
  /** How many of the recent orders were from this restaurant. */
  order_count: number;
  items: { dish_id: string; name: string; quantity: number }[];
  last_ordered_at: string;
}

/** A usual needs at least this many recent orders from one restaurant. */
const MIN_ORDERS = 2;

/**
 * "Your usual" (G2): among the user's last N non-cancelled orders, the
 * restaurant they ordered from most, and at that restaurant the exact item set
 * (dish + quantity) they ordered most. Ties go to the most recent order.
 *
 * It's only a suggestion: re-ordering it still goes through the cart tools, so
 * diet, allergen, open-hours and confirmation rules apply as usual.
 */
export async function usualOrder(
  db: Db,
  userId: string,
  { lastN = 10 }: { lastN?: number } = {},
): Promise<UsualOrder | null> {
  const recent = await db
    .select({
      id: orders.id,
      restaurantId: orders.restaurantId,
      restaurantName: restaurants.name,
      placedAt: orders.placedAt,
    })
    .from(orders)
    .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
    .where(and(eq(orders.userId, userId), isNull(orders.cancelledAt)))
    .orderBy(desc(orders.placedAt), desc(orders.id))
    .limit(lastN);
  if (recent.length === 0) return null;

  // Most frequent restaurant; `recent` is newest first, so the first one to reach the max wins ties.
  const counts = new Map<string, number>();
  for (const o of recent) counts.set(o.restaurantId, (counts.get(o.restaurantId) ?? 0) + 1);
  const best = Math.max(...counts.values());
  if (best < MIN_ORDERS) return null;
  const top = recent.find((o) => counts.get(o.restaurantId) === best)!;
  const atTop = recent.filter((o) => o.restaurantId === top.restaurantId);

  const lines = await db
    .select({
      orderId: orderItems.orderId,
      dishId: orderItems.dishId,
      name: orderItems.name,
      quantity: orderItems.quantity,
    })
    .from(orderItems)
    .where(
      inArray(
        orderItems.orderId,
        atTop.map((o) => o.id),
      ),
    );

  const byOrder = new Map<string, typeof lines>();
  for (const l of lines) byOrder.set(l.orderId, [...(byOrder.get(l.orderId) ?? []), l]);
  const signature = (orderId: string) =>
    (byOrder.get(orderId) ?? [])
      .map((l) => `${l.dishId}x${l.quantity}`)
      .sort()
      .join(",");

  const sigCounts = new Map<string, number>();
  for (const o of atTop) sigCounts.set(signature(o.id), (sigCounts.get(signature(o.id)) ?? 0) + 1);
  const bestSig = Math.max(...sigCounts.values());
  const chosen = atTop.find((o) => sigCounts.get(signature(o.id)) === bestSig)!;

  return {
    restaurant_id: top.restaurantId,
    restaurant_name: top.restaurantName,
    order_count: best,
    items: (byOrder.get(chosen.id) ?? [])
      .map((l) => ({ dish_id: l.dishId, name: l.name, quantity: l.quantity }))
      .sort((a, b) => a.dish_id.localeCompare(b.dish_id)),
    last_ordered_at: top.placedAt.toISOString(),
  };
}
