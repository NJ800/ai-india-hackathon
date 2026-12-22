/**
 * Deterministic understanding of one user message, from the language pack
 * (data/language/genie-language-pack.json) and its matching_rules:
 *
 * - normalise: lowercase, strip punctuation (keep ₹, digits and Devanagari),
 *   collapse repeated letters, treat v/w and ph/f alike, drop fillers;
 * - match longest phrase first, per category;
 * - fuzzy (Damerau-Levenshtein ≤1 for 4–6 letters, ≤2 for 7+) only against the
 *   pack's vocabulary, never for words of 3 letters or fewer, and never for a
 *   word that is already a known word of some other list ("doosra" ≠ "dosa");
 * - Hindi number words are quantities only next to a marker or right before a
 *   dish ("do plate chowmein" = 2, "chowmein khila do" = no quantity).
 *
 * The result is a note for the model plus facts that code enforces (allergens,
 * conversation limits). It never decides anything on its own.
 */
import { canon, editDistance, typoAllowance } from "@/lib/dish-match";
import { requestAllergens } from "./lexicon";
import { messageLanguage, type ReplyLanguage } from "./language";
import { parsePickNumber } from "./context";
import { isAffirmative } from "./affirm";
import { languagePack as pack, type Intent } from "./language-pack";

export type Spice = "up" | "down";
export interface Span {
  text: string;
  kind: string;
  value: string;
  fuzzy: boolean;
}
export interface Understanding {
  intent: Intent | null;
  /** Dishes named unambiguously (canonical base names). */
  dishes: string[];
  /** Candidates when a word names several dishes ("dosa", "biryani"). */
  dishesAny: string[];
  variant?: string;
  /** Explicit quantity for a named dish ("do plate chowmein"). */
  quantity?: number;
  /** "make it two", "double kar do": the new quantity of the dish in play. */
  quantitySet?: number;
  /** "ek aur" (+1), "ek kam" (−1). */
  quantityDelta?: number;
  /** The edit is about the dish already being discussed. */
  target?: "last_discussed";
  /** The user's own FINAL total limit in rupees. */
  priceCap?: number;
  price?: "down";
  maxEta?: number;
  speed?: boolean;
  spice?: Spice;
  mood?: string;
  cuisine?: string;
  sort?: "rating";
  allergensAdded: string[];
  dietStricter?: "veg" | "jain" | "eggetarian";
  dietConflict?: boolean;
  offerVegAlternative?: boolean;
  pick?: number | "last";
  partySize?: number;
  ambiguous?: string;
  askOneQuestion?: boolean;
  needsChoice?: boolean;
  language: ReplyLanguage | null;
  /** Share of meaningful words that something matched (0–1). */
  confidence: number;
  spans: Span[];
}

// ---------- normalising ----------

const tokensOf = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{M}\p{N}₹\s]/gu, " ")
    .replace(/₹\s*(\d)/g, "₹$1")
    .split(/\s+/)
    .filter(Boolean);

export { editDistance };

const isLatin = (w: string) => /^[a-z]+$/.test(w);
const allowed = typoAllowance;

// ---------- vocabulary ----------

interface Entry {
  words: string[];
  canon: string[];
  kind: string;
  value: string;
}
const entries: Entry[] = [];
const add = (phrase: string, kind: string, value: string) => {
  const words = tokensOf(phrase);
  if (words.length) entries.push({ words, canon: words.map(canon), kind, value });
};
for (const [dish, aliases] of Object.entries(pack.dishes)) {
  for (const a of [dish, ...aliases]) add(a, "dish", dish);
}
for (const w of Object.keys(pack.ambiguous_dish_words)) add(w, "ambiguous_dish", w);
for (const [v, ws] of Object.entries(pack.dish_variants)) for (const w of ws) add(w, "variant", v);
for (const [c, ws] of Object.entries(pack.cuisines)) for (const w of ws) add(w, "cuisine", c);
for (const [i, ws] of Object.entries(pack.intents)) for (const w of ws) add(w, "intent", i);
for (const w of Object.keys(pack.ambiguous_intents)) add(w, "ambiguous_intent", w);
for (const [m, v] of Object.entries(pack.quantity.multipliers)) add(m, "multiplier", String(v));
for (const w of pack.quantity.markers) add(w, "marker", w);
for (const w of pack.quantity.people) add(w, "people", w);
for (const w of pack.filters.spice_up) add(w, "spice", "up");
for (const w of pack.filters.spice_down) add(w, "spice", "down");
for (const w of pack.filters.price_down) add(w, "price", "down");
for (const w of pack.filters.speed) add(w, "speed", "true");
for (const w of pack.filters.rating) add(w, "sort", "rating");
for (const [m, v] of Object.entries(pack.moods)) for (const w of v.words) add(w, "mood", m);
for (const [d, ws] of Object.entries(pack.diet_words)) for (const w of ws) add(w, "diet", d);
for (const w of pack.fillers) add(w, "filler", w);
for (const w of pack.negations) add(w, "negation", w);

const NUMBER_WORDS = pack.quantity.number_words;
const ORDINAL_LIKE = new Set([
  "pehla",
  "pehli",
  "doosra",
  "dusra",
  "doosri",
  "teesra",
  "teesri",
  "chautha",
  "paanchwa",
  "last",
  "aakhri",
]);
/**
 * Everyday English words: real words, not typos. Seen in evals: "that" was
 * typo-matched to "chaat" and became cuisine Street Food.
 */
const COMMON_WORDS = (
  "that this than then them they their there these those what when where which while with " +
  "without from have want some something anything everything nothing your yours about after " +
  "before also just like make more less very will would could should into only over under " +
  "please thanks good nice food meal dinner lunch them were been being does done here whatever " +
  "recommend arrives arrive minutes office people today tonight"
).split(" ");

/** Words every list knows exactly: never fuzzy-matched into something else. */
const KNOWN = new Set<string>([
  ...COMMON_WORDS,
  ...entries.flatMap((e) => e.words),
  ...Object.keys(NUMBER_WORDS),
  ...ORDINAL_LIKE,
  ...pack.reply_language_markers.hinglish,
]);

/** Fixed-value phrases and N-patterns from the pack ("aadhe ghante mein (30)", "N tak"). */
function patterns(list: readonly string[]) {
  const fixed: { words: string[]; value: number }[] = [];
  const res: RegExp[] = [];
  for (const p of list) {
    const m = /^(.*)\((\d+)\)\s*$/.exec(p);
    if (m) fixed.push({ words: tokensOf(m[1]!), value: Number(m[2]) });
    else if (/\bN\b/.test(p)) {
      const body = tokensOf(p.replace(/₹/g, ""))
        .map((w) => (w === "n" ? "₹?(\\d{1,5})" : w))
        .join(" ");
      res.push(new RegExp(`(?:^| )${body}(?= |$)`));
    }
  }
  return { fixed, res };
}
const PRICE = patterns([...pack.filters.price_cap_patterns, "upto N", "up to N", "N se neeche"]);
const ETA = patterns(pack.filters.eta_patterns);

// ---------- matching ----------

interface Hit extends Span {
  start: number;
  end: number;
}

function wordMatches(token: string, e: string, ec: string): { ok: boolean; fuzzy: boolean } {
  if (token === e || canon(token) === ec) return { ok: true, fuzzy: false };
  if (!isLatin(token) || !isLatin(e) || KNOWN.has(token)) return { ok: false, fuzzy: false };
  const n = Math.min(allowed(e.length), allowed(token.length));
  if (n === 0) return { ok: false, fuzzy: false };
  return { ok: editDistance(canon(token), ec) <= n, fuzzy: true };
}

/** Longest-first, non-overlapping matches of one category (or several) in the tokens. */
function scan(tokens: readonly string[], kinds: readonly string[]): Hit[] {
  const pool = entries.filter((e) => kinds.includes(e.kind));
  const maxLen = Math.max(1, ...pool.map((e) => e.words.length));
  const hits: Hit[] = [];
  let i = 0;
  while (i < tokens.length) {
    let best: Hit | null = null;
    for (let len = Math.min(maxLen, tokens.length - i); len >= 1 && !best; len--) {
      const slice = tokens.slice(i, i + len);
      // Exact matches beat fuzzy ones of the same length.
      let fuzzyHit: Hit | null = null;
      for (const e of pool) {
        if (e.words.length !== len) continue;
        let fuzzy = false;
        let ok = true;
        for (let k = 0; k < len && ok; k++) {
          const r = wordMatches(slice[k]!, e.words[k]!, e.canon[k]!);
          ok = r.ok;
          fuzzy ||= r.fuzzy;
        }
        if (!ok) continue;
        const hit = {
          start: i,
          end: i + len,
          text: slice.join(" "),
          kind: e.kind,
          value: e.value,
          fuzzy,
        };
        if (!fuzzy) {
          best = hit;
          break;
        }
        fuzzyHit ??= hit;
      }
      best ??= fuzzyHit;
    }
    if (best) {
      hits.push(best);
      i = best.end;
    } else i++;
  }
  return hits;
}

const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) =>
  a.start < b.end && b.start < a.end;

const NEGATIONS = new Set(pack.negations.flatMap((n) => tokensOf(n)));
const NONVEG_WORDS = new Set(pack.diet_words.nonveg.flatMap((w) => tokensOf(w)));
const STRICTNESS = { veg: 1, eggetarian: 1, jain: 2 } as const;
const WEAK_ORDER = new Set(["chahiye", "chaiye", "chahie", "khana hai", "khaana hai", "चाहिए"]);
const INTENT_PRIORITY: Intent[] = [
  "track",
  "cancel_order",
  "clear_cart",
  "view_cart",
  "repeat_usual",
  "remove_item",
  "swap_item",
  "more_options",
];
/** Dishes a generic word names: "dosa" → Masala Dosa, Mysore Masala Dosa. */
function dishesNamed(word: string): string[] {
  const w = word.toLowerCase();
  return Object.keys(pack.dishes).filter((d) => d.toLowerCase().includes(w));
}

/** An "A or B?" question in Genie's previous message. */
export function isEitherOr(text: string | undefined): boolean {
  if (!text) return false;
  const q = text
    .split(/(?<=[?।])/)
    .filter((s) => s.includes("?"))
    .at(-1);
  return !!q && /\b(or|ya|either|yaa|athva)\b/i.test(q);
}

export interface UnderstandOptions {
  /** Genie's previous reply (for "yes" to an either/or question). */
  previousAssistant?: string;
  /** The profile diet, to tell a conflict from a request. */
  profileDiet?: string;
}

export function understand(text: string, opts: UnderstandOptions = {}): Understanding {
  const all = tokensOf(text);
  const fillers = scan(all, ["filler"]);
  // Drop multi-word fillers ("ek kaam karo") so "ek" isn't read as a quantity.
  const dropped = new Set(
    fillers.filter((f) => f.end - f.start > 1).flatMap((f) => range(f.start, f.end)),
  );
  const tokens = all.filter((_, i) => !dropped.has(i));
  const joined = tokens.join(" ");

  const u: Understanding = {
    intent: null,
    dishes: [],
    dishesAny: [],
    allergensAdded: requestAllergens([text]),
    language: messageLanguage(text),
    confidence: 0,
    spans: [],
  };
  const spans: Hit[] = [];
  const negatedAt = (h: { start: number; end: number }) =>
    NEGATIONS.has(tokens[h.end] ?? "") ||
    NEGATIONS.has(tokens[h.start - 1] ?? "") ||
    tokens[h.end] === "mat" ||
    tokens[h.end + 1] === "nahi";

  // Yes to an either/or question is not a choice.
  if (isAffirmative(text) && isEitherOr(opts.previousAssistant)) {
    u.ambiguous = "yes_to_either_or";
    u.askOneQuestion = true;
    return finish(u, spans, tokens);
  }

  // Picks ("doosra wala", "last wala de do").
  const pick = parsePickNumber(text);
  if (pick !== null && !Object.keys(NUMBER_WORDS).some((w) => joined === w)) {
    u.pick = pick === Number.POSITIVE_INFINITY ? "last" : pick;
  }

  // Dishes (aliases and generic words), longest first; "dal do" is a verb.
  const dishHits = scan(tokens, ["dish", "ambiguous_dish"]).filter((h) => {
    if (h.value === "Dal Makhani" && /^d(a|aa)l$/.test(h.text)) {
      return !["do", "de", "dena"].includes(tokens[h.end] ?? "");
    }
    return !negatedAt(h);
  });
  for (const h of dishHits) {
    spans.push(h);
    const named = h.kind === "ambiguous_dish" || isGeneric(h.text) ? dishesNamed(h.text) : [];
    if (named.length > 1) {
      u.ambiguous ??= h.text;
      u.dishesAny.push(...named.filter((d) => !u.dishesAny.includes(d)));
    } else {
      const dish = named[0] ?? h.value;
      if (!u.dishes.includes(dish)) u.dishes.push(dish);
    }
  }

  // Variants only right next to a dish ("bada wala vada pav", "combo mein chole bhature").
  for (const h of scan(tokens, ["variant"])) {
    const near = dishHits.some((d) =>
      h.end <= d.start ? d.start - h.end <= 2 : h.start - d.end <= 1,
    );
    if (near) {
      u.variant = h.value;
      spans.push(h);
    }
  }

  // Price cap and time limit (before quantities, so "200 tak" isn't a count).
  const numberUsed = new Set<number>();
  const capMatch = matchPattern(joined, PRICE);
  if (capMatch !== null) u.priceCap = capMatch;
  const etaMatch = matchPattern(joined, ETA);
  if (etaMatch !== null) u.maxEta = etaMatch;
  if (u.priceCap !== undefined) markNumber(tokens, u.priceCap, numberUsed);
  if (u.maxEta !== undefined) markNumber(tokens, u.maxEta, numberUsed);

  // Party size: "hum 4 log hain", "for 3 people", "teen logon ke liye".
  const people = scan(tokens, ["people"]);
  for (const p of people) {
    const n = numberAt(tokens, p.start - 1);
    if (n && n >= 2) {
      u.partySize = n;
      u.askOneQuestion = true;
      numberUsed.add(p.start - 1);
    }
  }

  // Quantity changes and multipliers.
  for (const h of scan(tokens, ["multiplier"])) {
    spans.push(h);
    if (h.value === "+1") u.quantityDelta = 1;
    else if (h.value === "-1") u.quantityDelta = -1;
    else u.quantitySet = Number(h.value);
  }
  const makeIt = /(?:^| )make it (\S+)(?: |$)/.exec(joined);
  const karDo = /(?:^| )(\S+) (?:kar do|kar de|kar dena|karo)(?: |$)/.exec(joined);
  for (const m of [makeIt, karDo]) {
    const n = m ? numberWord(m[1]!) : null;
    if (n) u.quantitySet = n;
  }
  // A quantity for a dish: a number next to a marker, or right before a dish.
  const markers = scan(tokens, ["marker"]);
  tokens.forEach((_, i) => {
    if (numberUsed.has(i) || u.quantitySet !== undefined) return;
    const n = numberAt(tokens, i);
    if (n === null) return;
    const beforeMarker = markers.some((m) => m.start === i + 1);
    const beforeDish = dishHits.some(
      (d) => d.start === i + 1 || (d.start === i + 2 && markers.some((m) => m.start === i + 1)),
    );
    if (beforeMarker || beforeDish) u.quantity = n;
  });
  if (
    (u.quantitySet !== undefined || u.quantityDelta !== undefined) &&
    u.dishes.length === 0 &&
    u.dishesAny.length === 0
  ) {
    u.target = "last_discussed";
  }

  // Filters, moods, cuisine.
  const filterHits = scan(tokens, ["spice", "price", "speed", "sort"]);
  for (const h of filterHits) {
    if (dishHits.some((d) => overlaps(d, h))) continue;
    spans.push(h);
    if (h.kind === "spice") u.spice = h.value as Spice;
    if (h.kind === "price") u.price = "down";
    if (h.kind === "speed") u.speed = true;
    if (h.kind === "sort") u.sort = "rating";
  }
  for (const h of scan(tokens, ["mood"])) {
    if (dishHits.some((d) => overlaps(d, h))) continue;
    u.mood ??= h.value;
    spans.push(h);
  }
  for (const h of scan(tokens, ["cuisine"])) {
    if (dishHits.some((d) => overlaps(d, h))) continue;
    u.cuisine ??= h.value;
    spans.push(h);
  }

  // Diet: request words only ever make it stricter; a non-veg wish from a veg
  // profile is a conflict to explain, never a relaxation.
  for (const h of scan(tokens, ["diet"])) {
    if (negatedAt(h) && h.value === "nonveg") continue;
    if (h.value === "nonveg") {
      if (["veg", "jain", "eggetarian"].includes(opts.profileDiet ?? "")) {
        const eggOk = opts.profileDiet === "eggetarian" && h.text === "anda";
        if (!eggOk) {
          u.dietConflict = true;
          u.offerVegAlternative = true;
        }
      }
      continue;
    }
    if (dishHits.some((d) => overlaps(d, h))) continue;
    const want = h.value as keyof typeof STRICTNESS;
    if (!u.dietStricter || STRICTNESS[want] > STRICTNESS[u.dietStricter]) u.dietStricter = want;
    spans.push(h);
  }
  if (
    !u.dietConflict &&
    ["veg", "jain"].includes(opts.profileDiet ?? "") &&
    dishHits.some((d) => d.text.split(" ").some((w) => NONVEG_WORDS.has(w)))
  ) {
    u.dietConflict = true;
    u.offerVegAlternative = true;
  }

  // Intent.
  const intentHits = scan(tokens, ["intent", "ambiguous_intent"]);
  spans.push(...intentHits);
  const ambiguousIntent = intentHits.find((h) => h.kind === "ambiguous_intent");
  const found = new Set(intentHits.filter((h) => h.kind === "intent").map((h) => h.value));
  const strongOrder = intentHits.some(
    (h) => h.value === "order_now" && !WEAK_ORDER.has(h.text) && h.kind === "intent",
  );
  const trailingDo = tokens.at(-1) === "do" && dishHits.length > 0;
  if (ambiguousIntent && found.size === 0) {
    u.ambiguous = ambiguousIntent.value;
    u.askOneQuestion = true;
  }
  u.intent =
    INTENT_PRIORITY.find((i) => found.has(i)) ??
    (u.price === "down" && dishHits.length === 0 ? "more_options" : null) ??
    (found.has("browse") ? "browse" : null) ??
    (dishHits.length > 0 || strongOrder || trailingDo ? "order_now" : null) ??
    (u.mood ||
    u.cuisine ||
    u.spice ||
    u.priceCap ||
    u.maxEta ||
    u.partySize ||
    found.has("order_now")
      ? "browse"
      : null);
  if (u.intent === "remove_item" && u.dishes.length === 0) u.target = "last_discussed";
  if (u.intent === "browse" && u.mood === "heavy" && !u.cuisine && !u.spice && !u.priceCap) {
    u.askOneQuestion = true;
  }
  if (u.dishesAny.length > 1 || (u.intent === "order_now" && u.dishes.length === 0)) {
    u.needsChoice = true;
  }
  if (u.pick !== undefined && u.intent === "order_now" && dishHits.length === 0) u.intent = null;
  return finish(u, spans, tokens);
}

const GENERIC = new Set(Object.keys(pack.ambiguous_dish_words));
const isGeneric = (t: string) => GENERIC.has(t);

function finish(u: Understanding, spans: Hit[], tokens: string[]): Understanding {
  const covered = new Set(spans.flatMap((s) => range(s.start, s.end)));
  const meaningful = tokens.filter((t) => t.length > 2 || /\d/.test(t)).length || 1;
  u.confidence = Math.min(1, covered.size / meaningful);
  u.spans = spans.map(({ text, kind, value, fuzzy }) => ({ text, kind, value, fuzzy }));
  return u;
}

const range = (a: number, b: number) => Array.from({ length: b - a }, (_, i) => a + i);

function numberWord(w: string): number | null {
  if (/^\d{1,2}$/.test(w)) return Number(w);
  return NUMBER_WORDS[w] ?? null;
}
const numberAt = (tokens: readonly string[], i: number) =>
  i >= 0 && i < tokens.length ? numberWord(tokens[i]!) : null;

function markNumber(tokens: readonly string[], value: number, used: Set<number>) {
  tokens.forEach((t, i) => {
    if (t.replace("₹", "") === String(value)) used.add(i);
  });
}

function matchPattern(joined: string, p: ReturnType<typeof patterns>): number | null {
  for (const f of p.fixed) {
    if (` ${joined} `.includes(` ${f.words.join(" ")} `)) return f.value;
  }
  for (const re of p.res) {
    const m = re.exec(joined);
    if (m) return Number(m[1]);
  }
  return null;
}

/** The short note for the model: what code understood, in plain words. */
export function understandingNote(u: Understanding): string | null {
  const parts: string[] = [];
  if (u.intent) parts.push(u.intent);
  if (u.dishes.length) parts.push(`dish ${u.dishes.join(" + ")}`);
  if (u.dishesAny.length) parts.push(`could be ${u.dishesAny.join(" / ")}`);
  if (u.variant) parts.push(`size/style ${u.variant}`);
  if (u.quantity !== undefined) parts.push(`quantity ${u.quantity}`);
  else if (u.dishes.length) parts.push("no quantity given");
  if (u.quantitySet !== undefined) parts.push(`set quantity to ${u.quantitySet}`);
  if (u.quantityDelta !== undefined)
    parts.push(`quantity ${u.quantityDelta > 0 ? "+" : ""}${u.quantityDelta}`);
  if (u.pick !== undefined) parts.push(`picks option ${u.pick}`);
  if (u.spice) parts.push(u.spice === "up" ? "wants spicy" : "wants mild");
  if (u.price) parts.push("wants cheaper");
  if (u.speed) parts.push("wants it fast");
  if (u.sort) parts.push("best rated first");
  if (u.mood) parts.push(`mood ${u.mood}`);
  if (u.cuisine) parts.push(`cuisine ${u.cuisine}`);
  if (u.allergensAdded.length) parts.push(`allergens added: ${u.allergensAdded.join(", ")}`);
  if (u.dietStricter) parts.push(`only ${u.dietStricter} this time`);
  if (u.dietConflict)
    parts.push("asks for something outside their diet: say so and offer a veg option");
  if (u.partySize)
    parts.push(`${u.partySize} people: ask how many of each, never multiply silently`);
  if (u.ambiguous === "yes_to_either_or") {
    parts.push("a bare yes to your either/or question: ask which one, naming both");
  } else if (u.ambiguous) {
    parts.push(`"${u.ambiguous}" is ambiguous: ask one short question naming the options`);
  }
  if (parts.length === 0) return null;
  return `Understood (from code): ${parts.join(" · ")}.`;
}
