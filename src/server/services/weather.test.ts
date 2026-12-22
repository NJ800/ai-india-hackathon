import { describe, expect, it, vi } from "vitest";
import { classifyWeather, createWeatherClient } from "./weather";

const BLR = { lat: 12.968, lng: 77.5871 };

function okResponse(current: Record<string, number>) {
  return new Response(JSON.stringify({ latitude: 12.97, longitude: 77.59, current }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

describe("classifyWeather", () => {
  it("rain codes or measurable rain mean rainy, whatever the temperature", () => {
    expect(classifyWeather({ temperature_2m: 34, weather_code: 63, precipitation: 0 }).kind).toBe(
      "rainy",
    );
    expect(classifyWeather({ temperature_2m: 24, weather_code: 95, precipitation: 0 }).kind).toBe(
      "rainy",
    );
    expect(classifyWeather({ temperature_2m: 24, weather_code: 2, precipitation: 0.5 }).kind).toBe(
      "rainy",
    );
  });

  it("dry weather splits on temperature: ≥ 32 °C hot, ≤ 16 °C cold, else pleasant", () => {
    const at = (t: number) =>
      classifyWeather({ temperature_2m: t, weather_code: 1, precipitation: 0 }).kind;
    expect(at(32)).toBe("hot");
    expect(at(31.9)).toBe("pleasant");
    expect(at(16.1)).toBe("pleasant");
    expect(at(16)).toBe("cold");
  });

  it("drizzle with almost no water is still dry; summary is human and rounded", () => {
    const w = classifyWeather({ temperature_2m: 27.46, weather_code: 0, precipitation: 0.1 });
    expect(w).toEqual({ kind: "pleasant", temp_c: 27, summary: "Clear, 27°C" });
    expect(
      classifyWeather({ temperature_2m: 22, weather_code: 61, precipitation: 1 }).summary,
    ).toBe("Rain, 22°C");
  });
});

describe("weather client", () => {
  it("asks Open-Meteo for current conditions and caches for 30 minutes per area", async () => {
    let t = 0;
    const fetch = vi.fn(async () =>
      okResponse({ temperature_2m: 25, weather_code: 3, precipitation: 0 }),
    );
    const c = createWeatherClient({ fetch, now: () => t });
    const w = await c.get(BLR);
    expect(w?.kind).toBe("pleasant");
    const url = new URL(String((fetch.mock.calls[0] as unknown[])[0]));
    expect(url.origin + url.pathname).toBe("https://api.open-meteo.com/v1/forecast");
    expect(url.searchParams.get("current")).toBe("temperature_2m,weather_code,precipitation");
    expect(url.searchParams.get("latitude")).toBe("12.97");

    t = 29 * 60_000;
    await c.get({ lat: 12.9701, lng: 77.5869 }); // same ~1 km area
    expect(fetch).toHaveBeenCalledTimes(1);
    t = 31 * 60_000;
    await c.get(BLR);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("gives up after 2 s and returns null (suggestions fall back to time of day)", async () => {
    const fetch = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_res, rej) => {
          init?.signal?.addEventListener("abort", () => rej(new DOMException("t", "TimeoutError")));
        }),
    );
    const c = createWeatherClient({ fetch, timeoutMs: 30 });
    expect(await c.get(BLR)).toBeNull();
    expect((fetch.mock.calls[0]![1] as RequestInit).signal).toBeDefined();
  });

  it("returns null on HTTP errors and malformed bodies, and briefly caches the failure", async () => {
    let t = 0;
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("nope", { status: 500 }))
      .mockResolvedValueOnce(okResponse({ temperature_2m: Number.NaN, weather_code: 1 }))
      .mockResolvedValue(okResponse({ temperature_2m: 30, weather_code: 1, precipitation: 0 }));
    const c = createWeatherClient({ fetch, now: () => t });
    expect(await c.get(BLR)).toBeNull();
    expect(await c.get(BLR)).toBeNull(); // cached failure, no second call
    expect(fetch).toHaveBeenCalledTimes(1);
    t = 6 * 60_000;
    expect(await c.get(BLR)).toBeNull(); // malformed (NaN, missing precipitation)
    t = 12 * 60_000;
    expect((await c.get(BLR))?.temp_c).toBe(30);
  });

  it("is off when disabled: no network call at all", async () => {
    const fetch = vi.fn();
    const c = createWeatherClient({ fetch, enabled: false });
    expect(await c.get(BLR)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});
