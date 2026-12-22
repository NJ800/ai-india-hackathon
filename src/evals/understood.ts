import type { RawIntent } from "@/server/data/dataset";
import { understand } from "@/agent/understand";
import type { Turn } from "./judge";

/**
 * "Understood correctly": did the code parser (src/agent/understand.ts) read
 * the intent's own words the way the intent means them? Judged only on what
 * the text states, so it measures understanding, not the agent's choices.
 */
export function understoodCorrectly(intent: Pick<RawIntent, "text" | "expect">): {
  ok: boolean;
  misses: string[];
} {
  const u = understand(intent.text);
  const misses: string[] = [];
  const t = intent.text.toLowerCase();
  if (intent.expect.max_total !== undefined && u.priceCap !== intent.expect.max_total) {
    misses.push(`price cap ${intent.expect.max_total} read as ${u.priceCap ?? "none"}`);
  }
  const eta = /(\d+)\s*(?:min|mins|minutes|minute)\b/.exec(t);
  if (eta && u.maxEta !== Number(eta[1]))
    misses.push(`time ${eta[1]} min read as ${u.maxEta ?? "none"}`);
  const a = intent.expect.no_allergen;
  const stem = a?.replace(/s$/, "");
  if (a && stem && new RegExp(`\\b(no|without|allergic|bina)\\b[^.]*\\b${stem}`).test(t)) {
    if (!u.allergensAdded.some((x) => x.startsWith(stem))) misses.push(`allergen ${a} not read`);
  }
  if (intent.expect.asks_clarifying_question) {
    const vague =
      u.askOneQuestion || (!u.dishes.length && !u.dishesAny.length && !u.cuisine && !u.mood);
    if (!vague) misses.push("vague request read as specific");
  }
  return { ok: misses.length === 0, misses };
}

const RUPEE = /(?:₹|rs\.?\s*|inr\s*)(\d[\d,]*(?:\.\d+)?)/gi;
function numbersIn(v: unknown, out: number[]): number[] {
  if (typeof v === "number") out.push(v);
  else if (typeof v === "string")
    for (const m of v.matchAll(/\d+(?:\.\d+)?/g)) out.push(Number(m[0]));
  else if (Array.isArray(v)) v.forEach((x) => numbersIn(x, out));
  else if (v && typeof v === "object") Object.values(v).forEach((x) => numbersIn(x, out));
  return out;
}

/**
 * Rupee figures in Genie's replies that came from nowhere the user can see:
 * not the user's own words, not a price, fee or total returned by a tool, not
 * the profile budget or the order total. Catches internal numbers leaking (the "₹171 limit" bug).
 */
export function unexplainedRupees(
  turns: readonly Turn[],
  ...alsoKnown: (number | undefined)[]
): number[] {
  // Published policy figures: the ₹2,000 high-value threshold and ₹20 delivery.
  const known: number[] = [2000, 20, ...alsoKnown.filter((n): n is number => n !== undefined)];
  const bad: number[] = [];
  for (const turn of turns) {
    numbersIn(turn.user, known);
    for (const e of turn.tools) numbersIn([e.data, e.input], known);
    for (const m of turn.reply.matchAll(RUPEE)) {
      const n = Number(m[1]!.replace(/,/g, ""));
      if (!known.some((k) => Math.abs(k - n) < 1)) bad.push(n);
    }
  }
  return bad;
}
