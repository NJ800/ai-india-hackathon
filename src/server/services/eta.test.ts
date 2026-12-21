import { describe, expect, it } from "vitest";
import { CITIES, loadDataset } from "../data/dataset";
import { CITY_CENTROIDS, etaMinutes, haversineKm, travelMinutes, userLocation } from "./eta";

describe("haversineKm", () => {
  it("is 0 for the same point and symmetric", () => {
    const a = { lat: 12.97, lng: 77.59 };
    const b = { lat: 13.07, lng: 80.27 };
    expect(haversineKm(a, a)).toBe(0);
    expect(haversineKm(a, b)).toBeCloseTo(haversineKm(b, a), 9);
  });

  it("matches a known distance (1° of latitude ≈ 111.19 km)", () => {
    expect(haversineKm({ lat: 10, lng: 77 }, { lat: 11, lng: 77 })).toBeCloseTo(111.19, 1);
  });
});

describe("travel and ETA", () => {
  const cfg = { speedKmph: 20, pickupBufferMin: 5 };

  it("travel = distance / speed + buffer (10 km at 20 km/h = 30 + 5)", () => {
    expect(travelMinutes(10, cfg)).toBe(35);
  });

  it("ETA = prep + travel, rounded up to whole minutes", () => {
    expect(etaMinutes(20, 10, cfg)).toBe(55);
    expect(etaMinutes(10, 0.01, cfg)).toBe(16); // 10 + 0.03 + 5 → 16
    expect(etaMinutes(10, 0, cfg)).toBe(15);
  });
});

describe("city centroids", () => {
  it("equal the mean restaurant coordinates per city (DATA_NOTES)", () => {
    const { restaurants } = loadDataset();
    for (const city of CITIES) {
      const rs = restaurants.filter((r) => r.city === city);
      const lat = rs.reduce((s, r) => s + r.lat, 0) / rs.length;
      const lng = rs.reduce((s, r) => s + r.lng, 0) / rs.length;
      expect(CITY_CENTROIDS[city].lat).toBeCloseTo(lat, 3);
      expect(CITY_CENTROIDS[city].lng).toBeCloseTo(lng, 3);
    }
  });

  it("a user without coordinates is placed at their city centroid", () => {
    expect(userLocation({ city: "Pune", lat: null, lng: null })).toEqual(CITY_CENTROIDS.Pune);
    expect(userLocation({ city: "Pune", lat: 18.6, lng: 73.9 })).toEqual({ lat: 18.6, lng: 73.9 });
  });

  it("an unknown city falls back to no location (caller must handle)", () => {
    expect(userLocation({ city: "Atlantis", lat: null, lng: null })).toBeNull();
  });
});
