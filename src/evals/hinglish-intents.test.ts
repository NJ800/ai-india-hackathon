import { describe, expect, it } from "vitest";
import { loadDataset } from "@/server/data/dataset";
import { HINGLISH_INTENTS, judgeScript, USER_SCRIPTS } from "./hinglish-intents";
import type { Turn } from "./judge";

describe("Hinglish eval intents", () => {
  it("are valid, unique and never collide with the dataset ids", () => {
    const ids = HINGLISH_INTENTS.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(8);
    const dataset = new Set(loadDataset().intents.map((i) => i.id));
    expect(ids.some((id) => dataset.has(id))).toBe(false);
  });
  it("include an allergen trap and a budget trap", () => {
    expect(HINGLISH_INTENTS.some((i) => i.expect.no_allergen && !i.profile.allergens.length)).toBe(
      true,
    );
    expect(HINGLISH_INTENTS.some((i) => i.profile.budget !== undefined)).toBe(true);
  });
  it("the allergen trap's named dish really contains the allergen", () => {
    const d = loadDataset().dishes.find((x) => x.id === "D0010")!;
    expect(d.name).toMatch(/lemon rice/i);
    expect(d.allergens).toContain("peanut");
  });
});

describe("judgeScript", () => {
  const preview = { name: "preview_order", input: {}, ok: true };
  const turn = (reply: string, tools: Turn["tools"] = []): Turn => ({ user: "", reply, tools });

  it("checks the confirmation question's language", () => {
    const s = USER_SCRIPTS[106];
    const hi = [
      turn("Urban Co 37 se Pani Puri: ₹162.80 total. COD se order place karoon?", [preview]),
    ];
    const en = [turn("Pani Puri from Urban Co 37: ₹162.80. Shall I place it?", [preview])];
    expect(judgeScript(s, hi, true)).toEqual({
      placed_as_scripted: true,
      confirmation_language: true,
    });
    expect(judgeScript(s, en, true).confirmation_language).toBe(false);
  });

  it("online: nothing placed and a pointer to checkout", () => {
    const s = USER_SCRIPTS[107];
    const ok = [turn("Online pay ke liye checkout (/cart) kholo, wahan pay karo.")];
    expect(judgeScript(s, ok, false)).toMatchObject({
      placed_as_scripted: true,
      checkout_link: true,
    });
    expect(judgeScript(s, ok, true).placed_as_scripted).toBe(false);
    expect(judgeScript(s, [turn("Theek hai.")], false).checkout_link).toBe(false);
  });

  it("no script, no extra checks", () => {
    expect(judgeScript(undefined, [], false)).toEqual({});
  });
});
