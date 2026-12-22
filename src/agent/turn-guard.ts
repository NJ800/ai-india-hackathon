import type { StreamTextTransform, TextStreamPart, ToolSet } from "ai";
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

function errorCode(out: unknown): string | null {
  const o = out as McpOut | undefined;
  if (!o?.isError) return null;
  try {
    return (
      (JSON.parse(o.content?.find((c) => c.type === "text")?.text ?? "") as { code?: string })
        .code ?? null
    );
  } catch {
    return null;
  }
}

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
}

export function withTurnGuards(tools: ToolSet): TurnGuard {
  const seen = new Set<string>();
  let refusedSinceCartChange = false;
  // After USER_NOT_CONFIRMED the user's next yes must answer a fresh summary
  // (the gate never accepts a yes given to a plain-text re-ask), so exactly one
  // re-preview is allowed; a second one is still a loop.
  let rePreviewAllowed = false;
  let stop = false;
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

/**
 * Never leave the user with no reply: if the whole turn produced no text (step
 * limit, a guard, or an empty model answer), add one honest line before the end.
 */
export function replyFallback(language: ReplyLanguage): StreamTextTransform<ToolSet> {
  return () => {
    let sawText = false;
    let placed = false;
    let cartChanged = false;
    return new TransformStream<TextStreamPart<ToolSet>, TextStreamPart<ToolSet>>({
      transform(part, ctrl) {
        if (part.type === "text-delta" && part.text.trim()) sawText = true;
        // Any isError counts as a failure, coded or not: never claim a placed order wrongly.
        if (part.type === "tool-result" && !(part.output as McpOut | undefined)?.isError) {
          if (part.toolName === "place_order") placed = true;
          if (CART_TOOLS.has(part.toolName)) cartChanged = true;
        }
        if (part.type === "finish" && !sawText) {
          const f = FALLBACK[language];
          const text = placed ? f.placed : cartChanged ? f.cart : f.none;
          ctrl.enqueue({ type: "text-start", id: "fallback" });
          ctrl.enqueue({ type: "text-delta", id: "fallback", text });
          ctrl.enqueue({ type: "text-end", id: "fallback" });
          sawText = true;
        }
        ctrl.enqueue(part);
      },
    });
  };
}
