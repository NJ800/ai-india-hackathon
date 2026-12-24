import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * docs/design/BRIEF.md §2: every text pair meets WCAG AA (4.5:1) and every control
 * border or diet mark meets 3:1, in light and dark. Read from globals.css itself,
 * so a token edit that breaks contrast fails here.
 */
const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  const block = css.slice(start, css.indexOf("\n}", start));
  const out: Record<string, string> = {};
  for (const [, name, hex] of block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})/gi)) {
    out[name!] = hex!.toLowerCase();
  }
  return out;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const TEXT: [string, string][] = [
  ["foreground", "card"],
  ["foreground", "background"],
  ["muted-foreground", "card"],
  ["muted-foreground", "background"],
  ["muted-foreground", "muted"],
  ["primary-foreground", "primary"],
  ["primary", "primary-soft"],
  ["live", "card"],
  ["live", "live-soft"],
  ["success", "success-soft"],
  ["warning", "warning-soft"],
  ["destructive", "danger-soft"],
  // Design v2: text on the hero gradient and on the tinted bands.
  ["hero-ink", "hero-a"],
  ["hero-ink", "hero-b"],
  ["foreground", "turmeric-soft"],
  ["foreground", "saffron-soft"],
  ["foreground", "chilli-soft"],
  ["foreground", "mint-soft"],
  ["muted-foreground", "turmeric-soft"],
  ["muted-foreground", "saffron-soft"],
  ["muted-foreground", "chilli-soft"],
  ["muted-foreground", "mint-soft"],
  // Redesign v3: text on each surface level, on the bands, and the main action.
  ["foreground", "surface-1"],
  ["foreground", "surface-2"],
  ["foreground", "surface-3"],
  ["muted-foreground", "surface-2"],
  ["muted-foreground", "surface-3"],
  ["maroon-ink", "maroon"],
  ["maroon-ink", "maroon-deep"],
  ["mustard-ink", "mustard"],
  ["mustard-ink", "mustard-deep"],
  ["green-ink", "green-band"],
  ["action-ink", "action"],
  ["action", "surface-2"],
  ["action", "surface-1"],
];
const GRAPHIC: [string, string][] = [
  ["input", "card"],
  ["input", "background"],
  ["veg", "card"],
  ["egg", "card"],
  ["nonveg", "card"],
];

describe.each([":root", ".dark"])("contrast in %s", (sel) => {
  const t = tokens(sel);
  it.each(TEXT)("%s on %s ≥ 4.5:1", (fg, bg) => {
    expect(t[fg], fg).toBeDefined();
    expect(t[bg], bg).toBeDefined();
    expect(contrast(t[fg]!, t[bg]!)).toBeGreaterThanOrEqual(4.5);
  });
  it.each(GRAPHIC)("%s on %s ≥ 3:1", (fg, bg) => {
    expect(contrast(t[fg]!, t[bg]!)).toBeGreaterThanOrEqual(3);
  });
});

it("matches the brief's computed ratio for button text on brinjal", () => {
  expect(contrast("#ffffff", "#6a2450")).toBeCloseTo(10.6, 1);
});
