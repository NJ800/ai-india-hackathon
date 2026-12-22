import { z } from "zod";
import { env } from "../../env";
import type { Point } from "./eta";

/**
 * Current weather from Open-Meteo (free, no key). Used only to rank food
 * suggestions: it never affects what can be ordered. Any failure → null.
 */

export type WeatherKind = "rainy" | "hot" | "cold" | "pleasant";

export interface Weather {
  kind: WeatherKind;
  temp_c: number;
  /** e.g. "Rain, 24°C" */
  summary: string;
}

const HOT_C = 32;
const COLD_C = 16;
const RAIN_MM = 0.2;

/** WMO weather codes (Open-Meteo docs). */
function codeLabel(code: number): string {
  if (code === 0) return "Clear";
  if (code <= 3) return "Cloudy";
  if (code === 45 || code === 48) return "Fog";
  if (code >= 51 && code <= 57) return "Drizzle";
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return "Rain";
  if (code >= 71 && code <= 77) return "Snow";
  if (code >= 95) return "Thunderstorm";
  return "Weather";
}

const isRainCode = (c: number) =>
  (c >= 51 && c <= 67) || (c >= 80 && c <= 82) || (c >= 95 && c <= 99);

export function classifyWeather(cur: {
  temperature_2m: number;
  weather_code: number;
  precipitation: number;
}): Weather {
  const temp = Math.round(cur.temperature_2m);
  const kind: WeatherKind =
    isRainCode(cur.weather_code) || cur.precipitation >= RAIN_MM
      ? "rainy"
      : cur.temperature_2m >= HOT_C
        ? "hot"
        : cur.temperature_2m <= COLD_C
          ? "cold"
          : "pleasant";
  return { kind, temp_c: temp, summary: `${codeLabel(cur.weather_code)}, ${temp}°C` };
}

const responseSchema = z.object({
  current: z.object({
    temperature_2m: z.number().finite(),
    weather_code: z.number().int().nonnegative(),
    precipitation: z.number().finite().nonnegative(),
  }),
});

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface WeatherClientOptions {
  fetch?: FetchLike;
  now?: () => number;
  enabled?: boolean;
  ttlMs?: number;
  failureTtlMs?: number;
  timeoutMs?: number;
  baseUrl?: string;
}

export function createWeatherClient(o: WeatherClientOptions = {}) {
  const doFetch: FetchLike = o.fetch ?? ((u, i) => fetch(u, i));
  const now = o.now ?? Date.now;
  const ttl = o.ttlMs ?? 30 * 60_000;
  const failTtl = o.failureTtlMs ?? 5 * 60_000;
  const timeout = o.timeoutMs ?? 2_000;
  const base = o.baseUrl ?? "https://api.open-meteo.com/v1/forecast";
  const cache = new Map<string, { at: number; value: Weather | null }>();
  const inflight = new Map<string, Promise<Weather | null>>();

  async function load(p: Point): Promise<Weather | null> {
    const url = new URL(base);
    url.searchParams.set("latitude", p.lat.toFixed(2));
    url.searchParams.set("longitude", p.lng.toFixed(2));
    url.searchParams.set("current", "temperature_2m,weather_code,precipitation");
    url.searchParams.set("timezone", "Asia/Kolkata");
    try {
      const res = await doFetch(url.toString(), { signal: AbortSignal.timeout(timeout) });
      if (!res.ok) return null;
      const body = responseSchema.safeParse(await res.json());
      return body.success ? classifyWeather(body.data.current) : null;
    } catch {
      return null; // timeout, DNS, bad JSON: suggestions just skip the weather
    }
  }

  return {
    async get(p: Point): Promise<Weather | null> {
      if (o.enabled === false) return null;
      // ~1 km grid: nearby users share one cache entry.
      const key = `${p.lat.toFixed(2)},${p.lng.toFixed(2)}`;
      const hit = cache.get(key);
      if (hit && now() - hit.at < (hit.value ? ttl : failTtl)) return hit.value;
      let pending = inflight.get(key);
      if (!pending) {
        pending = load(p).then((value) => {
          cache.set(key, { at: now(), value });
          inflight.delete(key);
          return value;
        });
        inflight.set(key, pending);
      }
      return pending;
    },
  };
}

export type WeatherSource = Pick<ReturnType<typeof createWeatherClient>, "get">;

let shared: ReturnType<typeof createWeatherClient> | undefined;

/** One client (and cache) per server instance, switched by WEATHER_ENABLED. */
export function weatherSource(): WeatherSource {
  shared ??= createWeatherClient({ enabled: env().WEATHER_ENABLED });
  return shared;
}
