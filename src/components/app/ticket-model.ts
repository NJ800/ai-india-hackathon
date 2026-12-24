/**
 * Pure rules behind the kitchen ticket (redesign v3): price lines, budget
 * status and the status stamp. Display only: every number comes from the
 * backend as sent (pricing lives in src/server/services/pricing.ts), so the UI
 * can never disagree with what the server will charge.
 */
import { rupees } from "../api";
import { ORDER_STATUS_LABEL } from "./format";

export interface PriceInput {
  subtotal_rupees: number;
  delivery_fee_rupees: number;
  taxes_rupees: number;
  total_rupees: number;
}

/** GST rate label. The amount is the backend's; the rate is fixed in pricing.ts (5%). */
export const GST_LABEL = "GST (5%)";

export function priceRows(p: PriceInput): {
  lines: { label: string; rupees: number }[];
  total: number;
} {
  return {
    lines: [
      { label: "Item total", rupees: p.subtotal_rupees },
      { label: "Delivery", rupees: p.delivery_fee_rupees },
      { label: GST_LABEL, rupees: p.taxes_rupees },
    ],
    total: p.total_rupees,
  };
}

export type BudgetStatus =
  { kind: "none" } | { kind: "under" | "over"; share: number; text: string };

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Under or over the profile budget. Over means strictly over, as the server's acknowledgement rule. */
export function budgetStatus(total: number, budget: number): BudgetStatus {
  if (!budget) return { kind: "none" };
  if (total > budget) {
    return {
      kind: "over",
      share: 1,
      text: `${rupees(round2(total - budget))} over your ${rupees(budget)} budget. Needs your OK to order.`,
    };
  }
  return {
    kind: "under",
    share: total / budget,
    text: `${rupees(round2(budget - total))} left of your ${rupees(budget)} budget`,
  };
}

export type StampTone = "live" | "done" | "void" | "action" | "neutral";

const STAMP_TONE: Record<string, StampTone> = {
  PLACED: "live",
  ACCEPTED: "live",
  PREPARING: "live",
  OUT_FOR_DELIVERY: "live",
  DELIVERED: "done",
  CANCELLED: "void",
  CONFIRMED: "action",
};

/** The stamp's words are the status labels used everywhere else; unknown statuses show as they are. */
export function stampFor(status: string): { label: string; tone: StampTone } {
  const label = status === "CONFIRMED" ? "Confirmed" : (ORDER_STATUS_LABEL[status] ?? status);
  return { label, tone: STAMP_TONE[status] ?? "neutral" };
}

const ACTIVE = new Set(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"]);

/** Still moving: the kitchen or the rider has it. */
export const isActiveOrder = (status: string) => ACTIVE.has(status);

/**
 * Minutes until the expected delivery, rounded up, for an order on its way;
 * at least 1 while it is still coming (a late order is "1 min", not negative).
 * Null once delivered or cancelled.
 */
export function minutesLeft(
  order: { status: string; expected_delivery_at: string },
  now: number,
): number | null {
  if (!isActiveOrder(order.status)) return null;
  const ms = Date.parse(order.expected_delivery_at) - now;
  return Math.max(1, Math.ceil(ms / 60_000));
}

const STAGE_SHARE: Record<string, number> = {
  PLACED: 0.1,
  ACCEPTED: 0.3,
  PREPARING: 0.55,
  OUT_FOR_DELIVERY: 0.8,
  DELIVERED: 1,
};

/** The live progress line's length, from the real status only (no fake time-based progress). */
export const stageProgress = (status: string) => STAGE_SHARE[status] ?? 0;
