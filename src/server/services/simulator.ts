/**
 * Order lifecycle, derived from time (no background worker, serverless-safe).
 * At placement we store a schedule; the status at any moment is a pure
 * function of (schedule, cancelled_at, now), so it can only move forward.
 */

export const ORDER_STATUSES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export interface Schedule {
  acceptedAt: Date;
  preparingAt: Date;
  outForDeliveryAt: Date;
  deliveredAt: Date;
}

/** Fixed early stages, in real seconds (before SIM_SPEED scaling). */
const ACCEPT_AFTER_S = 20;
const PREPARE_AFTER_S = 60;
/** Minimum gaps that keep stages strictly ordered for very short prep/ETA. */
const MIN_PREP_GAP_S = 30;
const MIN_RIDE_GAP_S = 60;

export function buildSchedule(
  placedAt: Date,
  {
    prepMinutes,
    etaMinutes,
    simSpeed,
  }: { prepMinutes: number; etaMinutes: number; simSpeed: number },
): Schedule {
  const out = Math.max(prepMinutes * 60, PREPARE_AFTER_S + MIN_PREP_GAP_S);
  const delivered = Math.max(etaMinutes * 60, out + MIN_RIDE_GAP_S);
  const at = (s: number) => new Date(placedAt.getTime() + (s * 1000) / simSpeed);
  return {
    acceptedAt: at(ACCEPT_AFTER_S),
    preparingAt: at(PREPARE_AFTER_S),
    outForDeliveryAt: at(out),
    deliveredAt: at(delivered),
  };
}

export function statusAt(s: Schedule, cancelledAt: Date | null, now: Date): OrderStatus {
  if (cancelledAt) return "CANCELLED";
  const t = now.getTime();
  if (t >= s.deliveredAt.getTime()) return "DELIVERED";
  if (t >= s.outForDeliveryAt.getTime()) return "OUT_FOR_DELIVERY";
  if (t >= s.preparingAt.getTime()) return "PREPARING";
  if (t >= s.acceptedAt.getTime()) return "ACCEPTED";
  return "PLACED";
}

/** Cancellation is allowed only while PLACED or ACCEPTED (before preparation starts). */
export function canCancel(s: Schedule, cancelledAt: Date | null, now: Date): boolean {
  const st = statusAt(s, cancelledAt, now);
  return st === "PLACED" || st === "ACCEPTED";
}

export interface TimelineEntry {
  status: OrderStatus;
  /** When it happened (reached) or is expected (pending). */
  at: Date;
  reached: boolean;
}

export function timeline(
  placedAt: Date,
  s: Schedule,
  cancelledAt: Date | null,
  now: Date,
): TimelineEntry[] {
  const stages: [OrderStatus, Date][] = [
    ["PLACED", placedAt],
    ["ACCEPTED", s.acceptedAt],
    ["PREPARING", s.preparingAt],
    ["OUT_FOR_DELIVERY", s.outForDeliveryAt],
    ["DELIVERED", s.deliveredAt],
  ];
  if (cancelledAt) {
    return [
      ...stages
        .filter(([, at]) => at.getTime() <= cancelledAt.getTime())
        .map(([status, at]) => ({ status, at, reached: true })),
      { status: "CANCELLED", at: cancelledAt, reached: true },
    ];
  }
  return stages.map(([status, at]) => ({ status, at, reached: now.getTime() >= at.getTime() }));
}
