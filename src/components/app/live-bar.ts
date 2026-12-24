import { isActiveOrder } from "./ticket-model";

/** Pages that already show the order in full, where the slim bar would repeat it. */
function hidesBar(pathname: string, orderId: string): boolean {
  return (
    pathname === "/genie" ||
    pathname === "/login" ||
    pathname === "/orders" ||
    pathname === `/orders/${orderId}`
  );
}

/**
 * The order for the slim live bar on other pages: the newest order that is still
 * on its way (the history comes newest first), unless this page already shows it.
 */
export function liveBarOrder<T extends { order_id: string; status: string }>(
  orders: readonly T[],
  pathname: string,
): T | null {
  const live = orders.find((o) => isActiveOrder(o.status));
  if (!live || hidesBar(pathname, live.order_id)) return null;
  return live;
}
