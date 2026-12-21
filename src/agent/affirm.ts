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

/** Words that only pad a confirmation; a message made only of these is not a yes. */
const FILLERS = new Set(["please", "pls", "thanks", "thank", "you", "ji"]);

const MAX_LENGTH = 60;

export function isAffirmative(text: string): boolean {
  const raw = text.trim();
  if (!raw || raw.length > MAX_LENGTH || raw.includes("?")) return false;

  const words = raw
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s']/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return false;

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
