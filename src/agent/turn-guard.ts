import type { StreamTextTransform, TextStreamPart, ToolSet, UIMessage } from "ai";
import type { SecondYesDetails } from "./gate";
import type { ReplyLanguage } from "./language";

/**
 * Per-turn guards against tool loops (seen live: "cod karna" → gate refusal →
 * preview_order → place_order → refusal → preview_order … until the step limit,
 * three identical "pay online" notices and a long wait with no reply).
 *
 * - After the gate refuses place_order, preview_order is not run again in this
 *   turn unless a cart tool changed the cart since.
 * - The same tool with identical arguments twice in one turn is not run again.
 * - Either way the turn is told to stop using tools and reply (prepareStep turns
 *   tools off), and the fallback transform guarantees the turn ends with text.
 */

const CART_TOOLS = new Set([
  "add_to_cart",
  "update_cart_item",
  "remove_from_cart",
  "clear_cart",
  "reorder",
]);
const GATE_CODES = new Set([
  "PREVIEW_NOT_SHOWN",
  "PREVIEW_MISMATCH",
  "USER_NOT_CONFIRMED",
  "PAY_ONLINE_AT_CHECKOUT",
  "SECOND_CONFIRMATION_REQUIRED",
]);

interface McpOut {
  isError?: boolean;
  content?: { type: string; text?: string }[];
}

function errorBody(out: unknown): { code?: string; details?: unknown } | null {
  const o = out as McpOut | undefined;
  if (!o?.isError) return null;
  try {
    return JSON.parse(o.content?.find((c) => c.type === "text")?.text ?? "") as { code?: string };
  } catch {
    return null;
  }
}

const errorCode = (out: unknown) => errorBody(out)?.code ?? null;

function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${k}:${stable((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

const blocked = (code: string, message: string) => ({
  isError: true,
  content: [{ type: "text" as const, text: JSON.stringify({ code, message, details: {} }) }],
});

export interface TurnGuard {
  tools: ToolSet;
  /** True once a guard fired: the next steps run without tools. */
  readonly stopTools: boolean;
  /** The gate asked for a second yes: end the turn, the warning is written in code. */
  readonly needsSecondYes: boolean;
}

export function withTurnGuards(tools: ToolSet): TurnGuard {
  const seen = new Set<string>();
  let refusedSinceCartChange = false;
  // After USER_NOT_CONFIRMED the user's next yes must answer a fresh summary
  // (the gate never accepts a yes given to a plain-text re-ask), so exactly one
  // re-preview is allowed; a second one is still a loop.
  let rePreviewAllowed = false;
  let stop = false;
  let needsSecondYes = false;
  const wrapped: ToolSet = {};
  for (const [name, tool] of Object.entries(tools)) {
    if (!tool.execute) {
      wrapped[name] = tool;
      continue;
    }
    const execute = tool.execute.bind(tool);
    wrapped[name] = {
      ...tool,
      execute: async (input: unknown, options: Parameters<typeof execute>[1]) => {
        const key = `${name}:${stable(input)}`;
        if (name === "preview_order" && refusedSinceCartChange && rePreviewAllowed) {
          rePreviewAllowed = false;
        } else if (name === "preview_order" && refusedSinceCartChange) {
          stop = true;
          return blocked(
            "ALREADY_PREVIEWED",
            "Not run: the cart hasn't changed since the summary the user saw. Ask the user to confirm; do not re-preview.",
          );
        }
        if (seen.has(key)) {
          stop = true;
          return blocked(
            "REPEATED_CALL",
            "Not run: you already made this exact call in this turn. Stop calling tools and reply to the user now.",
          );
        }
        seen.add(key);
        const out = await execute(input, options);
        const failed = !!(out as McpOut | undefined)?.isError;
        const code = errorCode(out);
        if (name === "place_order" && code && GATE_CODES.has(code)) {
          rePreviewAllowed = !refusedSinceCartChange && code === "USER_NOT_CONFIRMED";
          refusedSinceCartChange = true;
          if (code === "SECOND_CONFIRMATION_REQUIRED") needsSecondYes = true;
        }
        if (CART_TOOLS.has(name) && !failed) refusedSinceCartChange = false;
        return out;
      },
    } as typeof tool;
  }
  return {
    tools: wrapped,
    get stopTools() {
      return stop;
    },
    get needsSecondYes() {
      return needsSecondYes;
    },
  };
}

export const FALLBACK: Record<ReplyLanguage, { none: string; placed: string; cart: string }> = {
  english: {
    none: "Sorry, I couldn't finish that. Nothing was ordered and your cart is unchanged. Reply yes to place the order shown above, or tell me what to change.",
    cart: "Sorry, I couldn't finish that. Nothing was ordered; your cart is updated (see the cart). Reply yes to place the order shown above, or tell me what to change.",
    placed: "Your order is placed: see the order card above.",
  },
  hinglish: {
    none: "Sorry, main ye poora nahi kar paaya. Kuch order nahi hua, cart waisa hi hai. Upar wala order place karna ho to haan bolo, ya batao kya badalna hai.",
    cart: "Sorry, main ye poora nahi kar paaya. Kuch order nahi hua; cart update ho gaya hai. Upar wala order place karna ho to haan bolo, ya batao kya badalna hai.",
    placed: "Order place ho gaya: upar order card dekho.",
  },
  hindi: {
    none: "माफ़ कीजिए, मैं यह पूरा नहीं कर पाया। कुछ ऑर्डर नहीं हुआ और कार्ट वैसा ही है। ऊपर वाला ऑर्डर करना हो तो हाँ कहिए, या बताइए क्या बदलना है।",
    cart: "माफ़ कीजिए, मैं यह पूरा नहीं कर पाया। कुछ ऑर्डर नहीं हुआ; कार्ट अपडेट हो गया है। ऊपर वाला ऑर्डर करना हो तो हाँ कहिए, या बताइए क्या बदलना है।",
    placed: "ऑर्डर हो गया: ऊपर ऑर्डर कार्ड देखिए।",
  },
};

/** The second-yes warning, written in code so the model can never word it as "done". */
export function secondYesWarning(language: ReplyLanguage, d: Partial<SecondYesDetails>): string {
  const total =
    typeof d.total_rupees === "number"
      ? `₹${d.total_rupees.toLocaleString("en-IN", {
          minimumFractionDigits: Number.isInteger(d.total_rupees) ? 0 : 2,
          maximumFractionDigits: 2,
        })}`
      : null;
  const budget = d.acknowledgements?.includes("over_budget") ?? false;
  const high = d.acknowledgements?.includes("high_value") ?? false;
  if (language === "hinglish") {
    const why = [budget && "aapke budget se zyada", high && "₹2,000 se upar"].filter(Boolean);
    return `Abhi order nahi hua. Total ${total ? `${total} ` : ""}${why.join(" aur ")} hai. Phir bhi place karna ho to haan bolo.`;
  }
  if (language === "hindi") {
    const why = [budget && "आपके बजट से ज़्यादा", high && "₹2,000 से ऊपर"].filter(Boolean);
    return `अभी ऑर्डर नहीं हुआ। कुल ${total ? `${total} ` : ""}${why.join(" और ")} है। फिर भी ऑर्डर करना हो तो हाँ कहिए।`;
  }
  const why = [budget && "over your budget", high && "over ₹2,000"].filter(Boolean);
  return `Not placed yet. The total${total ? ` of ${total}` : ""} is ${why.join(" and ")}. Reply yes once more to place it anyway.`;
}

const CLAIMS = [
  // "your order is placed", "order has been confirmed", "order placed!"
  /(?<!\b(?:once|until|before|after|when|if)\b[^.!?\n]{0,25})\border(?:'s|\s+(?:is|has been|was))?\s+(?:now\s+|successfully\s+|all\s+)?(?:placed|confirmed)\b/i,
  /\b(?:i've|i have|i|we've|we have)\s+(?:just\s+|now\s+|successfully\s+)?placed\s+(?:your|the|it|this|that)\b/i,
  // An order id is only ever shown for a placed order.
  /\border\s+id\b\W{0,6}[0-9a-f][0-9a-f-]{15,}/i,
  /\border\s+(?:place|confirm)\s+(?:ho\s+(?:gaya|gya|chuka)|kar\s+di?ya)\b/i,
  /ऑर्डर\s+(?:प्लेस\s+|कन्फर्म\s+)?(?:हो\s+(?:गया|चुका)|कर\s+दिया)/,
];

/** Does this reply tell the user that an order was placed? */
export const claimsPlaced = (text: string) => CLAIMS.some((re) => re.test(text));

/** An earlier turn in this chat really placed an order. */
export function placedInConversation(messages: readonly UIMessage[]): boolean {
  return messages.some((m) =>
    m.parts.some((part) => {
      const p = part as { type: string; toolName?: string; state?: string; output?: McpOut };
      const isPlace =
        p.type === "tool-place_order" ||
        (p.type === "dynamic-tool" && p.toolName === "place_order");
      return isPlace && p.state === "output-available" && !!p.output && !p.output.isError;
    }),
  );
}

type Part = TextStreamPart<ToolSet>;

/**
 * The last check on what the user reads:
 * - a turn always ends with text (step limit, a guard or an empty model answer);
 * - when the gate needs a second yes, the reply is the warning above;
 * - a reply can't say "placed" unless place_order succeeded. Seen live: the gate
 *   refused, and the model answered "Done! Your order is placed: ID <confirmation id>".
 *
 * Text is held back only when such a claim is possible (the user just confirmed, or
 * place_order failed in this turn); every other reply streams as before.
 */
export function replyGuard(
  language: ReplyLanguage,
  { confirming = false, placedBefore = false } = {},
): StreamTextTransform<ToolSet> {
  return () => {
    let sawText = false;
    let droppedClaim = false;
    let placed = false;
    let failed = false; // place_order was called and refused
    let tracked = false; // a real order was read this turn
    let cartChanged = false;
    let warning: string | null = null;
    let held: Part[] = [];

    const release = (ctrl: TransformStreamDefaultController<Part>) => {
      const text = held.map((p) => (p.type === "text-delta" ? p.text : "")).join("");
      const realOrder = placed || (!failed && (placedBefore || tracked));
      if (warning && !placed) {
        // Replaced by the warning at the end of the turn.
      } else if (!realOrder && claimsPlaced(text)) {
        droppedClaim = true;
      } else {
        if (text.trim()) sawText = true;
        for (const p of held) ctrl.enqueue(p);
      }
      held = [];
    };

    return new TransformStream<Part, Part>({
      transform(part, ctrl) {
        if (part.type === "text-start" || part.type === "text-delta" || part.type === "text-end") {
          if (held.length > 0 || ((confirming || failed) && !placed)) {
            held.push(part);
            if (part.type === "text-end") release(ctrl);
          } else {
            if (part.type === "text-delta" && part.text.trim()) sawText = true;
            ctrl.enqueue(part);
          }
          return;
        }
        if (held.length > 0) release(ctrl);
        if (part.type === "tool-result") {
          const body = errorBody(part.output);
          // Any isError counts as a failure, coded or not: never claim a placed order wrongly.
          const ok = !(part.output as McpOut | undefined)?.isError;
          if (part.toolName === "place_order") {
            if (ok) placed = true;
            else failed = true;
            if (body?.code === "SECOND_CONFIRMATION_REQUIRED") {
              warning = secondYesWarning(language, (body.details ?? {}) as SecondYesDetails);
            }
          }
          if (ok && part.toolName === "track_order") tracked = true;
          if (ok && CART_TOOLS.has(part.toolName)) cartChanged = true;
        }
        if (part.type === "finish") {
          const f = FALLBACK[language];
          const text =
            warning && !placed
              ? warning
              : !sawText || (droppedClaim && !placed)
                ? placed
                  ? f.placed
                  : cartChanged
                    ? f.cart
                    : f.none
                : null;
          if (text) {
            ctrl.enqueue({ type: "text-start", id: "fallback" });
            ctrl.enqueue({ type: "text-delta", id: "fallback", text });
            ctrl.enqueue({ type: "text-end", id: "fallback" });
          }
        }
        ctrl.enqueue(part);
      },
    });
  };
}
