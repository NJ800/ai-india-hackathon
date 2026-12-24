import { allergenLabel } from "../app/format";

interface VariantDish {
  dish_id: string;
  name: string;
  price_rupees: number;
  veg_type: string;
  spice_level: number;
  allergens: string[] | null;
  prep_minutes: number;
  rating: number;
}

const SPICE = ["Not spicy", "Mild", "Medium", "Spicy", "Very spicy", "Fiery"];
const spiceWord = (n: number) => SPICE[Math.max(0, Math.min(SPICE.length - 1, n))] ?? "Spicy";
const allergenWords = (a: string[] | null) =>
  a && a.length > 0 ? `contains ${a.map(allergenLabel).join(", ")}` : "no allergens listed";
const DIET: Record<string, string> = { veg: "veg", egg: "with egg", nonveg: "non-veg" };

/**
 * Many restaurants list the same dish name more than once (739 such pairs in
 * the dataset). The menu keeps same-named dishes together and tells each one
 * apart with the real fields that differ, never invented words. Returns, for
 * each dish id, a short label ("Spicy · contains dairy") or nothing when the
 * name is unique. Order: same names adjacent, in the order of first appearance.
 */
export function groupSameNames<T extends VariantDish>(
  dishes: readonly T[],
): { ordered: T[]; variant: Map<string, string> } {
  const byName = new Map<string, T[]>();
  for (const d of dishes) {
    const k = d.name.trim().toLowerCase();
    byName.set(k, [...(byName.get(k) ?? []), d]);
  }
  const ordered: T[] = [];
  const variant = new Map<string, string>();
  for (const group of byName.values()) {
    ordered.push(...group);
    if (group.length < 2) continue;
    const differs = <V>(f: (d: T) => V) => new Set(group.map((d) => JSON.stringify(f(d)))).size > 1;
    const diet = differs((d) => d.veg_type);
    const spice = differs((d) => d.spice_level);
    const allergens = differs((d) => [...(d.allergens ?? [])].sort());
    const prep = differs((d) => d.prep_minutes);
    const rating = differs((d) => d.rating);
    group.forEach((d, i) => {
      const parts: string[] = [];
      if (diet) parts.push(DIET[d.veg_type] ?? d.veg_type);
      if (spice) parts.push(spiceWord(d.spice_level));
      if (allergens) parts.push(allergenWords(d.allergens));
      // Price shows on every row already; these only break a tie the eye can't.
      if (parts.length === 0 && prep) parts.push(`ready in ${d.prep_minutes} min`);
      if (parts.length === 0 && rating) parts.push(`rated ${d.rating.toFixed(1)}`);
      const label = `Version ${i + 1} of ${group.length}`;
      variant.set(d.dish_id, parts.length > 0 ? `${label} · ${parts.join(" · ")}` : label);
    });
  }
  return { ordered, variant };
}
