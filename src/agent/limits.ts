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
}

const LIFT_PRICE =
  /\b(koi limit nahi|no limit|budget badha do|budget badhao|limit hata do|price doesn'?t matter|kitna bhi|jitna bhi|price ki chinta nahi)\b/i;
// Accepting a total over their own cap ("chalega", "theek hai", "fine").
const ACCEPT =
  /^\s*(chalega|chal jayega|chalta hai|theek hai|thik hai|fine|ok|okay|that'?s fine|no problem)\b/i;
const LIFT_TIME = /\b(time koi baat nahi|koi jaldi nahi|no rush|take your time|der chalegi)\b/i;

const textOf = (m: UIMessage) =>
  m.parts
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join(" ");

interface Refusal {
  total: number;
}
/** The LIMIT_EXCEEDED refusal in an assistant message, if any. */
function limitRefusal(m: UIMessage | undefined): Refusal | null {
  if (m?.role !== "assistant") return null;
  for (const part of m.parts) {
    const p = part as {
      type: string;
      output?: { isError?: boolean; content?: { text?: string }[] };
    };
    if (!p.output?.isError) continue;
    try {
      const j = JSON.parse(p.output.content?.[0]?.text ?? "") as {
        code?: string;
        details?: { total_rupees?: number };
      };
      if (j.code === "LIMIT_EXCEEDED" && typeof j.details?.total_rupees === "number") {
        return { total: j.details.total_rupees };
      }
    } catch {
      // not ours
    }
  }
  return null;
}

/** Limits as they stand after these messages (latest statement wins). */
export function conversationLimits(messages: readonly UIMessage[]): ConversationLimits {
  const lim: ConversationLimits = {
    priceCap: null,
    maxEta: null,
    acceptedTotal: null,
    quantityRaised: false,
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
    const asked = limitRefusal(messages[i - 1]);
    if (asked && u.priceCap == null && (isAffirmative(text) || ACCEPT.test(text)))
      lim.acceptedTotal = asked.total;
  });
  return lim;
}

const inr = (n: number) => `₹${Number.isInteger(n) ? n : n.toFixed(2)}`;

/** The question Genie must ask, in the user's language. */
export function overCapQuestion(
  language: ReplyLanguage,
  what: string,
  total: number,
  cap: number,
  met: readonly string[] = [],
): string {
  // The user's own restrictions this dish meets, e.g. "Veg Hakka Noodles (dairy-free ✓)".
  if (met.length) what = `${what} (${met.map((m) => `${m} ✓`).join(", ")})`;
  if (language === "hinglish") {
    return `${what} ${inr(total)} ka padega, aapne ${inr(cap)} bola tha. Chalega, ya ${inr(cap)} ke andar kuch aur dikhaun?`;
  }
  if (language === "hindi") {
    return `${what} ${inr(total)} का पड़ेगा, आपने ${inr(cap)} कहा था। चलेगा, या ${inr(cap)} के अंदर कुछ और दिखाऊँ?`;
  }
  return `${what} comes to ${inr(total)}, and you said under ${inr(cap)}. Is that OK, or shall I find something under ${inr(cap)}?`;
}

const refusal = (message: string, details: Record<string, unknown>) => ({
  isError: true,
  content: [
    { type: "text" as const, text: JSON.stringify({ code: "LIMIT_EXCEEDED", message, details }) },
  ],
});

interface SearchResult {
  isError?: boolean;
  content?: unknown;
  structuredContent?: {
    restaurants?: { matching_dishes?: { name: string; price_rupees: number }[] }[];
  } & Record<string, unknown>;
}

interface PreviewData {
  total_rupees?: number;
  eta_min?: number;
  items?: { name: string }[];
}

/** Wraps search / preview with the user's own limits (see the file comment). */
export function withConversationLimits(
  tools: ToolSet,
  messages: readonly UIMessage[],
  language: ReplyLanguage,
): ToolSet {
  const lim = conversationLimits(messages);
  if (lim.priceCap === null && lim.maxEta === null) return tools;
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
          (r.matching_dishes ?? []).map((d) => ({ name: d.name, price: d.price_rupees })),
        );
        const cheapest = prices.sort((a, b) => a.price - b.price)[0];
        if (!data || !cheapest) return res;
        const total = rupees(
          priceCart([{ pricePaise: Math.round(cheapest.price * 100), quantity: 1 }]).totalPaise,
        );
        const what = cheapest.name.replace(/\s*\([^)]*\)/g, "");
        const ask = overCapQuestion(language, what, total, lim.priceCap!, met);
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
  return parts.length
    ? `User's own limits (code-enforced, mention them as met): ${parts.join("; ")}.`
    : null;
}
