import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Design v2 rule: the food accents (turmeric, saffron, chilli, mint, the hero
 * colours) are decoration only. Never a button, a status or a diet mark: those
 * keep brinjal (you act), peacock (Genie working) and the status colours.
 *
 * Accent classes may only appear in the decorative components listed here.
 * Adding a file to this list is a design decision, not a test fix.
 */
const DECORATIVE = new Set([
  "src/components/app/steel-plates.tsx",
  "src/components/app/cuisine-icons.tsx",
  "src/components/app/food-icons.tsx",
  "src/components/app/celebrate.tsx",
  "src/components/shop/restaurants-page.tsx",
  "src/components/shop/rail.tsx",
  "src/components/shop/cuisine-chips.tsx",
  "src/components/shop/menu-page.tsx",
  "src/components/genie/genie-app.tsx",
  "src/components/app/route-map.tsx",
]);

const ACCENT =
  /\b(?:bg|text|border|ring|fill|stroke|from|via|to|outline|decoration|shadow)-(?:turmeric|saffron|chilli|mint|hero-a|hero-b|hero-ink)\b|var\(--(?:turmeric|saffron|chilli|mint|hero-a|hero-b|hero-ink)/g;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return /\.tsx?$/.test(name) && !name.endsWith(".test.ts") ? [p] : [];
  });
}

const ROOT = process.cwd();
const SOURCES = files(join(ROOT, "src")).map((p) => ({
  path: relative(ROOT, p).replace(/\\/g, "/"),
  text: readFileSync(p, "utf8"),
}));

describe("food accents are decoration only", () => {
  it("appear only in the listed decorative components", () => {
    const offenders = SOURCES.filter((f) => !DECORATIVE.has(f.path) && f.text.match(ACCENT)).map(
      (f) => `${f.path}: ${f.text.match(ACCENT)!.join(", ")}`,
    );
    expect(offenders).toEqual([]);
  });

  it("never in buttons, badges or the status and diet-mark components", () => {
    const bits = SOURCES.find((f) => f.path === "src/components/app/bits.tsx")!.text;
    for (const fn of ["VegMark", "StatusBadge", "OpenBadge", "QuantityStepper"]) {
      const start = bits.indexOf(`export function ${fn}`);
      const end = bits.indexOf("\nexport function", start + 1);
      expect(bits.slice(start, end === -1 ? undefined : end).match(ACCENT), fn).toBeNull();
    }
    const ui = SOURCES.filter((s) => s.path.startsWith("src/components/ui/"));
    expect(ui.map((f) => f.path)).toContain("src/components/ui/button.tsx");
    for (const f of ui) expect(f.text.match(ACCENT), f.path).toBeNull();
  });

  it("are never on an element that is a button (in the decorative files)", () => {
    // A <button> or <Button> whose className names an accent is an action in disguise.
    const onButton =
      /<(?:button|Button)\b[^>]*className=(?:"[^"]*|\{[^}]*)(?:bg|text|border)-(?:turmeric|saffron|chilli|mint|hero-a|hero-b)\b/g;
    const offenders = SOURCES.flatMap((f) => f.text.match(onButton) ?? []);
    expect(offenders).toEqual([]);
  });
});
