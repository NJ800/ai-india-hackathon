import { describe, expect, it } from "vitest";
import { PHOTOS } from "@/lib/photos";
import { dishImage, pickRowImages, type CardForImage } from "./pick-image";

const card = (
  restaurantId: string,
  cuisine: string,
  dish: string | null,
  veg_type: "veg" | "egg" | "nonveg" = "veg",
): CardForImage => ({ restaurantId, cuisine, dish: dish ? { name: dish, veg_type } : null });

const ids = (row: ReturnType<typeof pickRowImages>) => row.map((p) => p?.id ?? null);
const RANK = { veg: 0, egg: 1, nonveg: 2 } as const;

describe("pickRowImages", () => {
  it("1: the featured dish's photo", () => {
    expect(ids(pickRowImages([card("R001", "South Indian", "Idli Sambar (Combo)")]))).toEqual([
      "idli-sambar",
    ]);
  });

  it("2: the same dish twice in a row takes its second photo", () => {
    const row = pickRowImages([
      card("R025", "North Indian", "Aloo Paratha (Combo)"),
      card("R097", "North Indian", "Aloo Paratha"),
    ]);
    expect(ids(row)).toEqual(["aloo-paratha", "aloo-paratha-b"]);
  });

  it("3: a third copy falls back to a cuisine pool photo, never repeating within the row", () => {
    const row = pickRowImages([
      card("R025", "North Indian", "Aloo Paratha"),
      card("R097", "North Indian", "Aloo Paratha"),
      card("R003", "North Indian", "Aloo Paratha"),
    ]);
    expect(row[2]?.kind).toBe("pool");
    expect(row[2]?.for).toBe("north-indian");
    expect(new Set(ids(row)).size).toBe(3);
  });

  it("no photo repeats within a row, across a long row of the same dish", () => {
    const row = pickRowImages(
      Array.from({ length: 12 }, (_, i) => card(`R${100 + i}`, "Desserts", "Gulab Jamun")),
    );
    const shown = ids(row).filter(Boolean);
    expect(new Set(shown).size).toBe(shown.length);
    // Once the dish photos and the pool run out: the illustrated placeholder (null).
    expect(row.at(-1)).toBeNull();
  });

  it("a veg card never gets a meat, egg or seafood photo", () => {
    for (const cuisine of ["Biryani", "Seafood", "Chinese", "North Indian"]) {
      const row = pickRowImages(
        Array.from({ length: 10 }, (_, i) => card(`R${i}`, cuisine, "Veg Dum Biryani")),
      );
      for (const p of row) if (p) expect(p.diet).toBe("veg");
    }
  });

  it("a card's photo is never less strict than its dish (egg card: veg or egg, never meat)", () => {
    const row = pickRowImages(
      Array.from({ length: 8 }, (_, i) => card(`R${i}`, "Biryani", "Egg Biryani", "egg")),
    );
    for (const p of row) if (p) expect(RANK[p.diet]).toBeLessThanOrEqual(RANK.egg);
  });

  it("a card without a featured dish is treated as veg (safe for every user)", () => {
    const row = pickRowImages(Array.from({ length: 6 }, (_, i) => card(`R${i}`, "Seafood", null)));
    // Seafood's pool is all non-veg: placeholders, not fish.
    expect(row.every((p) => p === null)).toBe(true);
  });

  it("is deterministic, and different restaurants start at different pool photos", () => {
    const make = () =>
      pickRowImages([
        card("R010", "South Indian", "Unknown Dish"),
        card("R011", "South Indian", "Unknown Dish"),
      ]);
    expect(ids(make())).toEqual(ids(make()));
    const starts = new Set(
      ["R001", "R002", "R003", "R004", "R005", "R006"].map(
        (r) => pickRowImages([card(r, "South Indian", null)])[0]?.id,
      ),
    );
    expect(starts.size).toBeGreaterThan(1);
  });

  it("only returns photos from the manifest", () => {
    const known = new Set(PHOTOS.map((p) => p.id));
    const row = pickRowImages([
      card("R1", "Chinese", "Veg Hakka Noodles"),
      card("R2", "Chinese", null),
    ]);
    for (const p of row) if (p) expect(known.has(p.id)).toBe(true);
  });
});

describe("dishImage (menu)", () => {
  it("an available dish gets its photo; a blocked dish gets none", () => {
    expect(dishImage({ name: "Rava Upma", allowed: true })?.id).toBe("rava-upma");
    expect(dishImage({ name: "Chettinad Chicken", allowed: false })).toBeNull();
    expect(dishImage({ name: "No Such Dish", allowed: true })).toBeNull();
  });
});
