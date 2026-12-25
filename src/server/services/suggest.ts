import type { Db } from "../db/client";
import { searchRestaurants } from "./catalog";
import { loadProfile, type ServiceCtx } from "./config";
import { userLocation } from "./eta";
import { istMinuteOfDay } from "./hours";
import type { Weather, WeatherSource } from "./weather";

/**
 * Suggestions for "what should I eat?": ideas picked by time of day (IST) and
 * current weather, each checked with the normal search, so the profile's
 * diet and allergens, open hours and the user's city always apply. Only ideas
 * with something orderable right now are returned. Nothing here adds to a cart.
 */

export type MealPeriod = "breakfast" | "lunch" | "snack" | "dinner" | "late_night";

export interface Idea {
  id: string;
  label: string;
  /** Matched against dish names only (same as search_restaurants dish_query). */
  dish_query?: string;
  cuisine?: string;
  why: "time" | "weather" | "any";
}

export function mealPeriod(now: Date): MealPeriod {
  const h = Math.floor(istMinuteOfDay(now) / 60);
  if (h >= 5 && h < 11) return "breakfast";
  if (h >= 11 && h < 16) return "lunch";
  if (h >= 16 && h < 19) return "snack";
  if (h >= 19 && h < 23) return "dinner";
  return "late_night";
}

const PERIOD_LABEL: Record<MealPeriod, string> = {
  breakfast: "breakfast time",
  lunch: "lunchtime",
  snack: "snack time",
  dinner: "dinner time",
  late_night: "late night",
};

const t = (id: string, label: string, q: Partial<Idea>): Idea => ({ id, label, why: "time", ...q });
const w = (id: string, label: string, q: Partial<Idea>): Idea => ({
  id,
  label,
  why: "weather",
  ...q,
});

const BY_PERIOD: Record<MealPeriod, Idea[]> = {
  breakfast: [
    t("idli", "Idli & sambar", { dish_query: "idli" }),
    t("dosa", "Crispy dosa", { dish_query: "dosa" }),
    t("upma", "Rava upma", { dish_query: "upma" }),
    t("paratha", "Aloo paratha", { dish_query: "paratha" }),
  ],
  lunch: [
    t("thali", "A full thali", { dish_query: "thali" }),
    t("biryani", "Biryani", { dish_query: "biryani" }),
    t("bowl", "A light bowl", { dish_query: "bowl" }),
  ],
  snack: [
    t("chaat", "Chaat", { dish_query: "chaat" }),
    t("pav", "Vada pav & pav bhaji", { dish_query: "pav" }),
    t("roll", "Kathi roll", { dish_query: "roll" }),
  ],
  dinner: [
    t("biryani", "Biryani", { dish_query: "biryani" }),
    t("curry", "A curry with rice", { dish_query: "curry" }),
    t("makhani", "Dal makhani", { dish_query: "makhani" }),
  ],
  late_night: [
    t("roll", "Kathi roll", { dish_query: "roll" }),
    t("noodles", "Hakka noodles", { dish_query: "noodles" }),
    t("biryani", "Biryani", { dish_query: "biryani" }),
  ],
};

const BY_WEATHER: Record<Weather["kind"], Idea[]> = {
  rainy: [
    w("bhaji", "Hot bhaji for the rain", { dish_query: "bhaji" }),
    w("vada", "Crispy vada", { dish_query: "vada" }),
  ],
  hot: [
    w("salad", "Something cool: salad", { dish_query: "salad" }),
    w("fruit", "Fresh fruit", { dish_query: "fruit" }),
    w("rasmalai", "Chilled rasmalai", { dish_query: "rasmalai" }),
  ],
  cold: [
    w("paratha", "Warm paratha", { dish_query: "paratha" }),
    w("makhani", "Dal makhani", { dish_query: "makhani" }),
    w("jamun", "Hot gulab jamun", { dish_query: "gulab jamun" }),
  ],
  pleasant: [],
};

/**
 * Fills the list when the timely ideas have too few dishes this user can order (their city or
 * diet has none). Together these cover every city and diet in the dataset, Jain included.
 */
const ANY_TIME: Idea[] = [
  { id: "paneer", label: "Paneer butter masala", dish_query: "paneer butter masala", why: "any" },
  { id: "idli", label: "Idli & sambar", dish_query: "idli", why: "any" },
  { id: "khichdi", label: "Millet khichdi", dish_query: "khichdi", why: "any" },
  { id: "lemon-rice", label: "Lemon rice", dish_query: "lemon rice", why: "any" },
  { id: "jeera-rice", label: "Jeera rice", dish_query: "jeera rice", why: "any" },
  { id: "salad", label: "A fresh salad", dish_query: "salad", why: "any" },
  { id: "dosa", label: "Crispy dosa", dish_query: "dosa", why: "any" },
];

/** Weather ideas first (they're the timely ones), then time-of-day ideas; no duplicates. */
export function ideasFor(period: MealPeriod, weather: Weather | null): Idea[] {
  const all = [...(weather ? BY_WEATHER[weather.kind] : []), ...BY_PERIOD[period]];
  const seen = new Set<string>();
  return all.filter((i) => !seen.has(i.id) && seen.add(i.id));
}

export function headline(period: MealPeriod, weather: Weather | null, city: string): string {
  const when = PERIOD_LABEL[period];
  if (!weather) return `It's ${when} in ${city}`;
  const sky =
    weather.kind === "rainy"
      ? "Rainy"
      : weather.kind === "hot"
        ? "Hot"
        : weather.kind === "cold"
          ? "Chilly"
          : "Pleasant";
  return `${sky} ${when} in ${city} · ${weather.temp_c}°C`;
}

export interface Suggestion {
  id: string;
  label: string;
  reason: string;
  dish_query?: string;
  cuisine?: string;
  restaurant_count: number;
  top: {
    restaurant_id: string;
    restaurant_name: string;
    dish_id: string;
    dish_name: string;
    price_rupees: number;
    eta_min: number;
  };
}

export async function getSuggestions(
  db: Db,
  userId: string,
  ctx: ServiceCtx,
  weatherSource: WeatherSource,
  max = 3,
) {
  const user = await loadProfile(db, userId);
  const period = mealPeriod(ctx.now);
  const loc = userLocation(user);
  const weather = loc ? await weatherSource.get(loc) : null;
  const ideas = ideasFor(period, weather);

  const resolve = async (idea: Idea): Promise<Suggestion | null> => {
    const r = await searchRestaurants(
      db,
      userId,
      { dish_query: idea.dish_query, cuisine: idea.cuisine, open_now: true, limit: 50 },
      ctx,
    );
    const first = r.restaurants[0];
    const dish = first?.matching_dishes[0];
    if (!first || !dish) return null;
    return {
      id: idea.id,
      label: idea.label,
      reason:
        idea.why === "any"
          ? "Good at any time of day"
          : idea.why === "weather" && weather
            ? `${weather.summary} right now`
            : `It's ${PERIOD_LABEL[period]}`,
      ...(idea.dish_query ? { dish_query: idea.dish_query } : {}),
      ...(idea.cuisine ? { cuisine: idea.cuisine } : {}),
      restaurant_count: r.total_matches,
      top: {
        restaurant_id: first.restaurant_id,
        restaurant_name: first.name,
        dish_id: dish.dish_id,
        dish_name: dish.name,
        price_rupees: dish.price_rupees,
        eta_min: dish.eta_min,
      },
    };
  };
  const resolveAll = async (list: Idea[]) =>
    (await Promise.all(list.map(resolve))).filter((s): s is Suggestion => s !== null);

  const suggestions = await resolveAll(ideas);
  // Only as many extra searches as there are gaps: this runs on every home page load.
  const spare = ANY_TIME.filter((a) => !ideas.some((i) => i.id === a.id));
  while (suggestions.length < max && spare.length > 0) {
    suggestions.push(...(await resolveAll(spare.splice(0, max - suggestions.length))));
  }

  return {
    city: user.city,
    meal_period: period,
    weather,
    headline: headline(period, weather, user.city),
    suggestions: suggestions.slice(0, max),
  };
}
