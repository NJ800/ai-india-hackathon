import { priceCart } from "./pricing";

/**
 * "Why this dish?": a short, factual line built from the profile, the
 * request's filters and the dish's own numbers. Computed on the server so the
 * agent and the UI show the same reasons and never invent them. It explains a
 * dish that is already allowed; it never decides anything.
 */

interface WhyDish {
  vegType: string;
  jainFriendly: boolean;
  allergens: readonly string[] | null;
  spiceLevel: number;
  pricePaise: number;
  rating: number;
}

interface WhyProfile {
  diet: string;
  allergens: readonly string[];
  budgetPaise: number;
}

interface WhyFilters {
  max_price?: number;
  spice_min?: number;
  spice_max?: number;
  max_eta_min?: number;
  extra_allergens_to_avoid?: readonly string[];
}

const DIET_NOTE: Record<string, string> = {
  veg: "Veg",
  jain: "Jain-friendly",
  eggetarian: "Eggetarian-friendly",
};

const inr = (paise: number) => `₹${Math.round(paise / 100)}`;
const list = (xs: string[]) =>
  xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} or ${xs.at(-1)}`;

/** Total for one portion alone, with delivery and GST (the real pricing rule). */
const singleTotalPaise = (pricePaise: number) =>
  priceCart([{ pricePaise, quantity: 1 }]).totalPaise;

export function dishWhy(d: WhyDish, p: WhyProfile, f: WhyFilters, etaMin: number): string {
  const parts: string[] = [];
  const diet = DIET_NOTE[p.diet];
  if (diet) parts.push(diet);

  const avoid = [...new Set([...p.allergens, ...(f.extra_allergens_to_avoid ?? [])])].map((a) =>
    a.replace("_", " "),
  );
  if (avoid.length > 0 && d.allergens !== null) parts.push(`no ${list(avoid)}`);

  if (f.spice_min !== undefined && f.spice_min >= 2) parts.push(`spicy (${d.spiceLevel}/5)`);
  else if (f.spice_max !== undefined && f.spice_max <= 2) parts.push(`mild (${d.spiceLevel}/5)`);

  if (f.max_price !== undefined) {
    // max_price is a filter on the item price, often derived from the user's
    // "under ₹N" total: never call it "your limit". Show what the user pays.
    parts.push(`${inr(d.pricePaise)} (about ${inr(singleTotalPaise(d.pricePaise))} total)`);
  } else if (singleTotalPaise(d.pricePaise) <= p.budgetPaise) {
    parts.push(`fits your ${inr(p.budgetPaise)} budget`);
  }

  if (f.max_eta_min !== undefined) parts.push(`${etaMin} min, within ${f.max_eta_min}`);
  else if (etaMin <= 30) parts.push(`${etaMin} min`);

  if (d.rating >= 4.5) parts.push(`rated ${d.rating}`);
  return parts.join(" · ");
}
