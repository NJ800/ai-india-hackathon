import { describe, expect, it } from "vitest";
import { checkImages } from "../../scripts/images/check";
import { cuisineImage } from "@/components/app/cuisine-image";
import { dishPhotos, PHOTOS, photoKey, poolPhotos } from "./photos";

describe("photo manifest (pnpm images:check)", () => {
  it("every base dish has a photo, every file exists, every photo is credited, generated files are current", async () => {
    expect(await checkImages()).toEqual([]);
  }, 30_000);

  it("no photo repeats, and every pool photo states its diet", () => {
    expect(new Set(PHOTOS.map((p) => p.src)).size).toBe(PHOTOS.length);
    expect(PHOTOS.filter((p) => p.kind === "pool").every((p) => p.diet)).toBe(true);
  });
});

describe("photoKey", () => {
  it("variants share the base dish's photo", () => {
    expect(photoKey("Idli Sambar (Combo)")).toBe("idli-sambar");
    expect(photoKey("Veg Thali (Coastal) (Large)")).toBe("veg-thali");
    expect(photoKey("Mysore Masala Dosa")).toBe("mysore-masala-dosa");
  });

  it("finds a dish's main photo first, then its second", () => {
    const [main, second] = dishPhotos("Chettinad Chicken (Large)");
    expect(main?.id).toBe("chettinad-chicken");
    expect(second?.id).toBe("chettinad-chicken-b");
    expect(dishPhotos("No Such Dish")).toEqual([]);
  });
});

describe("cuisineImage", () => {
  it("is always a vegetarian photo, even for Seafood and Biryani", () => {
    for (const c of ["Seafood", "Biryani", "South Indian"]) {
      const p = cuisineImage(c);
      // Seafood has no vegetarian pool photo: no photo rather than fish for a veg user.
      if (p) expect(p.diet).toBe("veg");
    }
    expect(poolPhotos("Seafood").every((p) => p.diet === "nonveg")).toBe(true);
    expect(cuisineImage("Klingon")).toBeNull();
  });
});
