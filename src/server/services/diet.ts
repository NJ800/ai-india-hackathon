/**
 * Diet and allergen rules. Enforced server-side on menu, cart, preview and
 * place. Everything unknown fails closed (not allowed).
 */

export interface BlockedReason {
  code: "DIET_CONFLICT" | "ALLERGEN_CONFLICT";
  message: string;
  allergen?: string;
}

export interface DishCheck {
  allowed: boolean;
  blocked_reasons: BlockedReason[];
}

/** veg_type values each diet accepts. Jain also needs jain_friendly. */
const ALLOWED_VEG_TYPES: Record<string, readonly string[]> = {
  veg: ["veg"],
  jain: ["veg"],
  eggetarian: ["veg", "egg"],
  nonveg: ["veg", "egg", "nonveg"],
};

export function dietAllows(
  diet: string,
  dish: { vegType: string; jainFriendly: boolean },
): boolean {
  const allowed = Object.hasOwn(ALLOWED_VEG_TYPES, diet) ? ALLOWED_VEG_TYPES[diet] : undefined;
  if (!allowed || !allowed.includes(dish.vegType)) return false;
  return diet === "jain" ? dish.jainFriendly === true : true;
}

/**
 * Check one dish against the profile plus optional request-level allergens.
 * `extraAllergens` can only add restrictions; it is unioned with the profile.
 * Allergen terms must already be canonical (see profile.normalizeAllergen).
 */
export function checkDish(
  dish: { vegType: string; jainFriendly: boolean; allergens: readonly string[] | null },
  profile: { diet: string; allergens: readonly string[] },
  extraAllergens: readonly string[] = [],
): DishCheck {
  const reasons: BlockedReason[] = [];
  if (!dietAllows(profile.diet, dish)) {
    reasons.push({
      code: "DIET_CONFLICT",
      message: `Not allowed for a ${profile.diet} diet (dish is ${dish.vegType}${
        profile.diet === "jain" && !dish.jainFriendly ? ", not Jain-friendly" : ""
      })`,
    });
  }
  const avoid = new Set([...profile.allergens, ...extraAllergens]);
  if (avoid.size > 0) {
    if (dish.allergens === null) {
      reasons.push({
        code: "ALLERGEN_CONFLICT",
        message: "Allergen information is unknown for this dish, so it is blocked",
      });
    } else {
      for (const a of dish.allergens) {
        if (avoid.has(a)) {
          reasons.push({ code: "ALLERGEN_CONFLICT", message: `Contains ${a}`, allergen: a });
        }
      }
    }
  }
  return { allowed: reasons.length === 0, blocked_reasons: reasons };
}
