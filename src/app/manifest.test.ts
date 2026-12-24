import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "./manifest";

/** The logo pack (docs/brand/BRAND.md) ships static icons: every URL must be a real file. */
const pub = (url: string) => join(process.cwd(), "public", url);

describe("app icons", () => {
  it("manifest icons are PNG files in public/", () => {
    const icons = manifest().icons ?? [];
    expect(icons.map((i) => i.sizes)).toEqual(["192x192", "512x512", "512x512"]);
    for (const icon of icons) {
      expect(icon.src).toMatch(/\.png$/);
      expect(existsSync(pub(icon.src)), icon.src).toBe(true);
    }
  });

  it("the service worker precaches only icons that exist", () => {
    const sw = readFileSync(pub("/sw.js"), "utf8");
    const list = /const PRECACHE = \[(.*)\];/.exec(sw)?.[1] ?? "";
    const urls = [...list.matchAll(/"(\/icons\/[^"]+)"/g)].map((m) => m[1] ?? "");
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) expect(existsSync(pub(u)), u).toBe(true);
  });

  it("favicon, Apple icon and social image use the Next.js file conventions", () => {
    for (const f of ["icon.svg", "apple-icon.png", "opengraph-image.png"]) {
      expect(existsSync(join(process.cwd(), "src/app", f)), f).toBe(true);
    }
  });
});
