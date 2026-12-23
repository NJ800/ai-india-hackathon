import type { ToolSet, UIMessage } from "ai";
import { isAffirmative } from "./affirm";
import { priceCart, rupees } from "@/server/services/pricing";
import { maxPriceForTotal } from "./context";
import { requestAllergens } from "./lexicon";
import type { ReplyLanguage } from "./language";
import { understand } from "./understand";

/**
 * Limits the user states in the chat ("200 ke andar", "30 min mein"), kept in
 * code for the whole conversation instead of only in the prompt (seen live: a
 * ₹305.60 chowmein previewed after "under ₹200", the cap forgotten).
 *
 * - Searches get the item-price filter computed from the user's FINAL total
 *   (₹20 delivery + 5% GST on top), so the model never sees or repeats an
 *   internal number like ₹171: it only ever talks about "under your ₹200".
 * - A summary over the user's own cap or time is not shown silently: Genie
 *   asks first ("Chowmein ₹305.60 ka padega, aapne ₹200 bola tha. Chalega?").
 *   This is a soft gate: a yes lets it through. Profile rules (diet, allergens,
 *   budget, ₹2,000) stay hard and server-enforced, unchanged.
 * - A quantity the user states ("10 paneer biryanis") is kept too. A summary with
 *   fewer portions is not shown: Genie must keep the number or ask (eval #5: the
 *   model cut 10 to 1 to fit the budget, so the ₹2,000 double confirmation never ran).
 */

export interface ConversationLimits {
  /** The user's own final-total cap in rupees, or null. */
  priceCap: number | null;
  /** Max delivery minutes the user asked for, or null. */
  maxEta: number | null;
  /** A total the user already accepted above their cap ("chalega"). */
  acceptedTotal: number | null;
  /**
   * The user raised the quantity themselves after stating the cap ("do kar do"):
   * they knowingly scaled the order, so a bigger total isn't asked about again
   * (searches stay filtered; profile budget and ₹2,000 still need their yes).
   */
  quantityRaised: boolean;
  /** Portions the user asked for ("10 paneer biryanis"), or null when not stated / waived. */
  statedQuantity: number | null;
}

const LIFT_PRICE =
  /\b(koi limit nahi|no limit|budget badha do|budget badhao|limit hata do|price doesn'?t matter|kitna bhi|jitna bhi|price ki chinta nahi)\b/i;
// Accepting a total over their own cap ("chalega", "theek hai", "fine").
const ACCEPT =
  /^\s*(chalega|chal jayega|chalta hai|theek hai|thik hai|fine|ok|okay|that'?s fine|no problem)\b/i;
// A yes to the "fewer portions than you asked for?" question.
const YES_START = /^\s*(yes|yeah|yep|sure|haan|han|ha)\b/i;
// "Just one": the user waives a number they stated earlier.
const JUST_ONE = /\b(just|only) one\b|\bek hi\b|\bsirf ek\b|\bsingle portion\b/i;
const LIFT_TIME = /\b(time koi baat nahi|koi jaldi nahi|no rush|take your time|der chalegi)\b/i;

const textOf = (m: UIMessage) =>
  m.parts
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join(" ");

interface ToolRefusal {
  code?: string;
  details?: { total_rupees?: number };
}

/** The first soft refusal with `code` in an assistant message, if any. */
function findRefusal(m: UIMessage | undefined, code: string): ToolRefusal | null {
  if (m?.role !== "assistant") return null;
  for (const part of m.parts) {
    const p = part as { output?: { isError?: boolean; content?: { text?: string }[] } };
    if (!p.output?.isError) continue;
    try {
      const j = JSON.parse(p.output.content?.[0]?.text ?? "") as ToolRefusal;
      if (j.code === code) return j;
    } catch {
      // not one of ours
    }
  }
  return null;
}

/** The total Genie asked about in a LIMIT_EXCEEDED refusal, if any. */
function askedTotal(m: UIMessage | undefined): number | null {
  const total = findRefusal(m, "LIMIT_EXCEEDED")?.details?.total_rupees;
  return typeof total === "number" ? total : null;
}

/** True when the user said yes / "chalega" to Genie's last question. */
const acceptsQuestion = (text: string) => isAffirmative(text) || ACCEPT.test(text);

/** Limits as they stand after these messages (latest statement wins). */
export function conversationLimits(messages: readonly UIMessage[]): ConversationLimits {
  const lim: ConversationLimits = {
    priceCap: null,
    maxEta: null,
    acceptedTotal: null,
    quantityRaised: false,
    statedQuantity: null,
  };
  messages.forEach((m, i) => {
    if (m.role !== "user") return;
    const text = textOf(m);
    const u = understand(text);
    if (LIFT_PRICE.test(text)) {
      lim.priceCap = null;
      lim.acceptedTotal = null;
    }
    if (u.priceCap != null) {
      lim.priceCap = u.priceCap;
      lim.acceptedTotal = null;
      lim.quantityRaised = false;
    } else if (
      lim.priceCap !== null &&
      ((u.quantitySet ?? 0) > 1 || (u.quantityDelta ?? 0) > 0 || (u.quantity ?? 0) > 1)
    ) {
      lim.quantityRaised = true;
    }
    if (LIFT_TIME.test(text)) lim.maxEta = null;
    if (u.maxEta != null) lim.maxEta = u.maxEta;

    // "Chalega" / yes right after Genie asked about going over the cap.
    const asked = askedTotal(messages[i - 1]);
    if (asked !== null && u.priceCap == null && acceptsQuestion(text)) lim.acceptedTotal = asked;

    lim.statedQuantity = nextStatedQuantity(lim.statedQuantity, text, u, messages[i - 1]);
  });
  return lim;
}

/** The quantity to hold the user to after this message of theirs. */
function nextStatedQuantity(
  current: number | null,
  text: string,
  u: ReturnType<typeof understand>,
  previous: UIMessage | undefined,
): number | null {
  const stated = u.quantitySet ?? u.quantity;
  if (stated !== undefined) return stated > 1 ? stated : null;
  if (JUST_ONE.test(text)) return null;
  // A yes to "you asked for 10, this has 1: is that OK?" accepts the smaller order.
  const yes = acceptsQuestion(text) || YES_START.test(text);
  if (findRefusal(previous, "QUANTITY_MISMATCH") && yes) return null;
  return current;
}

const inr = (n: number) => `₹${Number.isInteger(n) ? n : n.toFixed(2)}`;

/**
 * The question Genie must ask, in the user's language. `restaurant` names where the
 * priced dish is, so the number always points at something the user can find.
 */
export function overCapQuestion(
  language: ReplyLanguage,
  what: string,
  total: number,
  cap: number,
  met: readonly string[] = [],
  restaurant?: string,
): string {
  // The user's own restrictions this dish meets, e.g. "Veg Hakka Noodles (dairy-free ✓)".
  if (met.length) what = `${what} (${met.map((m) => `${m} ✓`).join(", ")})`;
  if (language === "hinglish") {
    const dish = restaurant ? `${restaurant} se ${what}` : what;
    return `${dish} ${inr(total)} ka padega, aapne ${inr(cap)} bola tha. Chalega, ya ${inr(cap)} ke andar kuch aur dikhaun?`;
  }
  if (language === "hindi") {
    const dish = restaurant ? `${restaurant} से ${what}` : what;
    return `${dish} ${inr(total)} का पड़ेगा, आपने ${inr(cap)} कहा था। चलेगा, या ${inr(cap)} के अंदर कुछ और दिखाऊँ?`;
  }
  const dish = restaurant ? `${what} from ${restaurant}` : what;
  return `${dish} comes to ${inr(total)}, and you said under ${inr(cap)}. Is that OK, or shall I find something under ${inr(cap)}?`;
}

const refusal = (
  message: string,
  details: Record<string, unknown>,
  code: "LIMIT_EXCEEDED" | "QUANTITY_MISMATCH" = "LIMIT_EXCEEDED",
) => ({
  isError: true,
  content: [{ type: "text" as const, text: JSON.stringify({ code, message, details }) }],
});

interface SearchResult {
  isError?: boolean;
  content?: unknown;
  structuredContent?: {
    restaurants?: {
      name?: string;
      matching_dishes?: { name: string; price_rupees: number }[];
    }[];
  } & Record<string, unknown>;
}

interface PreviewData {
  total_rupees?: number;
  eta_min?: number;
  items?: { name: string; quantity?: number }[];
}

/** Portions in a summary (2 dosa + 3 idli = 5), or null if the summary doesn't say. */
function portions(d: PreviewData): number | null {
  const items = d.items ?? [];
  if (items.length === 0 || items.some((item) => typeof item.quantity !== "number")) return null;
  return items.reduce((sum, item) => sum + item.quantity!, 0);
}

/** Wraps search / preview with the user's own limits (see the file comment). */
export function withConversationLimits(
  tools: ToolSet,
  messages: readonly UIMessage[],
  language: ReplyLanguage,
): ToolSet {
  const lim = conversationLimits(messages);
  if (lim.priceCap === null && lim.maxEta === null && lim.statedQuantity === null) return tools;
  const out: ToolSet = { ...tools };
  // Allergens the user asked to avoid in the chat: every result already excludes them.
  const met = requestAllergens(messages.filter((m) => m.role === "user").map(textOf)).map(
    (a) => `${a}-free`,
  );

  const search = tools.search_restaurants;
  if (search?.execute) {
    const exec = search.execute.bind(search);
    out.search_restaurants = {
      ...search,
      execute: async (input: Record<string, unknown>, options: Parameters<typeof exec>[1]) => {
        const f = { ...input };
        let capped = false;
        if (lim.priceCap !== null && lim.acceptedTotal === null) {
          const cap = maxPriceForTotal(lim.priceCap);
          if (typeof f.max_price !== "number" || f.max_price > cap) {
            f.max_price = cap;
            capped = true;
          }
        }
        if (
          lim.maxEta !== null &&
          (typeof f.max_eta_min !== "number" || f.max_eta_min > lim.maxEta)
        ) {
          f.max_eta_min = lim.maxEta;
        }
        const res = (await exec(f, options)) as SearchResult;
        // A dish the user NAMED is never hidden by their cap: if nothing fits, show
        // what it costs and make the model ask (live bug: ₹305.60 previewed silently).
        const named = typeof input.dish_query === "string" && input.dish_query.trim() !== "";
        if (
          !capped ||
          !named ||
          res?.isError ||
          (res?.structuredContent?.restaurants?.length ?? 0) > 0
        ) {
          return res;
        }
        const wide = (await exec({ ...f, max_price: undefined }, options)) as SearchResult;
        const data = wide?.isError ? undefined : wide?.structuredContent;
        const prices = (data?.restaurants ?? []).flatMap((r) =>
          (r.matching_dishes ?? []).map((d) => ({
            name: d.name,
            price: d.price_rupees,
            restaurant: r.name,
          })),
        );
        const cheapest = prices.sort((a, b) => a.price - b.price)[0];
        if (!data || !cheapest) return res;
        const total = rupees(
          priceCart([{ pricePaise: Math.round(cheapest.price * 100), quantity: 1 }]).totalPaise,
        );
        const what = cheapest.name.replace(/\s*\([^)]*\)/g, "");
        const ask = overCapQuestion(language, what, total, lim.priceCap!, met, cheapest.restaurant);
        const annotated = {
          ...data,
          over_user_limit: {
            user_limit_rupees: lim.priceCap,
            cheapest_total_rupees: total,
            note: `Nothing matching is under the user's ₹${lim.priceCap}; these are all over it. Don't add or preview yet. Ask this, in their language: "${ask}"`,
          },
        };
        return {
          ...wide,
          structuredContent: annotated,
          content: [{ type: "text", text: JSON.stringify(annotated) }],
        };
      },
    } as typeof search;
  }

  const preview = tools.preview_order;
  if (preview?.execute) {
    const exec = preview.execute.bind(preview);
    out.preview_order = {
      ...preview,
      execute: async (input: unknown, options: Parameters<typeof exec>[1]) => {
        const res = (await exec(input as never, options)) as {
          isError?: boolean;
          structuredContent?: PreviewData;
        };
        const d = res?.isError ? undefined : res?.structuredContent;
        if (!d || typeof d.total_rupees !== "number") return res;

        const got = portions(d);
        if (lim.statedQuantity !== null && got !== null && got < lim.statedQuantity) {
          return refusal(
            `Not shown: the user asked for ${lim.statedQuantity} portions and this order has ${got}. Never reduce the quantity to fit a budget: the budget and ₹2,000 confirmations will ask the user themselves. Set the quantity to ${lim.statedQuantity} and preview again, or ask the user whether ${got} is enough.`,
            { stated_quantity: lim.statedQuantity, cart_quantity: got },
            "QUANTITY_MISMATCH",
          );
        }

        const what = d.items?.[0]?.name.replace(/\s*\([^)]*\)\s*$/g, "") ?? "This order";
        const overPrice =
          lim.priceCap !== null &&
          d.total_rupees > lim.priceCap &&
          !lim.quantityRaised &&
          !(lim.acceptedTotal !== null && d.total_rupees <= lim.acceptedTotal);
        if (overPrice) {
          const ask = overCapQuestion(language, what, d.total_rupees, lim.priceCap!, met);
          return refusal(
            `Not shown: the total ₹${d.total_rupees} is over the user's own limit of ₹${lim.priceCap}. Do not call preview_order again in this turn. Ask exactly this, in their language: "${ask}"`,
            { total_rupees: d.total_rupees, user_limit_rupees: lim.priceCap },
          );
        }
        if (lim.maxEta !== null && typeof d.eta_min === "number" && d.eta_min > lim.maxEta) {
          return refusal(
            `Not shown: delivery takes about ${d.eta_min} min, over the user's ${lim.maxEta} min. Do not call preview_order again in this turn. Tell them and ask if that's OK, or offer something faster.`,
            { total_rupees: d.total_rupees, eta_min: d.eta_min, user_limit_min: lim.maxEta },
          );
        }
        return res;
      },
    } as typeof preview;
  }
  return out;
}

/** A one-line note so the model talks in the user's terms. */
export function limitsNote(lim: ConversationLimits): string | null {
  const parts: string[] = [];
  if (lim.priceCap !== null) {
    parts.push(
      lim.acceptedTotal !== null
        ? `the user said under ₹${lim.priceCap} but accepted ₹${lim.acceptedTotal}`
        : lim.quantityRaised
          ? `the user said under ₹${lim.priceCap} for one, then raised the quantity themselves: state the new total plainly, don't ask about the ₹${lim.priceCap} again`
          : `under ₹${lim.priceCap} total (searches are filtered for it by code; say "under your ₹${lim.priceCap}")`,
    );
  }
  if (lim.maxEta !== null) parts.push(`within ${lim.maxEta} min`);
  if (lim.statedQuantity !== null) {
    parts.push(`${lim.statedQuantity} portions (keep this number; never cut it to fit a budget)`);
  }
  return parts.length
    ? `User's own limits (code-enforced, mention them as met): ${parts.join("; ")}.`
    : null;
}
