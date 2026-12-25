import { beforeAll, describe, expect, it, vi } from "vitest";
import { CITIES } from "@/lib/vocab";
import { loadDataset } from "../data/dataset";
import type { Db } from "../db/client";
import { seedCatalog } from "../db/seed";
import { insertUser, testDb } from "@/test/db";
import { getMenu } from "./catalog";
import type { ServiceCtx } from "./config";
import { getSuggestions, headline, ideasFor, mealPeriod } from "./suggest";
import type { Weather, WeatherSource } from "./weather";

/** IST hh:mm on 22 Dec 2026 as a Date (IST = UTC+5:30). */
const ist = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return new Date(Date.UTC(2026, 11, 22, h, m) - 330 * 60_000);
};
const rain: Weather = { kind: "rainy", temp_c: 24, summary: "Rain, 24°C" };
const hot: Weather = { kind: "hot", temp_c: 36, summary: "Clear, 36°C" };
const fixed = (w: Weather | null): WeatherSource => ({ get: vi.fn(async () => w) });

describe("mealPeriod (IST)", () => {
  it.each([
    ["04:59", "late_night"],
    ["05:00", "breakfast"],
    ["10:59", "breakfast"],
    ["11:00", "lunch"],
    ["15:59", "lunch"],
    ["16:00", "snack"],
    ["19:00", "dinner"],
    ["22:59", "dinner"],
    ["23:00", "late_night"],
    ["00:30", "late_night"],
  ])("%s → %s", (hhmm, period) => {
    expect(mealPeriod(ist(hhmm))).toBe(period);
  });
});

describe("ideasFor", () => {
  it("puts weather ideas first and drops duplicates", () => {
    const ids = ideasFor("dinner", { kind: "cold", temp_c: 12, summary: "" }).map((i) => i.id);
    expect(ids.slice(0, 3)).toEqual(["paratha", "makhani", "jamun"]);
    expect(ids.filter((i) => i === "makhani")).toHaveLength(1);
  });

  it("uses time of day alone when the weather is unknown or unremarkable", () => {
    expect(ideasFor("breakfast", null).every((i) => i.why === "time")).toBe(true);
    expect(ideasFor("snack", { kind: "pleasant", temp_c: 25, summary: "" })[0]?.id).toBe("chaat");
  });

  it("headline names the time, the city and, if known, the weather", () => {
    expect(headline("dinner", rain, "Mumbai")).toBe("Rainy dinner time in Mumbai · 24°C");
    expect(headline("breakfast", null, "Pune")).toBe("It's breakfast time in Pune");
  });
});

describe("getSuggestions", () => {
  let db: Db;
  const ctx = (now: Date, enforceHours = false): ServiceCtx => ({
    now,
    enforceHours,
    simSpeed: 1,
    eta: { speedKmph: 20, pickupBufferMin: 5 },
  });

  beforeAll(async () => {
    db = await testDb();
    await seedCatalog(db, loadDataset());
  });

  it("rainy evening: weather idea first, each with a real orderable dish", async () => {
    const u = await insertUser(db, { diet: "nonveg", city: "Mumbai", budgetPaise: 100_000 });
    const s = await getSuggestions(db, u.id, ctx(ist("19:30")), fixed(rain));
    expect(s.meal_period).toBe("dinner");
    expect(s.headline).toBe("Rainy dinner time in Mumbai · 24°C");
    expect(s.suggestions.length).toBeGreaterThan(0);
    expect(s.suggestions.length).toBeLessThanOrEqual(3);
    expect(s.suggestions[0]?.reason).toBe("Rain, 24°C right now");
    for (const x of s.suggestions) {
      expect(x.top.dish_name.toLowerCase()).toContain(x.dish_query!);
      expect(x.restaurant_count).toBeGreaterThan(0);
    }
  });

  it("never suggests a dish the profile blocks (jain + peanut allergy)", async () => {
    const u = await insertUser(db, {
      diet: "jain",
      allergens: ["peanut"],
      city: "Bengaluru",
      budgetPaise: 100_000,
    });
    for (const at of ["08:00", "13:00", "17:00", "20:00", "01:00"]) {
      const s = await getSuggestions(db, u.id, ctx(ist(at)), fixed(hot), 10);
      for (const x of s.suggestions) {
        const menu = await getMenu(db, u.id, { restaurant_id: x.top.restaurant_id }, ctx(ist(at)));
        const d = menu.dishes.find((m) => m.dish_id === x.top.dish_id);
        expect(d?.allowed, `${at} ${x.top.dish_id}`).toBe(true);
        expect(d?.allergens).not.toContain("peanut");
      }
    }
  });

  // Regression (25 Dec): a vegetarian in Bengaluru got no ideas from 11:00 to 16:00, and
  // Jain users got none for most of the day. Jain is the strictest diet: whatever a Jain
  // user can order, every other diet can too, so Jain in every city covers them all.
  it.each(CITIES)(
    "%s: three ideas at any time of day, even for a Jain user",
    async (city) => {
      const u = await insertUser(db, { diet: "jain", city, budgetPaise: 100_000 });
      for (const at of ["08:00", "13:00", "17:00", "20:00", "01:00"]) {
        const s = await getSuggestions(db, u.id, ctx(ist(at)), fixed(null));
        expect(s.suggestions.length, at).toBe(3);
        expect(new Set(s.suggestions.map((x) => x.id)).size, at).toBe(3);
      }
    },
    30_000,
  );

  it("fills in with any-time ideas when the timely ones can't be ordered, and says so", async () => {
    const u = await insertUser(db, { diet: "veg", city: "Bengaluru", budgetPaise: 100_000 });
    const s = await getSuggestions(db, u.id, ctx(ist("15:45")), fixed(null));
    expect(s.meal_period).toBe("lunch");
    expect(s.suggestions).toHaveLength(3);
    expect(s.suggestions.every((x) => x.reason === "Good at any time of day")).toBe(true);
  });

  it("only suggests open restaurants (hours enforced)", async () => {
    const u = await insertUser(db, { diet: "nonveg", city: "Delhi", budgetPaise: 100_000 });
    const at = ist("03:00");
    const s = await getSuggestions(db, u.id, ctx(at, true), fixed(null), 10);
    for (const x of s.suggestions) {
      const menu = await getMenu(db, u.id, { restaurant_id: x.top.restaurant_id }, ctx(at, true));
      expect(menu.restaurant.is_open).toBe(true);
    }
  });

  it("falls back to time of day when weather is unavailable, and asks for the user's area", async () => {
    const u = await insertUser(db, { diet: "veg", city: "Chennai", budgetPaise: 100_000 });
    const src = fixed(null);
    const s = await getSuggestions(db, u.id, ctx(ist("08:30")), src);
    expect(s.weather).toBeNull();
    expect(s.headline).toBe("It's breakfast time in Chennai");
    expect(s.suggestions.every((x) => x.reason === "It's breakfast time")).toBe(true);
    expect(src.get).toHaveBeenCalledWith({ lat: 13.0689, lng: 80.2747 });
  });
});
