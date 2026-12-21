import type { City } from "../domain";

export interface Point {
  lat: number;
  lng: number;
}

export interface EtaConfig {
  speedKmph: number;
  pickupBufferMin: number;
}

/** Mean restaurant coordinates per city (DATA_NOTES; verified against the dataset in eta.test.ts). */
export const CITY_CENTROIDS: Record<City, Point> = {
  Bengaluru: { lat: 12.968, lng: 77.5871 },
  Mumbai: { lat: 19.059, lng: 72.8782 },
  Delhi: { lat: 28.6225, lng: 77.2146 },
  Hyderabad: { lat: 17.3892, lng: 78.4804 },
  Pune: { lat: 18.5116, lng: 73.8745 },
  Chennai: { lat: 13.0689, lng: 80.2747 },
};

const EARTH_RADIUS_KM = 6371;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in km. */
export function haversineKm(a: Point, b: Point): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Rider time: distance at a constant speed plus a fixed pickup buffer. */
export function travelMinutes(distanceKm: number, cfg: EtaConfig): number {
  return (distanceKm / cfg.speedKmph) * 60 + cfg.pickupBufferMin;
}

/** ETA in whole minutes (rounded up) = prep + travel. */
export function etaMinutes(prepMinutes: number, distanceKm: number, cfg: EtaConfig): number {
  // The epsilon stops float noise (35.0000000001) from adding a whole minute.
  return Math.ceil(prepMinutes + travelMinutes(distanceKm, cfg) - 1e-9);
}

/** Delivery point: the user's coordinates, else their city centroid, else null. */
export function userLocation(u: {
  city: string;
  lat: number | null;
  lng: number | null;
}): Point | null {
  if (u.lat !== null && u.lng !== null) return { lat: u.lat, lng: u.lng };
  return Object.hasOwn(CITY_CENTROIDS, u.city) ? CITY_CENTROIDS[u.city as City] : null;
}
