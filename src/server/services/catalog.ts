import { matchDish, RANK_ORDER, searchWords, type DishMatch } from "@/lib/dish-match";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { dishes, restaurants, type Dish, type Restaurant } from "../db/schema";
import { AppError, parseOrThrow } from "../errors";
import { checkDish, loadProfile, type ServiceCtx } from "./config";
import type { BlockedReason } from "./diet";
import { etaMinutes, haversineKm, userLocation, type Point } from "./eta";
import { restaurantIsOpen } from "./hours";
import { normalizeAllergen, normalizeCity } from "./profile";
import { rupees } from "./pricing";
import { dishWhy } from "./why";
import { untrustedText } from "./untrusted";

/** Request-level allergens: canonicalized; an unknown term is a validation error (never ignored). */
export const extraAllergensSchema = z
  .array(z.string().max(40))
  .max(20)
  .transform((terms, ctx) => {
    const out: string[] = [];
    for (const t of terms) {
      const a = normalizeAllergen(t);
      if (!a) {
        ctx.addIssue({ code: "custom", message: `Unknown allergen "${t.slice(0, 40)}"` });
        return z.NEVER;
      }
      if (!out.includes(a)) out.push(a);
    }
    return out;
  });

const spice = z.number().int().min(0).max(5);

export const searchInputSchema = z.object({
  query: z.string().trim().max(100).optional(),
  city: z.string().max(40).optional(),
  cuisine: z.string().trim().max(40).optional(),
  dish_query: z.string().trim().max(100).optional(),
  /** Rupees, inclusive, per dish. */
  max_price: z.number().positive().optional(),
  min_rating: z.number().min(0).max(5).optional(),
  max_eta_min: z.number().positive().optional(),
  spice_min: spice.optional(),
  spice_max: spice.optional(),
  extra_allergens_to_avoid: extraAllergensSchema.optional(),
  /** Spec §4: closed restaurants stay visible (is_open:false) unless the caller asks for open only. */
  open_now: z.boolean().default(false),
  limit: z.number().int().min(1).max(50).default(10),
});
export type SearchInput = z.input<typeof searchInputSchema>;

export const menuInputSchema = z.object({
  restaurant_id: z.string().trim().max(10),
  max_price: z.number().positive().optional(),
  spice_min: spice.optional(),
  spice_max: spice.optional(),
  extra_allergens_to_avoid: extraAllergensSchema.optional(),
});
export type MenuInput = z.input<typeof menuInputSchema>;

const words = (s: string | undefined) =>
  (s ?? "")
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 0);

function presentDish(d: Dish, eta: number) {
  return {
    dish_id: d.id,
    name: d.name,
    price_rupees: rupees(d.pricePaise),
    veg_type: d.vegType,
    jain_friendly: d.jainFriendly,
    spice_level: d.spiceLevel,
    allergens: d.allergens,
    prep_minutes: d.prepMinutes,
    eta_min: eta,
    rating: d.rating,
  };
}

function presentRestaurant(r: Restaurant, isOpen: boolean, distanceKm: number) {
  return {
    restaurant_id: r.id,
    name: r.name,
    cuisine: r.cuisine,
    city: r.city,
    rating: r.rating,
    is_open: isOpen,
    open_hours: r.openHours,
    distance_km: Math.round(distanceKm * 10) / 10,
    // Untrusted dataset text: cleaned, capped, flagged. Never interpreted.
    ...untrustedText(r.description),
  };
}

function locationOrThrow(u: { city: string; lat: number | null; lng: number | null }): Point {
  const loc = userLocation(u);
  if (!loc) throw new AppError("PROFILE_INCOMPLETE", "Profile has no usable location", 400);
  return loc;
}

function inPriceSpice(
  d: Dish,
  f: {
    max_price?: number | undefined;
    spice_min?: number | undefined;
    spice_max?: number | undefined;
  },
) {
  if (f.max_price !== undefined && d.pricePaise > Math.round(f.max_price * 100)) return false;
  if (f.spice_min !== undefined && d.spiceLevel < f.spice_min) return false;
  if (f.spice_max !== undefined && d.spiceLevel > f.spice_max) return false;
  return true;
}

/**
 * Restaurants with at least one dish the user may order that matches every
 * filter. Profile diet/allergens always apply; request allergens only add.
 * `matching_dishes` (≤3, best-rated first) lets one call answer dish-level intents.
 */
export async function searchRestaurants(
  db: Db,
  userId: string,
  input: SearchInput,
  ctx: ServiceCtx,
) {
  const f = parseOrThrow(searchInputSchema, input);
  const user = await loadProfile(db, userId);
  const city = normalizeCity(f.city ?? user.city);
  if (!city) {
    throw new AppError("VALIDATION_ERROR", "Unsupported city", 400, { city: f.city ?? user.city });
  }
  const loc = locationOrThrow(user);

  const conds = [eq(restaurants.city, city)];
  if (f.cuisine) conds.push(sql`lower(${restaurants.cuisine}) = ${f.cuisine.toLowerCase()}`);
  if (f.min_rating !== undefined) conds.push(sql`${restaurants.rating} >= ${f.min_rating}`);
  const rs = await db
    .select()
    .from(restaurants)
    .where(and(...conds))
    .orderBy(asc(restaurants.id));
  if (rs.length === 0) return { city, restaurants: [], total_matches: 0 };

  const ds = await db
    .select()
    .from(dishes)
    .where(
      inArray(
        dishes.restaurantId,
        rs.map((r) => r.id),
      ),
    )
    .orderBy(asc(dishes.id));

  const qWords = words(f.query);
  const dishWords = words(f.dish_query);
  const extra = f.extra_allergens_to_avoid ?? [];

  // Plain words first (unchanged behaviour); then pack aliases and typos
  // ("chowmein", "biryni"). Only the best tier found is kept: exact > alias > fuzzy.
  const dishSearch = searchWords(f.dish_query);
  const freeSearch = searchWords(f.query);
  const nameMatch = (d: Dish, r: (typeof rs)[number]): DishMatch | null => {
    const dn = d.name.toLowerCase();
    const hay = `${r.name} ${r.cuisine} ${d.name}`.toLowerCase();
    if (dishWords.every((w) => dn.includes(w)) && qWords.every((w) => hay.includes(w))) {
      return { rank: "exact" };
    }
    const byDish = matchDish(dishSearch, d.name);
    const byQuery = byDish && matchDish(freeSearch, d.name, `${r.name} ${r.cuisine}`);
    if (!byDish || !byQuery) return null;
    return RANK_ORDER[byDish.rank] <= RANK_ORDER[byQuery.rank] ? byDish : byQuery;
  };

  const candidates = [];
  for (const r of rs) {
    const isOpen = restaurantIsOpen(r, ctx.now, ctx.enforceHours);
    if (f.open_now && !isOpen) continue;
    const km = haversineKm(loc, r);
    const matches = ds
      .filter((d) => d.restaurantId === r.id)
      .filter((d) => inPriceSpice(d, f))
      .map((d) => ({ d, m: nameMatch(d, r) }))
      .filter((x): x is { d: Dish; m: DishMatch } => x.m !== null)
      .filter((x) => checkDish(x.d, user, extra).allowed)
      .map((x) => ({ ...x, eta: etaMinutes(x.d.prepMinutes, km, ctx.eta) }))
      .filter((x) => f.max_eta_min === undefined || x.eta <= f.max_eta_min);
    if (matches.length > 0) candidates.push({ r, isOpen, km, matches });
  }
  const best = Math.max(
    0,
    ...candidates.flatMap((c) => c.matches.map((x) => RANK_ORDER[x.m.rank])),
  );

  const results = [];
  for (const { r, isOpen, km, matches: all } of candidates) {
    const matches = all.filter((x) => RANK_ORDER[x.m.rank] === best);
    if (matches.length === 0) continue;
    matches.sort((a, b) => b.d.rating - a.d.rating || a.d.pricePaise - b.d.pricePaise);
    results.push({
      ...presentRestaurant(r, isOpen, km),
      eta_min: Math.min(...matches.map((m) => m.eta)),
      matching_dish_count: matches.length,
      matching_dishes: matches.slice(0, 3).map((m) => ({
        ...presentDish(m.d, m.eta),
        why: dishWhy(m.d, user, { ...f, extra_allergens_to_avoid: extra }, m.eta),
        ...(m.m.matched_alias ? { matched_alias: m.m.matched_alias } : {}),
      })),
    });
  }
  // Open restaurants first, so a small limit still returns places you can order from.
  results.sort(
    (a, b) => Number(b.is_open) - Number(a.is_open) || b.rating - a.rating || a.eta_min - b.eta_min,
  );
  return { city, total_matches: results.length, restaurants: results.slice(0, f.limit) };
}

/** Full menu. Every dish is returned with `allowed` and `blocked_reasons` (nothing hidden silently). */
export async function getMenu(db: Db, userId: string, input: MenuInput, ctx: ServiceCtx) {
  const f = parseOrThrow(menuInputSchema, input);
  const id = f.restaurant_id.toUpperCase();
  const user = await loadProfile(db, userId);
  const [r] = await db.select().from(restaurants).where(eq(restaurants.id, id)).limit(1);
  if (!r) throw new AppError("RESTAURANT_NOT_FOUND", `No restaurant ${id}`, 404);
  const km = haversineKm(locationOrThrow(user), r);
  const isOpen = restaurantIsOpen(r, ctx.now, ctx.enforceHours);
  const ds = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, r.id))
    .orderBy(asc(dishes.id));
  const extra = f.extra_allergens_to_avoid ?? [];
  const menu = ds
    .filter((d) => inPriceSpice(d, f))
    .map((d) => {
      const c = checkDish(d, user, extra);
      const reasons: BlockedReason[] = c.blocked_reasons;
      const eta = etaMinutes(d.prepMinutes, km, ctx.eta);
      const allowed = c.allowed && isOpen;
      return {
        ...presentDish(d, eta),
        ...(allowed
          ? { why: dishWhy(d, user, { ...f, extra_allergens_to_avoid: extra }, eta) }
          : {}),
        allowed,
        blocked_reasons: isOpen
          ? reasons
          : [...reasons, { code: "RESTAURANT_CLOSED" as const, message: "Restaurant is closed" }],
      };
    });
  return { restaurant: presentRestaurant(r, isOpen, km), dishes: menu };
}
