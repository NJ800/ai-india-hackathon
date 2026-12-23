/** Order statuses that are still moving: the kitchen or the rider has it. */
export const ACTIVE_STATUSES: ReadonlySet<string> = new Set([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
]);

/**
 * Which order the Genie side panel tracks. An active order always comes first,
 * so a cancelled or delivered order Genie touched last never hides one that is
 * being prepared. `recent` is newest first, as /api/orders/history returns it.
 */
export function pickPanelOrder(
  touched: string | null,
  recent: readonly { order_id: string; status: string }[],
): string | null {
  const active = recent.filter((o) => ACTIVE_STATUSES.has(o.status));
  if (touched && active.some((o) => o.order_id === touched)) return touched;
  return active[0]?.order_id ?? touched;
}
