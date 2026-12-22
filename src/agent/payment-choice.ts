import { affirmPhraseAt, hasNegation, normalizeWords } from "./affirm";

/**
 * "cod karna", "haan, cash on delivery", "upi se": a reply to "Shall I place it?"
 * that names how to pay. Deterministic and strict, like isAffirmative: the whole
 * message must be one payment method plus yes words, connectors and fillers.
 * A negation, a question mark, another request ("cod, aur ek add karo"), or both
 * methods at once → null. Used by the place_order gate: COD can confirm, ONLINE never
 * places an order in chat (it goes to web checkout).
 */
export type PaymentChoice = "COD" | "ONLINE";

const METHODS: readonly [PaymentChoice, string[]][] = (
  [
    ["COD", "cash on delivery"],
    ["COD", "pay on delivery"],
    ["COD", "delivery pe pay"],
    ["COD", "delivery par pay"],
    ["COD", "delivery pe"],
    ["COD", "cod"],
    ["COD", "cash"],
    ["COD", "nakad"],
    ["ONLINE", "pay online"],
    ["ONLINE", "online pay"],
    ["ONLINE", "online"],
    ["ONLINE", "upi"],
    ["ONLINE", "card"],
  ] as const
)
  .map(([m, p]) => [m, p.split(" ")] as [PaymentChoice, string[]])
  .sort((a, b) => b[1].length - a[1].length);

/** Words that only connect the method to a verb: "cod se", "cash dunga", "online karna". */
const CONNECTORS = new Set([
  "karna",
  "karo",
  "karenge",
  "karunga",
  "karungi",
  "se",
  "pe",
  "par",
  "mein",
  "me",
  "dunga",
  "dungi",
  "denge",
  "pay",
  "payment",
  "mode",
  "by",
  "via",
  "with",
  "through",
  "wala",
  "bhai",
  "yaar",
  "boss",
]);

const MAX_LENGTH = 60;

export function parsePaymentChoice(text: string): PaymentChoice | null {
  const raw = text.trim();
  if (!raw || raw.length > MAX_LENGTH || raw.includes("?")) return null;
  const words = normalizeWords(raw);
  if (words.length === 0 || hasNegation(words)) return null;

  const found = new Set<PaymentChoice>();
  let i = 0;
  while (i < words.length) {
    const method = METHODS.find(([, p]) => p.every((w, k) => words[i + k] === w));
    if (method) {
      found.add(method[0]);
      i += method[1].length;
      continue;
    }
    const yes = affirmPhraseAt(words, i);
    if (yes) {
      i += yes;
      continue;
    }
    if (CONNECTORS.has(words[i]!)) {
      i++;
      continue;
    }
    return null; // anything else is another request, or unclear
  }
  return found.size === 1 ? [...found][0]! : null;
}
