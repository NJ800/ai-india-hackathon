import type { ToolSet, UIMessage } from "ai";
import { resolveReference } from "./context";
import type { ReplyLanguage } from "./language";

/**
 * How the user is talking right now, read in code (brief 2 §2 "read the room").
 * It only changes tone notes for the model; it never changes what may be ordered.
 */
export type Tone = "asks_if_human" | "frustrated" | "thanks" | "small_talk";

const ASKS_HUMAN =
  /\b(are|r) (you|u) (a )?(human|real|real person|person|bot|robot|an? ai|ai)\b|\b(tum|aap|tu) (insaan|insan|bot|robot|asli|real)\b|\binsaan ho\b|\bbot ho\b|\bhuman ho\b|\breal person\b|\bkoi insaan\b/i;
const FRUSTRATED =
  /\b(useless|bekaar|bekar|bakwas|kya bakwas|wtf|ugh|seriously|not working|kaam nahi kar|pagal|kitni baar|how many times|i said|i told you|maine (bola|kaha) tha|kya hai ye|kya hai yeh|ye kya hai|annoying|irritat|frustrat|faltu)\b/i;
const THANKS = /^\W*(thanks?|thank (you|u)|thanku|thx|shukriya|dhanyavaad|dhanyawad)\b/i;
const SMALL_TALK =
  /^\W*(hi|hello|hey|namaste|yo)?\W*(how are (you|u)|kaise ho|kaisa hai|kaisi ho|kya haal|kya chal raha|sup|what'?s up)\b|^\W*(hi|hello|hey|namaste|hii+)\W*$/i;

/** The tone of one user message, or null for an ordinary request. */
export function toneOf(text: string): Tone | null {
  if (ASKS_HUMAN.test(text)) return "asks_if_human";
  if (FRUSTRATED.test(text)) return "frustrated";
  if (THANKS.test(text)) return "thanks";
  if (SMALL_TALK.test(text)) return "small_talk";
  return null;
}

const ACK_HINT: Record<ReplyLanguage, string> = {
  english: "Got it, Sure, Nice choice, Ah, fair, On it",
  hinglish: "Achha, Theek hai, Bilkul, Haan ji, Samjha, Ho gaya, Arre wah",
  hindi: "अच्छा, ठीक है, बिल्कुल, हाँ जी, समझ गया",
};

/** The tone note for this turn, in plain words for the model. */
export function toneNote(tone: Tone | null, lastOpener: string | null = null): string | null {
  // Already apologised last time: one apology per problem, and never the same opener twice.
  if (tone === "frustrated" && lastOpener && /^(maaf|sorry|apolog|my bad)/.test(lastOpener)) {
    return 'The user is still frustrated and your last reply already apologised. Don\'t apologise again: open differently ("Samajh gaya" / "Got it"), no emoji, and give the single clearest next step.';
  }
  switch (tone) {
    case "asks_if_human":
      return "The user asks whether you are human. Say plainly, in their language, that you're Twiggy's AI assistant (not a person), then carry on with food in one short line.";
    case "frustrated":
      return 'The user is frustrated. Apologise once, briefly ("Sorry about that" / "Maaf karna"), no cheerfulness and no emoji, then give the single clearest next step. If something was blocked, say exactly why in one line.';
    case "thanks":
      return 'The user is thanking you. Reply short and warm (a few words), e.g. "Enjoy! Tracking pe nazar rakhta hoon." Don\'t start a new sales pitch.';
    case "small_talk":
      return "Small talk. Answer in a few words, then gently ask what they'd like to eat.";
    default:
      return null;
  }
}

/** Don't reuse the last openers; suggests ones that fit the language. */
export function openerNote(recent: readonly string[], language: ReplyLanguage): string | null {
  if (recent.length === 0) return null;
  return `Your last replies opened with: ${recent.map((o) => `"${o}"`).join(", ")}. Open this one differently (e.g. ${ACK_HINT[language]}), or with none when it reads better.`;
}

/** Restrictions the user states that our menus can't check (no sesame data). */
export function untrackedRestrictionNote(text: string): string | null {
  if (/\b(til|sesame|gingelly)\b/i.test(text)) {
    return "The user mentioned sesame (til). Our menus don't record sesame, so code can't filter it: say so plainly and don't promise any dish is sesame-free; suggest they check with the restaurant.";
  }
  return null;
}

const CART_EDITS = ["add_to_cart", "update_cart_item", "clear_cart"] as const;

/**
 * Turns where the user is asking, not choosing: the cart can't change until
 * they pick. Ambiguous replies, and "less spicy?" / "cheaper?" / "more options"
 * (seen live: asked "kam teekha wala hai?", the model swapped the cart at once).
 */
function holdFor(ref: ReturnType<typeof resolveReference>) {
  if (ref?.kind === "ambiguous") {
    const [a, b] = ref.options;
    return {
      code: "AMBIGUOUS_REFERENCE",
      message: `Not changed: the user's reply could mean ${a} or ${b}. Ask one short question naming both, and change the cart only after they choose.`,
      details: { options: [a, b] },
    };
  }
  if (ref?.kind === "spice" || ref?.kind === "cheaper" || ref?.kind === "more") {
    return {
      code: "ASK_BEFORE_CHANGING",
      message:
        "Not changed: the user asked what else there is, they didn't choose yet. Offer 1–3 options and ask which one; change the cart only after they pick.",
      details: {},
    };
  }
  return null;
}

/**
 * When code found the user's reply ambiguous ("wahi" after two dishes were
 * named), the cart can't change this turn: Genie must ask which one first.
 * Seen live: the model was told to ask, and swapped to the first option anyway.
 */
export function withAmbiguityHold(tools: ToolSet, messages: readonly UIMessage[]): ToolSet {
  const ref = resolveReference(messages);
  const hold = holdFor(ref);
  if (!hold) return tools;
  const out: ToolSet = { ...tools };
  for (const name of CART_EDITS) {
    const t = tools[name];
    if (!t?.execute) continue;
    out[name] = {
      ...t,
      execute: async () => ({
        isError: true,
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(hold),
          },
        ],
      }),
    } as typeof t;
  }
  return out;
}

const SPICY = new Set([
  "spicy",
  "spice",
  "hot",
  "teekha",
  "tikha",
  "teekhi",
  "mirchi",
  "masaledar",
  "chatpata",
]);
const MILD = new Set(["mild", "light", "halka", "kam", "less", "not", "non", "no"]);
const FILLER = new Set([
  "food",
  "khana",
  "dish",
  "dishes",
  "something",
  "kuch",
  "options",
  "option",
  "very",
  "bahut",
  "thoda",
]);

/**
 * A search whose free text is only a taste word ("spicy", "mild") matches no
 * dish name: turn it into the structured filter instead (seen live: query
 * "spicy" found one closed restaurant). Names are left untouched.
 */
export function cleanSearchInput(input: Record<string, unknown>): Record<string, unknown> {
  const out = { ...input };
  for (const key of ["query", "dish_query"] as const) {
    const v = out[key];
    if (typeof v !== "string") continue;
    const words = v
      .toLowerCase()
      .split(/[^\p{L}]+/u)
      .filter(Boolean);
    if (words.length === 0 || !words.every((w) => SPICY.has(w) || MILD.has(w) || FILLER.has(w)))
      continue;
    const mild = words.some((w) => MILD.has(w));
    const spicy = words.some((w) => SPICY.has(w));
    if (spicy && !mild && out.spice_min === undefined) out.spice_min = 3;
    if (mild && out.spice_max === undefined) out.spice_max = 1;
    delete out[key];
  }
  return out;
}

export function withSearchCleanup(tools: ToolSet): ToolSet {
  const t = tools.search_restaurants;
  if (!t?.execute) return tools;
  const exec = t.execute.bind(t);
  return {
    ...tools,
    search_restaurants: {
      ...t,
      execute: (input: Record<string, unknown>, opts: Parameters<typeof exec>[1]) =>
        exec(cleanSearchInput(input ?? {}), opts),
    } as typeof t,
  };
}
