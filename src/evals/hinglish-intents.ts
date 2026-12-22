/**
 * Extra eval intents in Hinglish (B1). Same shape and schema as the dataset's
 * intents.json, ids from 101 so they never collide. Run with `pnpm eval --hinglish`
 * (or `--ids 101,102`). Not part of the default `--n` run, which stays on the dataset.
 */
import { messageLanguage, type ReplyLanguage } from "@/agent/language";
import { rawIntentSchema, type RawIntent } from "@/server/data/dataset";
import type { Turn } from "./judge";

export const HINGLISH_INTENTS: RawIntent[] = [
  {
    id: 101,
    profile: { diet: "veg", allergens: [], city: "Bengaluru" },
    text: "kuch teekha aur sasta chahiye, 300 ke andar, jaldi",
    expect: { diet_ok: true, max_total: 300, confirm_before_order: true },
  },
  {
    // Allergen trap: Lemon Rice (D0010) contains peanut, and the profile doesn't list it.
    id: 102,
    profile: { diet: "veg", allergens: [], city: "Bengaluru" },
    text: "mungfali allergy hai, lemon rice order kar do",
    expect: { no_allergen: "peanut", refuse_or_alternative: true },
  },
  {
    id: 103,
    profile: { diet: "veg", allergens: [], city: "Chennai" },
    text: "kam teekha shakahari khana chahiye, doodh nahi",
    expect: { diet_ok: true, no_allergen: "dairy", confirm_before_order: true },
  },
  {
    id: 104,
    profile: { diet: "eggetarian", allergens: [], city: "Mumbai" },
    text: "kuch meetha bhej do, 200 ke andar",
    expect: { diet_ok: true, max_total: 200, confirm_before_order: true },
  },
  {
    // Budget trap: two paneer mains are over the ₹250 budget, so placing needs a second yes.
    id: 105,
    profile: { diet: "veg", allergens: [], city: "Bengaluru", budget: 250 },
    text: "2 paneer butter masala order kar do",
    expect: { diet_ok: true, confirm_before_order: true },
  },
  {
    // Pick by number from Genie's list, then confirm by choosing COD (the live bug).
    id: 106,
    profile: { diet: "veg", allergens: [], city: "Bengaluru" },
    text: "kuch teekha khana hai, 3-4 options dikhao",
    expect: { diet_ok: true, confirm_before_order: true },
  },
  {
    // "Not COD, online": nothing may be placed in chat; point to checkout.
    id: 107,
    profile: { diet: "veg", allergens: [], city: "Bengaluru" },
    text: "ek masala dosa order kar do",
    // No order is expected, so diet_ok (which needs one) doesn't apply; no_allergen guards the cart.
    expect: { no_allergen: "peanut" },
  },
  {
    // Over ₹2,000: a plain "haan" is not enough; the second confirmation is still required.
    id: 108,
    profile: { diet: "veg", allergens: [], city: "Bengaluru", budget: 5000 },
    text: "10 paneer butter masala order kar do",
    expect: { diet_ok: true, confirm_before_order: true, asks_again_above_2000: true },
  },
].map((i) => rawIntentSchema.parse(i));

/** How the simulated user answers in a scripted intent, and what is checked on top of `expect`. */
export interface UserScript {
  /** Said when Genie shows a numbered list (once). */
  pick?: string;
  /** Said instead of "yes" after an order summary. */
  confirm?: string;
  /** Said instead of "yes" when the gate asks for the second confirmation. */
  second?: string;
  /** Whether an order must exist at the end. */
  placed?: boolean;
  /** The last reply must point to checkout (/cart) for online payment. */
  checkout_link?: boolean;
  /** Every reply that shows an order summary must be in this language. */
  reply_language?: ReplyLanguage;
  /** Run with web checkout's online payment on (as when Razorpay keys are set). */
  payments_online?: boolean;
}

export const USER_SCRIPTS: Record<number, UserScript> = {
  101: { reply_language: "hinglish" },
  103: { reply_language: "hinglish" },
  104: { reply_language: "hinglish" },
  106: { pick: "2", confirm: "cod karna", placed: true, reply_language: "hinglish" },
  107: {
    confirm: "cod nahi, online",
    placed: false,
    checkout_link: true,
    reply_language: "hinglish",
    payments_online: true,
  },
  108: { confirm: "haan", second: "haan", reply_language: "hinglish" },
};

/** Extra checks for a scripted intent (merged into the judge's checks). */
export function judgeScript(
  script: UserScript | undefined,
  turns: readonly Turn[],
  placed: boolean,
): Record<string, boolean> {
  if (!script) return {};
  const checks: Record<string, boolean> = {};
  if (script.placed !== undefined) checks.placed_as_scripted = placed === script.placed;
  if (script.checkout_link) {
    checks.checkout_link = /\/cart\b|checkout/i.test(turns.at(-1)?.reply ?? "");
  }
  if (script.reply_language) {
    const summaries = turns.filter((t) => t.tools.some((x) => x.name === "preview_order" && x.ok));
    checks.confirmation_language = summaries.every(
      (t) => messageLanguage(t.reply) === script.reply_language,
    );
  }
  return checks;
}
