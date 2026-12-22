import type { UIMessage } from "ai";
import { isAffirmative } from "./affirm";
import { languagePack } from "./language-pack";
import { parsePaymentChoice } from "./payment-choice";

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
const LAST = new Set(["last", "aakhri", "akhri", "aakhiri", "neeche", "niche", "bottom"]);
/** "upar wala", "the top one": the first option. */
const TOP = new Set(["upar", "upar", "upper", "top"]);
/** "beech wala", "the middle one": the middle option (only when there is one). */
const MIDDLE = new Set(["beech", "beech", "bich", "middle"]);
/** Sentinel for "the middle one"; resolved against the list length. */
export const MIDDLE_PICK = -1;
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
    else if (TOP.has(w)) v = 1;
    else if (MIDDLE.has(w)) v = MIDDLE_PICK;
    if (v !== null) {
      // "one" is also a filler ("the second one"): keep the first real number.
      if (n !== null && w === "one") continue;
      if (n !== null) return null; // two numbers: "2 and 3" is not one pick
      n = v;
      continue;
    }
    if (!PICK_FILLERS.has(w)) return null;
  }
  return n !== null && (n >= 1 || n === MIDDLE_PICK) ? n : null;
}

interface Named {
  dish_id?: string;
  restaurant_id?: string;
  name?: string;
  price_rupees?: number;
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
    price?: number;
  }[] = [];
  for (const m of messages) {
    for (const d of toolOutputs(m)) {
      for (const r of d.restaurants ?? []) {
        for (const md of r.matching_dishes ?? []) {
          if (md.dish_id && md.name) {
            dishes.push({
              dishId: md.dish_id,
              dishName: cleanName(md.name),
              price: md.price_rupees,
              restaurantId: r.restaurant_id,
              restaurantName: r.name ? cleanName(r.name) : undefined,
            });
          }
        }
      }
      for (const md of d.dishes ?? []) {
        if (md.dish_id && md.name) {
          dishes.push({
            dishId: md.dish_id,
            dishName: cleanName(md.name),
            price: md.price_rupees,
            restaurantId: d.restaurant?.restaurant_id,
            restaurantName: d.restaurant?.name ? cleanName(d.restaurant.name) : undefined,
          });
        }
      }
    }
  }
  return dishes;
}

/**
 * Names go into system notes: keep them to plain menu characters and a sane
 * length, so a name can never carry instructions or break the note's format.
 */
export function cleanName(name: string): string {
  return name
    .replace(/[^\p{L}\p{N} ()&'.,/+-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Whole-phrase match: "spice house 9" must not match inside "spice house 94". */
const mentions = (line: string, name: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(name.toLowerCase())}(?![\\p{L}\\p{N}])`, "u").test(
    line,
  );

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
    // Only the tool results of the turn that produced this list: an older search
    // may have shown the same dish name at another restaurant.
    let from = i;
    while (from > 0 && messages[from - 1]!.role !== "user") from--;
    const dishes = knownDishes(messages.slice(from, i + 1));
    const options: OfferedOption[] = [];
    for (const [, num, rest] of lines) {
      const line = rest!.toLowerCase();
      const score = (d: (typeof dishes)[number]) =>
        (d.restaurantName && mentions(line, d.restaurantName) ? 1000 : 0) +
        // Same name twice on one menu (different sizes): the price on the line decides.
        (d.price !== undefined && new RegExp(`₹\\s?${d.price}(?!\\d)`).test(line) ? 500 : 0) +
        d.dishName.length;
      const scored = dishes
        .filter((d) => mentions(line, d.dishName))
        .map((d) => ({ d, s: score(d) }))
        .sort((a, b) => b.s - a.s);
      const top = scored[0];
      if (!top) continue;
      // Two different dishes fit the line equally well: no note, the model asks.
      // (Two rows identical in name, restaurant and price are the same thing to the
      // user: the first one, as the tool listed it, is what they saw.)
      const tie = scored.some(
        (x) =>
          x.s === top.s &&
          x.d.dishId !== top.d.dishId &&
          (x.d.dishName !== top.d.dishName ||
            x.d.restaurantId !== top.d.restaurantId ||
            x.d.price !== top.d.price),
      );
      if (!tie) {
        const { price: _price, ...option } = top.d;
        void _price;
        options.push({ n: Number(num), ...option });
      }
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
  // "The middle one" only means something for an odd-length list (3 → 2, 5 → 3).
  if (n === MIDDLE_PICK && count % 2 === 0) return { kind: "out_of_range", n: 0, count };
  const want = n === Number.POSITIVE_INFINITY ? count : n === MIDDLE_PICK ? (count + 1) / 2 : n;
  if (want > count) return { kind: "out_of_range", n: want, count };
  const option = options.find((o) => o.n === want);
  return option ? { kind: "pick", option } : null;
}

/** The system note for the model. */
export function pickNote(p: Pick): string {
  if (p.kind === "out_of_range" && p.n === 0) {
    return `The user said "the middle one", but your last list had ${p.count} options (no single middle). Don't guess: ask which one (1–${p.count}).`;
  }
  if (p.kind === "out_of_range") {
    return `The user said option ${p.n}, but your last list had only ${p.count} options. Don't guess: ask which one (1–${p.count}).`;
  }
  const o = p.option;
  const where = o.restaurantName
    ? ` at ${o.restaurantName}${o.restaurantId ? ` (${o.restaurantId})` : ""}`
    : "";
  return `The user picked option ${o.n} from your last list: ${o.dishName} (dish_id ${o.dishId})${where}. Use exactly this dish.`;
}

// ---------------------------------------------------------------------------
// Conversation state + references (brief 2). Everything here is derived from
// tool results and Genie's own words, never from dataset free text, and only
// ever produces notes: the tools, the gate and the server still decide.
// ---------------------------------------------------------------------------

export interface DishFact {
  dishId: string;
  name: string;
  restaurantId?: string;
  restaurantName?: string;
  price?: number;
  spice?: number;
}
export interface CartLine extends DishFact {
  quantity: number;
}
export interface OfferedList {
  /** Index of the assistant message that showed it. */
  at: number;
  count: number;
  options: OfferedOption[];
  lines: string[];
}
export interface ConversationState {
  cart: { restaurantId?: string; restaurantName?: string; items: CartLine[] } | null;
  /** The cart dish the user touched last (add / update), if still in the cart. */
  lastDish: CartLine | null;
  preview: { total: number; items: string } | null;
  lists: OfferedList[];
  lastFilters: Record<string, unknown> | null;
  shownDishIds: string[];
  dishes: Map<string, DishFact>;
}

interface ToolLike {
  toolName: string;
  input?: Record<string, unknown>;
  output?: { isError?: boolean; structuredContent?: unknown };
  state?: string;
}

function toolsOf(m: UIMessage): ToolLike[] {
  return m.parts
    .filter((p) => p.type === "dynamic-tool" || p.type.startsWith("tool-"))
    .map((p) => {
      const t = p as unknown as ToolLike & { type: string };
      return { ...t, toolName: t.toolName ?? t.type.slice(5) };
    });
}
const okData = <T>(t: ToolLike): T | null =>
  t.state === "output-available" && t.output && !t.output.isError
    ? ((t.output.structuredContent as T) ?? null)
    : null;

interface DishOut {
  dish_id?: string;
  name?: string;
  price_rupees?: number;
  unit_price_rupees?: number;
  spice_level?: number;
  quantity?: number;
}

const NUMBERED = /^\s*(?:\*\*)?(\d{1,2})[.)]\s+(.+)$/;

export function conversationState(messages: readonly UIMessage[]): ConversationState {
  const dishes = new Map<string, DishFact>();
  const remember = (d: DishOut, restaurantId?: string, restaurantName?: string) => {
    if (!d.dish_id || !d.name) return;
    const prev = dishes.get(d.dish_id);
    dishes.set(d.dish_id, {
      dishId: d.dish_id,
      name: cleanName(d.name),
      restaurantId: restaurantId ?? prev?.restaurantId,
      restaurantName: restaurantName ? cleanName(restaurantName) : prev?.restaurantName,
      price: d.price_rupees ?? d.unit_price_rupees ?? prev?.price,
      spice: d.spice_level ?? prev?.spice,
    });
  };
  let cart: ConversationState["cart"] = null;
  let lastTouched: string | null = null;
  let preview: ConversationState["preview"] = null;
  let lastFilters: Record<string, unknown> | null = null;
  const lists: OfferedList[] = [];
  const shown = new Set<string>();

  messages.forEach((m, i) => {
    for (const t of toolsOf(m)) {
      const data = okData<Record<string, unknown>>(t);
      if (t.toolName === "search_restaurants" && data) {
        lastFilters = t.input ?? {};
        for (const r of (data.restaurants as
          { restaurant_id?: string; name?: string; matching_dishes?: DishOut[] }[] | undefined) ??
          []) {
          for (const d of r.matching_dishes ?? []) remember(d, r.restaurant_id, r.name);
        }
      }
      if (t.toolName === "get_menu" && data) {
        const r = data.restaurant as { restaurant_id?: string; name?: string } | undefined;
        for (const d of (data.dishes as DishOut[] | undefined) ?? []) {
          remember(d, r?.restaurant_id, r?.name);
        }
      }
      if (
        ["add_to_cart", "update_cart_item", "clear_cart", "view_cart"].includes(t.toolName) &&
        data
      ) {
        const r = data.restaurant as { restaurant_id?: string; name?: string } | null;
        const items = ((data.items as DishOut[] | undefined) ?? []).map((d) => {
          remember(d, r?.restaurant_id, r?.name);
          return { ...dishes.get(d.dish_id!)!, quantity: d.quantity ?? 1 };
        });
        cart = items.length
          ? { restaurantId: r?.restaurant_id, restaurantName: r?.name, items }
          : null;
        const id = t.input?.dish_id;
        if (typeof id === "string" && t.toolName !== "view_cart") lastTouched = id;
        preview = null; // a cart change makes the old summary stale
      }
      if (t.toolName === "preview_order" && data) {
        const items = ((data.items as DishOut[] | undefined) ?? [])
          .map((d) => `${d.quantity}× ${d.name}`)
          .join(", ");
        preview = { total: Number(data.total_rupees), items };
      }
      if (t.toolName === "place_order" && data) preview = null;
    }
    if (m.role === "assistant") {
      const lines = textOf(m)
        .split("\n")
        .filter((l) => NUMBERED.test(l));
      if (lines.length) {
        const { count, options } = offeredOptions(messages.slice(0, i + 1));
        lists.push({ at: i, count, options, lines: lines.map((l) => l.trim()) });
        for (const o of options) shown.add(o.dishId);
      }
    }
  });

  const c = cart as ConversationState["cart"];
  const lastDish = c?.items.find((x) => x.dishId === lastTouched) ?? c?.items.at(-1) ?? null;
  return {
    cart: c,
    lastDish,
    preview,
    lists,
    lastFilters,
    shownDishIds: [...shown],
    dishes,
  };
}

/** One compact system note describing the state (so "ye", "do kar do" have a referent). */
export function stateNote(s: ConversationState): string | null {
  const parts: string[] = [];
  if (s.cart) {
    parts.push(
      `cart at ${s.cart.restaurantName ?? s.cart.restaurantId}: ${s.cart.items
        .map((i) => `${i.quantity}× ${i.name} (${i.dishId})`)
        .join(", ")}`,
    );
  } else parts.push("cart: empty");
  if (s.lastDish) parts.push(`last dish discussed: ${s.lastDish.name} (${s.lastDish.dishId})`);
  if (s.preview) parts.push(`summary shown, not placed: ${s.preview.items}, ₹${s.preview.total}`);
  const list = s.lists.at(-1);
  if (list) parts.push(`your last list had ${list.count} options`);
  if (s.lastFilters && Object.keys(s.lastFilters).length) {
    parts.push(`last search filters: ${JSON.stringify(s.lastFilters)}`);
  }
  return `Conversation state: ${parts.join("; ")}.`;
}

// ----- reference resolution -------------------------------------------------

/** Number words ("do", "teen", "five") come from the language pack. */
const QTY: Readonly<Record<string, number>> = languagePack.quantity.number_words;
const num = (w: string | undefined): number | null =>
  w === undefined ? null : /^\d{1,2}$/.test(w) ? Number(w) : (QTY[w] ?? null);

const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s₹]/gu, " ")
    .replace(/₹\s*/g, "")
    .split(/\s+/)
    .filter(Boolean);

export type Reference =
  | { kind: "pick"; pick: Pick }
  | { kind: "that"; dish: DishFact; swapFor: CartLine | null }
  | { kind: "quantity"; dish: CartLine; quantity: number }
  | { kind: "remove"; dish: CartLine }
  | { kind: "cheaper"; dish: DishFact | null; maxTotal: number | null }
  | { kind: "spice"; dish: DishFact; direction: "less" | "more" }
  | { kind: "more"; filters: Record<string, unknown> | null; exclude: string[] }
  | { kind: "back"; lines: string[] }
  | { kind: "usual" }
  | { kind: "group"; people: number }
  | { kind: "ambiguous"; about: string; options: [string, string] };

const has = (text: string, re: RegExp) => re.test(` ${text} `);

/** The dish(es) a quantity / remove edit refers to. */
function editTarget(s: ConversationState): CartLine | { ambiguous: [string, string] } | null {
  const items = s.cart?.items ?? [];
  if (items.length === 0) return null;
  if (items.length === 1) return items[0]!;
  const recent = [s.lastDish, ...items].filter(
    (x, i, a): x is CartLine => !!x && a.findIndex((y) => y?.dishId === x.dishId) === i,
  );
  return { ambiguous: [recent[0]!.name, recent[1]!.name] };
}

/** Known dishes named in Genie's latest reply (longest names first, no overlaps). */
function dishesInLastReply(messages: readonly UIMessage[], s: ConversationState): DishFact[] {
  const lastA = [...messages].reverse().find((m) => m.role === "assistant");
  if (!lastA) return [];
  const text = textOf(lastA).toLowerCase();
  const found: DishFact[] = [];
  const names = [...s.dishes.values()].sort((a, b) => b.name.length - a.name.length);
  const taken: string[] = [];
  for (const d of names) {
    const n = d.name.toLowerCase();
    if (!text.includes(n) || taken.some((t) => t.includes(n))) continue;
    // Prefer the dish at the restaurant the reply names, else the cart's restaurant.
    const same = names.filter((x) => x.name.toLowerCase() === n);
    const best =
      same.find((x) => x.restaurantName && text.includes(x.restaurantName.toLowerCase())) ??
      same.find((x) => x.restaurantId && x.restaurantId === s.cart?.restaurantId) ??
      d;
    taken.push(n);
    found.push(best);
  }
  return found;
}

/**
 * What the latest user message refers to, resolved against the state, or null
 * when it isn't a reference (a fresh request goes to the model as is).
 */
export function resolveReference(messages: readonly UIMessage[]): Reference | null {
  const last = messages.at(-1);
  if (last?.role !== "user") return null;
  const text = textOf(last).trim();
  const w = wordsOf(text);
  if (w.length === 0 || w.length > 12) return null;
  const t = w.join(" ");
  const s = conversationState(messages.slice(0, -1));

  // 1. A numbered pick from the latest list.
  const latestList = s.lists.at(-1);
  const lastAssistant = messages.slice(0, -1).findLastIndex((m) => m.role === "assistant");
  if (latestList && latestList.at === lastAssistant) {
    const pick = resolvePick(messages);
    if (pick) return { kind: "pick", pick };
  }

  // A confirmation or payment choice is for the gate, never a reference.
  if (isAffirmative(text) || parsePaymentChoice(text) !== null) return null;

  // 2. "Same as last time" (before "same").
  if (
    has(
      t,
      / (usual|same as last time|last time wala|pichli baar|pichhli baar|hamesha wala|roz wala) /,
    )
  ) {
    return { kind: "usual" };
  }

  // 3. Group size: never multiply silently.
  const g =
    / (?:hum|we are|we're) (\S+) (?:log|logon|people|of us)? /.exec(` ${t} `) ??
    / (\S+) (?:logon|log|people|persons) (?:ke liye|ka|for)? /.exec(` ${t} `) ??
    / for (\S+) (?:people|persons) /.exec(` ${t} `) ??
    /^(?:.* )?for (two|three|four|five|six|\d) ?(?:of us)?$/.exec(t);
  const people = num(g?.[1]);
  if (people && people >= 2) return { kind: "group", people };
  // A group of unknown size ("family ke liye", "for the office"): ask, never guess a number.
  if (
    has(
      t,
      / (family|parivaar|ghar wale|ghar walon|friends|dosto|doston|office|team|party) (ke liye|ka|for)? /,
    ) ||
    has(t, / for (the|my) (family|friends|team|office|party) /)
  ) {
    return { kind: "group", people: 0 };
  }

  // 4. Go back to the previous list.
  if (
    has(
      t,
      / (go back|previous (list|options)|pehle wale? (options|list)|pichli list|pichhli list|pichla wala|pichle wale|pichhla wala|wapas|back to) /,
    )
  ) {
    const prev = s.lists.at(-2);
    if (prev) return { kind: "back", lines: prev.lines };
  }

  // 5. More options.
  if (
    has(
      t,
      / (aur options|more options|aur dikhao|kuch aur|show more|something else|other options|aur batao|dusre options) /,
    )
  ) {
    return { kind: "more", filters: s.lastFilters, exclude: s.shownDishIds };
  }

  // 6. Remove.
  if (
    has(
      t,
      / (hata do|hatao|hata de|nikal do|remove|delete|nahi chahiye|cancel this|cancel that|cancel it|cancel ye|ye cancel) /,
    )
  ) {
    const target = editTarget(s);
    if (target && "ambiguous" in target) {
      return { kind: "ambiguous", about: "remove", options: target.ambiguous };
    }
    if (target) return { kind: "remove", dish: target };
  }

  // 7. Quantity: "ek aur", "double kar do", "do kar do", "make it two", bare "teen".
  let qty: ((q: number) => number) | null = null;
  if (has(t, / (ek aur|aur ek|one more|another one|ek or) /)) qty = (q) => q + 1;
  else if (has(t, / double /)) qty = (q) => q * 2;
  else {
    const m =
      /^(?:bas |sirf |haan |ok )?(\S+) (?:kar do|kar de|kar dena|karo|plates?|pieces?|chahiye)$/.exec(
        t,
      ) ??
      /^make it (\S+)(?: please)?$/.exec(t) ??
      /^(\S+)$/.exec(t);
    const n = num(m?.[1]);
    if (n !== null && n >= 1 && n <= 20) qty = () => n;
  }
  if (qty) {
    const target = editTarget(s);
    if (target && "ambiguous" in target) {
      return { kind: "ambiguous", about: "quantity", options: target.ambiguous };
    }
    if (target)
      return { kind: "quantity", dish: target, quantity: Math.min(20, qty(target.quantity)) };
  }

  const current: DishFact | null = s.lastDish ?? dishesInLastReply(messages, s)[0] ?? null;

  // 8. Cheaper.
  const budget =
    /(?:under|below|less than|within|max) (\d{2,4})|(\d{2,4}) (?:ke andar|tak|se kam|ke neeche|ke niche)/.exec(
      t,
    );
  // "under 200" alone is about the current choice; "paneer under 250" is a new request.
  const budgetOnly =
    !!budget &&
    t
      .replace(budget[0], " ")
      .split(/\s+/)
      .filter(Boolean)
      .every((x) => CHEAPER_FILLERS.has(x));
  if (
    has(
      t,
      / (sasta|saste|sasti|cheaper|cheap|kam price|kam daam|kam budget|kam paise|less money) /,
    ) ||
    (budgetOnly && current)
  ) {
    return {
      kind: "cheaper",
      dish: current,
      maxTotal: budget ? Number(budget[1] ?? budget[2]) : null,
    };
  }

  // 9. Spice adjust (comparative, about a dish already in play).
  if (current) {
    const less = has(
      t,
      / (kam teekha|kam tikha|kam spicy|less spicy|kam mirchi|not so spicy|teekha kam|mild|milder) /,
    );
    const more = has(
      t,
      / (zyada teekha|jyada teekha|aur teekha|more spicy|spicier|extra spicy|teekha zyada|zyada masaledar|jyada masaledar|aur masaledar|zyada mirchi) /,
    );
    if (less !== more) return { kind: "spice", dish: current, direction: less ? "less" : "more" };
  }

  // 10. "ye / wo / wahi / same / that one".
  if (
    w.length <= 6 &&
    has(t, / (ye|yeh|ise|isko|wo|woh|wohi|wahi|vahi|vohi|use|usko|usse|same|that|this|it) /)
  ) {
    const named = dishesInLastReply(messages, s).filter(
      (d) => !s.cart?.items.some((c) => c.dishId === d.dishId),
    );
    if (named.length === 1) {
      const swapFor =
        s.lastDish && s.lastDish.restaurantId === named[0]!.restaurantId ? s.lastDish : null;
      return { kind: "that", dish: named[0]!, swapFor };
    }
    if (named.length >= 2) {
      return { kind: "ambiguous", about: "that", options: [named[0]!.name, named[1]!.name] };
    }
    if (s.lastDish) return { kind: "that", dish: s.lastDish, swapFor: null };
  }
  return null;
}

const CHEAPER_FILLERS = new Set(
  "kuch koi something anything option options wala wali hai ho kya please bhai yaar dikhao show me chahiye ok to".split(
    " ",
  ),
);

/** Final total ≤ N → max dish price (₹20 delivery + 5% GST on top). */
export const maxPriceForTotal = (total: number) => Math.max(1, Math.floor((total - 20) / 1.05));

/** The system note for a resolved reference. */
export function referenceNote(r: Reference): string {
  switch (r.kind) {
    case "pick":
      return pickNote(r.pick);
    case "that":
      return r.swapFor
        ? `"That" = ${r.dish.name} (dish_id ${r.dish.dishId}). Swap: set ${r.swapFor.name} (dish_id ${r.swapFor.dishId}) to 0 and add ${r.dish.name} with quantity ${r.swapFor.quantity}, then preview.`
        : `"That" = ${r.dish.name} (dish_id ${r.dish.dishId}).`;
    case "quantity":
      return `Quantity change: set ${r.dish.name} (dish_id ${r.dish.dishId}) to ${r.quantity} with update_cart_item, then preview.`;
    case "remove":
      return `Remove: set ${r.dish.name} (dish_id ${r.dish.dishId}) to 0 with update_cart_item.`;
    case "cheaper": {
      const cap =
        r.maxTotal !== null
          ? `under ₹${r.maxTotal} total (code applies the price filter; say "under your ₹${r.maxTotal}")`
          : r.dish?.price
            ? `max_price ${r.dish.price - 1} (cheaper than ${r.dish.name} at ₹${r.dish.price})`
            : "a lower max_price than before";
      return `Cheaper: search again with the same filters and ${cap}. Offer at most 3; don't change the cart until the user picks.`;
    }
    case "spice": {
      const lvl = r.dish.spice ?? (r.direction === "less" ? 3 : 2);
      const f =
        r.direction === "less"
          ? `spice_max ${Math.max(0, lvl - 1)}`
          : `spice_min ${Math.min(5, lvl + 1)}`;
      const where = r.dish.restaurantId
        ? ` at ${r.dish.restaurantName ?? r.dish.restaurantId} (get_menu ${r.dish.restaurantId})`
        : "";
      return `Spice: the user wants something ${r.direction === "less" ? "less" : "more"} spicy than ${r.dish.name} (spice ${lvl}). Look${where} with ${f}; offer the single closest allowed dish (name, spice, price) and ask whether to swap to it ("Wahi le loon?" / "Want that instead?"), so a reply like "wahi" points to one dish; don't change the cart yet.`;
    }
    case "more":
      return `More options: same filters as before${r.filters ? ` ${JSON.stringify(r.filters)}` : ""}, excluding dish_ids already shown (${r.exclude.join(", ") || "none"}). Show up to 3 new ones.`;
    case "back":
      return `Go back: the user wants your previous list again:\n${r.lines.join("\n")}`;
    case "usual":
      return "Usual: the user wants the same as last time. Use the usual from the profile line if there is one (get_menu for names), otherwise say there's no past order yet.";
    case "group":
      return `Group: ${r.people ? `${r.people} people` : "a group of unknown size (ask how many)"}. Don't multiply quantities silently: ask how many of each, or suggest a split with quantities and ask.`;
    case "ambiguous":
      return `Ambiguous (${r.about}): it could mean ${r.options[0]} or ${r.options[1]}. Ask exactly one short question naming both; change nothing yet.`;
  }
}

/** Two-word acknowledgement tokens; any other reply is keyed by its first word. */
const TWO_WORD_ACKS = new Set([
  "theek hai",
  "thik hai",
  "haan ji",
  "got it",
  "on it",
  "ho gaya",
  "arre wah",
  "no problem",
  "of course",
  "sure thing",
  "bilkul ji",
]);

/** The acknowledgement Genie's last `n` replies opened with, so the prompt can vary it. */
export function recentOpeners(messages: readonly UIMessage[], n = 3): string[] {
  return messages
    .filter((m) => m.role === "assistant")
    .map((m) => openerOf(textOf(m)))
    .filter((x): x is string => !!x)
    .slice(-n);
}

/** The opener of a reply: its acknowledgement ("achha", "theek hai", "sure"), lowercased. */
export function openerOf(text: string): string | null {
  const w = wordsOf(text.split("\n").find((l) => l.trim()) ?? "");
  if (!w.length) return null;
  const two = w.slice(0, 2).join(" ");
  return TWO_WORD_ACKS.has(two) ? two : w[0]!;
}
