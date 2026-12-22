/**
 * Deterministic "did the user just say yes?" check used by the place_order gate.
 *
 * Deliberately small and strict: the whole message must consist of known
 * affirmative phrases (plus politeness fillers). Anything else, such as "yes but
 * make it two", a question, or a negation, is NOT a confirmation. A false
 * "no" only costs the user one more "yes"; a false "yes" places an order.
 */

// Multi-word phrases first so the longest match wins.
const PHRASES: readonly string[][] = [
  "place the order",
  "place my order",
  "place order",
  "place it",
  "order it",
  "order kar do",
  "kar do",
  "kardo",
  "go ahead",
  "do it",
  "i confirm",
  "theek hai",
  "thik hai",
  "haan ji",
  "bilkul",
  "ji haan",
  "thank you",
  "yes",
  "y",
  "yeah",
  "yep",
  "yup",
  "ya",
  "ok",
  "okay",
  "okk",
  "sure",
  "confirm",
  "confirmed",
  "haan",
  "haa",
  "han",
  "ha",
  "ji",
  "please",
  "pls",
  "thanks",
]
  .map((p) => p.split(" "))
  .sort((a, b) => b.length - a.length);

/**
 * Negation and hesitation words, English and Hinglish. Checked FIRST: any of
 * them makes the message a "no", whatever else it says ("haan, ruko" → no).
 * "na" is included on purpose: "kar do na" is usually a nudge, but it is
 * ambiguous, and ambiguity must not place an order.
 */
const NEGATIONS = new Set([
  "no",
  "nope",
  "not",
  "dont",
  "don't",
  "never",
  "cancel",
  "stop",
  "wait",
  "hold",
  "nahi",
  "nahin",
  "nai",
  "na",
  "mat",
  "ruko",
  "ruk",
  "rukiye",
  "mana",
]);

/** Words that only pad a confirmation; a message made only of these is not a yes. */
const FILLERS = new Set(["please", "pls", "thanks", "thank", "you", "ji"]);

const MAX_LENGTH = 60;

/** Lower-cased words, punctuation removed (apostrophes kept). */
export function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s']/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
}

export const hasNegation = (words: readonly string[]) => words.some((w) => NEGATIONS.has(w));

/** Length of the yes phrase (or filler) starting at words[i], or 0. */
export function affirmPhraseAt(words: readonly string[], i: number): number {
  return PHRASES.find((p) => p.every((w, k) => words[i + k] === w))?.length ?? 0;
}

export function isAffirmative(text: string): boolean {
  const raw = text.trim();
  if (!raw || raw.length > MAX_LENGTH || raw.includes("?")) return false;

  const words = normalizeWords(raw);
  if (words.length === 0) return false;
  if (hasNegation(words)) return false;

  let i = 0;
  let sawYes = false;
  while (i < words.length) {
    const match = PHRASES.find((p) => p.every((w, k) => words[i + k] === w));
    if (!match) return false;
    if (!match.every((w) => FILLERS.has(w))) sawYes = true;
    i += match.length;
  }
  return sawYes;
}
