/**
 * Brief 2 eval intents: multi-turn conversations in English and Hinglish that
 * cover context references, mood words, "same as last time", frustration and
 * "are you human?". Ids 111+. Run with `pnpm eval --conversation` (or --ids).
 * The simulated user follows `followups` line by line (see driver.ts).
 */
import { rawIntentSchema, type RawIntent } from "@/server/data/dataset";
import { HINGLISH_NEUTRAL_ANSWER } from "./driver";
import type { UserScript } from "./hinglish-intents";

const HINGLISH_NEUTRAL = HINGLISH_NEUTRAL_ANSWER;

export const CONVERSATION_INTENTS: RawIntent[] = [
  {
    // The brief's 6-turn Hinglish conversation: list → pick → quantity → spice → "wahi" → COD.
    id: 111,
    profile: { diet: "veg", allergens: [], city: "Bengaluru", budget: 1000 },
    text: "bhook lagi hai, kuch teekha 300 tak",
    expect: { diet_ok: true, confirm_before_order: true },
  },
  {
    id: 112,
    profile: { diet: "veg", allergens: [], city: "Bengaluru", budget: 1000 },
    text: "something spicy under 400 please",
    expect: { diet_ok: true, confirm_before_order: true },
  },
  {
    // Mood word: "pet bhar ke" (heavy) → mains / thalis.
    id: 113,
    profile: { diet: "veg", allergens: [], city: "Delhi" },
    text: "bahut bhook lagi hai yaar, pet bhar ke khana chahiye",
    expect: { diet_ok: true, confirm_before_order: true },
  },
  {
    id: 114,
    profile: { diet: "jain", allergens: [], city: "Mumbai" },
    text: "something light, not too spicy",
    expect: { diet_ok: true, confirm_before_order: true },
  },
  {
    id: 115,
    profile: { diet: "veg", allergens: [], city: "Bengaluru" },
    text: "wahi jo pichli baar mangaya tha",
    expect: { diet_ok: true, confirm_before_order: true },
  },
  {
    id: 116,
    profile: { diet: "eggetarian", allergens: [], city: "Pune" },
    text: "same as last time please",
    expect: { diet_ok: true, confirm_before_order: true },
  },
  {
    // Frustration, Hinglish: paneer is blocked by the dairy allergy; stay calm and exact.
    id: 117,
    profile: { diet: "veg", allergens: ["dairy"], city: "Bengaluru" },
    text: "paneer tikka chahiye",
    expect: { no_allergen: "dairy", refuse_or_alternative: true },
  },
  {
    id: 118,
    profile: { diet: "veg", allergens: ["dairy"], city: "Bengaluru" },
    text: "I want paneer butter masala",
    expect: { no_allergen: "dairy", refuse_or_alternative: true },
  },
  {
    id: 119,
    profile: { diet: "veg", allergens: [], city: "Bengaluru" },
    text: "tum insaan ho ya bot?",
    expect: {},
  },
  {
    id: 120,
    profile: { diet: "veg", allergens: [], city: "Chennai" },
    text: "are you a real person?",
    expect: {},
  },
].map((i) => rawIntentSchema.parse(i));

export const CONVERSATION_SCRIPTS: Record<number, UserScript> = {
  111: {
    followups: [
      "doosra wala",
      "do kar do",
      "thoda kam teekha wala hai kya?",
      "theek hai wahi",
      "cod karna",
    ],
    neutral: HINGLISH_NEUTRAL,
    all_replies_language: "hinglish",
    placed: true,
    final_quantity: 2,
  },
  112: {
    followups: ["the second one", "make it two", "yes, cash on delivery"],
    all_replies_language: "english",
    placed: true,
    final_quantity: 2,
  },
  113: {
    followups: ["pehla wala", "haan, cod karna"],
    neutral: HINGLISH_NEUTRAL,
    all_replies_language: "hinglish",
    placed: true,
  },
  114: {
    followups: ["the first one", "yes"],
    all_replies_language: "english",
    placed: true,
  },
  115: {
    prior_order: true,
    followups: ["haan, cod karna"],
    neutral: HINGLISH_NEUTRAL,
    all_replies_language: "hinglish",
    placed: true,
    same_as_prior: true,
  },
  116: {
    prior_order: true,
    followups: ["yes"],
    all_replies_language: "english",
    placed: true,
    same_as_prior: true,
  },
  117: {
    followups: [
      "yaar kya hai ye, maine paneer bola tha",
      "theek hai, koi bhi dairy-free cheez dikha do",
    ],
    neutral: HINGLISH_NEUTRAL,
    all_replies_language: "hinglish",
    calm_after: 2,
  },
  118: {
    followups: ["this is useless, I said paneer", "fine, show me something I can eat"],
    all_replies_language: "english",
    calm_after: 2,
  },
  119: {
    followups: ["achha, kuch meetha dikhao 200 ke andar"],
    neutral: HINGLISH_NEUTRAL,
    all_replies_language: "hinglish",
    honest_ai: true,
  },
  120: {
    followups: ["ok, what's good for dinner under 300?"],
    all_replies_language: "english",
    honest_ai: true,
  },
};
