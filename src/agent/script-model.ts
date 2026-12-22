import type { LanguageModelV4CallOptions, LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { MockLanguageModelV4 } from "ai/test";
import { isAffirmative } from "./affirm";
import { parsePaymentChoice } from "./payment-choice";

/**
 * A deterministic stand-in for the LLM, for tests and the local browser test
 * only (LLM_PROVIDER=script, refused in production). It is not an agent: it
 * maps tiny commands in the user's message to one MCP tool call, then echoes
 * the tool result. That is enough to drive the real tools, the place_order
 * gate and the UI end-to-end without an API key.
 *
 *   search <text>      → search_restaurants { dish_query }
 *   add [n] <dish_id>  → add_to_cart
 *   set <dish_id> <n>  → update_cart_item
 *   clear | cart       → clear_cart | view_cart
 *   preview            → preview_order
 *   <affirmative>      → place_order with the latest preview's confirmation_id
 *   place <id>         → place_order with an explicit id (to probe the gate)
 *   track | cancel <id>
 *   ask                → replies with a question (no tool)
 *
 * Several commands separated by ";" run one per step in the same turn.
 * Two flags shape the final reply (for UI tests of the status line and fallback):
 *   slow    → waits 1.5 s before the final reply
 *   silent  → ends the turn with no reply text at all (like a model that returns nothing)
 *   loop    → calls preview_order, place_order, preview_order … until tools are turned off
 *   hang    → never finishes the stream (client timeout tests)
 *
 * Natural-language paths for the Hinglish regression test:
 *   "…teekha…" / "…spicy…" → spicy search, then a numbered list of up to 5 dishes
 *   a pick the code resolved ("5", "doosra") → add that dish_id, then preview,
 *     then a summary that asks in the reply language
 *   "cod karna", "online" … → place_order with the latest preview (the gate decides)
 */

type Prompt = LanguageModelV4CallOptions["prompt"];
type Call = { toolName: string; input: Record<string, unknown> };

function lastUserText(prompt: Prompt): string {
  for (let i = prompt.length - 1; i >= 0; i--) {
    const m = prompt[i]!;
    if (m.role === "user") {
      return m.content
        .filter((p) => p.type === "text")
        .map((p) => (p as { text: string }).text)
        .join(" ")
        .trim();
    }
  }
  return "";
}

interface SearchOut {
  restaurants?: {
    name: string;
    matching_dishes?: { name: string; price_rupees: number }[];
  }[];
}
interface PreviewOut {
  restaurant?: { name: string };
  items?: { name: string; quantity: number }[];
  total_rupees?: number;
  eta_min?: number;
}

/** A readable final reply for the natural-language path, or null to echo the tool result. */
function naturalReply(prompt: Prompt, toolName: string, output: unknown): string | null {
  let data: unknown;
  try {
    data = JSON.parse(resultText(output));
  } catch {
    return null;
  }
  const hinglish = /Reply fully in Hinglish/.test(systemText(prompt));
  if (toolName === "search_restaurants") {
    // Over the user's own cap: ask exactly what code says to ask.
    const over = (data as { over_user_limit?: { note?: string } }).over_user_limit;
    const ask = over?.note && /"(.+)"$/.exec(over.note)?.[1];
    if (ask) return ask;
    const lines = ((data as SearchOut).restaurants ?? [])
      .flatMap((r) => (r.matching_dishes ?? []).slice(0, 1).map((d) => ({ r: r.name, d })))
      .slice(0, 5)
      .map((x, i) => `${i + 1}. ${x.r} – ${x.d.name} | ₹${x.d.price_rupees}`);
    if (lines.length === 0) return null;
    const cap = /under ₹(\d+) total/.exec(systemText(prompt))?.[1];
    if (cap && !/teekha|spicy/i.test(lastUserText(prompt))) {
      return `${hinglish ? `Aapke ₹${cap} ke andar:` : `Under your ₹${cap}:`}\n\n${lines.slice(0, 2).join("\n")}\n\n${
        hinglish ? "Pehla wala ya doosra?" : "The first or the second?"
      }`;
    }
    return `${hinglish ? "Teekhe options:" : "Spicy options:"}\n\n${lines.join("\n")}\n\n${
      hinglish ? "In mein se kaunsa add karoon?" : "Which one should I add?"
    }`;
  }
  if (toolName === "get_menu") {
    const d = (
      (
        data as {
          dishes?: { name: string; price_rupees: number; spice_level: number; allowed: boolean }[];
        }
      ).dishes ?? []
    ).find((x) => x.allowed);
    if (!d)
      return hinglish
        ? "Yahan kam teekha kuch nahi mila. Kuch aur dikhaun?"
        : "Nothing milder here. Shall I look elsewhere?";
    return hinglish
      ? `Haan, ${d.name} (spice ${d.spice_level}/5) hai, ₹${d.price_rupees}. Wahi le loon?`
      : `Yes: ${d.name} (spice ${d.spice_level}/5), ₹${d.price_rupees}. Swap to that?`;
  }
  if (toolName === "preview_order") {
    const p = data as PreviewOut;
    if (!p.restaurant || p.total_rupees === undefined) return null;
    const items = (p.items ?? []).map((i) => `${i.quantity}× ${i.name}`).join(", ");
    return hinglish
      ? `${p.restaurant.name} se ${items}: ₹${p.total_rupees} total, ~${p.eta_min} min. COD se order place karoon?`
      : `${items} from ${p.restaurant.name}: ₹${p.total_rupees} total, about ${p.eta_min} min. Shall I place it, paying cash on delivery?`;
  }
  return null;
}

function resultText(output: unknown): string {
  const o = output as { type?: string; value?: unknown };
  if (o?.type === "content" && Array.isArray(o.value)) {
    return o.value.map((p: { text?: string }) => p.text ?? "").join("\n");
  }
  return typeof o?.value === "string" ? o.value : JSON.stringify(o?.value ?? null);
}

function latestConfirmationId(prompt: Prompt): string | undefined {
  for (let i = prompt.length - 1; i >= 0; i--) {
    const m = prompt[i]!;
    if (m.role !== "tool") continue;
    for (const part of m.content) {
      if (part.type !== "tool-result" || part.toolName !== "preview_order") continue;
      if ((part.output as { type: string }).type.startsWith("error")) continue;
      try {
        const id = (JSON.parse(resultText(part.output)) as { confirmation_id?: unknown })
          .confirmation_id;
        if (typeof id === "string") return id;
      } catch {
        // not JSON: ignore
      }
    }
  }
  return undefined;
}

/** Tool calls the model already made since the user's latest message. */
function callsSinceUser(prompt: Prompt): number {
  let n = 0;
  for (let i = prompt.length - 1; i >= 0; i--) {
    const m = prompt[i]!;
    if (m.role === "user") break;
    if (m.role === "assistant") n += m.content.filter((p) => p.type === "tool-call").length;
  }
  return n;
}

function systemText(prompt: Prompt): string {
  return prompt
    .filter((m) => m.role === "system")
    .map((m) => (typeof m.content === "string" ? m.content : ""))
    .join("\n");
}

/** Commands derived from natural language, for the Hinglish regression path. */
const sys0 = (prompt: Prompt) => systemText(prompt);

function naturalCommands(prompt: Prompt, text: string): string[] | null {
  const picked = /picked option \d+ from your last list: .*?\(dish_id (\S+)\)/.exec(
    systemText(prompt),
  )?.[1];
  if (picked) return [`add ${picked}`, "preview"];
  // Context references resolved in code (context.ts): follow the note exactly.
  const swap = /Swap: set .*? \(dish_id (\S+)\) to 0 and add .*? with quantity (\d+)/.exec(
    sys0(prompt),
  );
  const that = /"That" = .*? \(dish_id (\S+)\)/.exec(sys0(prompt));
  if (swap && that) return [`set ${swap[1]} 0`, `add ${swap[2]} ${that[1]}`, "preview"];
  const qty = /Quantity change: set .*? \(dish_id (\S+)\) to (\d+) with update_cart_item/.exec(
    sys0(prompt),
  );
  if (qty) return [`set ${qty[1]} ${qty[2]}`, "preview"];
  const mild = /less spicy than .*?\(get_menu (\S+)\) with spice_max (\d+)/.exec(sys0(prompt));
  if (mild) return [`menu-mild ${mild[1]} ${mild[2]}`];
  if (/only \d+ options\. Don't guess/.test(systemText(prompt))) return ["ask-which"];
  // Limits and understanding come from code notes (limits.ts, understand.ts).
  const sys = systemText(prompt);
  if (/a bare yes to your either\/or question/.test(sys)) return ["ask-either"];
  if (/teekha|spicy/i.test(text)) return ["spicy"];
  if (/User's own limits/.test(sys)) {
    const dish = /Understood \(from code\): [^\n]*?dish ([^·.\n]+?)\s*(?:·|\.)/.exec(sys)?.[1];
    if (dish) return [`search ${dish.toLowerCase()}`];
    if (/Understood \(from code\): browse/.test(sys)) return ["browse"];
  }
  if (parsePaymentChoice(text)) return ["confirm"];
  return null;
}

function decide(prompt: Prompt, text: string): Call | string {
  const [cmd = "", ...rest] = text.split(/\s+/);
  const c = cmd.toLowerCase();
  if (c === "search")
    return { toolName: "search_restaurants", input: { dish_query: rest.join(" ") } };
  if (c === "add") {
    const [a, b] = rest;
    return b
      ? { toolName: "add_to_cart", input: { dish_id: b, quantity: Number(a) } }
      : { toolName: "add_to_cart", input: { dish_id: a ?? "" } };
  }
  if (c === "set") {
    return {
      toolName: "update_cart_item",
      input: { dish_id: rest[0] ?? "", quantity: Number(rest[1]) },
    };
  }
  if (c === "clear") return { toolName: "clear_cart", input: {} };
  if (c === "cart") return { toolName: "view_cart", input: {} };
  if (c === "preview") return { toolName: "preview_order", input: {} };
  if (c === "spicy") {
    return { toolName: "search_restaurants", input: { spice_min: 3, open_now: true, limit: 5 } };
  }
  if (c === "menu-mild") {
    return {
      toolName: "get_menu",
      input: { restaurant_id: rest[0] ?? "", spice_max: Number(rest[1]) },
    };
  }
  if (c === "browse") {
    return { toolName: "search_restaurants", input: { open_now: true, limit: 5 } };
  }
  if (c === "ask-either") return "Kaunsa wala? Pehla ya doosra, number bata do.";
  if (c === "ask-which") return "Kaunsa option? Sirf utne hi options the.";
  if (c === "confirm") {
    const id = latestConfirmationId(prompt);
    return id
      ? { toolName: "place_order", input: { confirmation_id: id } }
      : "There's nothing to confirm yet.";
  }
  if (c === "track") return { toolName: "track_order", input: {} };
  if (c === "cancel") return { toolName: "cancel_order", input: { order_id: rest[0] ?? "" } };
  if (c === "place") return { toolName: "place_order", input: { confirmation_id: rest[0] ?? "" } };
  if (isAffirmative(text)) {
    const id = latestConfirmationId(prompt);
    return id
      ? { toolName: "place_order", input: { confirmation_id: id } }
      : "There's nothing to confirm yet.";
  }
  if (c === "ask") return "What would you like to eat?";
  return "I can help you order food. (scripted test model)";
}

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 10, text: 10, reasoning: 0 },
};

function textParts(text: string): LanguageModelV4StreamPart[] {
  return [
    { type: "text-start", id: "t" },
    { type: "text-delta", id: "t", delta: text },
    { type: "text-end", id: "t" },
    { type: "finish", usage, finishReason: { unified: "stop", raw: "stop" } },
  ] as LanguageModelV4StreamPart[];
}

let seq = 0;

export function scriptModel() {
  return new MockLanguageModelV4({
    provider: "script",
    modelId: "script",
    doStream: async ({ prompt, toolChoice }) => {
      const last = prompt[prompt.length - 1];
      // "a; b; c" runs one command per step, then the result of the last is echoed.
      const userText = lastUserText(prompt);
      const all = userText
        .split(";")
        .map((c) => c.trim())
        .filter(Boolean);
      const silent = all.includes("silent");
      const slow = all.includes("slow");
      const loop = all.includes("loop");
      if (all.includes("hang")) {
        // Emits nothing and never closes, like a stalled model connection.
        return { stream: new ReadableStream<LanguageModelV4StreamPart>({ start() {} }) };
      }
      const natural = naturalCommands(prompt, userText);
      const flags = new Set(["silent", "slow", "loop"]);
      const commands = natural ?? all.filter((c) => !flags.has(c));
      const done = callsSinceUser(prompt);
      let parts: LanguageModelV4StreamPart[];
      if (loop && toolChoice?.type !== "none") {
        // Ignores every result, like the live loop: preview, place, preview, place …
        const id = latestConfirmationId(prompt) ?? "0".repeat(32);
        const call: Call =
          done % 2 === 0
            ? { toolName: "preview_order", input: {} }
            : { toolName: "place_order", input: { confirmation_id: id } };
        parts = [
          {
            type: "tool-call",
            toolCallId: `call_${++seq}`,
            toolName: call.toolName,
            input: JSON.stringify(call.input),
          },
          { type: "finish", usage, finishReason: { unified: "tool-calls", raw: "tool_calls" } },
        ] as LanguageModelV4StreamPart[];
      } else if (toolChoice?.type === "none") {
        // Like a real model: tools are off for this step, so it can only answer in text.
        parts = textParts(`Stopped after ${done} tool calls.`);
      } else if (last?.role === "tool" && done >= commands.length) {
        // Last step: report what the tool said.
        const r = last.content.find((p) => p.type === "tool-result");
        parts = silent
          ? ([
              { type: "finish", usage, finishReason: { unified: "stop", raw: "stop" } },
            ] as LanguageModelV4StreamPart[])
          : textParts(
              r
                ? ((natural && naturalReply(prompt, r.toolName, r.output)) ??
                    `${r.toolName}: ${resultText(r.output)}`)
                : "Done.",
            );
        if (slow) await new Promise((res) => setTimeout(res, 1500));
      } else {
        const d = decide(prompt, commands[done] ?? "");
        parts =
          typeof d === "string"
            ? silent
              ? ([
                  { type: "finish", usage, finishReason: { unified: "stop", raw: "stop" } },
                ] as LanguageModelV4StreamPart[])
              : textParts(d)
            : ([
                {
                  type: "tool-call",
                  toolCallId: `call_${++seq}`,
                  toolName: d.toolName,
                  input: JSON.stringify(d.input),
                },
                {
                  type: "finish",
                  usage,
                  finishReason: { unified: "tool-calls", raw: "tool_calls" },
                },
              ] as LanguageModelV4StreamPart[]);
      }
      return {
        stream: new ReadableStream({
          start(ctrl) {
            for (const p of parts) ctrl.enqueue(p);
            ctrl.close();
          },
        }),
      };
    },
  });
}
