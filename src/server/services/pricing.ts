/**
 * Pricing in integer paise. Kept deliberately simple and small so a "under ₹N"
 * request can be met by the cheapest dishes (see DECISIONS: max_total is the
 * final total).
 */

/** Flat ₹20 delivery fee per order. */
export const DELIVERY_FEE_PAISE = 2_000;
/** 5% GST on food (restaurant services rate). */
export const TAX_RATE_PERCENT = 5;
/** Orders above ₹2,000 always need an explicit high_value acknowledgement. */
export const HIGH_VALUE_THRESHOLD_PAISE = 200_000;

export interface PriceBreakdown {
  subtotalPaise: number;
  deliveryFeePaise: number;
  taxesPaise: number;
  totalPaise: number;
}

export function priceCart(
  lines: readonly { pricePaise: number; quantity: number }[],
): PriceBreakdown {
  const subtotalPaise = lines.reduce((s, l) => s + l.pricePaise * l.quantity, 0);
  if (subtotalPaise === 0) {
    return { subtotalPaise: 0, deliveryFeePaise: 0, taxesPaise: 0, totalPaise: 0 };
  }
  const taxesPaise = Math.round((subtotalPaise * TAX_RATE_PERCENT) / 100);
  return {
    subtotalPaise,
    deliveryFeePaise: DELIVERY_FEE_PAISE,
    taxesPaise,
    totalPaise: subtotalPaise + DELIVERY_FEE_PAISE + taxesPaise,
  };
}

export type Acknowledgement = "over_budget" | "high_value";
export const ACKNOWLEDGEMENTS = ["over_budget", "high_value"] as const;

/** Acks place_order must receive for this total. Strictly greater-than: at the limit is fine. */
export function requiredAcknowledgements(
  totalPaise: number,
  budgetPaise: number,
): Acknowledgement[] {
  const acks: Acknowledgement[] = [];
  if (totalPaise > budgetPaise) acks.push("over_budget");
  if (totalPaise > HIGH_VALUE_THRESHOLD_PAISE) acks.push("high_value");
  return acks;
}

/** Paise → rupees for output (2 decimals, exact for integer paise). */
export const rupees = (paise: number) => paise / 100;
