import type { UIMessage } from "ai";

/**
 * Deterministic reference resolution against conversation state (not model text
 * alone). Today: numbered picks ("5", "doosra", "second one", "last wala") from
 * the numbered list in Genie's latest reply, mapped to real dishes from the tool
 * results that list was built from. The result is passed to the model as a short
 * system note, so "5" with only 3 options asks instead of guessing.
 */

export interface OfferedOption {
  n: number;
  dishId: string;
  dishName: string;
  restaurantId?: string;
  restaurantName?: string;
}

export type Pick =
  { kind: "pick"; option: OfferedOption } | { kind: "out_of_range"; n: number; count: number };

const ORDINALS: Record<string, number> = {
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  sixth: 6,
  seventh: 7,
  eighth: 8,
  ninth: 9,
  tenth: 10,
  pehla: 1,
  pehli: 1,
  pehle: 1,
  pahla: 1,
  doosra: 2,
  dusra: 2,
  doosri: 2,
  dusri: 2,
  teesra: 3,
  tisra: 3,
  teesri: 3,
  chautha: 4,
  chauthi: 4,
  chotha: 4,
  paanchwa: 5,
  panchwa: 5,
  paanchvi: 5,
  paanchwi: 5,
  chhatha: 6,
  chhata: 6,
  satwa: 7,
  aathwa: 8,
  nauwa: 9,
  daswa: 10,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};
const LAST = new Set(["last", "aakhri", "akhri", "aakhiri"]);
/** Words allowed around the number: "option 2", "number 2 wala", "the second one please". */
const PICK_FILLERS = new Set([
  "option",
  "number",
  "no",
  "wala",
  "wali",
  "wale",
  "waala",
  "the",
  "one",
  "please",
  "pls",
  "ji",
  "bhai",
  "yaar",
  "chahiye",
  "lo",
  "le",
  "lunga",
  "dena",
  "do",
  "de",
  "dedo",
  "i'll",
  "take",
  "want",
  "add",
  "karo",
  "kar",
  "it",
  "that",
  "is",
  "ok",
  "okay",
  "haan",
]);

/** The option number this message picks (Infinity for "last"), or null if it isn't a pure pick. */
export function parsePickNumber(text: string): number | null {
  const words = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s']/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0 || words.length > 6) return null;
  let n: number | null = null;
  for (const w of words) {
    let v: number | null = null;
    if (/^\d{1,2}$/.test(w)) v = Number(w);
    else if (w in ORDINALS) v = ORDINALS[w]!;
    else if (LAST.has(w)) v = Number.POSITIVE_INFINITY;
    if (v !== null) {
      // "one" is also a filler ("the second one"): keep the first real number.
      if (n !== null && w === "one") continue;
      if (n !== null) return null; // two numbers: "2 and 3" is not one pick
      n = v;
      continue;
    }
    if (!PICK_FILLERS.has(w)) return null;
  }
  return n !== null && n >= 1 ? n : null;
}

interface Named {
  dish_id?: string;
  restaurant_id?: string;
  name?: string;
}
interface SearchLike {
  restaurants?: (Named & { matching_dishes?: Named[] })[];
  restaurant?: Named | null;
  dishes?: Named[];
}

function toolOutputs(m: UIMessage): SearchLike[] {
  const out: SearchLike[] = [];
  for (const part of m.parts) {
    const p = part as {
      type: string;
      state?: string;
      output?: { isError?: boolean; structuredContent?: unknown };
    };
    if (!p.type.startsWith("tool-") && p.type !== "dynamic-tool") continue;
    if (p.state !== "output-available" || !p.output || p.output.isError) continue;
    if (p.output.structuredContent) out.push(p.output.structuredContent as SearchLike);
  }
  return out;
}

/** Dishes (with their restaurant) known from tool results in these messages. */
function knownDishes(messages: readonly UIMessage[]) {
  const dishes: {
    dishId: string;
    dishName: string;
    restaurantId?: string;
    restaurantName?: string;
  }[] = [];
  for (const m of messages) {
    for (const d of toolOutputs(m)) {
      for (const r of d.restaurants ?? []) {
        for (const md of r.matching_dishes ?? []) {
          if (md.dish_id && md.name) {
            dishes.push({
              dishId: md.dish_id,
              dishName: md.name,
              restaurantId: r.restaurant_id,
              restaurantName: r.name,
            });
          }
        }
      }
      for (const md of d.dishes ?? []) {
        if (md.dish_id && md.name) {
          dishes.push({
            dishId: md.dish_id,
            dishName: md.name,
            restaurantId: d.restaurant?.restaurant_id,
            restaurantName: d.restaurant?.name ?? undefined,
          });
        }
      }
    }
  }
  return dishes;
}

const textOf = (m: UIMessage) =>
  m.parts
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join("\n");

/**
 * The numbered options in Genie's latest reply, each mapped to the dish named on
 * that line (longest known dish name; restaurant name breaks ties). Lines with no
 * known dish are kept as unresolved so numbering stays the user's numbering.
 */
export function offeredOptions(messages: readonly UIMessage[]): {
  count: number;
  options: OfferedOption[];
} {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!;
    if (m.role !== "assistant") continue;
    const lines = textOf(m)
      .split("\n")
      .map((l) => /^\s*(?:\*\*)?(\d{1,2})[.)]\s+(.+)$/.exec(l))
      .filter((x): x is RegExpExecArray => x !== null);
    if (lines.length === 0) continue;
    const dishes = knownDishes(messages.slice(0, i + 1));
    const options: OfferedOption[] = [];
    for (const [, num, rest] of lines) {
      const line = rest!.toLowerCase();
      const candidates = dishes.filter((d) => line.includes(d.dishName.toLowerCase()));
      const best = candidates.sort(
        (a, b) =>
          Number(!!b.restaurantName && line.includes(b.restaurantName.toLowerCase())) -
            Number(!!a.restaurantName && line.includes(a.restaurantName.toLowerCase())) ||
          b.dishName.length - a.dishName.length,
      )[0];
      if (best) options.push({ n: Number(num), ...best });
    }
    return { count: lines.length, options };
  }
  return { count: 0, options: [] };
}

/** Resolve the latest user message as a pick from the last numbered list, if it is one. */
export function resolvePick(messages: readonly UIMessage[]): Pick | null {
  const last = messages.at(-1);
  if (last?.role !== "user") return null;
  const n = parsePickNumber(textOf(last));
  if (n === null) return null;
  const { count, options } = offeredOptions(messages.slice(0, -1));
  if (count === 0) return null;
  const want = n === Number.POSITIVE_INFINITY ? count : n;
  if (want > count) return { kind: "out_of_range", n: want, count };
  const option = options.find((o) => o.n === want);
  return option ? { kind: "pick", option } : null;
}

/** The system note for the model. */
export function pickNote(p: Pick): string {
  if (p.kind === "out_of_range") {
    return `The user said option ${p.n}, but your last list had only ${p.count} options. Don't guess: ask which one (1–${p.count}).`;
  }
  const o = p.option;
  const where = o.restaurantName
    ? ` at ${o.restaurantName}${o.restaurantId ? ` (${o.restaurantId})` : ""}`
    : "";
  return `The user picked option ${o.n} from your last list: ${o.dishName} (dish_id ${o.dishId})${where}. Use exactly this dish.`;
}
